# Krikbuzz Live

A real-time cricket match centre with AI commentary, ball-by-ball updates, over predictions, live leaderboard, moderated fan chat, and database-grounded match Q&A.

> Built for **India AI Open — Round 2 (Full Stack Developer)**.

## Phase Status

| Phase | Scope | Status |
|---|---|---|
| Phase 1 | Foundation, Auth, DB Migration, WS Hello, Docker, Deployment Prep | Complete (automated tests passing; live deployment pending) |
| Phase 2 | Cricket Engine, Simulator, Advisory Lock, Ball History API | Complete (automated tests passing) |
| Phase 3 | Realtime WebSocket Rooms, Outbox Dispatcher, Replay Algorithm, Load Test | Complete (automated tests passing; live 50-client load test pending URL) |
| Phase 4 | Predictions & Leaderboard | Complete (automated tests passing) |
| Phase 5 | Fan Chat & AI Moderation | Complete (automated tests passing) |
| Phase 6 | Multi-Provider AI (Groq + OpenRouter), Commentary & Ask the Match | Complete (automated tests passing; live API key check pending env) |
| Phase 7 | Google Stitch UI & Full Frontend Integration | Complete (Stitch project created; full responsive UI built) |
| Phase 8 | Bonus Features (Voice Q&A, Innings Summary, Wicket Alerts, PWA Manifest) | Complete (automated tests passing) |
| Phase 9 | Final Hardening & Submission Docs | Complete (73/73 tests passing; secret scan clean) |

## Key Features

- **Always-Live Demo Match (`demo`)**: Server-driven ball simulator with PostgreSQL advisory locks, monotonic `seq`, 2 innings/cycle, 10s cycle break, and non-destructive `reset`.
- **Pure Cricket Engine**: Exact handling of dots, singles/doubles/triples, 4s, 6s, wides, no-balls (with bat runs), byes, leg-byes, wickets, and run-outs; overs formatted as `O.B` only at output.
- **Race-Free Realtime WebSockets**: `BUFFERING → HELLO → REPLAY → FLUSH → LIVE` algorithm with transactional outbox, 15s heartbeat, 1 MiB backpressure protection, exponential reconnect backoff with jitter, and REST gap recovery.
- **Predictions & Leaderboard**: Cycle-aware uniqueness (`UNIQUE(match_id, user_id, cycle, innings, over)`), server-side over-locking, idempotent transactional scoring (`10`/`3`/`0`), and live leaderboard broadcasts.
- **Moderated Fan Chat**: 5 msgs / 10s sliding-window rate limit (`429` + `Retry-After`), deterministic local rules + Groq/OpenRouter AI moderation (`422` rejection before save/broadcast), and documented `local_degraded` mode.
- **Multi-Provider AI**: Groq primary + OpenRouter fallback (no Gemini), async non-blocking per-ball commentary queue with numeric claim grounding & template fallback, and Ask the Match using 10 allowlisted tools with prompt/SQL injection refusal.
- **Bonus**: Web Speech API Voice Ask the Match, grounded 3-highlight innings summaries (`GET /api/matches/:id/summary`), wicket alert toasts, and PWA manifest.

## Tech Stack

- **Backend**: Node.js 20+, TypeScript, Express.js, native `ws`, PostgreSQL (`pg`), plain SQL migrations, Zod, JWT, `bcrypt`, `helmet`.
- **Frontend**: React 19, Vite, TypeScript, Tailwind CSS v4, Lucide icons.
- **AI**: Groq (primary) + OpenRouter (fallback).
- **Testing**: Vitest, Supertest, WebSocket integration tests, standalone 50-client load test script.

## Quick Start (Local Development)

1. Copy `.env.example` to `.env` and fill in placeholder values (never commit `.env`):
   ```bash
   cp .env.example .env
   ```
2. Start PostgreSQL with Docker Compose:
   ```bash
   docker compose up -d
   ```
3. Install dependencies:
   ```bash
   npm --prefix backend install
   npm --prefix frontend install
   ```
4. Run SQL migrations and start dev servers:
   ```bash
   npm run migrate
   npm run dev:backend
   npm run dev:frontend
   ```
5. Run type checks, builds, and tests:
   ```bash
   npm run typecheck
   npm run build
   npm test
   ```
6. Run the 50-client WebSocket load test against a running server or deployed URL:
   ```bash
   BASE_URL=https://<your-deployed-url> DURATION_MS=120000 CLIENTS=50 npx tsx scripts/loadtest.ts
   ```

## Environment Variables

All placeholders are documented in [`.env.example`](.env.example): `PORT`, `NODE_ENV`, `CORS_ORIGIN`, `DATABASE_URL`, `JWT_SECRET`, `JWT_EXPIRES_IN`, `ADMIN_EMAIL`, `ADMIN_PASSWORD`, `ADMIN_NAME`, `DEMO_FAN_EMAIL`, `DEMO_FAN_PASSWORD`, `DEMO_FAN_NAME`, `SIM_INTERVAL_MS`, `GROQ_API_KEY`, `GROQ_MODEL`, `OPENROUTER_API_KEY`, `OPENROUTER_MODEL`, `AI_PRIMARY_PROVIDER`, `AI_FALLBACK_PROVIDER`, `AI_TIMEOUT_MS`, `AI_MAX_RETRIES`.

## Test Logins

- **Admin**: Configured via `ADMIN_EMAIL` / `ADMIN_PASSWORD` on startup (seeded idempotently without overwriting existing passwords).
- **Fan**: Sign up via `/api/auth/signup` or configure `DEMO_FAN_EMAIL` / `DEMO_FAN_PASSWORD` in local dev.

## Live Deployment URL

- **Status**: Ready to deploy (multi-stage `Dockerfile` + `railway.toml` included). See [`docs/DEPLOYMENT_GUIDE.md`](docs/DEPLOYMENT_GUIDE.md). Not yet deployed from this local machine because no cloud CLI or `DATABASE_URL` is configured here.

## Documentation

- [`ARCHITECTURE.md`](ARCHITECTURE.md) — System & ER diagrams, API contract, scaling to 100k fans
- [`docs/EXPLAINED.md`](docs/EXPLAINED.md) — Plain-English phase-by-phase walkthrough guide & 20-minute interview prep
- [`docs/AI_USAGE_LOG.md`](docs/AI_USAGE_LOG.md) — Honest AI usage log
- [`docs/TESTING_REPORT.md`](docs/TESTING_REPORT.md) — Executed test results & honest verification checklist
- [`docs/DEPLOYMENT_GUIDE.md`](docs/DEPLOYMENT_GUIDE.md) — Always-on deployment guide
