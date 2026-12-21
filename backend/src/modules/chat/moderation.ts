import { z } from "zod";

export const moderationResultSchema = z.object({
  abusive: z.boolean(),
  reason: z.string().min(1).max(300),
});

export type ModerationResult = z.infer<typeof moderationResultSchema>;

export interface ModerationClassifier {
  classify(text: string): Promise<ModerationResult>;
}

export interface ModerationDecision extends ModerationResult {
  source: "local" | "ai" | "local_degraded";
}

const LOCAL_ABUSE_PATTERNS: Array<{ regex: RegExp; reason: string }> = [
  {
    regex: /\b(kill you|i will kill|murder you|bomb threat|shoot you|die bitch|go die)\b/i,
    reason: "Contains violent threat or self-harm encouragement.",
  },
  {
    regex: /\b(idiot|moron|bastard|asshole|bitch|motherfucker|fucker|fuck you|shut the fuck up|cunt|slut|whore)\b/i,
    reason: "Contains abusive or profane language.",
  },
  {
    regex: /\b(nigger|faggot|retard|kike|chink)\b/i,
    reason: "Contains hate speech or derogatory slurs.",
  },
  {
    regex: /(https?:\/\/\S+.*){3,}/i,
    reason: "Detected repeated link spam.",
  },
  {
    regex: /(.)\1{14,}/,
    reason: "Detected repetitive spam characters.",
  },
];

/**
 * Fast, deterministic local moderation layer.
 * Runs BEFORE any AI call and acts as a safety floor when AI providers are unavailable.
 */
export function checkLocalModerationRules(text: string): ModerationResult | null {
  const normalized = text.trim();
  for (const rule of LOCAL_ABUSE_PATTERNS) {
    if (rule.regex.test(normalized)) {
      return { abusive: true, reason: rule.reason };
    }
  }
  return null;
}

/**
 * Runs the moderation sequence:
 * 1. Deterministic local rules first (fast, catches obvious threats/abuse/spam).
 * 2. AI moderation classifier (Groq primary / OpenRouter fallback in Phase 6).
 * 3. Validates AI output strictly against Zod schema.
 * 4. If AI is unavailable, falls back to documented `local_degraded` mode
 *    (logs degraded state and NEVER claims AI approved the message).
 */
export async function moderateChatMessage(
  text: string,
  classifier?: ModerationClassifier
): Promise<ModerationDecision> {
  const localHit = checkLocalModerationRules(text);
  if (localHit) {
    return { ...localHit, source: "local" };
  }

  if (!classifier) {
    console.warn("Moderation running in local_degraded mode (no AI classifier configured).");
    return {
      abusive: false,
      reason: "Passed local rules (AI moderation unavailable — degraded mode).",
      source: "local_degraded",
    };
  }

  try {
    const raw = await classifier.classify(text);
    const parsed = moderationResultSchema.safeParse(raw);
    if (!parsed.success) {
      console.warn("AI moderation returned invalid schema; falling back to local_degraded mode.");
      return {
        abusive: false,
        reason: "Passed local rules (AI moderation output invalid — degraded mode).",
        source: "local_degraded",
      };
    }
    return { ...parsed.data, source: "ai" };
  } catch (err) {
    console.warn("AI moderation unavailable; falling back to local_degraded mode:", err);
    return {
      abusive: false,
      reason: "Passed local rules (AI moderation unavailable — degraded mode).",
      source: "local_degraded",
    };
  }
}
