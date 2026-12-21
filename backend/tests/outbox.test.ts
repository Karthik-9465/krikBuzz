import { describe, it, expect } from "vitest";
import {
  OutboxDispatcher,
  type OutboxRecord,
  type OutboxRepository,
} from "../src/ws/outboxDispatcher.js";
import type { MatchEvent } from "../src/ws/broadcaster.js";

describe("OutboxDispatcher", () => {
  it("publishes events in ascending sequence order and marks them published", async () => {
    const store: Array<OutboxRecord & { published: boolean }> = [
      {
        id: "evt-1",
        matchId: "demo",
        seq: 1,
        eventType: "ball",
        payload: { type: "ball", seq: 1 },
        attempts: 0,
        published: false,
      },
      {
        id: "evt-2",
        matchId: "demo",
        seq: 2,
        eventType: "ball",
        payload: { type: "ball", seq: 2 },
        attempts: 0,
        published: false,
      },
    ];

    const emitted: MatchEvent[] = [];
    const repo: OutboxRepository = {
      async fetchUnpublished(limit) {
        return store.filter((e) => !e.published).slice(0, limit);
      },
      async markPublished(id) {
        const item = store.find((e) => e.id === id);
        if (item) {
          item.published = true;
          item.attempts += 1;
        }
      },
      async incrementAttempts(id) {
        const item = store.find((e) => e.id === id);
        if (item) item.attempts += 1;
      },
    };

    const dispatcher = new OutboxDispatcher({
      broadcaster: {
        publish(_matchId, event) {
          emitted.push(event);
        },
      },
      repo,
    });

    const result = await dispatcher.drainOnce();
    expect(result).toEqual({ published: 2, failed: 0 });
    expect(emitted.map((e) => e.seq)).toEqual([1, 2]);
    expect(store.every((e) => e.published)).toBe(true);
  });

  it("preserves per-match ordering and retries after transient publish failures", async () => {
    const store: Array<OutboxRecord & { published: boolean }> = [
      {
        id: "evt-1",
        matchId: "demo",
        seq: 1,
        eventType: "ball",
        payload: { type: "ball", seq: 1 },
        attempts: 0,
        published: false,
      },
      {
        id: "evt-2",
        matchId: "demo",
        seq: 2,
        eventType: "ball",
        payload: { type: "ball", seq: 2 },
        attempts: 0,
        published: false,
      },
    ];

    let failFirst = true;
    const emitted: number[] = [];

    const repo: OutboxRepository = {
      async fetchUnpublished(limit) {
        return store.filter((e) => !e.published).slice(0, limit);
      },
      async markPublished(id) {
        const item = store.find((e) => e.id === id);
        if (item) {
          item.published = true;
          item.attempts += 1;
        }
      },
      async incrementAttempts(id) {
        const item = store.find((e) => e.id === id);
        if (item) item.attempts += 1;
      },
    };

    const dispatcher = new OutboxDispatcher({
      broadcaster: {
        publish(_matchId, event) {
          if (failFirst && event.seq === 1) {
            failFirst = false;
            throw new Error("transient network glitch");
          }
          emitted.push(event.seq ?? -1);
        },
      },
      repo,
    });

    // First drain fails on seq=1 and blocks seq=2 so ordering is never violated.
    const first = await dispatcher.drainOnce();
    expect(first).toEqual({ published: 0, failed: 1 });
    expect(store[0].published).toBe(false);
    expect(store[0].attempts).toBe(1);
    expect(store[1].published).toBe(false);

    // Retry drain delivers both in strict order [1, 2].
    const second = await dispatcher.drainOnce();
    expect(second).toEqual({ published: 2, failed: 0 });
    expect(emitted).toEqual([1, 2]);
  });
});
