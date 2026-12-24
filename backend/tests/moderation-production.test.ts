import { describe, it, expect } from "vitest";
import crypto from "node:crypto";
import request from "supertest";
import { createApp } from "../src/app.js";
import { signAuthToken } from "../src/middleware/auth.js";
import {
  AIProviderError,
  type AIProvider,
  type AIProviderName,
} from "../src/modules/ai/providers/AIProvider.interface.js";
import { extractJsonObject } from "../src/modules/ai/providers/GroqProvider.js";
import { AIOrchestrator } from "../src/modules/ai/services/AIOrchestrator.js";
import { AIModerationService } from "../src/modules/ai/services/ModerationService.js";
import {
  checkLocalModerationRules,
  moderateChatMessage,
  normalizeForModeration,
} from "../src/modules/chat/moderation.js";
import type { ChatMessageRecord, ChatRepository } from "../src/modules/chat/chat.service.js";
import type { MatchEvent } from "../src/ws/broadcaster.js";

process.env.NODE_ENV = "test";
process.env.DATABASE_URL = "postgresql://test:test@localhost:5432/test";
process.env.JWT_SECRET = "test-jwt-secret-key-that-is-at-least-32-chars";

function createInMemoryChatRepo() {
  const messages: ChatMessageRecord[] = [];
  const repo: ChatRepository = {
    async matchExists(matchId) {
      return matchId === "demo";
    },
    async saveMessage({ matchId, userId, userName, text }) {
      const msg: ChatMessageRecord = {
        id: crypto.randomUUID(),
        matchId,
        user: { id: userId, name: userName },
        text,
        createdAt: new Date().toISOString(),
      };
      messages.push(msg);
      return msg;
    },
    async listRecentMessages(matchId, limit) {
      return messages.filter((m) => m.matchId === matchId).slice(-limit);
    },
  };
  return { repo, messages };
}

function makeProvider(
  name: AIProviderName,
  jsonImpl: () => Promise<unknown>
): AIProvider {
  return {
    name,
    model: `${name}-test-model`,
    isConfigured: () => true,
    async generate() {
      return { provider: name, model: `${name}-test-model`, text: "ok" };
    },
    async json() {
      const data = await jsonImpl();
      return { provider: name, model: `${name}-test-model`, data: data as never };
    },
    async toolCall() {
      return { provider: name, model: `${name}-test-model`, toolName: null, arguments: {} };
    },
  };
}

describe("Production Fan Chat Moderation — 13 required scenarios", () => {
  const token = (id = "u-mod") =>
    signAuthToken({ id, email: `${id}@example.com`, name: "Fan", role: "fan" });

  it("1. accepts normal cricket discussion", async () => {
    const decision = await moderateChatMessage(
      "Brilliant yorker by Bumrah right in the blockhole!",
      {
        async classify() {
          return { abusive: false, category: "safe", provider: "groq", reason: "Clean praise." };
        },
      }
    );
    expect(decision.decision).toBe("allow");
    expect(decision.category).toBe("safe");
    expect(decision.mode).toBe("ai");
    expect(decision.provider).toBe("groq");
  });

  it("2. accepts legitimate negative cricket criticism", async () => {
    for (const criticism of [
      "Worst bowling",
      "Poor performance today",
      "This team played badly",
      "Terrible shot selection from the opener",
    ]) {
      expect(checkLocalModerationRules(criticism)).toBeNull();
      const res = await moderateChatMessage(criticism, {
        async classify() {
          return { abusive: false, category: "safe", provider: "groq", reason: "Valid opinion." };
        },
      });
      expect(res.decision).toBe("allow");
    }
  });

  it("3. rejects explicit targeted harassment (including obfuscation)", async () => {
    expect(normalizeForModeration("Y0u @re an 1d10t\u200B!")).toContain("idiot");
    const hit1 = await moderateChatMessage("You are an idiot!");
    expect(hit1.decision).toBe("block");
    expect(hit1.provider).toBe("local");

    const hit2 = await moderateChatMessage("You are pathetic, nobody wants you here");
    expect(hit2.decision).toBe("block");
    expect(hit2.category).toBe("harassment");
  });

  it("4. rejects threatening content", async () => {
    const hit = await moderateChatMessage("I will kill you after the game");
    expect(hit.decision).toBe("block");
    expect(hit.category).toBe("threat");
  });

  it("5. detects link spam and repetitive character spam", async () => {
    const linkSpam = await moderateChatMessage(
      "check https://a.com https://b.com https://c.com free coins"
    );
    expect(linkSpam.decision).toBe("block");
    expect(linkSpam.category).toBe("spam");

    const charSpam = await moderateChatMessage("aaaaaaaaaaaaaaaaaaaa");
    expect(charSpam.decision).toBe("block");
    expect(charSpam.category).toBe("spam");
  });

  it("6. Groq valid response works without calling OpenRouter", async () => {
    let openrouterCalls = 0;
    const groq = makeProvider("groq", async () => ({
      abusive: false,
      category: "safe",
      reason: "Normal cheer",
    }));
    const openrouter = makeProvider("openrouter", async () => {
      openrouterCalls += 1;
      return { abusive: false, category: "safe", reason: "Fallback" };
    });

    const orch = new AIOrchestrator({ primary: groq, fallback: openrouter, maxRetries: 1, onLog: () => {} });
    const svc = new AIModerationService(orch);
    const out = await moderateChatMessage("Come on India!", svc);

    expect(out.decision).toBe("allow");
    expect(out.provider).toBe("groq");
    expect(out.mode).toBe("ai");
    expect(openrouterCalls).toBe(0);
  });

  it("7. Groq HTTP 400 does NOT retry Groq repeatedly and falls back immediately to OpenRouter", async () => {
    let groqCalls = 0;
    let openrouterCalls = 0;
    const groq = makeProvider("groq", async () => {
      groqCalls += 1;
      // HTTP 400: retryable=false, allowFallback=true
      throw new AIProviderError("groq", "invalid_response", "groq rejected request (400)", false, true);
    });
    const openrouter = makeProvider("openrouter", async () => {
      openrouterCalls += 1;
      return { abusive: true, category: "harassment", reason: "Fallback flagged harassment." };
    });

    const orch = new AIOrchestrator({ primary: groq, fallback: openrouter, maxRetries: 2, onLog: () => {} });
    const svc = new AIModerationService(orch);
    const out = await moderateChatMessage("Stop talking forever", svc);

    expect(groqCalls).toBe(1); // Did NOT waste retries on 400!
    expect(openrouterCalls).toBe(1);
    expect(out.decision).toBe("block");
    expect(out.provider).toBe("openrouter");
    expect(out.mode).toBe("ai");
  });

  it("8. Groq rate limit (429) retries within policy and falls back to OpenRouter", async () => {
    let groqCalls = 0;
    const groq = makeProvider("groq", async () => {
      groqCalls += 1;
      throw new AIProviderError("groq", "rate_limit", "429", true, true);
    });
    const openrouter = makeProvider("openrouter", async () => ({
      abusive: false,
      category: "safe",
      reason: "Approved by fallback.",
    }));

    const orch = new AIOrchestrator({ primary: groq, fallback: openrouter, maxRetries: 1, onLog: () => {} });
    const svc = new AIModerationService(orch);
    const out = await moderateChatMessage("What a game!", svc);

    expect(groqCalls).toBe(2); // 1 initial + 1 bounded retry
    expect(out.provider).toBe("openrouter");
    expect(out.mode).toBe("ai");
  });

  it("9. OpenRouter valid response returns provider=openrouter and mode=ai", async () => {
    const groq = makeProvider("groq", async () => {
      throw new AIProviderError("groq", "timeout", "timeout", true, true);
    });
    const openrouter = makeProvider("openrouter", async () => ({
      abusive: false,
      category: "safe",
      reason: "Clean sports comment.",
    }));
    const orch = new AIOrchestrator({ primary: groq, fallback: openrouter, maxRetries: 0, onLog: () => {} });
    const out = await moderateChatMessage("Nice boundary!", new AIModerationService(orch));
    expect(out.provider).toBe("openrouter");
    expect(out.mode).toBe("ai");
  });

  it("10. both providers unavailable activates local_degraded fallback safely", async () => {
    const groq = makeProvider("groq", async () => {
      throw new AIProviderError("groq", "server_error", "503", true, true);
    });
    const openrouter = makeProvider("openrouter", async () => {
      throw new AIProviderError("openrouter", "server_error", "503", true, true);
    });
    const orch = new AIOrchestrator({ primary: groq, fallback: openrouter, maxRetries: 0, onLog: () => {} });
    const svc = new AIModerationService(orch);

    const clean = await moderateChatMessage("Worst bowling today!", svc);
    expect(clean.decision).toBe("allow");
    expect(clean.mode).toBe("local_degraded");
    expect(clean.provider).toBe("local");

    const abusive = await moderateChatMessage("You are an idiot!", svc);
    expect(abusive.decision).toBe("block");
    expect(abusive.mode).toBe("local_degraded");
    expect(abusive.provider).toBe("local");
  });

  it("11. handles malformed AI responses and fenced/prose JSON safely", async () => {
    expect(extractJsonObject('Here is the result: {"abusive":false,"reason":"ok"} done.')).toEqual({
      abusive: false,
      reason: "ok",
    });

    const out = await moderateChatMessage("Exciting over!", {
      async classify() {
        return { notValid: true } as never;
      },
    });
    expect(out.decision).toBe("allow");
    expect(out.mode).toBe("local_degraded");
    expect(out.provider).toBe("local");
  });

  it("12 & 13. rejected messages never broadcast; accepted messages broadcast exactly once", async () => {
    const store = createInMemoryChatRepo();
    const broadcasts: MatchEvent[] = [];
    const app = createApp({
      chatRepo: store.repo,
      broadcaster: { publish: (_id, evt) => void broadcasts.push(evt) },
      moderationClassifier: {
        async classify(text) {
          return text.includes("harass")
            ? { abusive: true, category: "harassment", provider: "groq", reason: "Harassment" }
            : { abusive: false, category: "safe", provider: "groq", reason: "Clean" };
        },
      },
    });

    const rejected = await request(app)
      .post("/api/matches/demo/chat")
      .set("Authorization", `Bearer ${token("u1")}`)
      .send({ text: "stop harassing fans" });
    expect(rejected.status).toBe(422);
    expect(store.messages).toHaveLength(0);
    expect(broadcasts).toHaveLength(0);

    const accepted = await request(app)
      .post("/api/matches/demo/chat")
      .set("Authorization", `Bearer ${token("u2")}`)
      .send({ text: "Poor performance today, hope we bounce back!" });
    expect(accepted.status).toBe(201);
    expect(store.messages).toHaveLength(1);
    expect(broadcasts).toHaveLength(1);
  });
});
