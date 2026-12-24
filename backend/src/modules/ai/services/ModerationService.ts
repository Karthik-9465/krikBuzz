import type { ModerationClassifier, ModerationResult } from "../../chat/moderation.js";
import { buildModerationUserPrompt, MODERATION_SYSTEM_PROMPT } from "../prompts/moderation.prompt.js";
import { moderationOutputSchema } from "../validators/AIResponse.schema.js";
import type { AIOrchestrator } from "./AIOrchestrator.js";

/**
 * Adapter connecting the multi-provider AIOrchestrator (Groq -> OpenRouter)
 * to `ModerationClassifier`.
 * Uses maxTokens=350 so reasoning models (e.g. openai/gpt-oss-120b) never
 * starve the JSON completion content.
 */
export class AIModerationService implements ModerationClassifier {
  private readonly orchestrator: AIOrchestrator;

  constructor(orchestrator: AIOrchestrator) {
    this.orchestrator = orchestrator;
  }

  public async classify(text: string): Promise<ModerationResult> {
    const res = await this.orchestrator.json(
      "moderation",
      {
        systemPrompt: MODERATION_SYSTEM_PROMPT,
        userPrompt: buildModerationUserPrompt(text),
        temperature: 0,
        maxTokens: 350,
      },
      moderationOutputSchema
    );
    return {
      abusive: res.data.abusive,
      category: res.data.category ?? (res.data.abusive ? "abuse" : "safe"),
      reason: res.data.reason,
      provider: res.provider,
    };
  }
}
