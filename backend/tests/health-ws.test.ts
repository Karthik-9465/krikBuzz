import { describe, it, expect, afterEach } from "vitest";
import http from "node:http";
import type { AddressInfo } from "node:net";
import request from "supertest";
import WebSocket from "ws";
import { createApp } from "../src/app.js";
import { attachWebSocketServer } from "../src/ws/wsServer.js";

process.env.NODE_ENV = "test";
process.env.DATABASE_URL = "postgresql://test:test@localhost:5432/test";
process.env.JWT_SECRET = "test-jwt-secret-key-that-is-at-least-32-chars";

describe("Health endpoint & WebSocket hello", () => {
  let server: http.Server | null = null;
  let closeWs: (() => void) | null = null;

  afterEach(async () => {
    closeWs?.();
    closeWs = null;
    if (server) {
      await new Promise<void>((resolve) => server!.close(() => resolve()));
      server = null;
    }
  });

  it("returns { status: 'ok' } on GET /api/health", async () => {
    const app = createApp();
    const res = await request(app).get("/api/health");
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ status: "ok" });
  });

  it("returns JSON 404 for unknown API routes", async () => {
    const app = createApp();
    const res = await request(app).get("/api/does-not-exist");
    expect(res.status).toBe(404);
    expect(res.body.error).toBe("not_found");
  });

  it("sends hello payload on /ws?matchId=demo", async () => {
    const app = createApp();
    server = http.createServer(app);
    const attached = attachWebSocketServer(server, {
      getLastSeq: async (matchId) => (matchId === "demo" ? 42 : 0),
    });
    closeWs = attached.close;

    await new Promise<void>((resolve) => server!.listen(0, "127.0.0.1", resolve));
    const port = (server.address() as AddressInfo).port;

    const message = await new Promise<Record<string, unknown>>((resolve, reject) => {
      const ws = new WebSocket(`ws://127.0.0.1:${port}/ws?matchId=demo`);
      ws.once("message", (data) => {
        ws.close();
        resolve(JSON.parse(data.toString()));
      });
      ws.once("error", reject);
    });

    expect(message).toEqual({
      type: "hello",
      matchId: "demo",
      lastSeq: 42,
    });
  });

  it("rejects invalid matchId on /ws", async () => {
    const app = createApp();
    server = http.createServer(app);
    const attached = attachWebSocketServer(server, {
      getLastSeq: async () => 0,
    });
    closeWs = attached.close;

    await new Promise<void>((resolve) => server!.listen(0, "127.0.0.1", resolve));
    const port = (server.address() as AddressInfo).port;

    const message = await new Promise<Record<string, unknown>>((resolve, reject) => {
      const ws = new WebSocket(`ws://127.0.0.1:${port}/ws?matchId=bad$id!`);
      ws.once("message", (data) => {
        resolve(JSON.parse(data.toString()));
      });
      ws.once("error", reject);
    });

    expect(message.type).toBe("error");
    expect(message.code).toBe("invalid_match_id");
  });
});
