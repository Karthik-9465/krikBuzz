-- Phase 2 schema: balls, commentary, and transactional event_outbox

CREATE TABLE IF NOT EXISTS balls (
  match_id TEXT NOT NULL REFERENCES matches(id) ON DELETE CASCADE,
  seq BIGINT NOT NULL,
  cycle INTEGER NOT NULL CHECK (cycle >= 1),
  innings INTEGER NOT NULL CHECK (innings IN (1, 2)),
  over INTEGER NOT NULL CHECK (over >= 1),
  ball_in_over INTEGER NOT NULL CHECK (ball_in_over >= 1),
  is_legal BOOLEAN NOT NULL,
  batter TEXT NOT NULL,
  bowler TEXT NOT NULL,
  runs_bat INTEGER NOT NULL DEFAULT 0 CHECK (runs_bat >= 0),
  extras INTEGER NOT NULL DEFAULT 0 CHECK (extras >= 0),
  extra_type TEXT NULL CHECK (extra_type IS NULL OR extra_type IN ('wide', 'noball', 'bye', 'legbye')),
  wicket BOOLEAN NOT NULL DEFAULT FALSE,
  wicket_type TEXT NULL CHECK (wicket_type IS NULL OR wicket_type IN ('bowled', 'caught', 'lbw', 'stumped', 'run_out', 'hit_wicket')),
  dismissed TEXT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (match_id, seq)
);

CREATE TABLE IF NOT EXISTS commentary (
  match_id TEXT NOT NULL REFERENCES matches(id) ON DELETE CASCADE,
  seq BIGINT NOT NULL,
  text TEXT NOT NULL,
  source TEXT NOT NULL CHECK (source IN ('ai', 'template')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (match_id, seq)
);

CREATE TABLE IF NOT EXISTS event_outbox (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  match_id TEXT NOT NULL REFERENCES matches(id) ON DELETE CASCADE,
  seq BIGINT NOT NULL,
  event_type TEXT NOT NULL,
  payload JSONB NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  published_at TIMESTAMPTZ NULL,
  attempts INTEGER NOT NULL DEFAULT 0 CHECK (attempts >= 0),
  UNIQUE (match_id, event_type, seq)
);

CREATE INDEX IF NOT EXISTS idx_balls_match_seq
  ON balls (match_id, seq);

CREATE INDEX IF NOT EXISTS idx_balls_match_cycle_innings_seq
  ON balls (match_id, cycle, innings, seq);

CREATE INDEX IF NOT EXISTS idx_outbox_unpublished
  ON event_outbox (published_at, created_at);
