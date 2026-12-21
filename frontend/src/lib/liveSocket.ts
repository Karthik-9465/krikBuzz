export type LiveConnectionState =
  | "connecting"
  | "live"
  | "reconnecting"
  | "offline";

export interface LiveBallMessage {
  type: "ball";
  matchId: string;
  seq: number;
  ball: unknown;
  scoreboard: unknown;
  emittedAt: string;
}

export interface LiveMessage {
  type: string;
  seq?: number;
  lastSeq?: number;
  [key: string]: unknown;
}

export interface LiveSocketOptions {
  matchId: string;
  initialSince?: number;
  onStatusChange: (status: LiveConnectionState, lastSeq: number) => void;
  onMessage: (message: LiveMessage) => void;
  onRecoveredBalls?: (balls: unknown[]) => void;
  maxBackoffMs?: number;
}

/**
 * Resilient WebSocket client with:
 * - Exponential reconnect backoff with jitter
 * - `lastSeq` persistence across reconnects (`?since=<lastSeq>`)
 * - Strict sequence deduplication
 * - Gap detection with automatic REST recovery (`GET /api/matches/:id/balls?since=...`)
 */
export function createLiveSocket(options: LiveSocketOptions): {
  close: () => void;
  getLastSeq: () => number;
} {
  const maxBackoffMs = options.maxBackoffMs ?? 15_000;
  let lastSeq = options.initialSince ?? 0;
  let attempt = 0;
  let closedByCaller = false;
  let recoveringGap = false;
  let socket: WebSocket | null = null;
  let reconnectTimer: number | null = null;

  const recoverGap = async (fromSeq: number) => {
    if (recoveringGap || closedByCaller) return;
    recoveringGap = true;
    try {
      const res = await fetch(
        `/api/matches/${encodeURIComponent(options.matchId)}/balls?since=${fromSeq}`
      );
      if (!res.ok) return;
      const data = (await res.json()) as { balls?: Array<{ seq?: number }> };
      const balls = data.balls ?? [];
      if (balls.length > 0) {
        const maxSeq = balls.reduce(
          (acc, b) => (typeof b.seq === "number" && b.seq > acc ? b.seq : acc),
          lastSeq
        );
        lastSeq = Math.max(lastSeq, maxSeq);
        options.onRecoveredBalls?.(balls);
      }
    } catch {
      // Next reconnect attempt will replay any missed events.
    } finally {
      recoveringGap = false;
    }
  };

  const connect = (isReconnect: boolean) => {
    if (closedByCaller) return;
    options.onStatusChange(isReconnect ? "reconnecting" : "connecting", lastSeq);

    const protocol = window.location.protocol === "https:" ? "wss:" : "ws:";
    const params = new URLSearchParams({ matchId: options.matchId });
    if (isReconnect || options.initialSince !== undefined) {
      params.set("since", String(lastSeq));
    }

    const ws = new WebSocket(`${protocol}//${window.location.host}/ws?${params.toString()}`);
    socket = ws;

    ws.onopen = () => {
      attempt = 0;
    };

    ws.onmessage = (event) => {
      try {
        const msg = JSON.parse(event.data as string) as LiveMessage;

        if (msg.type === "hello") {
          if (typeof msg.lastSeq === "number" && !isReconnect && options.initialSince === undefined) {
            lastSeq = msg.lastSeq;
          }
          options.onStatusChange("live", lastSeq);
          options.onMessage(msg);
          return;
        }

        if (msg.type === "ball" && typeof msg.seq === "number") {
          // Deduplicate any ball we have already processed.
          if (msg.seq <= lastSeq) return;

          // Detect missing sequence gap and trigger REST recovery.
          if (lastSeq > 0 && msg.seq > lastSeq + 1) {
            void recoverGap(lastSeq);
          }

          lastSeq = msg.seq;
          options.onStatusChange("live", lastSeq);
          options.onMessage(msg);
          return;
        }

        options.onMessage(msg);
      } catch {
        // Ignore malformed frame safely.
      }
    };

    ws.onerror = () => {
      ws.close();
    };

    ws.onclose = () => {
      if (closedByCaller) {
        options.onStatusChange("offline", lastSeq);
        return;
      }
      options.onStatusChange("reconnecting", lastSeq);
      const baseDelay = Math.min(maxBackoffMs, 500 * Math.pow(2, attempt));
      const jitter = Math.floor(Math.random() * 400);
      attempt += 1;
      reconnectTimer = window.setTimeout(() => connect(true), baseDelay + jitter);
    };
  };

  connect(false);

  return {
    close: () => {
      closedByCaller = true;
      if (reconnectTimer !== null) {
        window.clearTimeout(reconnectTimer);
      }
      socket?.close();
    },
    getLastSeq: () => lastSeq,
  };
}
