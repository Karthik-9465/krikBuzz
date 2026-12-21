import { describe, it, expect } from "vitest";
import {
  createSeededRng,
  generateDelivery,
} from "../src/modules/simulator/deliveryGenerator.js";
import { deriveNextState } from "../src/modules/simulator/ballSimulator.js";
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
