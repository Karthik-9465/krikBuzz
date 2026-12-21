import { getPool } from "../../db/pool.js";
import { HttpError } from "../../middleware/errorHandler.js";
import type { Broadcaster } from "../../ws/broadcaster.js";
import type { BallRecord } from "../cricket/types.js";
import { scorePrediction, type PredictionBucket } from "./predictionScoring.js";

export interface PredictionRecord {
  id: string;
  matchId: string;
  userId: string;
  cycle: number;
  innings: 1 | 2;
  over: number;
  bucket: PredictionBucket;
  points: number | null;
  scoredAt: string | null;
  createdAt: string;
}

export interface LeaderboardEntry {
  userId: string;
  name: string;
  points: number;
  correct: number;
  predictions: number;
}

export interface OverSettlementStats {
  legalBalls: number;
  totalRuns: number;
  inningsWickets: number;
}

export interface PredictionsRepository {
  getMatchInfo(matchId: string): Promise<{ cycle: number; oversPerInnings: number } | null>;
  hasOverStarted(matchId: string, cycle: number, innings: number, over: number): Promise<boolean>;
  createPrediction(input: {
    matchId: string;
    userId: string;
    cycle: number;
    innings: 1 | 2;
    over: number;
    bucket: PredictionBucket;
  }): Promise<PredictionRecord>;
  getOverStats(matchId: string, cycle: number, innings: number, over: number): Promise<OverSettlementStats>;
  settleUnscoredForOver(
    matchId: string,
    cycle: number,
    innings: number,
    over: number,
    totalRuns: number
  ): Promise<number>;
  getLeaderboard(matchId: string): Promise<LeaderboardEntry[]>;
}

interface PredictionRow {
  id: string;
  match_id: string;
  user_id: string;
  cycle: number;
  innings: 1 | 2;
  over: number;
  bucket: PredictionBucket;
  points: number | null;
  scored_at: Date | null;
  created_at: Date;
}

function mapPredictionRow(row: PredictionRow): PredictionRecord {
  return {
    id: row.id,
    matchId: row.match_id,
    userId: row.user_id,
    cycle: row.cycle,
    innings: row.innings,
    over: row.over,
    bucket: row.bucket,
    points: row.points,
    scoredAt: row.scored_at ? row.scored_at.toISOString() : null,
    createdAt: row.created_at.toISOString(),
  };
}

export const pgPredictionsRepository: PredictionsRepository = {
  async getMatchInfo(matchId) {
    const res = await getPool().query<{ cycle: number; overs_per_innings: number }>(
      "SELECT cycle, overs_per_innings FROM matches WHERE id = $1",
      [matchId]
    );
    if (!res.rows[0]) return null;
    return {
      cycle: res.rows[0].cycle,
      oversPerInnings: res.rows[0].overs_per_innings,
    };
  },

  async hasOverStarted(matchId, cycle, innings, over) {
    const res = await getPool().query(
      `SELECT 1 FROM balls
       WHERE match_id = $1 AND cycle = $2 AND innings = $3 AND over = $4
       LIMIT 1`,
      [matchId, cycle, innings, over]
    );
    return (res.rowCount ?? 0) > 0;
  },

  async createPrediction({ matchId, userId, cycle, innings, over, bucket }) {
    const res = await getPool().query<PredictionRow>(
      `INSERT INTO predictions (match_id, user_id, cycle, innings, over, bucket)
       VALUES ($1, $2, $3, $4, $5, $6)
       RETURNING id, match_id, user_id, cycle, innings, over, bucket, points, scored_at, created_at`,
      [matchId, userId, cycle, innings, over, bucket]
    );
    return mapPredictionRow(res.rows[0]);
  },

  async getOverStats(matchId, cycle, innings, over) {
    const overRes = await getPool().query<{
      legal_balls: string;
      total_runs: string;
    }>(
      `SELECT
         COUNT(*) FILTER (WHERE is_legal = TRUE) AS legal_balls,
         COALESCE(SUM(runs_bat + extras), 0) AS total_runs
       FROM balls
       WHERE match_id = $1 AND cycle = $2 AND innings = $3 AND over = $4`,
      [matchId, cycle, innings, over]
    );

    const wktRes = await getPool().query<{ wickets: string }>(
      `SELECT COUNT(*) FILTER (WHERE wicket = TRUE) AS wickets
       FROM balls
       WHERE match_id = $1 AND cycle = $2 AND innings = $3`,
      [matchId, cycle, innings]
    );

    return {
      legalBalls: Number(overRes.rows[0]?.legal_balls ?? 0),
      totalRuns: Number(overRes.rows[0]?.total_runs ?? 0),
      inningsWickets: Number(wktRes.rows[0]?.wickets ?? 0),
    };
  },

  /**
   * Transactional, idempotent settlement:
   * Only updates rows where `scored_at IS NULL`, so a prediction can never be scored twice.
   */
  async settleUnscoredForOver(matchId, cycle, innings, over, totalRuns) {
    const client = await getPool().connect();
    try {
      await client.query("BEGIN");

      const pending = await client.query<{ id: string; bucket: PredictionBucket }>(
        `SELECT id, bucket
         FROM predictions
         WHERE match_id = $1 AND cycle = $2 AND innings = $3 AND over = $4
           AND scored_at IS NULL
         FOR UPDATE`,
        [matchId, cycle, innings, over]
      );

      let settledCount = 0;
      for (const row of pending.rows) {
        const pts = scorePrediction(row.bucket, totalRuns);
        const upd = await client.query(
          `UPDATE predictions
           SET points = $1, scored_at = NOW()
           WHERE id = $2 AND scored_at IS NULL`,
          [pts, row.id]
        );
        settledCount += upd.rowCount ?? 0;
      }

      await client.query("COMMIT");
      return settledCount;
    } catch (err) {
      await client.query("ROLLBACK");
      throw err;
    } finally {
      client.release();
    }
  },

  async getLeaderboard(matchId) {
    const res = await getPool().query<{
      user_id: string;
      name: string;
      points: string;
      correct: string;
      predictions: string;
    }>(
      `SELECT
         p.user_id,
         u.name,
         COALESCE(SUM(p.points), 0) AS points,
         COUNT(*) FILTER (WHERE p.points = 10) AS correct,
         COUNT(*) AS predictions
       FROM predictions p
       JOIN users u ON u.id = p.user_id
       WHERE p.match_id = $1
       GROUP BY p.user_id, u.name
       ORDER BY points DESC, correct DESC, u.name ASC`,
      [matchId]
    );

    return res.rows.map((r) => ({
      userId: r.user_id,
      name: r.name,
      points: Number(r.points),
      correct: Number(r.correct),
      predictions: Number(r.predictions),
    }));
  },
};

export function createPredictionsService(
  repo: PredictionsRepository = pgPredictionsRepository,
  broadcaster?: Broadcaster
) {
  return {
    async submitPrediction(input: {
      matchId: string;
      userId: string;
      innings: 1 | 2;
      over: number;
      bucket: PredictionBucket;
    }): Promise<PredictionRecord> {
      const match = await repo.getMatchInfo(input.matchId);
      if (!match) {
        throw new HttpError(404, "match_not_found", `Match '${input.matchId}' not found`);
      }

      if (input.over > match.oversPerInnings) {
        throw new HttpError(
          400,
          "invalid_over",
          `Over must be between 1 and ${match.oversPerInnings}`
        );
      }

      // Server-side over lock: reject if any ball in this over has already been bowled.
      const started = await repo.hasOverStarted(
        input.matchId,
        match.cycle,
        input.innings,
        input.over
      );
      if (started) {
        throw new HttpError(
          409,
          "over_locked",
          `Predictions for innings ${input.innings}, over ${input.over} are closed`
        );
      }

      try {
        return await repo.createPrediction({
          matchId: input.matchId,
          userId: input.userId,
          cycle: match.cycle,
          innings: input.innings,
          over: input.over,
          bucket: input.bucket,
        });
      } catch (err) {
        if (err && typeof err === "object" && "code" in err && err.code === "23505") {
          throw new HttpError(
            409,
            "duplicate_prediction",
            "You have already predicted this over in the current cycle"
          );
        }
        throw err;
      }
    },

    async getLeaderboard(matchId: string): Promise<LeaderboardEntry[]> {
      const match = await repo.getMatchInfo(matchId);
      if (!match) {
        throw new HttpError(404, "match_not_found", `Match '${matchId}' not found`);
      }
      return repo.getLeaderboard(matchId);
    },

    /**
     * Called after each committed ball.
     * Settles predictions if:
     *  - The over reached 6 legal deliveries, OR
     *  - The innings terminated early at 10 wickets.
     * Broadcasts updated leaderboard whenever rows were newly settled.
     */
    async settleAfterBall(ball: BallRecord): Promise<{ settled: number }> {
      const stats = await repo.getOverStats(
        ball.matchId,
        ball.cycle,
        ball.innings,
        ball.over
      );

      const overComplete = stats.legalBalls >= 6;
      const inningsAllOut = stats.inningsWickets >= 10;

      if (!overComplete && !inningsAllOut) {
        return { settled: 0 };
      }

      const settled = await repo.settleUnscoredForOver(
        ball.matchId,
        ball.cycle,
        ball.innings,
        ball.over,
        stats.totalRuns
      );

      if (settled > 0 && broadcaster) {
        const entries = await repo.getLeaderboard(ball.matchId);
        await broadcaster.publish(ball.matchId, {
          type: "leaderboard",
          matchId: ball.matchId,
          entries,
          emittedAt: new Date().toISOString(),
        });
      }

      return { settled };
    },
  };
}
