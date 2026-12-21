# Deployment Guide — Krikbuzz Live

Krikbuzz Live deploys as a **single always-on Node.js container** serving the REST API, WebSocket server (`/ws`), and production-built React frontend (`frontend/dist`) from one public URL.

## Recommended Host: Railway (or Fly.io / Koyeb)

The repository already includes:
- [`Dockerfile`](../Dockerfile) — multi-stage build (React frontend → TypeScript backend → lean Node 20 runtime).
- [`railway.toml`](../railway.toml) — configures Dockerfile builds and `/api/health` healthcheck.

### Option A: Railway

1. Push this repository to GitHub.
2. In Railway, create a **New Project → Add PostgreSQL** in your preferred region.
3. Add a **New Service → Deploy from GitHub repo** in the **same region**.
4. Set environment variables on the backend service:
   - `NODE_ENV=production`
   - `PORT=3000`
   - `DATABASE_URL=${{Postgres.DATABASE_URL}}`
   - `JWT_SECRET=<generate a random 32+ char string>`
   - `JWT_EXPIRES_IN=24h`
   - `ADMIN_EMAIL=<your-admin-email>`
   - `ADMIN_PASSWORD=<strong-password>`
   - `ADMIN_NAME=Match Admin`
   - `SIM_INTERVAL_MS=2000`
5. Generate a public domain in Railway networking settings.
6. Verify:
   - `GET https://<your-domain>/api/health` → `{ "status": "ok" }`
   - `POST https://<your-domain>/api/auth/signup` → `201 { token, user }`
   - `POST https://<your-domain>/api/auth/login` → `200 { token, user }`
   - `GET https://<your-domain>/api/auth/me` with `Authorization: Bearer <token>` → `200 { user }`
   - `wss://<your-domain>/ws?matchId=demo` → `{ "type": "hello", "matchId": "demo", "lastSeq": 0 }`
   - `GET https://<your-domain>/` → renders the React status shell.

### Secret Generation

Generate a strong `JWT_SECRET` locally without printing it into git:
```bash
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
```
