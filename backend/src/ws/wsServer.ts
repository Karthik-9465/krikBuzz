import type { Server as HttpServer } from "node:http";
import { WebSocketServer, WebSocket } from "ws";
import { getPool } from "../db/pool.js";

const HEARTBEAT_INTERVAL_MS = 15_000;
const MATCH_ID_PATTERN = /^[a-zA-Z0-9_-]{1,64}$/;

interface AliveWebSocket extends WebSocket {
  isAlive?: boolean;
}

export interface WsServerOptions {
  getLastSeq?: (matchId: string) => Promise<number>;
}

async function defaultGetLastSeq(matchId: string): Promise<number> {
  const result = await getPool().query<{ last_seq: string | number }>(
    "SELECT last_seq FROM matches WHERE id = $1",
    [matchId]
  );
  if (result.rowCount === 0) {
    return 0;
  }
  return Number(result.rows[0].last_seq) || 0;
}

/**
 * Phase 1 WebSocket foundation mounted at /ws.
 * Sends a structured `{ type: "hello", matchId, lastSeq }` message on connect
 * and maintains a 15s ping/pong heartbeat.
 *
 * Phase 3 builds match rooms, buffering mode, replay, and outbox delivery on top.
 */
export function attachWebSocketServer(
  httpServer: HttpServer,
  options: WsServerOptions = {}
): { wss: WebSocketServer; close: () => void } {
  const getLastSeq = options.getLastSeq ?? defaultGetLastSeq;
  const wss = new WebSocketServer({ server: httpServer, path: "/ws" });

  wss.on("connection", async (rawSocket, request) => {
    const socket = rawSocket as AliveWebSocket;
    socket.isAlive = true;

    socket.on("pong", () => {
      socket.isAlive = true;
    });

    const url = new URL(request.url ?? "/ws", "http://localhost");
    const matchId = url.searchParams.get("matchId") ?? "demo";

    if (!MATCH_ID_PATTERN.test(matchId)) {
      socket.send(
        JSON.stringify({
          type: "error",
          code: "invalid_match_id",
          message: "Invalid matchId parameter",
        })
      );
      socket.close(1008, "Invalid matchId");
      return;
    }

    try {
      const lastSeq = await getLastSeq(matchId);
      if (socket.readyState === WebSocket.OPEN) {
        socket.send(
          JSON.stringify({
            type: "hello",
            matchId,
            lastSeq,
          })
        );
      }
    } catch (err) {
      console.error("WS hello lookup failed:", err);
      if (socket.readyState === WebSocket.OPEN) {
        socket.send(
          JSON.stringify({
            type: "error",
            code: "internal_error",
            message: "Unable to initialize match stream",
          })
        );
        socket.close(1011, "Internal error");
      }
    }
  });

  const heartbeatTimer = setInterval(() => {
    for (const rawClient of wss.clients) {
      const client = rawClient as AliveWebSocket;
      if (client.isAlive === false) {
        client.terminate();
        continue;
      }
      client.isAlive = false;
      client.ping();
    }
  }, HEARTBEAT_INTERVAL_MS);

  heartbeatTimer.unref();

  return {
    wss,
    close: () => {
      clearInterval(heartbeatTimer);
      wss.close();
    },
  };
}
