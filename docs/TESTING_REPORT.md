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
