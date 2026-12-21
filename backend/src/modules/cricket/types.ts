export type ExtraType = "wide" | "noball" | "bye" | "legbye";

export type WicketType =
  | "bowled"
  | "caught"
  | "lbw"
  | "stumped"
  | "run_out"
  | "hit_wicket";

export interface BallRecord {
  matchId: string;
  seq: number;
  cycle: number;
  innings: 1 | 2;
  over: number; // 1-indexed over number (e.g., 1..10)
  ballInOver: number; // 1-indexed delivery sequence within that over (includes illegal balls)
  isLegal: boolean;
  batter: string;
  bowler: string;
  runsBat: number;
  extras: number;
  extraType: ExtraType | null;
  wicket: boolean;
  wicketType: WicketType | null;
  dismissed: string | null;
  createdAt: string;
  commentary?: {
    text: string;
    source: "ai" | "template";
  } | null;
}

export interface ScoreboardScope {
  cycle?: number;
  innings?: 1 | 2;
}

export interface ExtrasBreakdown {
  total: number;
  wides: number;
  noBalls: number;
  byes: number;
  legByes: number;
}

export interface BatterStats {
  name: string;
  runs: number;
  balls: number;
  fours: number;
  sixes: number;
  out: boolean;
  dismissal: string | null;
}

export interface BowlerStats {
  name: string;
  legalBalls: number;
  overs: string;
  runsConceded: number;
  wickets: number;
  wides: number;
  noBalls: number;
}

export interface Scoreboard {
  cycle: number | null;
  innings: 1 | 2 | null;
  runs: number;
  wickets: number;
  legalBalls: number;
  overs: string;
  runRate: number;
  extras: ExtrasBreakdown;
  batters: BatterStats[];
  bowlers: BowlerStats[];
  lastBall: BallRecord | null;
  recentBalls: string[];
}
