# AI Usage Log

An honest record of how AI tools were used during development of Krikbuzz Live.

| Date | Phase | Tool / Assistant | What was generated or assisted | Human review / verification |
|---|---|---|---|---|
| 2026-12-21 | Phase 1 | Antigravity (AI coding assistant) | Repository scaffolding, `backend/` TypeScript Express + `ws` + `pg` foundation, `frontend/` minimal React shell, `db/migrations/001_initial_schema.sql`, `Dockerfile`, `docker-compose.yml`, `railway.toml`, unit/contract tests, and Phase 1 docs | Pending developer walkthrough review, local/hosted Postgres setup, and live deployment verification |
| 2026-12-21 | Phase 2 | Antigravity (AI coding assistant) | `002_balls_and_outbox.sql`, pure cricket engine (`scoreboard.ts`, `types.ts`), delivery generator & advisory-lock simulator (`deliveryGenerator.ts`, `ballSimulator.ts`), matches/balls/simulate REST routes, 20 new unit & contract tests, and Phase 2 docs | Pending developer walkthrough review and real Postgres execution |
| 2026-12-21 | Phase 3 | Antigravity (AI coding assistant) | `broadcaster.ts`, `outboxDispatcher.ts`, upgraded `wsServer.ts` (`MatchRoomHub` + replay/buffering/backpressure), `frontend/src/lib/liveSocket.ts`, reconnecting banner in `App.tsx`, `scripts/loadtest.ts`, replay & outbox tests, and Phase 3 docs | Pending developer walkthrough review and live 50-client loadtest against deployed URL |
| 2026-12-21 | Phase 4 | Antigravity (AI coding assistant) | `003_predictions.sql`, `predictionScoring.ts`, `predictions.service.ts`, `predictions.routes.ts`, settlement wiring in `server.ts`, `PredictionsPanel.tsx`, `LeaderboardPanel.tsx`, `predictions.test.ts`, and Phase 4 docs | Pending developer walkthrough review and real Postgres execution |
| 2026-12-21 | Phase 5 | Antigravity (AI coding assistant) | `004_chat_messages.sql`, `moderation.ts`, `chat.service.ts`, `chat.routes.ts`, `ChatPanel.tsx`, `chat.test.ts`, and Phase 5 docs | Pending developer walkthrough review and Phase 6 live AI classifier wiring |
| 2026-12-21 | Phase 6 | Antigravity (AI coding assistant) | Multi-provider AI layer (`GroqProvider`, `OpenRouterProvider`, `AIOrchestrator`, `CommentaryService`, `AIModerationService`, `MatchTools`, `AskMatchService`, `ai.routes.ts`), `ai.test.ts`, `ask-match-eval.test.ts` (15 tests), and Phase 6 docs | Pending developer walkthrough review and live API key smoke test |
