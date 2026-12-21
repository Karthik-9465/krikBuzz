-- Phase 8 schema: innings summaries with exactly 3 grounded highlights

CREATE TABLE IF NOT EXISTS innings_summaries (
  match_id TEXT NOT NULL REFERENCES matches(id) ON DELETE CASCADE,
  cycle INTEGER NOT NULL CHECK (cycle >= 1),
  innings INTEGER NOT NULL CHECK (innings IN (1, 2)),
  highlights JSONB NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (match_id, cycle, innings)
);
