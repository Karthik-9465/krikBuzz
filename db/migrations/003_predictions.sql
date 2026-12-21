-- Phase 4 schema: cycle-aware predictions table & indexes

CREATE TABLE IF NOT EXISTS predictions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  match_id TEXT NOT NULL REFERENCES matches(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  cycle INTEGER NOT NULL CHECK (cycle >= 1),
  innings INTEGER NOT NULL CHECK (innings IN (1, 2)),
  over INTEGER NOT NULL CHECK (over >= 1),
  bucket TEXT NOT NULL CHECK (bucket IN ('0-5', '6-10', '11+')),
  points INTEGER NULL CHECK (points IS NULL OR points IN (0, 3, 10)),
  scored_at TIMESTAMPTZ NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (match_id, user_id, cycle, innings, over)
);

CREATE INDEX IF NOT EXISTS idx_predictions_match_cycle_innings_over
  ON predictions (match_id, cycle, innings, over);

CREATE INDEX IF NOT EXISTS idx_predictions_user_match
  ON predictions (user_id, match_id);
