import type { z } from "zod";

export type AIProviderName = "groq" | "openrouter";

export type AIErrorCategory =
  | "timeout"
  | "rate_limit"
  | "server_error"
  | "network"
  | "auth"
  | "invalid_response"
  | "not_configured";

export class AIProviderError extends Error {
  public readonly provider: AIProviderName;
  public readonly category: AIErrorCategory;
  public readonly retryable: boolean;
  public readonly allowFallback: boolean;

  constructor(
    provider: AIProviderName,
    category: AIErrorCategory,
    message: string,
    retryable: boolean,
    allowFallback?: boolean
  ) {
    super(message);
    this.provider = provider;
    this.category = category;
    this.retryable = retryable;
    this.allowFallback = allowFallback ?? retryable;
  }
}

export interface AIUsage {
  promptTokens?: number;
  completionTokens?: number;
  totalTokens?: number;
}

export interface AIGenerateRequest {
  systemPrompt: string;
  userPrompt: string;
  temperature?: number;
  maxTokens?: number;
  timeoutMs?: number;
}

export interface AIGenerateResponse {
  provider: AIProviderName;
  model: string;
  text: string;
  usage?: AIUsage;
}

export interface AIToolDefinition {
  name: string;
  description: string;
  parameters: Record<string, unknown>;
}

export interface AIToolCallRequest extends AIGenerateRequest {
  tools: AIToolDefinition[];
}

export interface AIToolCallResponse {
  provider: AIProviderName;
  model: string;
  toolName: string | null;
  arguments: Record<string, unknown>;
  fallbackText?: string;
  usage?: AIUsage;
}

export interface AIProvider {
  readonly name: AIProviderName;
  readonly model: string;
  isConfigured(): boolean;
  generate(req: AIGenerateRequest): Promise<AIGenerateResponse>;
  json<T>(req: AIGenerateRequest, schema: z.ZodType<T>): Promise<{
    provider: AIProviderName;
    model: string;
    data: T;
    usage?: AIUsage;
  }>;
  toolCall(req: AIToolCallRequest): Promise<AIToolCallResponse>;
}
