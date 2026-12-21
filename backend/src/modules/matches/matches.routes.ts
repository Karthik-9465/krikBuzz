import { Router } from "express";
import { z } from "zod";
import { requireAuth, requireRole } from "../../middleware/auth.js";
import { HttpError } from "../../middleware/errorHandler.js";
import { pgMatchesRepository, type MatchesRepository } from "./matches.service.js";
import type { SimulatorStatus } from "../simulator/ballSimulator.js";

export interface SimulatorController {
  start(): Promise<SimulatorStatus>;
  stop(): Promise<SimulatorStatus>;
  reset(): Promise<SimulatorStatus>;
  getStatus(): SimulatorStatus;
}

const simulateSchema = z.object({
  action: z.enum(["start", "stop", "reset"]),
});

export function createMatchesRouter(options: {
  matchesRepo?: MatchesRepository;
  getSimulator?: (matchId: string) => SimulatorController | null;
} = {}): Router {
  const router = Router();
  const repo = options.matchesRepo ?? pgMatchesRepository;
  const getSimulator = options.getSimulator ?? (() => null);

  // Required contract: GET /api/matches (must include `demo`)
  router.get("/", async (_req, res, next) => {
    try {
      const matches = await repo.listMatches();
      res.json({ matches });
    } catch (err) {
      next(err);
    }
  });

  // Required contract: GET /api/matches/:id/balls?since=<seq>
  router.get("/:id/balls", async (req, res, next) => {
    try {
      const matchId = req.params.id;
      const exists = await repo.matchExists(matchId);
      if (!exists) {
        throw new HttpError(404, "match_not_found", `Match '${matchId}' not found`);
      }

      const rawSince = req.query.since;
      let since = 0;
      if (rawSince !== undefined) {
        const parsed = Number(rawSince);
        if (!Number.isInteger(parsed) || parsed < 0) {
          throw new HttpError(
            400,
            "invalid_since",
            "Query parameter 'since' must be a non-negative integer"
          );
        }
        since = parsed;
      }

      const balls = await repo.getBallsSince(matchId, since);
      res.json({ balls });
    } catch (err) {
      next(err);
    }
  });

  // Required contract: POST /api/matches/:id/simulate (admin-only)
  router.post(
    "/:id/simulate",
    requireAuth,
    requireRole("admin"),
    async (req, res, next) => {
      try {
        const matchId = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
        const parsed = simulateSchema.safeParse(req.body);
        if (!parsed.success) {
          throw new HttpError(
            400,
            "validation_error",
            "Body must contain { action: 'start' | 'stop' | 'reset' }"
          );
        }

        const sim = getSimulator(matchId);
        if (!sim) {
          throw new HttpError(
            404,
            "simulator_not_found",
            `No simulator configured for match '${matchId}'`
          );
        }

        const { action } = parsed.data;
        let status: SimulatorStatus;
        if (action === "start") {
          status = await sim.start();
        } else if (action === "stop") {
          status = await sim.stop();
        } else {
          status = await sim.reset();
        }

        res.json({ status });
      } catch (err) {
        next(err);
      }
    }
  );

  return router;
}
