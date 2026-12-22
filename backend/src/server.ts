import http from "node:http";
import { getEnv } from "./config/env.js";
import { createApp } from "./app.js";
import { runMigrations } from "./db/migrate.js";
import { runSeed } from "./db/seed.js";
import { closePool } from "./db/pool.js";
import { attachWebSocketServer } from "./ws/wsServer.js";
import { OutboxDispatcher } from "./ws/outboxDispatcher.js";
import { BallSimulator } from "./modules/simulator/ballSimulator.js";
import {
  createPredictionsService,
  pgPredictionsRepository,
} from "./modules/predictions/predictions.service.js";
import { computeScoreboard } from "./modules/cricket/scoreboard.js";
import { GroqProvider } from "./modules/ai/providers/GroqProvider.js";
import { OpenRouterProvider } from "./modules/ai/providers/OpenRouterProvider.js";
import { AIOrchestrator } from "./modules/ai/services/AIOrchestrator.js";
import { CommentaryService } from "./modules/ai/services/CommentaryService.js";
import { AIModerationService } from "./modules/ai/services/ModerationService.js";
import { AskMatchService } from "./modules/ai/services/AskMatchService.js";
import { pgMatchToolsDataSource } from "./modules/ai/services/MatchTools.js";

async function start(): Promise<void> {
  const env = getEnv();

  // Apply pending SQL migrations and idempotent seed data before accepting traffic.
  const applied = await runMigrations();
  if (applied.length > 0) {
    console.log(`Applied migrations: ${applied.join(", ")}`);
  }
  await runSeed();

  const groq = new GroqProvider({
    apiKey: env.GROQ_API_KEY,
    model: env.GROQ_MODEL,
    timeoutMs: env.AI_TIMEOUT_MS,
  });
  const openrouter = new OpenRouterProvider({
    apiKey: env.OPENROUTER_API_KEY,
    model: env.OPENROUTER_MODEL,
    timeoutMs: env.AI_TIMEOUT_MS,
  });
  const primary = env.AI_PRIMARY_PROVIDER === "openrouter" ? openrouter : groq;
  const fallback = env.AI_FALLBACK_PROVIDER === "groq" ? groq : openrouter;

  const aiOrchestrator = new AIOrchestrator({
    primary,
    fallback,
    maxRetries: env.AI_MAX_RETRIES,
    timeoutMs: env.AI_TIMEOUT_MS,
  });
  const moderationClassifier = new AIModerationService(aiOrchestrator);
  const askMatchService = new AskMatchService({
    dataSource: pgMatchToolsDataSource,
    orchestrator: aiOrchestrator,
  });

  let commentaryService: CommentaryService | null = null;

  const server = http.createServer();
  const ws = attachWebSocketServer(server);
  const app = createApp({
    corsOrigin: env.CORS_ORIGIN,
    broadcaster: ws.hub,
    moderationClassifier,
    askMatchService,
    getSimulator: (matchId) => (matchId === "demo" ? demoSimulator : null),
  });
  server.on("request", app);
  commentaryService = new CommentaryService({
    orchestrator: aiOrchestrator,
    broadcaster: ws.hub,
  });
  const outboxDispatcher = new OutboxDispatcher({
    broadcaster: ws.hub,
    pollIntervalMs: 250,
  });
  const predictionsService = createPredictionsService(pgPredictionsRepository, ws.hub);

  const demoSimulator = new BallSimulator({
    matchId: "demo",
    intervalMs: env.SIM_INTERVAL_MS,
    onBallCommitted: (ball) => {
      // Trigger low-latency drain right after commit; interval poll acts as safety net.
      void outboxDispatcher.drainOnce();
      void predictionsService.settleAfterBall(ball).catch((err) => {
        console.error("Prediction settlement failed:", err);
      });
      // Enqueue commentary asynchronously so live ball delivery NEVER waits for AI.
      void pgMatchToolsDataSource
        .getMatchCycleBalls(ball.matchId)
        .then((data) => {
          if (!data || !commentaryService) return;
          const sb = computeScoreboard(data.balls, {
            cycle: ball.cycle,
            innings: ball.innings,
          });
          commentaryService.enqueue(ball, sb);
        })
        .catch(() => {
          // Live feed remains unaffected if commentary context read fails.
        });
    },
  });

  server.listen(env.PORT, "0.0.0.0", async () => {
    console.log(`Krikbuzz Live server listening on port ${env.PORT} (${env.NODE_ENV})`);
    outboxDispatcher.start();
    // Start always-live demo simulator (protected by PostgreSQL advisory lock).
    try {
      const simStatus = await demoSimulator.start();
      console.log(
        `Demo simulator status: running=${simStatus.running}, hasLock=${simStatus.hasLock}, cycle=${simStatus.cycle}, lastSeq=${simStatus.lastSeq}`
      );
    } catch (err) {
      console.error("Failed to start demo simulator:", err);
    }
  });

  const shutdown = (signal: string) => {
    console.log(`Received ${signal}, shutting down gracefully...`);
    // Stop producers first so no new DB transactions start while connections drain.
    outboxDispatcher.stop();
    const simStopPromise = demoSimulator.stop();
    ws.close();
    server.close(async () => {
      await simStopPromise;
      await closePool();
      process.exit(0);
    });
    // Safety exit if connections hang.
    setTimeout(() => process.exit(1), 10_000).unref();
  };

  process.on("SIGTERM", () => shutdown("SIGTERM"));
  process.on("SIGINT", () => shutdown("SIGINT"));
}

start().catch((err) => {
  console.error("Fatal startup error:", err);
  process.exit(1);
});
