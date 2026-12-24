import { z } from "zod";
import { MATCH_TOOL_NAMES } from "../constants/ai.constants.js";

export const commentaryOutputSchema = z.object({
  text: z.string().trim().min(5).max(240),
});

export const moderationCategorySchema = z.enum([
  "safe",
  "spam",
  "harassment",
  "hate",
  "threat",
  "abuse",
]);

export const moderationOutputSchema = z.object({
  abusive: z.boolean(),
  category: moderationCategorySchema.optional(),
  reason: z.string().trim().min(1).max(300),
});

export const toolSelectionSchema = z.object({
  tool: z.enum(MATCH_TOOL_NAMES),
  args: z
    .object({
      innings: z.union([z.literal(1), z.literal(2)]).optional(),
      over: z.number().int().min(1).max(50).optional(),
      batter: z.string().trim().min(1).max(80).optional(),
      bowler: z.string().trim().min(1).max(80).optional(),
      n: z.number().int().min(1).max(20).optional(),
    })
    .default({}),
});

export const groundedAnswerSchema = z.object({
  answer: z.string().trim().min(3).max(500),
});
