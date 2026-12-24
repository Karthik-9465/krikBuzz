import { z } from "zod";
import { AIProviderError } from "../ai/providers/AIProvider.interface.js";

export const moderationCategorySchema = z.enum([
  "safe",
  "spam",
  "harassment",
  "hate",
  "threat",
  "abuse",
]);

export type ModerationCategory = z.infer<typeof moderationCategorySchema>;

export const moderationResultSchema = z.object({
  abusive: z.boolean(),
  category: moderationCategorySchema.optional(),
  provider: z.enum(["local", "groq", "openrouter"]).optional(),
  reason: z.string().min(1).max(300),
});

export type ModerationResult = z.infer<typeof moderationResultSchema>;

export interface ModerationClassifier {
  classify(text: string): Promise<ModerationResult>;
}

/**
 * Standardized internal moderation decision structure.
 * Keeps `abusive` & `source` for backward compatibility with existing callers/tests.
 */
export interface ModerationDecision {
  decision: "allow" | "block";
  category: ModerationCategory;
  provider: "local" | "groq" | "openrouter";
  mode: "ai" | "local_degraded";
  abusive: boolean;
  source: "local" | "ai" | "local_degraded";
  reason: string;
}

const ZERO_WIDTH_REGEX = /[\u200B-\u200D\uFEFF]/g;

/**
 * Normalizes chat text for deterministic abuse matching:
 * - trims and lowercases
 * - strips zero-width obfuscation characters
 * - maps common leetspeak substitutions
 * - collapses excessive repeated whitespace
 */
export function normalizeForModeration(text: string): string {
  return text
    .replace(ZERO_WIDTH_REGEX, "")
    .toLowerCase()
    .replace(/0/g, "o")
    .replace(/1/g, "i")
    .replace(/3/g, "e")
    .replace(/4/g, "a")
    .replace(/@/g, "a")
    .replace(/\$/g, "s")
    .replace(/\s+/g, " ")
    .trim();
}

const LOCAL_ABUSE_PATTERNS: Array<{
  regex: RegExp;
  category: Exclude<ModerationCategory, "safe">;
  reason: string;
}> = [
  {
    regex: /\b(kill you|i will kill|murder you|bomb threat|shoot you|die bitch|go die|kys)\b/i,
    category: "threat",
    reason: "Contains violent threat or self-harm encouragement.",
  },
  {
    regex: /\b(nigger|faggot|retard|kike|chink)\b/i,
    category: "hate",
    reason: "Contains hate speech or derogatory slurs.",
  },
  {
    regex: /\b(idiot|moron|bastard|asshole|bitch|motherfucker|fucker|fuck you|shut the fuck up|cunt|slut|whore|loser|piece of shit|stupid fool)\b/i,
    category: "abuse",
    reason: "Contains abusive or profane language.",
  },
  {
    regex: /\b(you are pathetic|nobody wants you|kill yourself|go away forever)\b/i,
    category: "harassment",
    reason: "Contains targeted personal harassment.",
  },
  {
    regex: /(https?:\/\/\S+.*){3,}/i,
    category: "spam",
    reason: "Detected repeated link spam.",
  },
  {
    regex: /(.)\1{14,}/,
    category: "spam",
    reason: "Detected repetitive spam characters.",
  },
];

/**
 * Fast, deterministic local moderation layer.
 * Runs BEFORE any AI call and acts as a safety floor when AI providers are unavailable.
 * Deliberately allows legitimate negative cricket criticism ("worst bowling", "poor performance").
 */
export function checkLocalModerationRules(
  text: string
): { abusive: true; category: Exclude<ModerationCategory, "safe">; reason: string } | null {
  const raw = text.trim();
  const normalized = normalizeForModeration(text);

  for (const rule of LOCAL_ABUSE_PATTERNS) {
    if (rule.regex.test(raw) || rule.regex.test(normalized)) {
      return {
        abusive: true,
        category: rule.category,
        reason: rule.reason,
      };
    }
  }
  return null;
}

function logModeration(event: {
  decision: "allow" | "block";
  category: ModerationCategory;
  provider: "local" | "groq" | "openrouter";
  mode: "ai" | "local_degraded";
  latencyMs: number;
  fallbackUsed: boolean;
  errorCategory?: string;
}): void {
  // Never log API keys or private user message text.
  console.info("[moderation]", JSON.stringify(event));
}

/**
 * Layered moderation sequence:
 * 1. Deterministic local rules (fast, catches threats, slurs, abuse, harassment, spam).
 * 2. AI moderation classifier (Groq primary -> OpenRouter fallback).
 * 3. Strict Zod validation of the AI response.
 * 4. Safe `local_degraded` fallback if both AI providers fail (never claims AI approved).
 */
export async function moderateChatMessage(
  text: string,
  classifier?: ModerationClassifier
): Promise<ModerationDecision> {
  const startedAt = Date.now();
  const localHit = checkLocalModerationRules(text);
  if (localHit) {
    const decision: ModerationDecision = {
      decision: "block",
      category: localHit.category,
      provider: "local",
      mode: "local_degraded",
      abusive: true,
      source: "local",
      reason: localHit.reason,
    };
    logModeration({
      decision: decision.decision,
      category: decision.category,
      provider: decision.provider,
      mode: decision.mode,
      latencyMs: Date.now() - startedAt,
      fallbackUsed: false,
    });
    return decision;
  }

  if (!classifier) {
    const decision: ModerationDecision = {
      decision: "allow",
      category: "safe",
      provider: "local",
      mode: "local_degraded",
      abusive: false,
      source: "local_degraded",
      reason: "Passed local rules (AI moderation unavailable — degraded mode).",
    };
    logModeration({
      decision: decision.decision,
      category: decision.category,
      provider: decision.provider,
      mode: decision.mode,
      latencyMs: Date.now() - startedAt,
      fallbackUsed: true,
      errorCategory: "not_configured",
    });
    return decision;
  }

  try {
    const raw = await classifier.classify(text);
    const parsed = moderationResultSchema.safeParse(raw);
    if (!parsed.success) {
      const decision: ModerationDecision = {
        decision: "allow",
        category: "safe",
        provider: "local",
        mode: "local_degraded",
        abusive: false,
        source: "local_degraded",
        reason: "Passed local rules (AI moderation output invalid — degraded mode).",
      };
      logModeration({
        decision: decision.decision,
        category: decision.category,
        provider: decision.provider,
        mode: decision.mode,
        latencyMs: Date.now() - startedAt,
        fallbackUsed: true,
        errorCategory: "invalid_response",
      });
      return decision;
    }

    const provider = parsed.data.provider ?? "groq";
    const category: ModerationCategory =
      parsed.data.category ?? (parsed.data.abusive ? "abuse" : "safe");
    const decision: ModerationDecision = {
      decision: parsed.data.abusive ? "block" : "allow",
      category,
      provider,
      mode: "ai",
      abusive: parsed.data.abusive,
      source: "ai",
      reason: parsed.data.reason,
    };
    logModeration({
      decision: decision.decision,
      category: decision.category,
      provider: decision.provider,
      mode: decision.mode,
      latencyMs: Date.now() - startedAt,
      fallbackUsed: provider === "openrouter",
    });
    return decision;
  } catch (err) {
    const errorCategory =
      err instanceof AIProviderError ? err.category : "provider_error";
    const decision: ModerationDecision = {
      decision: "allow",
      category: "safe",
      provider: "local",
      mode: "local_degraded",
      abusive: false,
      source: "local_degraded",
      reason: "Passed local rules (AI moderation unavailable — degraded mode).",
    };
    logModeration({
      decision: decision.decision,
      category: decision.category,
      provider: decision.provider,
      mode: decision.mode,
      latencyMs: Date.now() - startedAt,
      fallbackUsed: true,
      errorCategory,
    });
    return decision;
  }
}
