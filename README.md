# Krikbuzz Live

A real-time cricket match centre with AI commentary, ball-by-ball updates, over predictions, leaderboard, moderated fan chat, and database-grounded match Q&A.

> Built for **India AI Open — Round 2 (Full Stack Developer)**.

## Current Status

| Phase | Scope | Status |
|---|---|---|
| Phase 1 | Foundation, Auth, DB Migration, WS Hello, Docker, Early Deployment Prep | Complete (awaiting live Postgres + public deployment verification) |
| Phase 2 | Cricket Engine, Simulator, Advisory Lock, Ball History API | Complete (34/34 tests passing; awaiting live Postgres verification) |
| Phase 3 | Realtime WebSocket Rooms, Outbox Dispatcher, Replay Algorithm, Load Test | Complete (40/40 tests passing; live 50-client load test pending deployment URL) |
| Phase 4 | Predictions & Leaderboard | Complete (44/44 tests passing) |
| Phase 5 | Fan Chat & AI Moderation | Complete (50/50 tests passing; live Groq/OpenRouter moderation wired in Phase 6) |
| Phase 6 | Multi-Provider AI (Groq + OpenRouter), Commentary & Ask the Match | Complete (71/71 tests passing; live API key verification pending env config) |
| Phase 7 | Google Stitch UI & Full Frontend Integration | Complete (Stitch project created, full responsive Live Match Centre built, 71/71 tests passing; E2E Playwright pending live URL) |
| Phase 8 | Bonus Features (Voice Q&A, Innings Summary, Wicket Alerts, PWA Manifest) | Complete (73/73 tests passing) |
| Phase 9 | Final Hardening & Submission | Pending |

## Tech Stack

- **Backend**: Node.js 20+, TypeScript, Express.js, native `ws`, PostgreSQL (`pg`), plain SQL migrations, Zod, JWT, `bcrypt`, `helmet`.
- **Frontend**: React 19, Vite, TypeScript, Tailwind CSS v4, Lucide icons.
- **AI (Phase 6)**: Provider-independent layer with Groq (primary) and OpenRouter (fallback).
- **Testing**: Vitest, Supertest, WebSocket tests (Playwright & load tests added in later phases).
- **Infrastructure**: Single always-on Node.js Docker container serving both API/WebSocket and built React static assets, backed by managed PostgreSQL.

## Local Setup

1. Copy `.env.example` to `.env` and fill in your values (never commit `.env`).
2. Start PostgreSQL locally with Docker Compose:
   ```bash
   docker compose up -d
   ```
3. Install dependencies:
   ```bash
   npm --prefix backend install
   npm --prefix frontend install
   ```
4. Run migrations and start development servers:
   ```bash
   npm run migrate
   npm run dev:backend
   npm run dev:frontend
   ```
5. Run tests and type checks:
   ```bash
   npm test
   npm run typecheck
   npm run build
   ```

## Environment Variables

See [`.env.example`](.env.example) for the complete list of placeholders.

| Variable | Purpose |
|---|---|
| `PORT` | HTTP & WebSocket server port (default `3000`) |
| `NODE_ENV` | `development`, `production`, or `test` |
| `DATABASE_URL` | PostgreSQL connection string |
| `JWT_SECRET` | Signing secret for JWTs (minimum 32 chars in production) |
| `JWT_EXPIRES_IN` | Token expiration (default `24h`) |
| `ADMIN_EMAIL` / `ADMIN_PASSWORD` | Idempotent startup admin seed credentials |
| `DEMO_FAN_EMAIL` / `DEMO_FAN_PASSWORD` | Optional development fan account |
| `SIM_INTERVAL_MS` | Ball simulator interval in ms (default `2000`, Phase 2+) |
| `GROQ_API_KEY` / `GROQ_MODEL` | Primary AI provider config (Phase 6+) |
| `OPENROUTER_API_KEY` / `OPENROUTER_MODEL` | Fallback AI provider config (Phase 6+) |

## Live Deployment URL

- **Status**: Pending deployment configuration (see [`docs/DEPLOYMENT_GUIDE.md`](docs/DEPLOYMENT_GUIDE.md)).

## Documentation

- [`ARCHITECTURE.md`](ARCHITECTURE.md) — System design, data model, security, and scaling notes
- [`docs/EXPLAINED.md`](docs/EXPLAINED.md) — Plain-English walkthrough guide for each phase
- [`docs/AI_USAGE_LOG.md`](docs/AI_USAGE_LOG.md) — Honest log of AI-assisted development
- [`docs/TESTING_REPORT.md`](docs/TESTING_REPORT.md) — Executed tests and actual results
- [`docs/DEPLOYMENT_GUIDE.md`](docs/DEPLOYMENT_GUIDE.md) — Step-by-step always-on deployment guide
