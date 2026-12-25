import crypto from "node:crypto";
import type pg from "pg";
import { getPool } from "../../db/pool.js";
import { computeScoreboard } from "../cricket/scoreboard.js";
import type { BallRecord, ExtraType, WicketType } from "../cricket/types.js";
import {
  generateDelivery,
  TEAM_A_BATTERS,
  TEAM_A_BOWLERS,
  TEAM_B_BATTERS,
  TEAM_B_BOWLERS,
  type RandomFn,
} from "./deliveryGenerator.js";

const CYCLE_PAUSE_MS = 10_000;
const MAX_WICKETS = 10;

interface MatchRow {
  id: string;
  team_a: string;
  team_b: string;
  overs_per_innings: number;
  status: string;
  last_seq: string | number;
  cycle: number;
}

interface BallRow {
  match_id: string;
  seq: string | number;
  cycle: number;
  innings: 1 | 2;
  over: number;
  ball_in_over: number;
  is_legal: boolean;
  batter: string;
  bowler: string;
  runs_bat: number;
  extras: number;
  extra_type: ExtraType | null;
  wicket: boolean;
  wicket_type: WicketType | null;
  dismissed: string | null;
  created_at: Date;
}

export function mapBallRow(row: BallRow): BallRecord {
  return {
    matchId: row.match_id,
    seq: Number(row.seq),
    cycle: row.cycle,
    innings: row.innings,
    over: row.over,
    ballInOver: row.ball_in_over,
    isLegal: row.is_legal,
    batter: row.batter,
    bowler: row.bowler,
    runsBat: row.runs_bat,
    extras: row.extras,
    extraType: row.extra_type,
    wicket: row.wicket,
    wicketType: row.wicket_type,
    dismissed: row.dismissed,
    createdAt: row.created_at instanceof Date ? row.created_at.toISOString() : String(row.created_at),
  };
}

/**
 * Deterministic 64-bit-compatible signed integer key for PostgreSQL advisory locks.
 */
function advisoryLockKey(matchId: string): string {
  const hash = crypto.createHash("sha256").update(`krikbuzz:sim:${matchId}`).digest();
  return hash.readBigInt64BE(0).toString();
}

export interface SimulatorStatus {
  matchId: string;
  running: boolean;
  hasLock: boolean;
  intervalMs: number;
  cycle: number;
  innings: 1 | 2;
  lastSeq: number;
  pausedBetweenCycles: boolean;
}

export interface InningsState {
  cycle: number;
  innings: 1 | 2;
  legalBalls: number;
  wickets: number;
  over: number;
  ballInOver: number;
  striker: string;
  nonStriker: string;
  nextBatterIdx: number;
  bowler: string;
}

/**
 * Pure helper that determines the next delivery's innings, over, ball_in_over,
 * batter, and bowler from the persisted balls of the current cycle.
 */
export function deriveNextState(
  cycle: number,
  oversPerInnings: number,
  cycleBalls: readonly BallRecord[]
): { shouldPauseBeforeNewCycle: boolean; state: InningsState } {
  const inn1Balls = cycleBalls.filter((b) => b.innings === 1);
  const inn2Balls = cycleBalls.filter((b) => b.innings === 2);

  const inn1Legal = inn1Balls.filter((b) => b.isLegal).length;
  const inn1Wickets = inn1Balls.filter((b) => b.wicket).length;
  const inn1Done = inn1Legal >= oversPerInnings * 6 || inn1Wickets >= MAX_WICKETS;

  const activeInnings: 1 | 2 = inn1Done ? 2 : 1;
  const activeBalls = activeInnings === 1 ? inn1Balls : inn2Balls;
  const legalBalls = activeBalls.filter((b) => b.isLegal).length;
  const wickets = activeBalls.filter((b) => b.wicket).length;

  const inn2Done =
    activeInnings === 2 &&
    (legalBalls >= oversPerInnings * 6 || wickets >= MAX_WICKETS);

  if (inn2Done) {
    return {
      shouldPauseBeforeNewCycle: true,
      state: {
        cycle: cycle + 1,
        innings: 1,
        legalBalls: 0,
        wickets: 0,
        over: 1,
        ballInOver: 1,
        striker: TEAM_A_BATTERS[0],
        nonStriker: TEAM_A_BATTERS[1],
        nextBatterIdx: 2,
        bowler: TEAM_B_BOWLERS[0],
      },
    };
  }

  const battingOrder = activeInnings === 1 ? TEAM_A_BATTERS : TEAM_B_BATTERS;
  const bowlingOrder = activeInnings === 1 ? TEAM_B_BOWLERS : TEAM_A_BOWLERS;

  const currentOver = Math.floor(legalBalls / 6) + 1;
  const ballsAlreadyInOver = activeBalls.filter((b) => b.over === currentOver).length;
  const nextBallInOver = ballsAlreadyInOver + 1;

  // Replay active crease state deterministically from the persisted innings balls.
  let striker = battingOrder[0];
  let nonStriker = battingOrder[1];
  let nextBatterIdx = 2;

  for (const ball of activeBalls) {
    if (ball.wicket) {
      const incoming = battingOrder[nextBatterIdx] ?? `Batter ${nextBatterIdx + 1}`;
      nextBatterIdx += 1;
      if (ball.dismissed === nonStriker) {
        nonStriker = incoming;
      } else {
        striker = incoming;
      }
    } else if ((ball.runsBat + (ball.extraType === "bye" || ball.extraType === "legbye" ? ball.extras : 0)) % 2 === 1) {
      [striker, nonStriker] = [nonStriker, striker];
    }

    // Strike rotates after the 6th legal ball of an over.
    if (ball.isLegal) {
      const legalCountUpToHere = activeBalls
        .slice(0, activeBalls.indexOf(ball) + 1)
        .filter((b) => b.isLegal).length;
      if (legalCountUpToHere % 6 === 0) {
        [striker, nonStriker] = [nonStriker, striker];
      }
    }
  }

  const bowler = bowlingOrder[(currentOver - 1) % bowlingOrder.length];

  return {
    shouldPauseBeforeNewCycle: false,
    state: {
      cycle,
      innings: activeInnings,
      legalBalls,
      wickets,
      over: currentOver,
      ballInOver: nextBallInOver,
      striker,
      nonStriker,
      nextBatterIdx,
      bowler,
    },
  };
}

export class BallSimulator {
  private readonly matchId: string;
  private readonly intervalMs: number;
  private readonly rng: RandomFn;
  private readonly dbPool: () => Pick<pg.Pool, "connect" | "query">;
  private timer: NodeJS.Timeout | null = null;
  private lockClient: pg.PoolClient | null = null;
  private lockClientErrorHandler: ((err: Error) => void) | null = null;
  private releasingLock = false;
  private running = false;
  private ticking = false;
  private pausedBetweenCycles = false;
  private resumeAt = 0;
  private lastKnownCycle = 1;
  private lastKnownInnings: 1 | 2 = 1;
  private lastKnownSeq = 0;
  private readonly onBallCommitted?: (ball: BallRecord) => void;

  constructor(options: {
    matchId: string;
    intervalMs: number;
    rng?: RandomFn;
    onBallCommitted?: (ball: BallRecord) => void;
    pool?: Pick<pg.Pool, "connect" | "query">;
  }) {
    this.matchId = options.matchId;
    this.intervalMs = options.intervalMs;
    this.rng = options.rng ?? Math.random;
    this.onBallCommitted = options.onBallCommitted;
    this.dbPool = options.pool ? () => options.pool! : getPool;
  }

  public getStatus(): SimulatorStatus {
    return {
      matchId: this.matchId,
      running: this.running,
      hasLock: this.lockClient !== null,
      intervalMs: this.intervalMs,
      cycle: this.lastKnownCycle,
      innings: this.lastKnownInnings,
      lastSeq: this.lastKnownSeq,
      pausedBetweenCycles: this.pausedBetweenCycles,
    };
  }

  public async start(): Promise<SimulatorStatus> {
    if (this.running) {
      return this.getStatus();
    }

    const acquired = await this.acquireAdvisoryLock();
    if (!acquired) {
      // Another instance is already simulating this match; do not start a duplicate loop.
      return this.getStatus();
    }

    this.running = true;
    await this.syncStateFromDb();

    this.timer = setInterval(() => {
      void this.tick();
    }, this.intervalMs);
    this.timer.unref();

    return this.getStatus();
  }

  public async stop(): Promise<SimulatorStatus> {
    this.running = false;
    this.pausedBetweenCycles = false;
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
    await this.releaseAdvisoryLock();
    return this.getStatus();
  }

  /**
   * Non-destructive reset: advances `cycle = cycle + 1` while preserving all
   * historical balls and keeping `last_seq` strictly monotonic.
   */
  public async reset(): Promise<SimulatorStatus> {
    const pool = getPool();
    const res = await pool.query<{ cycle: number; last_seq: string | number }>(
      `UPDATE matches
       SET cycle = cycle + 1, status = 'live'
       WHERE id = $1
       RETURNING cycle, last_seq`,
      [this.matchId]
    );
    if (res.rowCount && res.rows[0]) {
      this.lastKnownCycle = res.rows[0].cycle;
      this.lastKnownInnings = 1;
      this.lastKnownSeq = Number(res.rows[0].last_seq);
      this.pausedBetweenCycles = false;
      this.resumeAt = 0;
    }
    return this.getStatus();
  }

  private detachAndReleaseClient(
    client: pg.PoolClient,
    handler: (err: Error) => void,
    destroy: boolean
  ): void {
    client.removeListener("error", handler);
    client.release(destroy);
  }

  private handleLockClientError(client: pg.PoolClient, handler: (err: Error) => void, err: Error): void {
    // Guard against duplicate cleanup if error fires during or after release.
    if (this.lockClient !== client && !this.releasingLock) {
      return;
    }

    const message = err?.message ?? "unknown connection error";
    console.error(
      `Advisory lock client error for match ${this.matchId}: ${message}. Stopping simulator and discarding broken client.`
    );

    const ownedClient = this.lockClient === client;
    if (ownedClient) {
      this.lockClient = null;
      this.lockClientErrorHandler = null;
      // Stop ticking immediately because the session-scoped advisory lock is lost.
      this.running = false;
      this.pausedBetweenCycles = false;
      if (this.timer) {
        clearInterval(this.timer);
        this.timer = null;
      }
      // Destroy the broken client so pg-pool never reuses it.
      this.detachAndReleaseClient(client, handler, true);
    }
  }

  private async acquireAdvisoryLock(): Promise<boolean> {
    if (this.lockClient) return true;
    const client = await this.dbPool().connect();
    let released = false;

    const releaseOnce = (destroy: boolean) => {
      if (released) return;
      released = true;
      this.detachAndReleaseClient(client, onError, destroy);
    };

    const onError = (err: Error) => {
      if (released) return;
      if (this.lockClient === client) {
        released = true;
        this.handleLockClientError(client, onError, err);
      } else {
        // Error fired before lock acquisition completed; discard broken client safely.
        console.error(
          `Advisory lock acquisition client error for match ${this.matchId}: ${err?.message ?? "unknown error"}`
        );
        releaseOnce(true);
      }
    };

    // Attach immediately after checkout so mid-handshake disconnects cannot crash Node.js.
    client.on("error", onError);

    try {
      const key = advisoryLockKey(this.matchId);
      const res = await client.query<{ locked: boolean }>(
        "SELECT pg_try_advisory_lock($1::bigint) AS locked",
        [key]
      );
      if (res.rows[0]?.locked) {
        this.lockClient = client;
        this.lockClientErrorHandler = onError;
        return true;
      }
      releaseOnce(false);
      return false;
    } catch (err) {
      releaseOnce(true);
      throw err;
    }
  }

  private async releaseAdvisoryLock(): Promise<void> {
    if (!this.lockClient || this.releasingLock) return;
    const client = this.lockClient;
    const handler = this.lockClientErrorHandler;
    // Clear references before awaiting unlock so concurrent calls cannot double-release.
    this.lockClient = null;
    this.lockClientErrorHandler = null;
    this.releasingLock = true;

    let destroyClient = false;
    try {
      const key = advisoryLockKey(this.matchId);
      await client.query("SELECT pg_advisory_unlock($1::bigint)", [key]);
    } catch (err) {
      destroyClient = true;
      console.error(
        `Failed to unlock advisory lock for match ${this.matchId}: ${err instanceof Error ? err.message : "unknown error"}`
      );
    } finally {
      this.releasingLock = false;
      if (handler) {
        this.detachAndReleaseClient(client, handler, destroyClient);
      } else {
        client.release(destroyClient);
      }
    }
  }

  private async syncStateFromDb(): Promise<void> {
    const res = await this.dbPool().query<MatchRow>(
      "SELECT id, team_a, team_b, overs_per_innings, status, last_seq, cycle FROM matches WHERE id = $1",
      [this.matchId]
    );
    if (res.rows[0]) {
      this.lastKnownCycle = res.rows[0].cycle;
      this.lastKnownSeq = Number(res.rows[0].last_seq);
    }
  }

  public async tick(): Promise<BallRecord | null> {
    if (!this.running || this.ticking) return null;

    if (this.pausedBetweenCycles) {
      if (Date.now() < this.resumeAt) {
        return null;
      }
      this.pausedBetweenCycles = false;
    }

    this.ticking = true;
    const client = await getPool().connect();
    try {
      await client.query("BEGIN");

      const matchRes = await client.query<MatchRow>(
        `SELECT id, team_a, team_b, overs_per_innings, status, last_seq, cycle
         FROM matches
         WHERE id = $1
         FOR UPDATE`,
        [this.matchId]
      );
      const match = matchRes.rows[0];
      if (!match) {
        await client.query("ROLLBACK");
        return null;
      }

      const ballsRes = await client.query<BallRow>(
        `SELECT match_id, seq, cycle, innings, over, ball_in_over, is_legal,
                batter, bowler, runs_bat, extras, extra_type,
                wicket, wicket_type, dismissed, created_at
         FROM balls
         WHERE match_id = $1 AND cycle = $2
         ORDER BY seq ASC`,
        [this.matchId, match.cycle]
      );
      const cycleBalls = ballsRes.rows.map(mapBallRow);

      const { shouldPauseBeforeNewCycle, state } = deriveNextState(
        match.cycle,
        match.overs_per_innings,
        cycleBalls
      );

      if (shouldPauseBeforeNewCycle) {
        // Advance cycle cleanly and pause ~10 seconds before starting the next cycle.
        await client.query(
          "UPDATE matches SET cycle = $2 WHERE id = $1",
          [this.matchId, match.cycle + 1]
        );
        await client.query("COMMIT");
        this.lastKnownCycle = match.cycle + 1;
        this.lastKnownInnings = 1;
        this.pausedBetweenCycles = true;
        this.resumeAt = Date.now() + CYCLE_PAUSE_MS;
        return null;
      }

      // Allocate next monotonic sequence server-side inside this transaction.
      const seqRes = await client.query<{ last_seq: string | number }>(
        "UPDATE matches SET last_seq = last_seq + 1 WHERE id = $1 RETURNING last_seq",
        [this.matchId]
      );
      const seq = Number(seqRes.rows[0].last_seq);

      const delivery = generateDelivery(this.rng);
      const dismissed = delivery.wicket ? state.striker : null;

      const insertRes = await client.query<BallRow>(
        `INSERT INTO balls (
           match_id, seq, cycle, innings, over, ball_in_over, is_legal,
           batter, bowler, runs_bat, extras, extra_type,
           wicket, wicket_type, dismissed
         ) VALUES (
           $1, $2, $3, $4, $5, $6, $7,
           $8, $9, $10, $11, $12,
           $13, $14, $15
         )
         RETURNING match_id, seq, cycle, innings, over, ball_in_over, is_legal,
                   batter, bowler, runs_bat, extras, extra_type,
                   wicket, wicket_type, dismissed, created_at`,
        [
          this.matchId,
          seq,
          state.cycle,
          state.innings,
          state.over,
          state.ballInOver,
          delivery.isLegal,
          state.striker,
          state.bowler,
          delivery.runsBat,
          delivery.extras,
          delivery.extraType,
          delivery.wicket,
          delivery.wicketType,
          dismissed,
        ]
      );

      const committedBall = mapBallRow(insertRes.rows[0]);
      const scoreboard = computeScoreboard([...cycleBalls, committedBall], {
        cycle: state.cycle,
        innings: state.innings,
      });

      const eventPayload = {
        type: "ball",
        matchId: this.matchId,
        seq: committedBall.seq,
        ball: committedBall,
        scoreboard,
        emittedAt: new Date().toISOString(),
      };

      // Insert ball and its outbox event in the SAME transaction.
      await client.query(
        `INSERT INTO event_outbox (match_id, seq, event_type, payload)
         VALUES ($1, $2, 'ball', $3::jsonb)`,
        [this.matchId, seq, JSON.stringify(eventPayload)]
      );

      await client.query("COMMIT");

      this.lastKnownCycle = state.cycle;
      this.lastKnownInnings = state.innings;
      this.lastKnownSeq = seq;
      this.onBallCommitted?.(committedBall);

      return committedBall;
    } catch (err) {
      await client.query("ROLLBACK").catch(() => {});
      console.error(`Simulator tick failed for match ${this.matchId}:`, err);
      return null;
    } finally {
      client.release();
      this.ticking = false;
    }
  }
}
