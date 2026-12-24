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
} from "../providers/AIProvider.interface.js";

export interface AIObservabilityEvent {
  feature: string;
  provider: AIProviderName;
  model: string;
  latencyMs: number;
  success: boolean;
  fallbackUsed: boolean;
  usage?: AIUsage;
  errorCategory?: string;
}

export interface AIOrchestratorOptions {
  primary: AIProvider;
  fallback?: AIProvider;
  maxRetries?: number;
  timeoutMs?: number;
  onLog?: (event: AIObservabilityEvent) => void;
}

/**
 * Provider-independent AI Orchestrator.
 * Execution policy:
 * 1. Attempt primary provider (Groq) with bounded retries on retryable errors.
 * 2. Fall back to secondary provider (OpenRouter) if primary fails retryably.
 * 3. Emit safe structured observability records (never logs API keys).
 */
export class AIOrchestrator {
  private readonly primary: AIProvider;
  private readonly fallback?: AIProvider;
  private readonly maxRetries: number;
  private readonly timeoutMs: number;
  private readonly onLog: (event: AIObservabilityEvent) => void;

  constructor(options: AIOrchestratorOptions) {
    this.primary = options.primary;
    this.fallback = options.fallback;
    this.maxRetries = options.maxRetries ?? 1;
    this.timeoutMs = options.timeoutMs ?? 5000;
    this.onLog =
      options.onLog ??
      ((evt) => {
        console.info("[ai]", JSON.stringify(evt));
      });
  }

  private async runWithFallback<T extends { provider: AIProviderName; model: string; usage?: AIUsage }>(
    feature: string,
    fn: (provider: AIProvider) => Promise<T>
  ): Promise<T> {
    const chain: Array<{ provider: AIProvider; isFallback: boolean }> = [];
    if (this.primary.isConfigured()) {
      chain.push({ provider: this.primary, isFallback: false });
    }
    if (this.fallback && this.fallback.isConfigured() && this.fallback.name !== this.primary.name) {
      chain.push({ provider: this.fallback, isFallback: true });
    }

    if (chain.length === 0) {
      throw new AIProviderError(
        this.primary.name,
        "not_configured",
        "No AI providers are configured",
        false
      );
    }

    let lastError: unknown;

    for (const step of chain) {
      const maxAttempts = step.isFallback ? 1 : 1 + this.maxRetries;

      for (let attempt = 0; attempt < maxAttempts; attempt++) {
        const startedAt = Date.now();
        try {
          const result = await fn(step.provider);
          this.onLog({
            feature,
            provider: step.provider.name,
            model: step.provider.model,
            latencyMs: Date.now() - startedAt,
            success: true,
            fallbackUsed: step.isFallback,
            usage: result.usage,
          });
          return result;
        } catch (err) {
          lastError = err;
          const isAiErr = err instanceof AIProviderError;
          const retryable = isAiErr ? err.retryable : true;
          const allowFallback = isAiErr ? err.allowFallback : true;
          this.onLog({
            feature,
            provider: step.provider.name,
            model: step.provider.model,
            latencyMs: Date.now() - startedAt,
            success: false,
            fallbackUsed: step.isFallback,
            errorCategory: isAiErr ? err.category : "network",
          });

          if (!retryable && !allowFallback) {
            throw err;
          }
          if (!retryable && allowFallback) {
            // Skip remaining retries on this provider and move immediately to fallback.
            break;
          }
        }
      }
    }

    throw lastError instanceof Error
      ? lastError
      : new Error("All configured AI providers failed");
  }

  public generate(feature: string, req: AIGenerateRequest): Promise<AIGenerateResponse> {
    return this.runWithFallback(feature, (p) =>
      p.generate({ ...req, timeoutMs: req.timeoutMs ?? this.timeoutMs })
    );
  }

  public json<T>(feature: string, req: AIGenerateRequest, schema: z.ZodType<T>) {
    return this.runWithFallback(feature, (p) =>
      p.json({ ...req, timeoutMs: req.timeoutMs ?? this.timeoutMs }, schema)
    );
  }

  public toolCall(feature: string, req: AIToolCallRequest): Promise<AIToolCallResponse> {
    return this.runWithFallback(feature, (p) =>
      p.toolCall({ ...req, timeoutMs: req.timeoutMs ?? this.timeoutMs })
    );
  }
}
