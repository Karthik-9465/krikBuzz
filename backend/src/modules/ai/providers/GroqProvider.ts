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

interface OpenAIChatCompletion {
  choices?: Array<{
    message?: {
      content?: string | null;
      tool_calls?: Array<{
        function?: {
          name?: string;
          arguments?: string;
        };
      }>;
    };
  }>;
  usage?: {
    prompt_tokens?: number;
    completion_tokens?: number;
    total_tokens?: number;
  };
}

function mapUsage(usage?: OpenAIChatCompletion["usage"]): AIUsage | undefined {
  if (!usage) return undefined;
  return {
    promptTokens: usage.prompt_tokens,
    completionTokens: usage.completion_tokens,
    totalTokens: usage.total_tokens,
  };
}

export function extractJsonObject(raw: string): unknown {
  const trimmed = raw.trim();
  // Strip optional markdown code fences if a model wraps JSON.
  const unfenced = trimmed.replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/, "");
  try {
    return JSON.parse(unfenced);
  } catch {
    // Fallback: extract the first JSON object block from surrounding prose.
    const start = unfenced.indexOf("{");
    const end = unfenced.lastIndexOf("}");
    if (start !== -1 && end > start) {
      return JSON.parse(unfenced.slice(start, end + 1));
    }
    throw new SyntaxError("No valid JSON object found in completion");
  }
}

/**
 * Shared adapter helper for OpenAI-compatible chat completion APIs (Groq & OpenRouter).
 */
export async function callOpenAICompatible(options: {
  provider: AIProviderName;
  endpoint: string;
  apiKey: string;
  model: string;
  extraHeaders?: Record<string, string>;
  body: Record<string, unknown>;
  timeoutMs: number;
}): Promise<OpenAIChatCompletion> {
  if (!options.apiKey || !options.model) {
    throw new AIProviderError(
      options.provider,
      "not_configured",
      `${options.provider} API key or model is not configured`,
      true
    );
  }

  let response: Response;
  try {
    response = await fetch(options.endpoint, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${options.apiKey}`,
        ...(options.extraHeaders ?? {}),
      },
      body: JSON.stringify({ model: options.model, ...options.body }),
      signal: AbortSignal.timeout(options.timeoutMs),
    });
  } catch (err) {
    if (err instanceof DOMException && err.name === "TimeoutError") {
      throw new AIProviderError(
        options.provider,
        "timeout",
        `${options.provider} request timed out after ${options.timeoutMs}ms`,
        true
      );
    }
    throw new AIProviderError(
      options.provider,
      "network",
      `${options.provider} network error`,
      true
    );
  }

  if (response.status === 429) {
    throw new AIProviderError(
      options.provider,
      "rate_limit",
      `${options.provider} rate limited`,
      true
    );
  }
  if (response.status === 401 || response.status === 403) {
    // Do not retry bad credentials on the same provider; allow immediate fallback.
    throw new AIProviderError(
      options.provider,
      "auth",
      `${options.provider} authentication failed`,
      false,
      true
    );
  }
  if (response.status >= 500) {
    throw new AIProviderError(
      options.provider,
      "server_error",
      `${options.provider} server error (${response.status})`,
      true,
      true
    );
  }
  if (!response.ok) {
    // Do not waste retries on permanent 4xx (e.g., 400 json_validate_failed);
    // fall back immediately to the secondary provider.
    throw new AIProviderError(
      options.provider,
      "invalid_response",
      `${options.provider} rejected request (${response.status})`,
      false,
      true
    );
  }

  return (await response.json()) as OpenAIChatCompletion;
}

export class GroqProvider implements AIProvider {
  public readonly name: AIProviderName = "groq";
  public readonly model: string;
  private readonly apiKey: string;
  private readonly defaultTimeoutMs: number;
  private readonly endpoint = "https://api.groq.com/openai/v1/chat/completions";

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
      parsed = extractJsonObject(raw);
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
