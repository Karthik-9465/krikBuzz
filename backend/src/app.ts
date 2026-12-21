import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import express, { type Express } from "express";
import cors from "cors";
import helmet from "helmet";
import { healthRouter } from "./modules/health/health.routes.js";
import { createAuthRouter } from "./modules/auth/auth.routes.js";
import type { AuthRepository } from "./modules/auth/auth.service.js";
import {
  createMatchesRouter,
  type SimulatorController,
} from "./modules/matches/matches.routes.js";
import type { MatchesRepository } from "./modules/matches/matches.service.js";
import { createPredictionsRouter } from "./modules/predictions/predictions.routes.js";
import type { PredictionsRepository } from "./modules/predictions/predictions.service.js";
import { createChatRouter } from "./modules/chat/chat.routes.js";
import type { ChatRepository } from "./modules/chat/chat.service.js";
import type { ModerationClassifier } from "./modules/chat/moderation.js";
import { createAiRouter } from "./modules/ai/ai.routes.js";
import type { AskMatchService } from "./modules/ai/services/AskMatchService.js";
import type { Broadcaster } from "./ws/broadcaster.js";
import { requireAuth, requireRole } from "./middleware/auth.js";
import { errorHandler, notFoundHandler } from "./middleware/errorHandler.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

export interface CreateAppOptions {
  authRepo?: AuthRepository;
  matchesRepo?: MatchesRepository;
  predictionsRepo?: PredictionsRepository;
  chatRepo?: ChatRepository;
  moderationClassifier?: ModerationClassifier;
  askMatchService?: AskMatchService;
  broadcaster?: Broadcaster;
  getSimulator?: (matchId: string) => SimulatorController | null;
  corsOrigin?: string;
}

export function createApp(options: CreateAppOptions = {}): Express {
  const app = express();

  // Security headers with CSP relaxed enough for Vite-built static assets & WS.
  app.use(
    helmet({
      contentSecurityPolicy: false,
    })
  );

  // Configure CORS only when explicit origins are provided.
  const allowedOrigins = (options.corsOrigin ?? "")
    .split(",")
    .map((o) => o.trim())
    .filter(Boolean);

  if (allowedOrigins.length > 0) {
    app.use(
      cors({
        origin: allowedOrigins,
        credentials: true,
      })
    );
  }

  // Request body size limit to defend against oversized payloads.
  app.use(express.json({ limit: "64kb" }));

  // Public & authenticated API routes.
  app.use("/api/health", healthRouter);
  app.use("/api/auth", createAuthRouter(options.authRepo));
  app.use(
    "/api/matches",
    createMatchesRouter({
      matchesRepo: options.matchesRepo,
      getSimulator: options.getSimulator,
    })
  );
  app.use(
    "/api/matches/:id",
    createPredictionsRouter({
      repo: options.predictionsRepo,
      broadcaster: options.broadcaster,
    })
  );
  app.use(
    "/api/matches/:id",
    createChatRouter({
      repo: options.chatRepo,
      broadcaster: options.broadcaster,
      classifier: options.moderationClassifier,
    })
  );
  app.use("/api/matches/:id", createAiRouter(options.askMatchService));

  // Admin-only verification endpoint for Phase 1 RBAC checks.
  app.get("/api/admin/status", requireAuth, requireRole("admin"), (_req, res) => {
    res.json({ status: "ok", role: "admin" });
  });

  // Unknown API routes return consistent JSON 404 (not the SPA index.html).
  app.use("/api", notFoundHandler);

  // Serve production-built React frontend from the same Node.js service.
  const frontendDistPath = path.resolve(__dirname, "../../frontend/dist");
  if (fs.existsSync(frontendDistPath)) {
    app.use(express.static(frontendDistPath));
    app.get("*", (_req, res) => {
      res.sendFile(path.join(frontendDistPath, "index.html"));
    });
  } else {
    app.use(notFoundHandler);
  }

  // Centralized error handler must be registered last.
  app.use(errorHandler);

  return app;
}
