/**
 * Standalone 50-client WebSocket load test for Krikbuzz Live.
 *
 * Usage:
 *   BASE_URL=https://your-app.railway.app DURATION_MS=120000 CLIENTS=50 npx tsx scripts/loadtest.ts
 *
 * Measures:
 * - Total balls received across all clients
 * - Missing, duplicate, and out-of-order sequence counts
 * - End-to-end delivery latency (p50, p95, max)
 * - Forced disconnect & reconnect replay verification
 */
import WebSocket from "ws";

const BASE_URL = (process.env.BASE_URL ?? "http://localhost:3000").replace(/\/$/, "");
const WS_URL = BASE_URL.replace(/^http/, "ws");
const MATCH_ID = process.env.MATCH_ID ?? "demo";
const CLIENT_COUNT = Number(process.env.CLIENTS ?? 50);
const DURATION_MS = Number(process.env.DURATION_MS ?? 120_000);

interface ClientStats {
  id: number;
  receivedSeqs: number[];
  seenSet: Set<number>;
  duplicates: number;
  outOfOrder: number;
  latenciesMs: number[];
  reconnected: boolean;
  errors: number;
  lastSeq: number;
}

function percentile(values: number[], p: number): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const idx = Math.min(sorted.length - 1, Math.floor((p / 100) * sorted.length));
  return sorted[idx];
}

function connectClient(stats: ClientStats, since?: number): WebSocket {
  const query = new URLSearchParams({ matchId: MATCH_ID });
  if (since !== undefined) query.set("since", String(since));

  const ws = new WebSocket(`${WS_URL}/ws?${query.toString()}`);

  ws.on("message", (raw) => {
    try {
      const msg = JSON.parse(raw.toString()) as {
        type?: string;
        seq?: number;
        emittedAt?: string;
      };
      if (msg.type === "ball" && typeof msg.seq === "number") {
        if (stats.seenSet.has(msg.seq)) {
          stats.duplicates += 1;
        } else {
          stats.seenSet.add(msg.seq);
          if (stats.receivedSeqs.length > 0 && msg.seq < stats.lastSeq) {
            stats.outOfOrder += 1;
          }
          stats.receivedSeqs.push(msg.seq);
          stats.lastSeq = Math.max(stats.lastSeq, msg.seq);
        }

        if (msg.emittedAt) {
          const latency = Date.now() - Date.parse(msg.emittedAt);
          if (Number.isFinite(latency) && latency >= 0) {
            stats.latenciesMs.push(latency);
          }
        }
      }
    } catch {
      stats.errors += 1;
    }
  });

  ws.on("error", () => {
    stats.errors += 1;
  });

  return ws;
}

async function main(): Promise<void> {
  console.log(
    `Starting load test: ${CLIENT_COUNT} clients on ${WS_URL}/ws?matchId=${MATCH_ID} for ${DURATION_MS / 1000}s`
  );

  const statsList: ClientStats[] = [];
  const sockets: WebSocket[] = [];

  for (let i = 0; i < CLIENT_COUNT; i++) {
    const stats: ClientStats = {
      id: i + 1,
      receivedSeqs: [],
      seenSet: new Set(),
      duplicates: 0,
      outOfOrder: 0,
      latenciesMs: [],
      reconnected: false,
      errors: 0,
      lastSeq: 0,
    };
    statsList.push(stats);
    sockets.push(connectClient(stats));
  }

  // Force disconnect & reconnect replay on 5 clients halfway through the test.
  const reconnectTimer = setTimeout(() => {
    const targets = statsList.slice(0, Math.min(5, statsList.length));
    console.log(`Forcing disconnect & replay reconnect on ${targets.length} clients...`);
    for (const stats of targets) {
      const idx = stats.id - 1;
      const oldWs = sockets[idx];
      const resumeFrom = stats.lastSeq;
      oldWs.terminate();
      setTimeout(() => {
        stats.reconnected = true;
        sockets[idx] = connectClient(stats, resumeFrom);
      }, 4_500);
    }
  }, Math.floor(DURATION_MS / 2));

  await new Promise((resolve) => setTimeout(resolve, DURATION_MS));
  clearTimeout(reconnectTimer);

  for (const ws of sockets) {
    ws.close();
  }

  // Compute reference sequence set observed across all healthy clients.
  const allObserved = new Set<number>();
  for (const s of statsList) {
    for (const seq of s.receivedSeqs) allObserved.add(seq);
  }
  const refSeqs = Array.from(allObserved).sort((a, b) => a - b);

  let totalMissing = 0;
  let totalDuplicates = 0;
  let totalOutOfOrder = 0;
  let totalErrors = 0;
  const allLatencies: number[] = [];

  for (const s of statsList) {
    for (const seq of refSeqs) {
      if (!s.seenSet.has(seq)) totalMissing += 1;
    }
    totalDuplicates += s.duplicates;
    totalOutOfOrder += s.outOfOrder;
    totalErrors += s.errors;
    allLatencies.push(...s.latenciesMs);
  }

  console.log("\n=== Krikbuzz Live WebSocket Load Test Summary ===");
  console.table([
    {
      Clients: CLIENT_COUNT,
      DurationSec: Math.round(DURATION_MS / 1000),
      UniqueBallsSeen: refSeqs.length,
      MissingEvents: totalMissing,
      DuplicateEvents: totalDuplicates,
      OutOfOrder: totalOutOfOrder,
      Errors: totalErrors,
      LatencyP50Ms: percentile(allLatencies, 50),
      LatencyP95Ms: percentile(allLatencies, 95),
      LatencyMaxMs: percentile(allLatencies, 100),
    },
  ]);

  if (totalMissing > 0 || totalDuplicates > 0 || totalOutOfOrder > 0) {
    process.exitCode = 1;
  }
}

main().catch((err) => {
  console.error("Load test failed:", err);
  process.exit(1);
});
