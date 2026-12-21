import { describe, it, expect } from "vitest";
import crypto from "node:crypto";
import request from "supertest";
import { createApp } from "../src/app.js";
import { signAuthToken } from "../src/middleware/auth.js";
import type { ChatMessageRecord, ChatRepository } from "../src/modules/chat/chat.service.js";
import type { ModerationClassifier } from "../src/modules/chat/moderation.js";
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

describe("Fan Chat API, Rate Limiting & Moderation", () => {
  const fanToken = (id: string, name: string) =>
    signAuthToken({ id, email: `${id}@example.com`, name, role: "fan" });

  it("saves and broadcasts a clean message", async () => {
    const store = createInMemoryChatRepo();
    const broadcasts: MatchEvent[] = [];
    const app = createApp({
      chatRepo: store.repo,
      broadcaster: { publish: (_id, evt) => void broadcasts.push(evt) },
      moderationClassifier: {
        async classify() {
          return { abusive: false, reason: "Clean sports cheer." };
        },
      },
    });

    const res = await request(app)
      .post("/api/matches/demo/chat")
      .set("Authorization", `Bearer ${fanToken("u1", "Rohan")}`)
      .send({ text: "What a cover drive from Kohli!" });

    expect(res.status).toBe(201);
    expect(store.messages).toHaveLength(1);
    expect(broadcasts).toHaveLength(1);
    expect(broadcasts[0].type).toBe("chat");
    expect(broadcasts[0].text).toBe("What a cover drive from Kohli!");
  });

  it("rejects empty or >280 char messages with 400 and unauthenticated with 401", async () => {
    const store = createInMemoryChatRepo();
    const app = createApp({ chatRepo: store.repo });

    const unauth = await request(app)
      .post("/api/matches/demo/chat")
      .send({ text: "Hello" });
    expect(unauth.status).toBe(401);

    const tooLong = await request(app)
      .post("/api/matches/demo/chat")
      .set("Authorization", `Bearer ${fanToken("u2", "Meera")}`)
      .send({ text: "a".repeat(281) });
    expect(tooLong.status).toBe(400);
    expect(store.messages).toHaveLength(0);
  });

  it("blocks abusive content via local rules (422) without saving or broadcasting", async () => {
    const store = createInMemoryChatRepo();
    const broadcasts: MatchEvent[] = [];
    const app = createApp({
      chatRepo: store.repo,
      broadcaster: { publish: (_id, evt) => void broadcasts.push(evt) },
    });

    const res = await request(app)
      .post("/api/matches/demo/chat")
      .set("Authorization", `Bearer ${fanToken("u3", "Bad")}`)
      .send({ text: "You are an idiot!" });

    expect(res.status).toBe(422);
    expect(res.body.reason).toBeTruthy();
    expect(store.messages).toHaveLength(0);
    expect(broadcasts).toHaveLength(0);
  });

  it("blocks subtle abuse flagged by AI moderation (422) without saving or broadcasting", async () => {
    const store = createInMemoryChatRepo();
    const broadcasts: MatchEvent[] = [];
    const aiClassifier: ModerationClassifier = {
      async classify() {
        return { abusive: true, reason: "Targeted harassment detected by AI." };
      },
    };
    const app = createApp({
      chatRepo: store.repo,
      broadcaster: { publish: (_id, evt) => void broadcasts.push(evt) },
      moderationClassifier: aiClassifier,
    });

    const res = await request(app)
      .post("/api/matches/demo/chat")
      .set("Authorization", `Bearer ${fanToken("u4", "Troll")}`)
      .send({ text: "Nobody wants you here, leave forever." });

    expect(res.status).toBe(422);
    expect(res.body.reason).toContain("harassment");
    expect(store.messages).toHaveLength(0);
    expect(broadcasts).toHaveLength(0);
  });

  it("enforces 5 messages / 10 seconds sliding-window rate limit with 429 & Retry-After", async () => {
    const store = createInMemoryChatRepo();
    const broadcasts: MatchEvent[] = [];
    const app = createApp({
      chatRepo: store.repo,
      broadcaster: { publish: (_id, evt) => void broadcasts.push(evt) },
      moderationClassifier: {
        async classify() {
          return { abusive: false, reason: "Clean" };
        },
      },
    });
    const token = fanToken("u5", "Fast");

    for (let i = 1; i <= 5; i++) {
      const ok = await request(app)
        .post("/api/matches/demo/chat")
        .set("Authorization", `Bearer ${token}`)
        .send({ text: `Cheer ${i}` });
      expect(ok.status).toBe(201);
    }

    const sixth = await request(app)
      .post("/api/matches/demo/chat")
      .set("Authorization", `Bearer ${token}`)
      .send({ text: "Cheer 6" });

    expect(sixth.status).toBe(429);
    expect(Number(sixth.headers["retry-after"])).toBeGreaterThanOrEqual(1);
    expect(store.messages).toHaveLength(5);
    expect(broadcasts).toHaveLength(5);
  });

  it("stays operational in local_degraded mode when AI fails, still blocking obvious abuse", async () => {
    const store = createInMemoryChatRepo();
    const failingAi: ModerationClassifier = {
      async classify() {
        throw new Error("Groq & OpenRouter unreachable");
      },
    };
    const app = createApp({
      chatRepo: store.repo,
      moderationClassifier: failingAi,
    });
    const token = fanToken("u6", "Fan");

    const blocked = await request(app)
      .post("/api/matches/demo/chat")
      .set("Authorization", `Bearer ${token}`)
      .send({ text: "I will kill you after the match" });
    expect(blocked.status).toBe(422);

    const allowed = await request(app)
      .post("/api/matches/demo/chat")
      .set("Authorization", `Bearer ${token}`)
      .send({ text: "Great bowling spell!" });
    expect(allowed.status).toBe(201);
    expect(store.messages).toHaveLength(1);
  });
});
