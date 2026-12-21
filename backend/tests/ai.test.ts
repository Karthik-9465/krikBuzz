import { describe, it, expect } from "vitest";
import {
  AIProviderError,
  type AIProvider,
  type AIProviderName,
} from "../src/modules/ai/providers/AIProvider.interface.js";
import {
  AIOrchestrator,
  type AIObservabilityEvent,
} from "../src/modules/ai/services/AIOrchestrator.js";
import {
  buildTemplateCommentary,
  CommentaryService,
  validateCommentaryGrounding,
} from "../src/modules/ai/services/CommentaryService.js";
import { computeScoreboard } from "../src/modules/cricket/scoreboard.js";
import type { BallRecord } from "../src/modules/cricket/types.js";
import type { MatchEvent } from "../src/ws/broadcaster.js";

function makeStubProvider(
  name: AIProviderName,
  model: string,
  behavior: {
    configured?: boolean;
    jsonImpl?: () => Promise<unknown>;
  }
): AIProvider {
  return {
    name,
    model,
    isConfigured: () => behavior.configured ?? true,
    async generate() {
      return { provider: name, model, text: "ok" };
    },
    async json() {
      const data = behavior.jsonImpl ? await behavior.jsonImpl() : { text: "ok" };
      return { provider: name, model, data: data as never };
    },
    async toolCall() {
      return { provider: name, model, toolName: null, arguments: {} };
    },
  };
}

const sampleBall: BallRecord = {
  matchId: "demo",
  seq: 10,
  cycle: 1,
  innings: 1,
  over: 2,
  ballInOver: 4,
  isLegal: true,
  batter: "V. Kohli",
  bowler: "P. Cummins",
  runsBat: 4,
  extras: 0,
  extraType: null,
  wicket: false,
  wicketType: null,
  dismissed: null,
  createdAt: "2026-12-21T00:00:00.000Z",
};

const sampleScoreboard = computeScoreboard([sampleBall]);

describe("AIOrchestrator — Groq primary & OpenRouter fallback", () => {
  it("uses Groq primary when healthy without touching OpenRouter", async () => {
    const logs: AIObservabilityEvent[] = [];
    let openrouterCalled = false;

    const groq = makeStubProvider("groq", "llama-3.3-70b-versatile", {
      jsonImpl: async () => ({ text: "Kohli drives Cummins for 4 runs, score moves to 4." }),
    });
    const openrouter = makeStubProvider("openrouter", "meta-llama/llama-3.3-70b", {
      jsonImpl: async () => {
        openrouterCalled = true;
        return { text: "fallback" };
      },
    });

    const orch = new AIOrchestrator({
      primary: groq,
      fallback: openrouter,
      maxRetries: 1,
      onLog: (e) => logs.push(e),
    });

    const res = await orch.json("commentary", { systemPrompt: "s", userPrompt: "u" }, {
      safeParse: (v: unknown) => ({ success: true as const, data: v }),
    } as never);

    expect(res.provider).toBe("groq");
    expect(openrouterCalled).toBe(false);
    expect(logs).toHaveLength(1);
    expect(logs[0].fallbackUsed).toBe(false);
  });

  it("falls back to OpenRouter when Groq fails with retryable error", async () => {
    const logs: AIObservabilityEvent[] = [];
    const groq = makeStubProvider("groq", "groq-model", {
      jsonImpl: async () => {
        throw new AIProviderError("groq", "rate_limit", "429", true);
      },
    });
    const openrouter = makeStubProvider("openrouter", "openrouter-model", {
      jsonImpl: async () => ({ text: "From fallback" }),
    });

    const orch = new AIOrchestrator({
      primary: groq,
      fallback: openrouter,
      maxRetries: 1,
      onLog: (e) => logs.push(e),
    });

    const res = await orch.json("commentary", { systemPrompt: "s", userPrompt: "u" }, {
      safeParse: (v: unknown) => ({ success: true as const, data: v }),
    } as never);

    expect(res.provider).toBe("openrouter");
    expect(logs.some((l) => l.provider === "groq" && !l.success)).toBe(true);
    expect(logs.some((l) => l.provider === "openrouter" && l.success && l.fallbackUsed)).toBe(true);
  });

  it("fails cleanly when both providers are unavailable", async () => {
    const groq = makeStubProvider("groq", "g", {
      jsonImpl: async () => {
        throw new AIProviderError("groq", "timeout", "timeout", true);
      },
    });
    const openrouter = makeStubProvider("openrouter", "o", {
      jsonImpl: async () => {
        throw new AIProviderError("openrouter", "server_error", "503", true);
      },
    });

    const orch = new AIOrchestrator({
      primary: groq,
      fallback: openrouter,
      maxRetries: 0,
      onLog: () => {},
    });

    await expect(
      orch.json("commentary", { systemPrompt: "s", userPrompt: "u" }, {
        safeParse: (v: unknown) => ({ success: true as const, data: v }),
      } as never)
    ).rejects.toThrow(/503/);
  });
});

describe("CommentaryService — grounding & deterministic fallback", () => {
  it("rejects hallucinated numeric claims in AI commentary", () => {
    expect(
      validateCommentaryGrounding(
        "Kohli slams 4 runs off Cummins; India reach 4/0.",
        sampleBall,
        sampleScoreboard
      )
    ).toBe(true);

    // 99 and 150 do NOT exist in ball/scoreboard facts.
    expect(
      validateCommentaryGrounding(
        "Kohli reaches his 99th run as India hit 150!",
        sampleBall,
        sampleScoreboard
      )
    ).toBe(false);
  });

  it("falls back to template commentary when AI hallucinates a number", async () => {
    const saved: Array<{ seq: number; text: string; source: string }> = [];
    const broadcasts: MatchEvent[] = [];

    const hallucinatingOrch = new AIOrchestrator({
      primary: makeStubProvider("groq", "g", {
        jsonImpl: async () => ({
          text: "Kohli brings up a blistering 100 in 25 balls!",
        }),
      }),
      maxRetries: 0,
      onLog: () => {},
    });

    const service = new CommentaryService({
      orchestrator: hallucinatingOrch,
      repo: {
        async saveCommentary(item) {
          saved.push(item);
        },
      },
      broadcaster: {
        publish(_id, evt) {
          broadcasts.push(evt);
        },
      },
    });

    const out = await service.processBall(sampleBall, sampleScoreboard);
    expect(out.source).toBe("template");
    expect(out.text).toBe(buildTemplateCommentary(sampleBall, sampleScoreboard));
    expect(saved[0].source).toBe("template");
    expect(broadcasts[0].type).toBe("commentary");
  });

  it("saves and broadcasts AI commentary when grounded", async () => {
    const broadcasts: MatchEvent[] = [];
    const goodOrch = new AIOrchestrator({
      primary: makeStubProvider("groq", "g", {
        jsonImpl: async () => ({
          text: "Kohli drives Cummins cleanly for 4 runs, moving to 4/0.",
        }),
      }),
      maxRetries: 0,
      onLog: () => {},
    });

    const service = new CommentaryService({
      orchestrator: goodOrch,
      repo: { async saveCommentary() {} },
      broadcaster: { publish: (_id, evt) => void broadcasts.push(evt) },
    });

    const out = await service.processBall(sampleBall, sampleScoreboard);
    expect(out.source).toBe("ai");
    expect(broadcasts[0].text).toContain("Kohli drives Cummins");
  });
});
