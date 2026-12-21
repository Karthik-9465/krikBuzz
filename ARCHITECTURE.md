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

Subsequent phases will add `balls`, `commentary`, `predictions`, `chat_messages`, `innings_summaries`, and `event_outbox`.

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
