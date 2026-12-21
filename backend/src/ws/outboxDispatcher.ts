import { getPool } from "../db/pool.js";
import type { Broadcaster, MatchEvent } from "./broadcaster.js";

export interface OutboxRecord {
  id: string;
  matchId: string;
  seq: number;
  eventType: string;
  payload: MatchEvent;
  attempts: number;
}

export interface OutboxRepository {
  fetchUnpublished(limit: number): Promise<OutboxRecord[]>;
  markPublished(id: string): Promise<void>;
  incrementAttempts(id: string): Promise<void>;
}

interface OutboxRow {
  id: string;
  match_id: string;
  seq: string | number;
  event_type: string;
  payload: MatchEvent;
  attempts: number;
}

export const pgOutboxRepository: OutboxRepository = {
  async fetchUnpublished(limit: number): Promise<OutboxRecord[]> {
    const res = await getPool().query<OutboxRow>(
      `SELECT id, match_id, seq, event_type, payload, attempts
       FROM event_outbox
       WHERE published_at IS NULL
       ORDER BY match_id ASC, seq ASC
       LIMIT $1`,
      [limit]
    );
    return res.rows.map((row) => ({
      id: row.id,
      matchId: row.match_id,
      seq: Number(row.seq),
      eventType: row.event_type,
      payload: row.payload,
      attempts: row.attempts,
    }));
  },

  async markPublished(id: string): Promise<void> {
    await getPool().query(
      "UPDATE event_outbox SET published_at = NOW(), attempts = attempts + 1 WHERE id = $1",
      [id]
    );
  },

  async incrementAttempts(id: string): Promise<void> {
    await getPool().query(
      "UPDATE event_outbox SET attempts = attempts + 1 WHERE id = $1",
      [id]
    );
  },
};

export interface OutboxDispatcherOptions {
  broadcaster: Broadcaster;
  repo?: OutboxRepository;
  pollIntervalMs?: number;
  batchSize?: number;
}

/**
 * Reads committed unpublished events from `event_outbox`, publishes them to
 * the match room broadcaster in strict sequence order, and marks them published.
 * Transient publish failures increment `attempts` and are retried on the next tick.
 */
export class OutboxDispatcher {
  private readonly broadcaster: Broadcaster;
  private readonly repo: OutboxRepository;
  private readonly pollIntervalMs: number;
  private readonly batchSize: number;
  private timer: NodeJS.Timeout | null = null;
  private draining = false;

  constructor(options: OutboxDispatcherOptions) {
    this.broadcaster = options.broadcaster;
    this.repo = options.repo ?? pgOutboxRepository;
    this.pollIntervalMs = options.pollIntervalMs ?? 250;
    this.batchSize = options.batchSize ?? 100;
  }

  public start(): void {
    if (this.timer) return;
    this.timer = setInterval(() => {
      void this.drainOnce();
    }, this.pollIntervalMs);
    this.timer.unref();
  }

  public stop(): void {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }

  public async drainOnce(): Promise<{ published: number; failed: number }> {
    if (this.draining) {
      return { published: 0, failed: 0 };
    }
    this.draining = true;

    let published = 0;
    let failed = 0;

    try {
      const events = await this.repo.fetchUnpublished(this.batchSize);
      // Track matches that failed a publish in this batch to preserve per-match ordering.
      const blockedMatches = new Set<string>();

      for (const evt of events) {
        if (blockedMatches.has(evt.matchId)) {
          continue;
        }
        try {
          await this.broadcaster.publish(evt.matchId, evt.payload);
          await this.repo.markPublished(evt.id);
          published += 1;
        } catch (err) {
          failed += 1;
          blockedMatches.add(evt.matchId);
          console.error(
            `Outbox publish failed for match=${evt.matchId} seq=${evt.seq}:`,
            err
          );
          await this.repo.incrementAttempts(evt.id).catch(() => {});
        }
      }
    } finally {
      this.draining = false;
    }

    return { published, failed };
  }
}
