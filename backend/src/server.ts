import http from "node:http";
import { getEnv } from "./config/env.js";
import { createApp } from "./app.js";
import { runMigrations } from "./db/migrate.js";
import { runSeed } from "./db/seed.js";
import { closePool } from "./db/pool.js";
import { attachWebSocketServer } from "./ws/wsServer.js";

async function start(): Promise<void> {
  const env = getEnv();

  // Apply pending SQL migrations and idempotent seed data before accepting traffic.
  const applied = await runMigrations();
  if (applied.length > 0) {
    console.log(`Applied migrations: ${applied.join(", ")}`);
  }
  await runSeed();

  const app = createApp({ corsOrigin: env.CORS_ORIGIN });
  const server = http.createServer(app);
  const ws = attachWebSocketServer(server);

  server.listen(env.PORT, "0.0.0.0", () => {
    console.log(`Krikbuzz Live server listening on port ${env.PORT} (${env.NODE_ENV})`);
  });

  const shutdown = (signal: string) => {
    console.log(`Received ${signal}, shutting down gracefully...`);
    ws.close();
    server.close(async () => {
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
