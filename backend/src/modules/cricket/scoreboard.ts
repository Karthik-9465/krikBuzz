import type {
  BallRecord,
  BatterStats,
  BowlerStats,
  ExtrasBreakdown,
  Scoreboard,
  ScoreboardScope,
} from "./types.js";

/**
 * Formats integer legal ball count as cricket overs notation "O.B".
 * Never use the formatted string for arithmetic.
 */
export function formatOvers(legalBalls: number): string {
  const safeBalls = Math.max(0, Math.floor(legalBalls));
  const completedOvers = Math.floor(safeBalls / 6);
  const ballsInCurrentOver = safeBalls % 6;
  return `${completedOvers}.${ballsInCurrentOver}`;
}

/**
 * Calculates run rate = totalRuns / (legalBalls / 6), rounded to 2 decimals.
 * Returns 0 when there are no legal deliveries to avoid division by zero.
 */
export function calculateRunRate(runs: number, legalBalls: number): number {
  if (legalBalls <= 0) return 0;
  const oversFloat = legalBalls / 6;
  return Number((runs / oversFloat).toFixed(2));
}

/**
 * Short display token for a single ball (e.g., "0", "4", "6", "W", "1wd", "2nb", "1b").
 */
export function formatBallBadge(ball: BallRecord): string {
  if (ball.wicket) {
    if (ball.extraType === "wide") return "W+wd";
    if (ball.extraType === "noball") return "W+nb";
    return "W";
  }
  if (ball.extraType === "wide") {
    return ball.extras > 1 ? `${ball.extras}wd` : "wd";
  }
  if (ball.extraType === "noball") {
    const total = ball.runsBat + ball.extras;
    return `${total}nb`;
  }
  if (ball.extraType === "bye") {
    return `${ball.extras}b`;
  }
  if (ball.extraType === "legbye") {
    return `${ball.extras}lb`;
  }
  return String(ball.runsBat);
}

/**
 * Pure cricket scoring engine.
 * Independent of Express, PostgreSQL, and AI services.
 *
 * Scope rules:
 * - If `scope.cycle` / `scope.innings` are supplied, only matching balls are aggregated.
 * - If omitted, defaults to the latest ball's (cycle, innings) when balls exist,
 *   so callers never accidentally sum two innings or two simulator cycles together.
 */
export function computeScoreboard(
  balls: readonly BallRecord[],
  scope: ScoreboardScope = {}
): Scoreboard {
  if (balls.length === 0) {
    return {
      cycle: scope.cycle ?? null,
      innings: scope.innings ?? null,
      runs: 0,
      wickets: 0,
      legalBalls: 0,
      overs: "0.0",
      runRate: 0,
      extras: { total: 0, wides: 0, noBalls: 0, byes: 0, legByes: 0 },
      batters: [],
      bowlers: [],
      lastBall: null,
      recentBalls: [],
    };
  }

  // Sort ascending by seq without mutating caller array.
  const sorted = [...balls].sort((a, b) => a.seq - b.seq);
  const latest = sorted[sorted.length - 1];
  const targetCycle = scope.cycle ?? latest.cycle;
  const targetInnings = scope.innings ?? latest.innings;

  const scoped = sorted.filter(
    (b) => b.cycle === targetCycle && b.innings === targetInnings
  );

  let runs = 0;
  let wickets = 0;
  let legalBalls = 0;
  const extras: ExtrasBreakdown = {
    total: 0,
    wides: 0,
    noBalls: 0,
    byes: 0,
    legByes: 0,
  };

  const batterMap = new Map<string, BatterStats>();
  const bowlerMap = new Map<string, BowlerStats>();

  for (const ball of scoped) {
    const ballRuns = ball.runsBat + ball.extras;
    runs += ballRuns;
    extras.total += ball.extras;

    if (ball.extraType === "wide") extras.wides += ball.extras;
    else if (ball.extraType === "noball") extras.noBalls += ball.extras;
    else if (ball.extraType === "bye") extras.byes += ball.extras;
    else if (ball.extraType === "legbye") extras.legByes += ball.extras;

    if (ball.isLegal) {
      legalBalls += 1;
    }

    if (ball.wicket) {
      wickets += 1;
    }

    // Batter accounting:
    // - Wides do NOT count as a ball faced by the batter.
    // - No-balls, byes, leg-byes, and legal deliveries DO count as a ball faced.
    let batter = batterMap.get(ball.batter);
    if (!batter) {
      batter = {
        name: ball.batter,
        runs: 0,
        balls: 0,
        fours: 0,
        sixes: 0,
        out: false,
        dismissal: null,
      };
      batterMap.set(ball.batter, batter);
    }
    batter.runs += ball.runsBat;
    if (ball.extraType !== "wide") {
      batter.balls += 1;
    }
    if (ball.runsBat === 4) batter.fours += 1;
    if (ball.runsBat === 6) batter.sixes += 1;

    if (ball.wicket) {
      const dismissedName = ball.dismissed ?? ball.batter;
      let dismissedBatter = batterMap.get(dismissedName);
      if (!dismissedBatter) {
        dismissedBatter = {
          name: dismissedName,
          runs: 0,
          balls: 0,
          fours: 0,
          sixes: 0,
          out: false,
          dismissal: null,
        };
        batterMap.set(dismissedName, dismissedBatter);
      }
      dismissedBatter.out = true;
      dismissedBatter.dismissal = ball.wicketType ?? "out";
    }

    // Bowler accounting:
    // - Bowler concedes bat runs + wides + no-balls (NOT byes or leg-byes).
    // - Run-outs are team wickets, NOT credited to the bowler.
    let bowler = bowlerMap.get(ball.bowler);
    if (!bowler) {
      bowler = {
        name: ball.bowler,
        legalBalls: 0,
        overs: "0.0",
        runsConceded: 0,
        wickets: 0,
        wides: 0,
        noBalls: 0,
      };
      bowlerMap.set(ball.bowler, bowler);
    }
    if (ball.isLegal) {
      bowler.legalBalls += 1;
    }
    const bowlerPenaltyExtras =
      ball.extraType === "wide" || ball.extraType === "noball" ? ball.extras : 0;
    bowler.runsConceded += ball.runsBat + bowlerPenaltyExtras;
    if (ball.extraType === "wide") bowler.wides += ball.extras;
    if (ball.extraType === "noball") bowler.noBalls += 1;
    if (ball.wicket && ball.wicketType !== "run_out") {
      bowler.wickets += 1;
    }
  }

  for (const bowler of bowlerMap.values()) {
    bowler.overs = formatOvers(bowler.legalBalls);
  }

  const lastBall = scoped.length > 0 ? scoped[scoped.length - 1] : null;
  const recentBalls = scoped.slice(-6).map(formatBallBadge);

  return {
    cycle: targetCycle,
    innings: targetInnings,
    runs,
    wickets,
    legalBalls,
    overs: formatOvers(legalBalls),
    runRate: calculateRunRate(runs, legalBalls),
    extras,
    batters: Array.from(batterMap.values()),
    bowlers: Array.from(bowlerMap.values()),
    lastBall,
    recentBalls,
  };
}
