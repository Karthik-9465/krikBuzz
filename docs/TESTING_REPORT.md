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
