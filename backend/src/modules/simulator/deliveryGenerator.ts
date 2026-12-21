import type { ExtraType, WicketType } from "../cricket/types.js";

export type RandomFn = () => number;

export const TEAM_A_BATTERS = [
  "R. Sharma",
  "S. Gill",
  "V. Kohli",
  "S. Yadav",
  "R. Pant",
  "H. Pandya",
  "R. Jadeja",
  "A. Patel",
  "K. Yadav",
  "J. Bumrah",
  "M. Siraj",
];

export const TEAM_B_BATTERS = [
  "T. Head",
  "D. Warner",
  "M. Marsh",
  "S. Smith",
  "G. Maxwell",
  "M. Stoinis",
  "J. Inglis",
  "P. Cummins",
  "M. Starc",
  "A. Zampa",
  "J. Hazlewood",
];

export const TEAM_A_BOWLERS = [
  "J. Bumrah",
  "M. Siraj",
  "H. Pandya",
  "R. Jadeja",
  "K. Yadav",
];

export const TEAM_B_BOWLERS = [
  "M. Starc",
  "J. Hazlewood",
  "P. Cummins",
  "A. Zampa",
  "G. Maxwell",
];

export interface GeneratedDelivery {
  isLegal: boolean;
  runsBat: number;
  extras: number;
  extraType: ExtraType | null;
  wicket: boolean;
  wicketType: WicketType | null;
}

const BOWLER_WICKET_TYPES: WicketType[] = [
  "bowled",
  "caught",
  "lbw",
  "stumped",
  "hit_wicket",
];

/**
 * Generates a cricket delivery matching the specification distribution:
 * - 35% dot ball
 * - 30% single
 * - 10% two
 * -  2% three
 * - 10% four
 * -  4% six
 * -  5% extras (wide / no-ball / bye / leg-bye)
 * -  4% wicket (including run-out)
 */
export function generateDelivery(rng: RandomFn = Math.random): GeneratedDelivery {
  const r = rng();

  if (r < 0.35) {
    return { isLegal: true, runsBat: 0, extras: 0, extraType: null, wicket: false, wicketType: null };
  }
  if (r < 0.65) {
    return { isLegal: true, runsBat: 1, extras: 0, extraType: null, wicket: false, wicketType: null };
  }
  if (r < 0.75) {
    return { isLegal: true, runsBat: 2, extras: 0, extraType: null, wicket: false, wicketType: null };
  }
  if (r < 0.77) {
    return { isLegal: true, runsBat: 3, extras: 0, extraType: null, wicket: false, wicketType: null };
  }
  if (r < 0.87) {
    return { isLegal: true, runsBat: 4, extras: 0, extraType: null, wicket: false, wicketType: null };
  }
  if (r < 0.91) {
    return { isLegal: true, runsBat: 6, extras: 0, extraType: null, wicket: false, wicketType: null };
  }
  if (r < 0.96) {
    const extraRoll = rng();
    if (extraRoll < 0.4) {
      return { isLegal: false, runsBat: 0, extras: 1, extraType: "wide", wicket: false, wicketType: null };
    }
    if (extraRoll < 0.7) {
      // No-ball: illegal delivery + 1 penalty extra, occasionally with bat runs.
      const batOnNoBall = rng() < 0.35 ? (rng() < 0.3 ? 4 : 1) : 0;
      return { isLegal: false, runsBat: batOnNoBall, extras: 1, extraType: "noball", wicket: false, wicketType: null };
    }
    if (extraRoll < 0.85) {
      return { isLegal: true, runsBat: 0, extras: 1, extraType: "bye", wicket: false, wicketType: null };
    }
    return { isLegal: true, runsBat: 0, extras: 1, extraType: "legbye", wicket: false, wicketType: null };
  }

  // Wicket (4%): 20% chance of run-out, 80% bowler dismissal.
  if (rng() < 0.2) {
    return { isLegal: true, runsBat: 0, extras: 0, extraType: null, wicket: true, wicketType: "run_out" };
  }
  const idx = Math.floor(rng() * BOWLER_WICKET_TYPES.length);
  const wicketType = BOWLER_WICKET_TYPES[Math.min(idx, BOWLER_WICKET_TYPES.length - 1)];
  return { isLegal: true, runsBat: 0, extras: 0, extraType: null, wicket: true, wicketType };
}

/**
 * Simple deterministic PRNG (Mulberry32) for repeatable unit tests.
 */
export function createSeededRng(seed: number): RandomFn {
  let state = seed >>> 0;
  return () => {
    state += 0x6d2b79f5;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
