# Krikbuzz Live — Code Explained (Walkthrough Guide)

Plain-English explanations appended after every phase to prepare for the 20-minute technical walkthrough.

---

## Phase 1 — Foundation and Early Deployment

### 1. What was built?
- Monorepo-style layout (`backend/`, `frontend/`, `db/migrations/`, `docs/`).
- Environment validation with Zod (`backend/src/config/env.ts`).
- PostgreSQL pool, plain SQL migration runner, and safe idempotent startup seeding (`backend/src/db/`).
- Express server with `GET /api/health`, `POST /api/auth/signup`, `POST /api/auth/login`, `GET /api/auth/me`, and an admin-only `GET /api/admin/status` check.
- Native WebSocket server on `/ws` sending `{ type: "hello", matchId, lastSeq }` with a 15-second ping/pong heartbeat.
- Multi-stage `Dockerfile` and `railway.toml` to deploy both frontend and backend as one always-on Node.js service.
- Minimal React + Vite + Tailwind status shell that pings `/api/health` and opens `/ws?matchId=demo`.

### 2. Why was it built this way?
- **Single-service deployment**: Hosting Express + `ws` + built React static files in one container means one URL, zero CORS friction in production, and native WebSockets (unlike serverless platforms that terminate long-lived sockets).
- **Plain SQL migrations (`pg` without an ORM)**: Upcoming phases need atomic sequence allocation, advisory locks, and a transactional outbox. Writing SQL directly avoids ORM magic and keeps every transaction transparent.
- **Injectable repositories (`AuthRepository`, `getLastSeq`)**: Allows fast, deterministic unit and contract tests via Supertest and `ws` without requiring a running database during unit test execution.

### 3. Important files & functions to understand
- [`backend/src/config/env.ts`](../backend/src/config/env.ts) — `parseEnv()` validates all environment variables at startup so misconfigurations fail fast instead of failing at runtime on a user request.
- [`backend/src/db/migrate.ts`](../backend/src/db/migrate.ts) — `runMigrations()` wraps each `.sql` file in `BEGIN ... COMMIT` and records it in `schema_migrations`, ensuring migrations run exactly once and roll back cleanly on failure.
- [`backend/src/db/seed.ts`](../backend/src/db/seed.ts) — `runSeed()` uses `ON CONFLICT (id) DO NOTHING` for `demo` and checks for an existing admin row before inserting, so restarts never overwrite production passwords.
- [`backend/src/middleware/auth.ts`](../backend/src/middleware/auth.ts) — `signAuthToken`, `verifyAuthToken`, `requireAuth`, `requireRole` implement stateless Bearer JWT authentication and server-side RBAC.
- [`backend/src/modules/auth/auth.service.ts`](../backend/src/modules/auth/auth.service.ts) — `signup()` always assigns role `'fan'`, hashes with `bcrypt` (12 rounds), and maps PostgreSQL unique constraint error `23505` to HTTP `409`. `login()` returns the same generic `401` message for both unknown emails and wrong passwords.
- [`backend/src/ws/wsServer.ts`](../backend/src/ws/wsServer.ts) — validates `matchId`, sends the `hello` payload with `lastSeq`, and runs a 15-second ping/pong heartbeat that terminates dead sockets.

### 4. Alternatives considered
- **ORM (Prisma/Drizzle)**: Faster CRUD boilerplate, but hides SQL locking (`pg_advisory_lock`) and `RETURNING` transaction patterns needed in Phases 2–3.
- **Separate Vercel frontend + backend**: Adds CORS complexity and two deployments. Keeping static serving inside Node.js simplifies the required single-URL contract.

### 5. Current limitations
- In-memory auth rate limiter resets on server restart and is per-process (suitable for single-instance deployment; Redis can back it if scaled horizontally).
- Local Docker and PostgreSQL are not installed on this development machine yet, so real-DB integration and public deployment verification are pending environment setup.

### 6. Likely evaluator questions
- *How do you guarantee a user cannot sign up as an admin?* — `signupSchema` does not accept `role`, and `createFan()` hardcodes `'fan'` in the SQL `INSERT`.
- *How do you handle concurrent signups with the same email?* — Even if two requests pass the initial `SELECT`, the database `UNIQUE` constraint on `users.email` throws error `23505`, which we catch and return as HTTP `409`.
- *Why send `lastSeq` in WebSocket `hello`?* — It tells clients where the server stream currently stands so Phase 3 reconnects can track gaps and replay missed deliveries deterministically.
