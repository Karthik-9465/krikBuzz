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

async function start(): Promise<void> {
  const env = getEnv();

  // Apply pending SQL migrations and idempotent seed data before accepting traffic.
  const applied = await runMigrations();
  if (applied.length > 0) {
    console.log(`Applied migrations: ${applied.join(", ")}`);
  }
  await runSeed();

  const app = createApp({
    corsOrigin: env.CORS_ORIGIN,
    getSimulator: (matchId) => (matchId === "demo" ? demoSimulator : null),
  });
  const server = http.createServer(app);
  const ws = attachWebSocketServer(server);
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
    outboxDispatcher.stop();
    ws.close();
    server.close(async () => {
      await demoSimulator.stop();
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
