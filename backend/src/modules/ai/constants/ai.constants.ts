export const MATCH_TOOL_NAMES = [
  "get_score",
  "top_scorer",
  "top_bowler",
  "wickets_by_bowler",
  "runs_by_batter",
  "over_runs",
  "boundary_count",
  "extras_summary",
  "last_n_balls",
  "fall_of_wickets",
] as const;

export type MatchToolName = (typeof MATCH_TOOL_NAMES)[number];

export const ASK_MATCH_REFUSAL =
  "I can only answer from this match's recorded data, and I don't have that.";

export const MAX_COMMENTARY_WORDS = 28;
export const MAX_QUESTION_LENGTH = 300;
