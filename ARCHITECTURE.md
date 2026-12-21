# Krikbuzz Live — Architecture

## 1. System Overview

Krikbuzz Live runs as **one always-on Node.js service** behind a single public URL:

- Express serves REST endpoints under `/api/*` and the production-built React SPA from `frontend/dist`.
- Native `ws` WebSocket server shares the same HTTP server at `/ws`.
- PostgreSQL is the durable source of truth for users, matches, deliveries, commentary, predictions, chat messages, innings summaries, and the transactional outbox.
- A provider-independent AI layer orchestrates **Groq (primary)** and **OpenRouter (fallback)**.

```mermaid
flowchart LR
  Client["Browser / Mobile Client (360px+)"] -->|"HTTPS /api/* & SPA"| Express["Node.js + Express"]
  Client -->|"WSS /ws?matchId=demo&since=seq"| WS["ws MatchRoomHub"]
  Express --> PG["PostgreSQL"]
  Sim["BallSimulator (Advisory Lock)"] -->|"BEGIN: seq + ball + outbox"| PG
  Outbox["OutboxDispatcher"] -->|"poll unpublished"| PG
  Outbox --> WS
  Sim -.->|"async bounded queue"| Comm["CommentaryService"]
  Comm --> AI["AIOrchestrator (Groq -> OpenRouter)"]
  Express --> AI
```

## 2. Database Entity-Relationship Diagram

```mermaid
erDiagram
  users ||--o{ predictions : submits
  users ||--o{ chat_messages : posts
  matches ||--o{ balls : records
  matches ||--o{ commentary : describes
  matches ||--o{ predictions : scopes
  matches ||--o{ chat_messages : hosts
  matches ||--o{ innings_summaries : summarizes
  matches ||--o{ event_outbox : publishes

  users {
    uuid id PK
    text email UK
    text name
    text password_hash
    text role
    timestamptz created_at
  }
  matches {
    text id PK
    text team_a
    text team_b
    int overs_per_innings
    text status
    bigint last_seq
    int cycle
  }
  balls {
    text match_id PK
    bigint seq PK
    int cycle
    int innings
    int over
    int ball_in_over
    bool is_legal
    text batter
    text bowler
    int runs_bat
    int extras
    text extra_type
    bool wicket
    text wicket_type
    text dismissed
  }
  commentary {
    text match_id PK
    bigint seq PK
    text text
    text source
  }
  predictions {
    uuid id PK
    text match_id FK
    uuid user_id FK
    int cycle
    int innings
    int over
    text bucket
    int points
    timestamptz scored_at
  }
  chat_messages {
    uuid id PK
    text match_id FK
    uuid user_id FK
    text text
    timestamptz created_at
  }
  innings_summaries {
    text match_id PK
    int cycle PK
    int innings PK
    jsonb highlights
  }
  event_outbox {
    uuid id PK
    text match_id FK
    bigint seq
    text event_type
    jsonb payload
    timestamptz published_at
    int attempts
  }
```

## 3. Competition API Contract

| Method | Path | Auth | Purpose |
|---|---|---|---|
| `GET` | `/api/health` | Public | Returns `{ "status": "ok" }` |
| `POST` | `/api/auth/signup` | Public | Creates `fan` account only (ignores client role) |
| `POST` | `/api/auth/login` | Public | Returns `{ token, user }`, generic `401` on error |
| `GET` | `/api/auth/me` | Bearer | Returns authenticated user profile |
| `GET` | `/api/matches` | Public | Lists matches including `demo` |
| `GET` | `/api/matches/:id/balls?since=<seq>` | Public | Ascending deliveries (`seq > since`) with commentary |
| `POST` | `/api/matches/:id/predictions` | Bearer | Submits `{ innings, over, bucket }`; `409` if locked/dup |
| `GET` | `/api/matches/:id/leaderboard` | Public | Sorted `[{ userId, name, points, correct, predictions }]` |
| `POST` | `/api/matches/:id/chat` | Bearer | Moderated fan chat; `429` rate limit, `422` abusive |
| `GET` | `/api/matches/:id/chat` | Public | Recent chat history |
| `POST` | `/api/matches/:id/ask` | Public | Grounded Q&A via 10 allowlisted tools |
| `GET` | `/api/matches/:id/summary` | Public | Latest innings summary (3 grounded highlights) |
| `POST` | `/api/matches/:id/simulate` | Admin | `{ action: "start" | "stop" | "reset" }` |
| `WS` | `/ws?matchId=<id>&since=<seq>` | Public | `hello`, `ball`, `commentary`, `leaderboard`, `chat`, `innings_summary` |

## 4. Key Engineering Patterns

- **Pure Cricket Engine** (`scoreboard.ts`): Zero I/O dependencies; integer `legalBalls` arithmetic formatted as `O.B` only on output; scoped strictly by `(cycle, innings)`.
- **Single-Writer Simulator** (`ballSimulator.ts`): PostgreSQL advisory lock (`pg_try_advisory_lock`) prevents duplicate simulators across instances. Atomic `UPDATE matches SET last_seq = last_seq + 1 ... RETURNING last_seq` runs inside the same transaction as `INSERT INTO balls` and `INSERT INTO event_outbox`.
- **Race-Free Replay Algorithm** (`wsServer.ts`): `BUFFERING → HELLO → DB REPLAY → FLUSH (seq > lastSentSeq) → LIVE`. Eliminates replay/live race gaps and duplicates.
- **Transactional Outbox** (`outboxDispatcher.ts`): Guarantees a committed ball is never permanently lost if the server restarts before broadcasting. Preserves per-match ordering on transient errors.
- **Idempotent Prediction Settlement** (`predictions.service.ts`): `FOR UPDATE` + `WHERE scored_at IS NULL` ensures overs and early 10-wicket innings terminations are scored exactly once.
- **Moderation Pipeline** (`moderation.ts`): Auth → Zod → sliding-window rate limit (5/10s) → local rules → Groq/OpenRouter JSON classification → `422` rejection before save/broadcast. Enters documented `local_degraded` mode if AI providers fail.
- **AI Grounding & Safety** (`ai/`): No arbitrary SQL. 10 allowlisted tools, prompt-injection/SQL-injection refusal, and numeric claim verification against DB results for both commentary and Ask the Match.

## 5. What Breaks First at 100,000 Concurrent Fans?

At 100,000 simultaneous fans connected to one match, bottlenecks appear in roughly this order:

1. **Single-node WebSocket fan-out & memory/FD limits**: One Node.js process holding 100k open sockets exhausts CPU on JSON serialization/syscalls and memory on send buffers.
   - *Fix*: Run multiple gateway instances behind a Layer-4/7 load balancer, partition rooms across nodes, and plug a **Redis Pub/Sub** adapter behind the existing `Broadcaster` interface. Serialize each event JSON once per room/tick rather than once per socket.
2. **Reconnect storm ("thundering herd") & PostgreSQL read load**: If all 100k clients drop and reconnect with `?since=...` simultaneously, PostgreSQL will be crushed by 100k replay queries.
   - *Fix*: Add **jittered exponential backoff** (already implemented in `liveSocket.ts`), cache recent ball history in **Redis / CDN edge**, and cap connection pool size (`pg` pool) with read replicas for historical queries.
3. **Leaderboard aggregation queries (`GROUP BY` on `predictions`)**: Recomputing totals across hundreds of thousands of rows on every settled over slows down.
   - *Fix*: Maintain a **Redis Sorted Set (`ZADD`/`ZREVRANGE`)** updated incrementally on settlement, backed by PostgreSQL as the source of truth.
4. **Chat write bursts & rate-limit state**: In-memory sliding-window limiters break across multiple instances; heavy chat writes contend on DB connections.
   - *Fix*: Move rate limiting to **Redis** (`INCR`/sliding-window Lua script) and buffer accepted chat writes through a queue if write IOPS spike.
5. **LLM API rate limits & cost**: Running per-ball commentary or per-user Ask the Match uncached will hit Groq/OpenRouter rate limits immediately.
   - *Fix*: Generate **one** commentary line per ball (not per fan) and cache it, enforce bounded concurrency, cache common Ask the Match questions briefly per `last_seq`, and fall back to deterministic templates under throttling.
6. **Slow clients stalling room loops**: Already mitigated with `socket.bufferedAmount` backpressure checks (1 MiB cap) and immediate termination of stalled consumers.
7. **Static assets & read-only REST**: Serve `frontend/dist` and cacheable `GET /api/matches/:id/balls` pages through a **CDN** (e.g., Cloudflare) so origin nodes handle only dynamic API and WebSocket traffic.

## 6. Assumptions & Trade-Offs

- **Single-service deployment** (Node.js serving built React assets + API + WS) eliminates CORS friction and serverless WebSocket timeouts.
- **No ORM** (`pg` + plain SQL migrations) keeps advisory locks, `FOR UPDATE`, `RETURNING`, and transactional outbox semantics explicit.
- **Non-destructive simulator `reset`** increments `cycle` rather than truncating `balls`, preserving monotonic `seq` and historical data.
- **In-memory rate limiter / room hub** is intentionally simple and rock-solid for a single always-on instance; interfaces are structured so Redis drops in cleanly for multi-instance scale.
