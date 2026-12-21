import type { Server as HttpServer } from "node:http";
import { WebSocketServer, WebSocket } from "ws";
import { getPool } from "../db/pool.js";
import { computeScoreboard } from "../modules/cricket/scoreboard.js";
import type { BallRecord, ExtraType, WicketType } from "../modules/cricket/types.js";
import type { Broadcaster, MatchEvent } from "./broadcaster.js";

const HEARTBEAT_INTERVAL_MS = 15_000;
const MAX_BUFFERED_BYTES = 1_024 * 1_024; // 1 MiB backpressure limit per slow client
const MATCH_ID_PATTERN = /^[a-zA-Z0-9_-]{1,64}$/;

type ClientMode = "BUFFERING" | "LIVE";

interface RoomClient {
  socket: WebSocket;
  matchId: string;
  mode: ClientMode;
  isAlive: boolean;
  lastSentSeq: number;
  buffer: MatchEvent[];
}

export interface ReplayBallEvent extends MatchEvent {
  type: "ball";
  matchId: string;
  seq: number;
  ball: BallRecord;
  scoreboard: ReturnType<typeof computeScoreboard>;
  emittedAt: string;
}

export interface WsServerOptions {
  getLastSeq?: (matchId: string) => Promise<number>;
  getReplayEvents?: (matchId: string, since: number) => Promise<ReplayBallEvent[]>;
  maxBufferedBytes?: number;
}

interface BallRow {
  match_id: string;
  seq: string | number;
  cycle: number;
  innings: 1 | 2;
  over: number;
  ball_in_over: number;
  is_legal: boolean;
  batter: string;
  bowler: string;
  runs_bat: number;
  extras: number;
  extra_type: ExtraType | null;
  wicket: boolean;
  wicket_type: WicketType | null;
  dismissed: string | null;
  created_at: Date;
}

async function defaultGetLastSeq(matchId: string): Promise<number> {
  const result = await getPool().query<{ last_seq: string | number }>(
    "SELECT last_seq FROM matches WHERE id = $1",
    [matchId]
  );
  if (result.rowCount === 0) return 0;
  return Number(result.rows[0].last_seq) || 0;
}

async function defaultGetReplayEvents(
  matchId: string,
  since: number
): Promise<ReplayBallEvent[]> {
  // Fetch balls strictly after `since` in ascending sequence order.
  // Also fetch prior balls from the earliest replayed cycle so each snapshot is exact.
  const res = await getPool().query<BallRow>(
    `SELECT match_id, seq, cycle, innings, over, ball_in_over, is_legal,
            batter, bowler, runs_bat, extras, extra_type,
            wicket, wicket_type, dismissed, created_at
     FROM balls
     WHERE match_id = $1 AND seq > $2
     ORDER BY seq ASC`,
    [matchId, since]
  );

  if (res.rows.length === 0) return [];

  const minCycle = res.rows[0].cycle;
  const contextRes = await getPool().query<BallRow>(
    `SELECT match_id, seq, cycle, innings, over, ball_in_over, is_legal,
            batter, bowler, runs_bat, extras, extra_type,
            wicket, wicket_type, dismissed, created_at
     FROM balls
     WHERE match_id = $1 AND cycle >= $2 AND seq <= $3
     ORDER BY seq ASC`,
    [matchId, minCycle, since]
  );

  const mapRow = (row: BallRow): BallRecord => ({
    matchId: row.match_id,
    seq: Number(row.seq),
    cycle: row.cycle,
    innings: row.innings,
    over: row.over,
    ballInOver: row.ball_in_over,
    isLegal: row.is_legal,
    batter: row.batter,
    bowler: row.bowler,
    runsBat: row.runs_bat,
    extras: row.extras,
    extraType: row.extra_type,
    wicket: row.wicket,
    wicketType: row.wicket_type,
    dismissed: row.dismissed,
    createdAt:
      row.created_at instanceof Date ? row.created_at.toISOString() : String(row.created_at),
  });

  const running: BallRecord[] = contextRes.rows.map(mapRow);
  const events: ReplayBallEvent[] = [];

  for (const row of res.rows) {
    const ball = mapRow(row);
    running.push(ball);
    const scoreboard = computeScoreboard(running, {
      cycle: ball.cycle,
      innings: ball.innings,
    });
    events.push({
      type: "ball",
      matchId,
      seq: ball.seq,
      ball,
      scoreboard,
      emittedAt: ball.createdAt,
    });
  }

  return events;
}

/**
 * In-memory match-room hub implementing the Broadcaster interface.
 * Handles BUFFERING -> LIVE replay transitions with zero gaps and zero duplicates.
 */
export class MatchRoomHub implements Broadcaster {
  private readonly rooms = new Map<string, Set<RoomClient>>();
  private readonly maxBufferedBytes: number;

  constructor(maxBufferedBytes = MAX_BUFFERED_BYTES) {
    this.maxBufferedBytes = maxBufferedBytes;
  }

  public join(matchId: string, socket: WebSocket): RoomClient {
    const client: RoomClient = {
      socket,
      matchId,
      mode: "BUFFERING",
      isAlive: true,
      lastSentSeq: 0,
      buffer: [],
    };
    let room = this.rooms.get(matchId);
    if (!room) {
      room = new Set();
      this.rooms.set(matchId, room);
    }
    room.add(client);
    return client;
  }

  public leave(client: RoomClient): void {
    const room = this.rooms.get(client.matchId);
    if (!room) return;
    room.delete(client);
    if (room.size === 0) {
      this.rooms.delete(client.matchId);
    }
  }

  public getRoomSize(matchId: string): number {
    return this.rooms.get(matchId)?.size ?? 0;
  }

  public getAllClients(): RoomClient[] {
    const all: RoomClient[] = [];
    for (const room of this.rooms.values()) {
      for (const client of room) {
        all.push(client);
      }
    }
    return all;
  }

  /**
   * Sends JSON payload to one client with backpressure protection.
   * Slow consumers exceeding `maxBufferedBytes` are disconnected immediately.
   */
  public safeSend(client: RoomClient, event: MatchEvent): boolean {
    if (client.socket.readyState !== WebSocket.OPEN) {
      return false;
    }
    if (client.socket.bufferedAmount > this.maxBufferedBytes) {
      console.warn(
        `Disconnecting slow WS client in match=${client.matchId} (bufferedAmount=${client.socket.bufferedAmount})`
      );
      client.socket.terminate();
      this.leave(client);
      return false;
    }
    client.socket.send(JSON.stringify(event));
    return true;
  }

  public publish(matchId: string, event: MatchEvent): void {
    const room = this.rooms.get(matchId);
    if (!room) return;

    for (const client of room) {
      if (client.mode === "BUFFERING") {
        // Buffer live ball events until historical replay finishes.
        if (event.type === "ball") {
          client.buffer.push(event);
        }
        continue;
      }

      // Deduplicate ball events strictly in LIVE mode.
      if (event.type === "ball" && typeof event.seq === "number") {
        if (event.seq <= client.lastSentSeq) continue;
        if (this.safeSend(client, event)) {
          client.lastSentSeq = event.seq;
        }
      } else {
        this.safeSend(client, event);
      }
    }
  }

  /**
   * Flushes buffered live ball events after DB replay completes,
   * dropping any event with `seq <= lastSentSeq` and switching to LIVE mode.
   */
  public flushAndGoLive(client: RoomClient): void {
    const buffered = client.buffer
      .filter((evt): evt is MatchEvent & { seq: number } => typeof evt.seq === "number")
      .sort((a, b) => a.seq - b.seq);

    client.buffer = [];

    for (const evt of buffered) {
      if (evt.seq <= client.lastSentSeq) {
        continue;
      }
      if (this.safeSend(client, evt)) {
        client.lastSentSeq = evt.seq;
      }
    }

    client.mode = "LIVE";
  }
}

export interface AttachedWsServer {
  wss: WebSocketServer;
  hub: MatchRoomHub;
  close: () => void;
}

/**
 * Native WebSocket server mounted at `/ws?matchId=<id>&since=<seq>`.
 * Implements exact BUFFERING -> REPLAY -> FLUSH -> LIVE reconnect algorithm.
 */
export function attachWebSocketServer(
  httpServer: HttpServer,
  options: WsServerOptions = {}
): AttachedWsServer {
  const getLastSeq = options.getLastSeq ?? defaultGetLastSeq;
  const getReplayEvents = options.getReplayEvents ?? defaultGetReplayEvents;
  const hub = new MatchRoomHub(options.maxBufferedBytes ?? MAX_BUFFERED_BYTES);
  const wss = new WebSocketServer({ server: httpServer, path: "/ws" });

  wss.on("connection", async (socket, request) => {
    const url = new URL(request.url ?? "/ws", "http://localhost");
    const matchId = url.searchParams.get("matchId") ?? "demo";
    const rawSince = url.searchParams.get("since");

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

    let since: number | null = null;
    if (rawSince !== null && rawSince !== "") {
      const parsed = Number(rawSince);
      if (!Number.isInteger(parsed) || parsed < 0) {
        socket.send(
          JSON.stringify({
            type: "error",
            code: "invalid_since",
            message: "Query parameter 'since' must be a non-negative integer",
          })
        );
        socket.close(1008, "Invalid since");
        return;
      }
      since = parsed;
    }

    // Step 1: Register socket immediately in BUFFERING mode before any async DB read.
    const client = hub.join(matchId, socket);
    client.lastSentSeq = since ?? 0;

    socket.on("pong", () => {
      client.isAlive = true;
    });

    socket.on("close", () => {
      hub.leave(client);
    });

    socket.on("error", () => {
      hub.leave(client);
    });

    try {
      const lastSeq = await getLastSeq(matchId);

      // Always send hello handshake first.
      hub.safeSend(client, {
        type: "hello",
        matchId,
        lastSeq,
      });

      if (since === null) {
        // No replay requested: begin live delivery from current sequence forward.
        client.lastSentSeq = lastSeq;
        client.buffer = [];
        client.mode = "LIVE";
        return;
      }

      // Step 2: Replay every historical ball with seq > since in ascending order.
      const replayEvents = await getReplayEvents(matchId, since);
      for (const evt of replayEvents) {
        if (socket.readyState !== WebSocket.OPEN) return;
        if (evt.seq <= client.lastSentSeq) continue;
        if (hub.safeSend(client, evt)) {
          client.lastSentSeq = evt.seq;
        }
      }

      // Step 3: Flush buffered live balls, skipping duplicates (seq <= lastSentSeq), go LIVE.
      hub.flushAndGoLive(client);
    } catch (err) {
      console.error("WS connection setup failed:", err);
      hub.leave(client);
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
    for (const client of hub.getAllClients()) {
      if (client.isAlive === false) {
        client.socket.terminate();
        hub.leave(client);
        continue;
      }
      client.isAlive = false;
      if (client.socket.readyState === WebSocket.OPEN) {
        client.socket.ping();
      }
    }
  }, HEARTBEAT_INTERVAL_MS);

  heartbeatTimer.unref();

  return {
    wss,
    hub,
    close: () => {
      clearInterval(heartbeatTimer);
      wss.close();
    },
  };
}
