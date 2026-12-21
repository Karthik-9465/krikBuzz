import { Router } from "express";
import { z } from "zod";
import { requireAuth } from "../../middleware/auth.js";
import { createSlidingWindowRateLimiter } from "../../middleware/rateLimit.js";
import { HttpError } from "../../middleware/errorHandler.js";
import type { Broadcaster } from "../../ws/broadcaster.js";
import { createChatService, type ChatRepository } from "./chat.service.js";
import type { ModerationClassifier } from "./moderation.js";

const chatMessageSchema = z.object({
  text: z
    .string()
    .trim()
    .min(1, "Message cannot be empty")
    .max(280, "Message must be at most 280 characters"),
});

export function createChatRouter(options: {
  repo?: ChatRepository;
  broadcaster?: Broadcaster;
  classifier?: ModerationClassifier;
} = {}): Router {
  const router = Router({ mergeParams: true });
  const service = createChatService(options);

  // Required sliding-window rate limit: max 5 messages per 10 seconds per user.
  const chatRateLimiter = createSlidingWindowRateLimiter({
    windowMs: 10_000,
    maxRequests: 5,
    keyFn: (req) => `chat:${req.user?.id ?? req.ip ?? "anon"}`,
  });

  router.get<{ id: string }>("/chat", async (req, res, next) => {
    try {
      const messages = await service.listMessages(req.params.id);
      res.json({ messages });
    } catch (err) {
      next(err);
    }
  });

  // Required contract: POST /api/matches/:id/chat
  router.post<{ id: string }>(
    "/chat",
    requireAuth,
    chatRateLimiter,
    async (req, res, next) => {
      try {
        const parsed = chatMessageSchema.safeParse(req.body);
        if (!parsed.success) {
          throw new HttpError(
            400,
            "validation_error",
            parsed.error.issues[0]?.message ?? "Invalid chat message"
          );
        }

        const message = await service.postMessage({
          matchId: req.params.id,
          userId: req.user!.id,
          userName: req.user!.name,
          text: parsed.data.text,
        });

        res.status(201).json({ message });
      } catch (err) {
        if (err instanceof HttpError && err.statusCode === 422) {
          res.status(422).json({
            error: err.code,
            reason: err.message,
          });
          return;
        }
        next(err);
      }
    }
  );

  return router;
}
