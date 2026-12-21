export interface AuthUser {
  id: string;
  email: string;
  name: string;
  role: "fan" | "admin";
}

export interface BallRecordUI {
  matchId: string;
  seq: number;
  cycle: number;
  innings: 1 | 2;
  over: number;
  ballInOver: number;
  isLegal: boolean;
  batter: string;
  bowler: string;
  runsBat: number;
  extras: number;
  extraType: "wide" | "noball" | "bye" | "legbye" | null;
  wicket: boolean;
  wicketType: string | null;
  dismissed: string | null;
  createdAt: string;
  commentary?: {
    text: string;
    source: "ai" | "template";
  } | null;
}

export interface BatterStatsUI {
  name: string;
  runs: number;
  balls: number;
  fours: number;
  sixes: number;
  out: boolean;
  dismissal: string | null;
}

export interface BowlerStatsUI {
  name: string;
  legalBalls: number;
  overs: string;
  runsConceded: number;
  wickets: number;
  wides: number;
  noBalls: number;
}

export interface ScoreboardUI {
  cycle: number | null;
  innings: 1 | 2 | null;
  runs: number;
  wickets: number;
  legalBalls: number;
  overs: string;
  runRate: number;
  extras: {
    total: number;
    wides: number;
    noBalls: number;
    byes: number;
    legByes: number;
  };
  batters: BatterStatsUI[];
  bowlers: BowlerStatsUI[];
  lastBall: BallRecordUI | null;
  recentBalls: string[];
}

export interface MatchSummaryUI {
  id: string;
  teamA: string;
  teamB: string;
  oversPerInnings: number;
  status: string;
  lastSeq: number;
  cycle: number;
  scoreboard: ScoreboardUI;
}
