import { describe, it, expect, vi } from "vitest";
import { EventEmitter } from "node:events";
import type pg from "pg";
import {
  createSeededRng,
  generateDelivery,
} from "../src/modules/simulator/deliveryGenerator.js";
import { BallSimulator, deriveNextState } from "../src/modules/simulator/ballSimulator.js";
import type { BallRecord } from "../src/modules/cricket/types.js";

function makeBall(seq: number, overrides: Partial<BallRecord> = {}): BallRecord {
  return {
    matchId: "demo",
    seq,
    cycle: 1,
    innings: 1,
    over: 1,
    ballInOver: seq,
    isLegal: true,
    batter: "R. Sharma",
    bowler: "M. Starc",
    runsBat: 0,
    extras: 0,
    extraType: null,
    wicket: false,
    wicketType: null,
    dismissed: null,
    createdAt: "2026-12-21T00:00:00.000Z",
    ...overrides,
  };
}

describe("deliveryGenerator", () => {
  it("produces roughly the target distribution with a seeded RNG", () => {
    const rng = createSeededRng(42);
    const total = 5000;
    let dots = 0;
    let singles = 0;
    let fours = 0;
    let sixes = 0;
    let extras = 0;
    let wickets = 0;

    for (let i = 0; i < total; i++) {
      const d = generateDelivery(rng);
      if (d.wicket) wickets++;
      else if (d.extraType) extras++;
      else if (d.runsBat === 0) dots++;
      else if (d.runsBat === 1) singles++;
      else if (d.runsBat === 4) fours++;
      else if (d.runsBat === 6) sixes++;
    }

    expect(dots / total).toBeGreaterThan(0.30);
    expect(dots / total).toBeLessThan(0.40);
    expect(singles / total).toBeGreaterThan(0.25);
    expect(singles / total).toBeLessThan(0.35);
    expect(fours / total).toBeGreaterThan(0.07);
    expect(fours / total).toBeLessThan(0.13);
    expect(sixes / total).toBeGreaterThan(0.02);
    expect(sixes / total).toBeLessThan(0.07);
    expect(extras / total).toBeGreaterThan(0.03);
    expect(extras / total).toBeLessThan(0.08);
    expect(wickets / total).toBeGreaterThan(0.02);
    expect(wickets / total).toBeLessThan(0.07);
  });
});

describe("deriveNextState", () => {
  it("starts at cycle 1, innings 1, over 1, ball 1 with empty history", () => {
    const res = deriveNextState(1, 10, []);
    expect(res.shouldPauseBeforeNewCycle).toBe(false);
    expect(res.state.innings).toBe(1);
    expect(res.state.over).toBe(1);
    expect(res.state.ballInOver).toBe(1);
  });

  it("moves to innings 2 after 10 wickets fall in innings 1", () => {
    const balls = Array.from({ length: 10 }, (_, idx) =>
      makeBall(idx + 1, { wicket: true, wicketType: "bowled" })
    );
    const res = deriveNextState(1, 10, balls);
    expect(res.shouldPauseBeforeNewCycle).toBe(false);
    expect(res.state.innings).toBe(2);
    expect(res.state.over).toBe(1);
    expect(res.state.ballInOver).toBe(1);
  });

  it("requests cycle pause after both innings complete", () => {
    const inn1 = Array.from({ length: 6 }, (_, i) =>
      makeBall(i + 1, { innings: 1, over: 1, ballInOver: i + 1 })
    );
    const inn2 = Array.from({ length: 6 }, (_, i) =>
      makeBall(i + 7, { innings: 2, over: 1, ballInOver: i + 1 })
    );
    const res = deriveNextState(1, 1, [...inn1, ...inn2]);
    expect(res.shouldPauseBeforeNewCycle).toBe(true);
    expect(res.state.cycle).toBe(2);
    expect(res.state.innings).toBe(1);
  });
});

function createFakeLockClient(options: { locked?: boolean; unlockThrows?: boolean } = {}) {
  const emitter = new EventEmitter();
  const release = vi.fn();
  const query = vi.fn(async (sql: string) => {
    if (sql.includes("pg_try_advisory_lock")) {
      return { rows: [{ locked: options.locked ?? true }], rowCount: 1 };
    }
    if (sql.includes("pg_advisory_unlock")) {
      if (options.unlockThrows) {
        throw new Error("connection terminated");
      }
      return { rows: [{ pg_advisory_unlock: true }], rowCount: 1 };
    }
    return { rows: [], rowCount: 0 };
  });

  const client = Object.assign(emitter, {
    query,
    release,
  }) as unknown as pg.PoolClient;

  return { client, emitter, query, release };
}

describe("BallSimulator advisory-lock client error handling & cleanup", () => {
  it("handles ECONNRESET on active lockClient without crashing, stops simulator, discards client, and prevents double release", async () => {
    const fake = createFakeLockClient({ locked: true });
    const fakePool = {
      connect: vi.fn(async () => fake.client),
      query: vi.fn(async () => ({
        rows: [{ id: "demo", team_a: "India", team_b: "Australia", overs_per_innings: 10, status: "live", last_seq: 5, cycle: 1 }],
        rowCount: 1,
      })),
    } as unknown as Pick<pg.Pool, "connect" | "query">;

    const sim = new BallSimulator({
      matchId: "demo",
      intervalMs: 60_000,
      pool: fakePool,
    });

    const started = await sim.start();
    expect(started.running).toBe(true);
    expect(started.hasLock).toBe(true);
    expect(fake.emitter.listenerCount("error")).toBe(1);

    // Emit ECONNRESET like a dropped PostgreSQL TCP socket / SSH tunnel.
    const err = new Error("read ECONNRESET") as Error & { code: string };
    err.code = "ECONNRESET";
    expect(() => fake.emitter.emit("error", err)).not.toThrow();

    // Simulator stops immediately, drops lockClient reference, and destroys client (release(true)).
    const afterErr = sim.getStatus();
    expect(afterErr.running).toBe(false);
    expect(afterErr.hasLock).toBe(false);
    expect(fake.release).toHaveBeenCalledTimes(1);
    expect(fake.release).toHaveBeenCalledWith(true);
    expect(fake.emitter.listenerCount("error")).toBe(0);

    // Subsequent stop() must NOT double-release the client.
    await sim.stop();
    expect(fake.release).toHaveBeenCalledTimes(1);
  });

  it("releases client cleanly (destroy=false) when lock is already held by another instance", async () => {
    const fake = createFakeLockClient({ locked: false });
    const fakePool = {
      connect: vi.fn(async () => fake.client),
      query: vi.fn(),
    } as unknown as Pick<pg.Pool, "connect" | "query">;

    const sim = new BallSimulator({
      matchId: "demo",
      intervalMs: 60_000,
      pool: fakePool,
    });

    const status = await sim.start();
    expect(status.running).toBe(false);
    expect(status.hasLock).toBe(false);
    expect(fake.release).toHaveBeenCalledTimes(1);
    expect(fake.release).toHaveBeenCalledWith(false);
    expect(fake.emitter.listenerCount("error")).toBe(0);
  });

  it("destroys lockClient when pg_advisory_unlock fails during stop() and prevents double release", async () => {
    const fake = createFakeLockClient({ locked: true, unlockThrows: true });
    const fakePool = {
      connect: vi.fn(async () => fake.client),
      query: vi.fn(async () => ({
        rows: [{ id: "demo", team_a: "India", team_b: "Australia", overs_per_innings: 10, status: "live", last_seq: 1, cycle: 1 }],
        rowCount: 1,
      })),
    } as unknown as Pick<pg.Pool, "connect" | "query">;

    const sim = new BallSimulator({
      matchId: "demo",
      intervalMs: 60_000,
      pool: fakePool,
    });

    await sim.start();
    await sim.stop();
    await sim.stop(); // Second stop must be a no-op.

    expect(fake.release).toHaveBeenCalledTimes(1);
    expect(fake.release).toHaveBeenCalledWith(true);
    expect(sim.getStatus().hasLock).toBe(false);
    expect(fake.emitter.listenerCount("error")).toBe(0);
  });
});
