import { Router } from "express";
import { z } from "zod";
import { HttpError } from "../../middleware/errorHandler.js";
import { MAX_QUESTION_LENGTH } from "./constants/ai.constants.js";
import { AskMatchService } from "./services/AskMatchService.js";

const askSchema = z.object({
  question: z
    .string()
    .trim()
    .min(1, "Question is required")
    .max(MAX_QUESTION_LENGTH, `Question must be at most ${MAX_QUESTION_LENGTH} characters`),
});

export function createAiRouter(askService: AskMatchService = new AskMatchService()): Router {
  const router = Router({ mergeParams: true });

  // Required contract: POST /api/matches/:id/ask
  // Request: { "question": "..." }  Response: { "answer": "..." }
  router.post<{ id: string }>("/ask", async (req, res, next) => {
    try {
      const parsed = askSchema.safeParse(req.body);
      if (!parsed.success) {
        throw new HttpError(
          400,
          "validation_error",
          parsed.error.issues[0]?.message ?? "Invalid question"
        );
      }

      const result = await askService.answerQuestion(req.params.id, parsed.data.question);
      res.json({ answer: result.answer });
    } catch (err) {
      next(err);
    }
  });

  return router;
}
