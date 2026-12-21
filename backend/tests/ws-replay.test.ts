import { describe, it, expect, afterEach } from "vitest";
import http from "node:http";
import type { AddressInfo } from "node:net";
import WebSocket from "ws";
import { createApp } from "../src/app.js";
import {
  attachWebSocketServer,
  type ReplayBallEvent,
} from "../src/ws/wsServer.js";
import { computeScoreboard } from "../src/modules/cricket/scoreboard.js";
import type { BallRecord } from "../src/modules/cricket/types.js";

function makeReplayEvent(seq: number): ReplayBallEvent {
  const ball: BallRecord = {
    matchId: "demo",
    seq,
    cycle: 1,
    innings: 1,
    over: 1,
    ballInOver: seq,
    isLegal: true,
    batter: "R. Sharma",
    bowler: "M. Starc",
    runsBat: 1,
    extras: 0,
    extraType: null,
    wicket: false,
    wicketType: null,
    dismissed: null,
    createdAt: "2026-12-21T00:00:00.000Z",
  };
  return {
    type: "ball",
    matchId: "demo",
    seq,
    ball,
    scoreboard: computeScoreboard([ball]),
    emittedAt: "2026-12-21T00:00:00.000Z",
  };
}

function collectMessages(ws: WebSocket, count: number): Promise<Array<Record<string, unknown>>> {
  return new Promise((resolve, reject) => {
    const out: Array<Record<string, unknown>> = [];
    const timer = setTimeout(() => {
      resolve(out);
    }, 800);

    ws.on("message", (raw) => {
      out.push(JSON.parse(raw.toString()) as Record<string, unknown>);
      if (out.length >= count) {
        clearTimeout(timer);
        resolve(out);
      }
    });
    ws.on("error", (err) => {
      clearTimeout(timer);
      reject(err);
    });
  });
}

describe("WebSocket replay & race-free buffering", () => {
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

  it("replays full history when since=0 in ascending sequence order", async () => {
    const history = [makeReplayEvent(1), makeReplayEvent(2), makeReplayEvent(3)];
    server = http.createServer(createApp());
    const attached = attachWebSocketServer(server, {
      getLastSeq: async () => 3,
      getReplayEvents: async (_id, since) => history.filter((e) => e.seq > since),
    });
    closeWs = attached.close;

    await new Promise<void>((resolve) => server!.listen(0, "127.0.0.1", resolve));
    const port = (server.address() as AddressInfo).port;

    const ws = new WebSocket(`ws://127.0.0.1:${port}/ws?matchId=demo&since=0`);
    const messages = await collectMessages(ws, 4);
    ws.close();

    expect(messages[0]).toEqual({ type: "hello", matchId: "demo", lastSeq: 3 });
    expect(messages.slice(1).map((m) => m.seq)).toEqual([1, 2, 3]);
  });

  it("does not replay history when since is omitted", async () => {
    const history = [makeReplayEvent(1), makeReplayEvent(2)];
    server = http.createServer(createApp());
    const attached = attachWebSocketServer(server, {
      getLastSeq: async () => 2,
      getReplayEvents: async () => history,
    });
    closeWs = attached.close;

    await new Promise<void>((resolve) => server!.listen(0, "127.0.0.1", resolve));
    const port = (server.address() as AddressInfo).port;

    const ws = new WebSocket(`ws://127.0.0.1:${port}/ws?matchId=demo`);
    const messages = await collectMessages(ws, 1);
    expect(messages).toEqual([{ type: "hello", matchId: "demo", lastSeq: 2 }]);

    // Live ball 3 arrives cleanly after hello.
    const nextMsgPromise = collectMessages(ws, 1);
    attached.hub.publish("demo", makeReplayEvent(3));
    const liveMsgs = await nextMsgPromise;
    ws.close();

    expect(liveMsgs[0]?.seq).toBe(3);
  });

  it("buffers live balls committed DURING replay with zero gaps and zero duplicates", async () => {
    let releaseReplay!: () => void;
    const replayGate = new Promise<void>((resolve) => {
      releaseReplay = resolve;
    });

    server = http.createServer(createApp());
    const attached = attachWebSocketServer(server, {
      getLastSeq: async () => 3,
      getReplayEvents: async () => {
        // Pause replay while live events arrive concurrently.
        await replayGate;
        return [makeReplayEvent(1), makeReplayEvent(2), makeReplayEvent(3)];
      },
    });
    closeWs = attached.close;

    await new Promise<void>((resolve) => server!.listen(0, "127.0.0.1", resolve));
    const port = (server.address() as AddressInfo).port;

    const ws = new WebSocket(`ws://127.0.0.1:${port}/ws?matchId=demo&since=0`);
    const msgPromise = collectMessages(ws, 5);

    // Wait briefly so socket is registered in BUFFERING mode inside getReplayEvents.
    await new Promise((r) => setTimeout(r, 80));

    // Simulate overlapping ball 3 (already in replay) and brand-new ball 4 arriving mid-replay.
    attached.hub.publish("demo", makeReplayEvent(3));
    attached.hub.publish("demo", makeReplayEvent(4));

    // Allow DB replay to finish and flush buffer.
    releaseReplay();

    const messages = await msgPromise;
    ws.close();

    expect(messages[0].type).toBe("hello");
    const ballSeqs = messages
      .filter((m) => m.type === "ball")
      .map((m) => m.seq);

    expect(ballSeqs).toEqual([1, 2, 3, 4]);
  });

  it("rejects invalid since parameter cleanly", async () => {
    server = http.createServer(createApp());
    const attached = attachWebSocketServer(server, {
      getLastSeq: async () => 0,
      getReplayEvents: async () => [],
    });
    closeWs = attached.close;

    await new Promise<void>((resolve) => server!.listen(0, "127.0.0.1", resolve));
    const port = (server.address() as AddressInfo).port;

    const ws = new WebSocket(`ws://127.0.0.1:${port}/ws?matchId=demo&since=-2`);
    const messages = await collectMessages(ws, 1);

    expect(messages[0].type).toBe("error");
    expect(messages[0].code).toBe("invalid_since");
  });
});
