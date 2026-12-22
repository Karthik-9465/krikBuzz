# Testing Report

Actual executed test results recorded per phase. No test is marked passing unless it was actually run and succeeded.

## Phase 1 — Foundation (2026-12-21)

### Commands Executed
```bash
npm run typecheck
npm run build
npm test
```

### Results
- **Typecheck**: Passed (`backend` `tsc --noEmit` + `frontend` `tsc -b --noEmit`).
- **Build**: Passed (`frontend` Vite build → `dist/index.html`, `dist/assets/index-*.js`, `dist/assets/index-*.css`; `backend` `tsc` → `dist/`).
- **Vitest**: **3 test files passed, 14/14 tests passed** (4.01s):
  - `tests/env.test.ts` — 4/4 passed (valid defaults, missing `DATABASE_URL`, prod `JWT_SECRET` length, mismatched admin env vars).
  - `tests/health-ws.test.ts` — 4/4 passed (`GET /api/health` → `{ status: "ok" }`, unknown `/api/*` → JSON 404, `/ws?matchId=demo` → `hello` payload, invalid `matchId` rejected).
  - `tests/auth.test.ts` — 6/6 passed (signup forces `role: "fan"`, duplicate email → `409`, invalid input → `400`, login + RBAC `403`/`200`, generic `401` on bad credentials, unauthenticated → `401`).

### Not Yet Executed (Blocked by Environment)
- Real PostgreSQL migration & seed smoke test (no local Docker or `psql` installed on this machine).
- Public deployment verification (no `railway`/`flyctl`/`gh` CLI or live `DATABASE_URL` configured yet).

## Phase 2 — Database & Cricket Engine (2026-12-21)

### Commands Executed
```bash
npm run typecheck
npm run build
npm test
```

### Results
- **Typecheck**: Passed (`backend` + `frontend`).
- **Build**: Passed (`frontend` Vite bundle + `backend` `tsc`).
- **Vitest**: **6 test files passed, 34/34 tests passed** (4.79s):
  - `tests/scoreboard.test.ts` — 12/12 passed (all 12 required scenarios: wide, no-ball with bat runs, bye, leg-bye, wicket, run-out, 7-delivery over, last legal ball/overs formatting, zero-ball innings, multiple extras, multiple innings, separate cycles).
  - `tests/simulator.test.ts` — 4/4 passed (seeded outcome distribution, initial state, 10-wicket innings transition, cycle-end pause).
  - `tests/matches.test.ts` — 4/4 passed (`GET /api/matches`, `GET /api/matches/demo/balls?since=<seq>` with commentary, invalid `since`/404, admin-only `POST /api/matches/demo/simulate` start/stop/reset).
  - Phase 1 regression suites (`env.test.ts`, `health-ws.test.ts`, `auth.test.ts`) — 14/14 passed.

### Not Yet Executed (Blocked by Environment)
- Real PostgreSQL migration `002_balls_and_outbox.sql` execution and live advisory-lock concurrency test (no local Docker or `psql` / hosted `DATABASE_URL` available yet).

## Phase 3 — Realtime WebSocket Engine (2026-12-21)

### Commands Executed
```bash
npm run typecheck
npm run build
npm test
```

### Results
- **Typecheck**: Passed (`backend` + `frontend`).
- **Build**: Passed (`frontend` Vite bundle + `backend` `tsc`).
- **Vitest**: **8 test files passed, 40/40 tests passed** (6.86s):
  - `tests/ws-replay.test.ts` — 4/4 passed (`since=0` replay, no-replay when `since` omitted, **ball committed during replay race test -> `[1,2,3,4]` with zero duplicates/gaps**, invalid `since` rejected).
  - `tests/outbox.test.ts` — 2/2 passed (ascending publish & mark-published, retry with per-match ordering preserved on transient failure).
  - Phase 1 & Phase 2 regression suites — 34/34 passed.

### Not Yet Executed (Blocked by Environment)
- Live 50-client `scripts/loadtest.ts` run against the deployed public URL (awaiting hosted PostgreSQL & public deployment URL).

## Phase 4 — Predictions & Leaderboard (2026-12-21)

### Commands Executed
```bash
npm run typecheck
npm run build
npm test
```

### Results
- **Typecheck**: Passed (`backend` + `frontend`).
- **Build**: Passed (`frontend` Vite bundle + `backend` `tsc`).
- **Vitest**: **9 test files passed, 44/44 tests passed** (5.38s):
  - `tests/predictions.test.ts` — 4/4 passed (bucket boundaries `5/6` and `10/11`, 10/3/0 scoring, invalid bucket `400`, duplicate `409`, late locked over `409`, next-cycle prediction allowed, early 10-wicket settlement, idempotent non-double scoring, leaderboard sorting & WS broadcast).
  - Phase 1–3 regression suites — 40/40 passed.

## Phase 5 — Fan Chat & Moderation (2026-12-21)

### Commands Executed
```bash
npm run typecheck
npm run build
npm test
```

### Results
- **Typecheck**: Passed (`backend` + `frontend`).
- **Build**: Passed (`frontend` Vite bundle + `backend` `tsc`).
- **Vitest**: **10 test files passed, 50/50 tests passed** (5.46s):
  - `tests/chat.test.ts` — 6/6 passed (clean send+broadcast, `400`/`401` validation, local rule `422`, AI moderation `422`, 5-msg/10s sliding-window `429` + `Retry-After`, `local_degraded` mode when AI fails).
  - Phase 1–4 regression suites — 44/44 passed.

## Phase 6 — Multi-Provider AI (2026-12-21)

### Commands Executed
```bash
npm run typecheck
npm run build
npm test
```

### Results
- **Typecheck**: Passed (`backend` + `frontend`).
- **Build**: Passed (`frontend` Vite bundle + `backend` `tsc`).
- **Vitest**: **12 test files passed, 71/71 tests passed** (5.66s):
  - `tests/ai.test.ts` — 6/6 passed (Groq primary, OpenRouter fallback on retryable error, both-providers-down handling, numeric grounding check, hallucination fallback to template, grounded AI commentary broadcast).
  - `tests/ask-match-eval.test.ts` — 15/15 passed (8 ground-truth SQL stat questions, empty DB case, future-prediction refusal, cricket trivia refusal, prompt-injection refusal, SQL-injection refusal, disallowed tool/hallucinated number defense, `POST /api/matches/demo/ask` contract).
  - Phase 1–5 regression suites — 50/50 passed.

### Bug Fixed During Verification
- Fixed plural word-boundary regexes in `routeQuestionDeterministically` (`extras?`, `boundar(y|ies)`) caught by evaluation tests #4 and #5.

## Phase 7 — Google Stitch UI & Frontend Integration (2026-12-21)

### Commands Executed
```bash
npm run typecheck
npm run build
npm test
```

### Results
- **Google Stitch MCP**: Created project `Krikbuzz Live` (`projects/16550095528855405221`), saved `DESIGN.md`, placed on canvas (`node_3931760413841443513`), previewed inline.
- **Typecheck**: Passed (`backend` + `frontend`).
- **Build**: Passed (`frontend` Vite bundle: `dist/assets/index-*.js` 263.46 kB / gzip 79.87 kB; `backend` `tsc`).
- **Vitest**: **12 test files passed, 71/71 tests passed** (5.84s).

### Not Yet Executed (Blocked by Environment)
- Playwright live browser E2E against a deployed public URL with live PostgreSQL.

## Phase 8 — Bonus Features (2026-12-21)

### Commands Executed
```bash
npm run typecheck
npm run build
npm test
```

### Results
- **Typecheck**: Passed (`backend` + `frontend`).
- **Build**: Passed (`frontend` Vite bundle 265.62 kB / gzip 80.42 kB + `backend` `tsc`).
- **Vitest**: **13 test files passed, 73/73 tests passed** (5.91s), including `tests/summary.test.ts` (2/2 passed).

## Phase 9 — Final Audit Checklist (2026-12-21)

| # | Check | Status |
|---|---|---|
| 1 | Unit tests (scoreboard, simulator, env, predictions, AI, summary) | **Passed** |
| 2 | Contract tests (health, auth/RBAC, matches, balls, simulate, chat, ask) | **Passed** |
| 3 | WebSocket replay & mid-replay race tests | **Passed** |
| 4 | Outbox ordering & retry tests | **Passed** |
| 5 | Ask the Match eval suite (14 scenarios + REST contract) | **Passed** |
| 6 | TypeScript typecheck (backend + frontend) | **Passed** |
| 7 | Production builds (`frontend/dist` + `backend/dist`) | **Passed** |
| 8 | Secret scan (working tree + git history) | **Verified below** |
| 9 | Real PostgreSQL migration smoke test | **Pending** (no local Docker/`psql` or hosted `DATABASE_URL`) |
| 10 | Live 50-client `scripts/loadtest.ts` on public URL | **Pending** (awaiting deployment) |
| 11 | Playwright E2E against public URL | **Pending** (awaiting deployment) |
| 12 | Public GitHub repo push & always-on deployment | **Pending** (awaiting user push/deploy) |

## Phase 9, Step 1 — Real PostgreSQL Verification (2026-12-22)

### Environment Blocker (Exact)
Real PostgreSQL execution **could not be run** on this Windows host because:
- `docker` / Docker Desktop: **not installed**
- `psql` / PostgreSQL service (`C:\Program Files\PostgreSQL`): **not installed**
- `podman`: **not installed**
- WSL: **not installed**
- `.env` / `backend/.env` / `DATABASE_URL`: **not configured**

No PostgreSQL integration test is marked as passed. `backend/tests/pg-integration.test.ts` is cleanly **skipped** (`4 skipped`) until `TEST_DATABASE_URL` is provided.

### Static SQL & DB Layer Audit Findings (Migrations 001–005)
- **Required PostgreSQL version**: `postgres:16-alpine` (configured in `docker-compose.yml`). Uses `pgcrypto` (`gen_random_uuid()`), `TIMESTAMPTZ`, `JSONB`, `BIGINT`, and `FILTER (WHERE ...)` aggregates.
- **Migration order verified statically**:
  1. `001_initial_schema.sql` (`pgcrypto`, `users`, `matches`)
  2. `002_balls_and_outbox.sql` (`balls`, `commentary`, `event_outbox`, indexes — references `matches`)
  3. `003_predictions.sql` (`predictions`, `UNIQUE(match_id, user_id, cycle, innings, over)`, indexes — references `matches`, `users`)
  4. `004_chat_messages.sql` (`chat_messages`, 280-char check, index — references `matches`, `users`)
  5. `005_innings_summaries.sql` (`innings_summaries` — references `matches`)
- **Docker path resolution verified**: From `/app/backend/dist/db/migrate.js`, `../../../db/migrations` resolves to `/app/db/migrations`.

### Defects Found & Fixed
1. **`backend/src/db/pool.ts`**: Missing `pool.on("error", ...)` listener — an idle PostgreSQL disconnect during a managed DB restart would emit an unhandled error and crash Node.js. **Fixed.**
2. **`backend/src/config/env.ts`**: Optional `ADMIN_EMAIL` / `ADMIN_PASSWORD` rejected empty string `""` (unlike `DEMO_FAN_EMAIL`), risking startup failure if left blank in a hosting dashboard. **Fixed.**
3. **`backend/src/server.ts`**: `demoSimulator.stop()` previously ran inside `server.close()` callback, allowing a tick to fire while draining connections. Now stopped immediately alongside `outboxDispatcher.stop()`. **Fixed.**
4. **Added `backend/tests/pg-integration.test.ts`**: Opt-in real PostgreSQL integration test covering health check, ordered idempotent migrations `001`–`005`, idempotent seed, signup/login RBAC, transactional ball + `event_outbox` persistence, and REST ball retrieval.

### Automated Verification Executed
```bash
npm --prefix backend run typecheck   # Passed
npm --prefix backend run build       # Passed
npm test                             # 13 passed | 1 skipped (14 files); 73 passed | 4 skipped (77 tests)
```

### Commands to Run Once PostgreSQL Is Available
```powershell
# 1. Start PostgreSQL 16 (after installing Docker Desktop) or use a managed Postgres URL
docker compose up -d

# 2. Run migrations 001–005
npm run migrate

# 3. Execute real PostgreSQL integration tests
$env:TEST_DATABASE_URL="postgresql://krikbuzz:krikbuzz_dev_password@localhost:5432/krikbuzz"
npm --prefix backend test
```

## Real PostgreSQL Integration & Manual Browser QA Audit (2026-12-22)

### Automated Verification Results
- **Typecheck**: Passed (`npm run typecheck` — backend + frontend).
- **Build**: Passed (`npm run build` — Vite `frontend/dist` + `backend/dist`).
- **Unit tests**: **13 passed (13) files, 73 passed (73) tests** (`npm --prefix backend run test:unit`).
- **Real PostgreSQL integration tests**: **1 passed (1) file, 4 passed (4) tests** (`npm --prefix backend run test:integration` against isolated Railway test DB `TEST_DATABASE_URL`, `19.39s`):
  1. Connects to PostgreSQL and passes health check (`1399ms`).
  2. Runs migrations `001`–`005` in order and is idempotent (`2317ms`).
  3. Seeds `demo` match and admin idempotently without overwriting (`3863ms`).
  4. Supports signup (forcing `fan`), admin login, matches, balls, and transactional simulator + `event_outbox` persistence (`11326ms`).

### Verified Fixes From Manual Browser QA Audit (Chrome + Real Test DB)
1. **Fan Chat WebSocket broadcasting (HIGH) — FIXED & VERIFIED**:
   - Root cause: `createApp(...)` in `backend/src/server.ts` was called before `attachWebSocketServer(server)` and did not receive `broadcaster: ws.hub`.
   - Fix: Attached WebSocket server first, passed `broadcaster: ws.hub` to `createApp(...)`, then attached `server.on("request", app)`.
   - Evidence: Sending `"Live broadcast fix verified!"` returned `POST /api/matches/demo/chat [201]` and rendered **immediately** in Fan Chat **without refreshing** and **only once**; `"You are an idiot!"` returned `422` and did not appear.
2. **Final-over prediction locking (MEDIUM) — FIXED & VERIFIED**:
   - Root cause: `frontend/src/App.tsx` clamped `nextOpenOver` with `Math.min(maxOvers, completedOvers + (inOver ? 2 : 1))`, keeping Over 10 shown as `Open` after it started.
   - Fix: Removed the clamp, factored in `lastBall.over` scoped to `(cycle, innings)` (handles illegal first deliveries too), set `nextOpenOver = startedThroughOver + 1`, and `locked = nextOpenOver > maxOvers || scoreboard.wickets >= 10`.
   - Evidence:
     - Before final over (`Cycle 1 • Innings 2`, `69/4 (8.1 ov)`, `Seq #111`): badge showed `Inn 2 • Over 10 Open`, buttons enabled.
     - Final over start (`77/4 (9.1 ov)`, `Seq #117`, ball `10.1`): badge switched immediately to amber `Locked` with Lock icon; bucket buttons and submit button disabled (`Over in progress`).
     - Backend rejection (`POST /api/matches/demo/predictions` for `innings: 2, over: 10, bucket: "6-10"` at `9.1 ov`): returned **`409`** `{ "error": "over_locked", "message": "Predictions for innings 2, over 10 are closed" }`.
     - Cycle transition (`Cycle 2 • Innings 1`, `0/0 (0.1 ov)`, `Seq #123`): unlocked cleanly to `Inn 1 • Over 2 Open` with leaderboard preserved (`#1 QA Browser Fan 3 pts`, `#2 QA Pred Fan 3 pts`).
3. **Form accessibility (LOW) — FIXED & VERIFIED**:
   - Fix: Added `id`/`name` attributes and `<label className="sr-only">` to inputs in `ChatPanel.tsx` and `AskMatchPanel.tsx`.
   - Evidence: Clean browser reload (`ignoreCache: true`) reported `<no console messages found>` (0 issues, 0 errors, 0 warnings).

### Pending Verification (Not Yet Completed)
- **Live AI providers**: `GROQ_API_KEY`, `GROQ_MODEL`, `OPENROUTER_API_KEY`, and `OPENROUTER_MODEL` are not configured in `.env`; live Groq → OpenRouter fallback switching remains pending API keys (template/degraded/deterministic fallbacks are verified).
- **Production deployment**: Push to public GitHub repo, deploy Dockerfile + managed PostgreSQL to production host, verify public URL in incognito browser, and run the 50-client `scripts/loadtest.ts` against the live URL.
