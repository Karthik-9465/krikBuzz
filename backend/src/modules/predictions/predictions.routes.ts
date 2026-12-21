import { Router } from "express";
import { z } from "zod";
import { requireAuth } from "../../middleware/auth.js";
import { HttpError } from "../../middleware/errorHandler.js";
import { ALLOWED_BUCKETS } from "./predictionScoring.js";
import {
  createPredictionsService,
  pgPredictionsRepository,
  type PredictionsRepository,
} from "./predictions.service.js";
import type { Broadcaster } from "../../ws/broadcaster.js";

const predictionSchema = z.object({
  innings: z.union([z.literal(1), z.literal(2)]),
  over: z.number().int().min(1).max(50),
  bucket: z.enum(ALLOWED_BUCKETS),
});

export function createPredictionsRouter(options: {
  repo?: PredictionsRepository;
  broadcaster?: Broadcaster;
} = {}): Router {
  const router = Router({ mergeParams: true });
  const service = createPredictionsService(
    options.repo ?? pgPredictionsRepository,
    options.broadcaster
  );

  // Required contract: POST /api/matches/:id/predictions
  router.post("/predictions", requireAuth, async (req, res, next) => {
    try {
      const matchId = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
      const parsed = predictionSchema.safeParse(req.body);
      if (!parsed.success) {
        throw new HttpError(
          400,
          "validation_error",
          parsed.error.issues[0]?.message ?? "Invalid prediction input"
        );
      }

      const prediction = await service.submitPrediction({
        matchId,
        userId: req.user!.id,
        innings: parsed.data.innings,
        over: parsed.data.over,
        bucket: parsed.data.bucket,
      });

      res.status(201).json({ prediction });
    } catch (err) {
      next(err);
    }
  });

  // Required contract: GET /api/matches/:id/leaderboard
  // Returns [{ userId, name, points, correct, predictions }] sorted descending by points.
  router.get<{ id: string }>("/leaderboard", async (req, res, next) => {
    try {
      const matchId = req.params.id;
      const entries = await service.getLeaderboard(matchId);
      res.json(entries);
    } catch (err) {
      next(err);
    }
  });

  return router;
}
