import { describe, it, expect } from "vitest";
import {
  calculateRunRate,
  computeScoreboard,
  formatOvers,
} from "../src/modules/cricket/scoreboard.js";
import type { BallRecord } from "../src/modules/cricket/types.js";

function makeBall(overrides: Partial<BallRecord> & { seq: number }): BallRecord {
  return {
    matchId: "demo",
    cycle: 1,
    innings: 1,
    over: 1,
    ballInOver: 1,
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

describe("computeScoreboard — all 12 required cricket scenarios", () => {
  it("1. handles wide delivery (extra run, NOT legal, not ball faced)", () => {
    const sb = computeScoreboard([
      makeBall({ seq: 1, isLegal: false, extras: 1, extraType: "wide" }),
    ]);
    expect(sb.runs).toBe(1);
    expect(sb.legalBalls).toBe(0);
    expect(sb.overs).toBe("0.0");
    expect(sb.runRate).toBe(0);
    expect(sb.extras.wides).toBe(1);
    expect(sb.batters[0].balls).toBe(0);
    expect(sb.bowlers[0].runsConceded).toBe(1);
    expect(sb.bowlers[0].wides).toBe(1);
  });

  it("2. handles no-ball with bat runs (illegal, both bat + extra counted)", () => {
    const sb = computeScoreboard([
      makeBall({
        seq: 1,
        isLegal: false,
        runsBat: 4,
        extras: 1,
        extraType: "noball",
      }),
    ]);
    expect(sb.runs).toBe(5);
    expect(sb.legalBalls).toBe(0);
    expect(sb.overs).toBe("0.0");
    expect(sb.extras.noBalls).toBe(1);
    expect(sb.batters[0].runs).toBe(4);
    expect(sb.batters[0].fours).toBe(1);
    expect(sb.batters[0].balls).toBe(1);
    expect(sb.bowlers[0].runsConceded).toBe(5);
    expect(sb.bowlers[0].noBalls).toBe(1);
  });

  it("3. handles bye (legal, adds team extra, NOT bowler conceded)", () => {
    const sb = computeScoreboard([
      makeBall({ seq: 1, isLegal: true, runsBat: 0, extras: 2, extraType: "bye" }),
    ]);
    expect(sb.runs).toBe(2);
    expect(sb.legalBalls).toBe(1);
    expect(sb.overs).toBe("0.1");
    expect(sb.extras.byes).toBe(2);
    expect(sb.batters[0].runs).toBe(0);
    expect(sb.bowlers[0].runsConceded).toBe(0);
  });

  it("4. handles leg-bye (legal, adds team extra, NOT bowler conceded)", () => {
    const sb = computeScoreboard([
      makeBall({ seq: 1, isLegal: true, runsBat: 0, extras: 1, extraType: "legbye" }),
    ]);
    expect(sb.runs).toBe(1);
    expect(sb.legalBalls).toBe(1);
    expect(sb.overs).toBe("0.1");
    expect(sb.extras.legByes).toBe(1);
    expect(sb.bowlers[0].runsConceded).toBe(0);
  });

  it("5. handles bowled/caught wicket (credits bowler and marks batter out)", () => {
    const sb = computeScoreboard([
      makeBall({
        seq: 1,
        wicket: true,
        wicketType: "caught",
        dismissed: "R. Sharma",
      }),
    ]);
    expect(sb.wickets).toBe(1);
    expect(sb.legalBalls).toBe(1);
    expect(sb.batters[0].out).toBe(true);
    expect(sb.batters[0].dismissal).toBe("caught");
    expect(sb.bowlers[0].wickets).toBe(1);
  });

  it("6. handles run-out (counts team wicket, NOT bowler wicket)", () => {
    const sb = computeScoreboard([
      makeBall({
        seq: 1,
        runsBat: 1,
        wicket: true,
        wicketType: "run_out",
        dismissed: "S. Gill",
      }),
    ]);
    expect(sb.runs).toBe(1);
    expect(sb.wickets).toBe(1);
    expect(sb.bowlers[0].wickets).toBe(0);
    const gill = sb.batters.find((b) => b.name === "S. Gill");
    expect(gill?.out).toBe(true);
    expect(gill?.dismissal).toBe("run_out");
  });

  it("7. handles an over containing seven deliveries (1 wide + 6 legal)", () => {
    const balls: BallRecord[] = [
      makeBall({ seq: 1, ballInOver: 1, runsBat: 1 }),
      makeBall({ seq: 2, ballInOver: 2, isLegal: false, extras: 1, extraType: "wide" }),
      makeBall({ seq: 3, ballInOver: 3, runsBat: 0 }),
      makeBall({ seq: 4, ballInOver: 4, runsBat: 2 }),
      makeBall({ seq: 5, ballInOver: 5, runsBat: 4 }),
      makeBall({ seq: 6, ballInOver: 6, runsBat: 0 }),
      makeBall({ seq: 7, ballInOver: 7, runsBat: 1 }),
    ];
    const sb = computeScoreboard(balls);
    expect(sb.legalBalls).toBe(6);
    expect(sb.overs).toBe("1.0");
    expect(sb.runs).toBe(9);
    expect(sb.runRate).toBe(9);
  });

  it("8. formats the last legal ball of an over correctly (6th ball = 1.0, 19th = 3.1)", () => {
    expect(formatOvers(5)).toBe("0.5");
    expect(formatOvers(6)).toBe("1.0");
    expect(formatOvers(19)).toBe("3.1");
    expect(calculateRunRate(24, 12)).toBe(12);
    expect(calculateRunRate(10, 0)).toBe(0);
  });

  it("9. handles zero-ball innings safely", () => {
    const sb = computeScoreboard([]);
    expect(sb.runs).toBe(0);
    expect(sb.wickets).toBe(0);
    expect(sb.legalBalls).toBe(0);
    expect(sb.overs).toBe("0.0");
    expect(sb.runRate).toBe(0);
    expect(sb.lastBall).toBeNull();
  });

  it("10. handles multiple extras in the same innings", () => {
    const sb = computeScoreboard([
      makeBall({ seq: 1, isLegal: false, extras: 1, extraType: "wide" }),
      makeBall({ seq: 2, isLegal: false, extras: 1, extraType: "noball", runsBat: 2 }),
      makeBall({ seq: 3, isLegal: true, extras: 1, extraType: "bye" }),
      makeBall({ seq: 4, isLegal: true, extras: 2, extraType: "legbye" }),
    ]);
    expect(sb.extras).toEqual({
      total: 5,
      wides: 1,
      noBalls: 1,
      byes: 1,
      legByes: 2,
    });
    expect(sb.runs).toBe(7);
    expect(sb.legalBalls).toBe(2);
    expect(sb.overs).toBe("0.2");
  });

  it("11. separates multiple innings cleanly", () => {
    const balls = [
      makeBall({ seq: 1, cycle: 1, innings: 1, runsBat: 4 }),
      makeBall({ seq: 2, cycle: 1, innings: 1, runsBat: 6 }),
      makeBall({ seq: 3, cycle: 1, innings: 2, runsBat: 1, batter: "T. Head", bowler: "J. Bumrah" }),
    ];
    const inn1 = computeScoreboard(balls, { cycle: 1, innings: 1 });
    const inn2 = computeScoreboard(balls, { cycle: 1, innings: 2 });
    expect(inn1.runs).toBe(10);
    expect(inn1.legalBalls).toBe(2);
    expect(inn2.runs).toBe(1);
    expect(inn2.legalBalls).toBe(1);
  });

  it("12. separates different simulator cycles cleanly", () => {
    const balls = [
      makeBall({ seq: 1, cycle: 1, innings: 1, runsBat: 6 }),
      makeBall({ seq: 2, cycle: 2, innings: 1, runsBat: 2 }),
    ];
    const c1 = computeScoreboard(balls, { cycle: 1, innings: 1 });
    const c2 = computeScoreboard(balls, { cycle: 2, innings: 1 });
    const defaultLatest = computeScoreboard(balls);
    expect(c1.runs).toBe(6);
    expect(c2.runs).toBe(2);
    expect(defaultLatest.cycle).toBe(2);
    expect(defaultLatest.runs).toBe(2);
  });
});
