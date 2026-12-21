import type { ModerationClassifier, ModerationResult } from "../../chat/moderation.js";
import { buildModerationUserPrompt, MODERATION_SYSTEM_PROMPT } from "../prompts/moderation.prompt.js";
import { moderationOutputSchema } from "../validators/AIResponse.schema.js";
import type { AIOrchestrator } from "./AIOrchestrator.js";

/**
 * Adapter connecting the multi-provider AIOrchestrator (Groq -> OpenRouter)
 * to Phase 5's `ModerationClassifier` interface.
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
        maxTokens: 120,
      },
      moderationOutputSchema
    );
    return res.data;
  }
}
