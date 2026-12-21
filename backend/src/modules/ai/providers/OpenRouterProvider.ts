import type { z } from "zod";
import {
  AIProviderError,
  type AIGenerateRequest,
  type AIGenerateResponse,
  type AIProvider,
  type AIProviderName,
  type AIToolCallRequest,
  type AIToolCallResponse,
  type AIUsage,
} from "./AIProvider.interface.js";
import { callOpenAICompatible } from "./GroqProvider.js";

function mapUsage(usage?: {
  prompt_tokens?: number;
  completion_tokens?: number;
  total_tokens?: number;
}): AIUsage | undefined {
  if (!usage) return undefined;
  return {
    promptTokens: usage.prompt_tokens,
    completionTokens: usage.completion_tokens,
    totalTokens: usage.total_tokens,
  };
}

function parseJsonSafe(raw: string): unknown {
  const trimmed = raw.trim().replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/, "");
  return JSON.parse(trimmed);
}

/**
 * OpenRouter fallback provider adapter.
 */
export class OpenRouterProvider implements AIProvider {
  public readonly name: AIProviderName = "openrouter";
  public readonly model: string;
  private readonly apiKey: string;
  private readonly defaultTimeoutMs: number;
  private readonly endpoint = "https://openrouter.ai/api/v1/chat/completions";

  constructor(options: { apiKey: string; model: string; timeoutMs?: number }) {
    this.apiKey = options.apiKey;
    this.model = options.model;
    this.defaultTimeoutMs = options.timeoutMs ?? 5000;
  }

  public isConfigured(): boolean {
    return Boolean(this.apiKey && this.model);
  }

  public async generate(req: AIGenerateRequest): Promise<AIGenerateResponse> {
    const data = await callOpenAICompatible({
      provider: this.name,
      endpoint: this.endpoint,
      apiKey: this.apiKey,
      model: this.model,
      timeoutMs: req.timeoutMs ?? this.defaultTimeoutMs,
      extraHeaders: { "X-Title": "Krikbuzz Live" },
      body: {
        messages: [
          { role: "system", content: req.systemPrompt },
          { role: "user", content: req.userPrompt },
        ],
        temperature: req.temperature ?? 0.2,
        max_tokens: req.maxTokens ?? 180,
      },
    });

    const text = data.choices?.[0]?.message?.content?.trim();
    if (!text) {
      throw new AIProviderError(this.name, "invalid_response", "Empty completion", true);
    }

    return {
      provider: this.name,
      model: this.model,
      text,
      usage: mapUsage(data.usage),
    };
  }

  public async json<T>(
    req: AIGenerateRequest,
    schema: z.ZodType<T>
  ): Promise<{ provider: AIProviderName; model: string; data: T; usage?: AIUsage }> {
    const data = await callOpenAICompatible({
      provider: this.name,
      endpoint: this.endpoint,
      apiKey: this.apiKey,
      model: this.model,
      timeoutMs: req.timeoutMs ?? this.defaultTimeoutMs,
      extraHeaders: { "X-Title": "Krikbuzz Live" },
      body: {
        messages: [
          { role: "system", content: req.systemPrompt },
          { role: "user", content: req.userPrompt },
        ],
        temperature: req.temperature ?? 0.1,
        max_tokens: req.maxTokens ?? 220,
        response_format: { type: "json_object" },
      },
    });

    const raw = data.choices?.[0]?.message?.content;
    if (!raw) {
      throw new AIProviderError(this.name, "invalid_response", "Empty JSON completion", true);
    }

    let parsed: unknown;
    try {
      parsed = parseJsonSafe(raw);
    } catch {
      throw new AIProviderError(this.name, "invalid_response", "Malformed JSON output", true);
    }

    const validated = schema.safeParse(parsed);
    if (!validated.success) {
      throw new AIProviderError(
        this.name,
        "invalid_response",
        `JSON failed schema validation: ${validated.error.issues[0]?.message ?? "invalid"}`,
        true
      );
    }

    return {
      provider: this.name,
      model: this.model,
      data: validated.data,
      usage: mapUsage(data.usage),
    };
  }

  public async toolCall(req: AIToolCallRequest): Promise<AIToolCallResponse> {
    const data = await callOpenAICompatible({
      provider: this.name,
      endpoint: this.endpoint,
      apiKey: this.apiKey,
      model: this.model,
      timeoutMs: req.timeoutMs ?? this.defaultTimeoutMs,
      extraHeaders: { "X-Title": "Krikbuzz Live" },
      body: {
        messages: [
          { role: "system", content: req.systemPrompt },
          { role: "user", content: req.userPrompt },
        ],
        temperature: req.temperature ?? 0,
        max_tokens: req.maxTokens ?? 200,
        tools: req.tools.map((t) => ({
          type: "function",
          function: {
            name: t.name,
            description: t.description,
            parameters: t.parameters,
          },
        })),
        tool_choice: "auto",
      },
    });

    const msg = data.choices?.[0]?.message;
    const call = msg?.tool_calls?.[0]?.function;
    if (!call?.name) {
      return {
        provider: this.name,
        model: this.model,
        toolName: null,
        arguments: {},
        fallbackText: msg?.content ?? undefined,
        usage: mapUsage(data.usage),
      };
    }

    let args: Record<string, unknown> = {};
    if (call.arguments) {
      try {
        args = JSON.parse(call.arguments) as Record<string, unknown>;
      } catch {
        throw new AIProviderError(
          this.name,
          "invalid_response",
          "Malformed tool call JSON arguments",
          true
        );
      }
    }

    return {
      provider: this.name,
      model: this.model,
      toolName: call.name,
      arguments: args,
      usage: mapUsage(data.usage),
    };
  }
}
