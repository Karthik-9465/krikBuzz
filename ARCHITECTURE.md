# Krikbuzz Live — Architecture

## 1. Overview (Phase 1 Foundation)

Krikbuzz Live runs as **one always-on Node.js service** behind a single public URL:

- Express serves REST endpoints under `/api/*`.
- Native `ws` WebSocket server shares the same HTTP server at `/ws`.
- Production-built React static assets (`frontend/dist`) are served directly by Express with an SPA fallback for non-API routes.
- PostgreSQL is the source of truth for users, matches, balls, commentary, predictions, chat messages, and the transactional outbox.

```mermaid
flowchart LR
  Client["Browser / Mobile Client"] -->|HTTP /api/* & Static SPA| Express["Node.js + Express"]
  Client -->|WebSocket /ws| WS["ws WebSocket Server"]
  Express --> PG["PostgreSQL"]
  WS --> PG
```

## 2. Database Schema (Phase 1)

Plain SQL migrations live in `db/migrations/` and are tracked in `schema_migrations`.

- `001_initial_schema.sql`:
  - `users(id, email, name, password_hash, role, created_at)` — `role CHECK (role IN ('fan', 'admin'))`
  - `matches(id, team_a, team_b, overs_per_innings, status, last_seq, cycle, created_at)`

- `002_balls_and_outbox.sql`:
  - `balls(match_id, seq, cycle, innings, over, ball_in_over, is_legal, batter, bowler, runs_bat, extras, extra_type, wicket, wicket_type, dismissed, created_at)` — `PRIMARY KEY (match_id, seq)`
  - `commentary(match_id, seq, text, source, created_at)` — `PRIMARY KEY (match_id, seq)`, `source IN ('ai', 'template')`
  - `event_outbox(id, match_id, seq, event_type, payload, created_at, published_at, attempts)` — `UNIQUE (match_id, event_type, seq)`
  - Indexes on `balls(match_id, seq)`, `balls(match_id, cycle, innings, seq)`, and `event_outbox(published_at, created_at)`

## 2.1 Core Cricket Engine & Ball Simulator (Phase 2)

- **Pure scoring engine** (`backend/src/modules/cricket/scoreboard.ts`): `computeScoreboard(balls, scope?)` computes runs, wickets, legal balls, formatted overs (`O.B`), run rate, extras breakdown, batter stats, and bowler stats strictly scoped to `(cycle, innings)`.
- **Single-writer simulator** (`backend/src/modules/simulator/ballSimulator.ts`):
  - Acquires a PostgreSQL advisory lock (`pg_try_advisory_lock`) on a dedicated connection so multiple server instances never double-simulate the same match.
  - Inside a single `BEGIN ... COMMIT` transaction: locks the match row (`FOR UPDATE`), derives next delivery state, atomically allocates `seq` via `UPDATE matches SET last_seq = last_seq + 1 ... RETURNING last_seq`, inserts the `balls` row, and inserts the `event_outbox` row.
  - Non-destructive `reset` advances `cycle = cycle + 1` without deleting history or resetting `last_seq`.
  - Runs 10 overs/innings, 2 innings/cycle, pauses ~10s after each cycle ends, and resumes automatically from persisted DB state after restarts.

## 2.2 Realtime WebSocket Engine & Outbox (Phase 3)

- **Broadcaster interface** (`backend/src/ws/broadcaster.ts`): Abstracts event publishing so Phase 8 Redis Pub/Sub can plug in without modifying callers.
- **MatchRoomHub** (`backend/src/ws/wsServer.ts`): Maintains per-match socket rooms, 15s ping/pong heartbeat, and 1 MiB slow-client backpressure protection (`bufferedAmount`).
- **Race-free reconnect/replay algorithm**:
  1. Validate `matchId` and optional `since`.
  2. Register socket in `BUFFERING` mode BEFORE any async DB query.
  3. Send `{ type: "hello", matchId, lastSeq }`. If `since` is omitted, transition directly to `LIVE`.
  4. If `since` is provided (including `since=0`), query PostgreSQL for `seq > since` ascending and send each ball while tracking `lastSentSeq`.
  5. Flush buffered live ball events, ignoring any event with `seq <= lastSentSeq`.
  6. Transition socket to `LIVE` mode.
- **OutboxDispatcher** (`backend/src/ws/outboxDispatcher.ts`): Polls unpublished rows from `event_outbox` (`ORDER BY match_id, seq`), publishes to the `Broadcaster`, marks `published_at`, and preserves per-match ordering on transient errors by pausing only the failing match until retry.
- **Client resilience** (`frontend/src/lib/liveSocket.ts`): Exponential backoff with jitter, `lastSeq` persistence across reconnects, deduplication, and REST gap recovery.

## 2.3 Predictions & Leaderboard (Phase 4)

- **Cycle-aware uniqueness** (`003_predictions.sql`): `UNIQUE (match_id, user_id, cycle, innings, over)` ensures fans can predict the same over again in subsequent simulator cycles while preventing duplicates within a cycle (HTTP `409`).
- **Server-side over lock**: `hasOverStarted()` rejects predictions once any delivery exists for `(match_id, cycle, innings, over)` (HTTP `409`).
- **Idempotent settlement**: Runs on over completion (6 legal balls) or early innings termination (10 wickets). Uses `UPDATE predictions SET points = $1, scored_at = NOW() WHERE id = $2 AND scored_at IS NULL` inside a transaction so no prediction is ever double-scored.
- **Broadcast**: Publishes `{ type: "leaderboard", entries: [...] }` to the match room whenever new rows are settled.

## 2.4 Fan Chat & Moderation (Phase 5)

- **Rate limit**: Sliding window of max 5 messages per 10 seconds per user (`429` + `Retry-After`).
- **Moderation pipeline** (executes BEFORE DB save or WebSocket broadcast):
  1. Authenticate (`requireAuth`) and validate with Zod (1–280 chars).
  2. Enforce sliding-window rate limit.
  3. Run deterministic local rules (violent threats, profanity, slurs, spam).
  4. Run AI moderation classifier (`ModerationClassifier` — Groq primary / OpenRouter fallback plugged in during Phase 6).
  5. Validate structured `{ abusive: boolean, reason: string }` via Zod.
  6. If abusive, return HTTP `422` `{ error: "moderation_rejected", reason }`. Never persist or broadcast.
  7. If AI is unavailable, log and enter `local_degraded` mode (obvious abuse still blocked; never falsely logged as an AI approval).
- **XSS safety**: Rendered as plain React text nodes in `ChatPanel.tsx`; never `dangerouslySetInnerHTML`.

## 2.5 Multi-Provider AI Architecture (Phase 6)

- **Provider-independent interface** (`backend/src/modules/ai/providers/AIProvider.interface.ts`): `generate()`, `json()`, `toolCall()` with normalized error categories (`timeout`, `rate_limit`, `server_error`, `network`, `auth`, `invalid_response`, `not_configured`).
- **Providers**: `GroqProvider` (primary) and `OpenRouterProvider` (fallback), configured purely through env vars (`GROQ_API_KEY`, `GROQ_MODEL`, `OPENROUTER_API_KEY`, `OPENROUTER_MODEL`). No Gemini. No hardcoded model IDs.
- **AIOrchestrator**: Bounded timeout, configurable retries (`AI_MAX_RETRIES`), automatic fallback on retryable errors, and structured observability logs (provider, model, feature, latencyMs, success, fallbackUsed, tokens, errorCategory) without ever logging secrets.
- **Per-ball commentary** (`CommentaryService`): Asynchronous bounded queue so live ball delivery NEVER waits for AI. Extracts every numeric claim and verifies it against the supplied ball/scoreboard facts; falls back to deterministic template commentary (`source: "template"`) on failure or hallucination.
- **Ask the Match** (`AskMatchService` + `MatchTools`): 10 allowlisted, parameterized tools (`get_score`, `top_scorer`, `top_bowler`, `wickets_by_bowler`, `runs_by_batter`, `over_runs`, `boundary_count`, `extras_summary`, `last_n_balls`, `fall_of_wickets`). Zero arbitrary SQL. Prompt-injection & SQL-injection guards. Verifies every numeric claim in the final LLM answer against tool result JSON, falling back to the deterministic DB answer if ungrounded.

## 3. Authentication & Security Model

- **Password hashing**: `bcrypt` with cost factor 12.
- **JWT**: Signed with `JWT_SECRET` (validated to be at least 32 characters in production) and expiration `JWT_EXPIRES_IN` (default `24h`).
- **Role enforcement**:
  - `POST /api/auth/signup` explicitly ignores any client-supplied `role` and inserts `'fan'`.
  - Admin accounts are seeded idempotently on startup from `ADMIN_EMAIL` / `ADMIN_PASSWORD` without overwriting existing passwords.
  - Protected routes use `requireAuth` and `requireRole('admin')`.
- **Login enumeration protection**: Unknown email and wrong password return the exact same generic `401` message.
- **Hardening**: `helmet`, `express.json({ limit: '64kb' })`, sliding-window rate limiting on auth routes, Zod validation, parameterized SQL queries, and centralized error middleware that never leaks stack traces.

## 4. Assumptions & Design Decisions

1. **Single-service deployment**: Serving the built React app from Express eliminates cross-origin cookie/CORS issues and keeps HTTP + WebSockets on one public host.
2. **No ORM**: Using `pg` with plain SQL migrations keeps transactions, row locking, advisory locks, and outbox semantics explicit and easy to reason about.
3. **WS hello contract in Phase 1**: Clients connect to `/ws?matchId=<id>` and immediately receive `{ type: "hello", matchId, lastSeq }`. Phase 3 adds room buffering, replay, and outbox broadcasting.
4. **Admin seed safety**: Startup seeding checks whether the email exists before inserting, so routine restarts never reset production passwords.

## 5. Planned Sections (Added in Subsequent Phases)

- Core Cricket Engine & Ball Simulator (Phase 2)
- WebSocket Room Buffering, Replay Algorithm & Transactional Outbox (Phase 3)
- Predictions & Leaderboard Idempotency (Phase 4)
- Chat Rate Limiting & AI Moderation (Phase 5)
- Multi-Provider AI Orchestration & SQL Grounding (Phase 6)
- Scaling to 100,000 Fans ("What breaks first?") (Phase 9)
