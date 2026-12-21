import { describe, it, expect } from "vitest";
import crypto from "node:crypto";
import request from "supertest";
import {
  bucketForRuns,
  scorePrediction,
} from "../src/modules/predictions/predictionScoring.js";
import {
  createPredictionsService,
  type LeaderboardEntry,
  type PredictionRecord,
  type PredictionsRepository,
} from "../src/modules/predictions/predictions.service.js";
import { createApp } from "../src/app.js";
import { signAuthToken } from "../src/middleware/auth.js";
import type { BallRecord } from "../src/modules/cricket/types.js";
import type { MatchEvent } from "../src/ws/broadcaster.js";

process.env.NODE_ENV = "test";
process.env.DATABASE_URL = "postgresql://test:test@localhost:5432/test";
process.env.JWT_SECRET = "test-jwt-secret-key-that-is-at-least-32-chars";

function createInMemoryPredictionsRepo() {
  let cycle = 1;
  const startedOvers = new Set<string>();
  const overStats = new Map<string, { legalBalls: number; totalRuns: number; inningsWickets: number }>();
  const predictions: PredictionRecord[] = [];
  const names = new Map<string, string>([
    ["u1", "Aarav"],
    ["u2", "Diya"],
  ]);

  const repo: PredictionsRepository = {
    async getMatchInfo(matchId) {
      return matchId === "demo" ? { cycle, oversPerInnings: 10 } : null;
    },
    async hasOverStarted(_m, c, inn, ov) {
      return startedOvers.has(`${c}:${inn}:${ov}`);
    },
    async createPrediction({ matchId, userId, cycle: c, innings, over, bucket }) {
      const dup = predictions.find(
        (p) =>
          p.matchId === matchId &&
          p.userId === userId &&
          p.cycle === c &&
          p.innings === innings &&
          p.over === over
      );
      if (dup) {
        const err = new Error("duplicate") as Error & { code: string };
        err.code = "23505";
        throw err;
      }
      const record: PredictionRecord = {
        id: crypto.randomUUID(),
        matchId,
        userId,
        cycle: c,
        innings,
        over,
        bucket,
        points: null,
        scoredAt: null,
        createdAt: new Date().toISOString(),
      };
      predictions.push(record);
      return record;
    },
    async getOverStats(_m, c, inn, ov) {
      return (
        overStats.get(`${c}:${inn}:${ov}`) ?? {
          legalBalls: 0,
          totalRuns: 0,
          inningsWickets: 0,
        }
      );
    },
    async settleUnscoredForOver(matchId, c, inn, ov, totalRuns) {
      let settled = 0;
      for (const p of predictions) {
        if (
          p.matchId === matchId &&
          p.cycle === c &&
          p.innings === inn &&
          p.over === ov &&
          p.scoredAt === null
        ) {
          p.points = scorePrediction(p.bucket, totalRuns);
          p.scoredAt = new Date().toISOString();
          settled += 1;
        }
      }
      return settled;
    },
    async getLeaderboard(matchId): Promise<LeaderboardEntry[]> {
      const agg = new Map<string, LeaderboardEntry>();
      for (const p of predictions.filter((x) => x.matchId === matchId)) {
        const existing = agg.get(p.userId) ?? {
          userId: p.userId,
          name: names.get(p.userId) ?? p.userId,
          points: 0,
          correct: 0,
          predictions: 0,
        };
        existing.points += p.points ?? 0;
        if (p.points === 10) existing.correct += 1;
        existing.predictions += 1;
        agg.set(p.userId, existing);
      }
      return Array.from(agg.values()).sort(
        (a, b) => b.points - a.points || b.correct - a.correct
      );
    },
  };

  return {
    repo,
    predictions,
    setCycle: (next: number) => {
      cycle = next;
    },
    markOverStarted: (c: number, inn: number, ov: number) => {
      startedOvers.add(`${c}:${inn}:${ov}`);
    },
    setOverStats: (
      c: number,
      inn: number,
      ov: number,
      stats: { legalBalls: number; totalRuns: number; inningsWickets: number }
    ) => {
      overStats.set(`${c}:${inn}:${ov}`, stats);
    },
  };
}

function makeBall(overrides: Partial<BallRecord>): BallRecord {
  return {
    matchId: "demo",
    seq: 1,
    cycle: 1,
    innings: 1,
    over: 1,
    ballInOver: 6,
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
    ...overrides,
  };
}

describe("predictionScoring — bucket boundaries and points", () => {
  it("maps boundary values 5/6 and 10/11 accurately", () => {
    expect(bucketForRuns(0)).toBe("0-5");
    expect(bucketForRuns(5)).toBe("0-5");
    expect(bucketForRuns(6)).toBe("6-10");
    expect(bucketForRuns(10)).toBe("6-10");
    expect(bucketForRuns(11)).toBe("11+");
    expect(bucketForRuns(24)).toBe("11+");
  });

  it("awards 10 for exact, 3 for adjacent, and 0 for opposite bucket", () => {
    expect(scorePrediction("0-5", 5)).toBe(10);
    expect(scorePrediction("6-10", 5)).toBe(3);
    expect(scorePrediction("11+", 5)).toBe(0);

    expect(scorePrediction("6-10", 8)).toBe(10);
    expect(scorePrediction("0-5", 8)).toBe(3);
    expect(scorePrediction("11+", 8)).toBe(3);

    expect(scorePrediction("11+", 11)).toBe(10);
    expect(scorePrediction("6-10", 11)).toBe(3);
    expect(scorePrediction("0-5", 11)).toBe(0);
  });
});

describe("Predictions API, locking, cycles, settlement & leaderboard", () => {
  const token1 = signAuthToken({
    id: "u1",
    email: "aarav@example.com",
    name: "Aarav",
    role: "fan",
  });
  const token2 = signAuthToken({
    id: "u2",
    email: "diya@example.com",
    name: "Diya",
    role: "fan",
  });

  it("validates bucket (400), duplicate (409), late over (409), and allows next cycle", async () => {
    const store = createInMemoryPredictionsRepo();
    const app = createApp({ predictionsRepo: store.repo });

    const badBucket = await request(app)
      .post("/api/matches/demo/predictions")
      .set("Authorization", `Bearer ${token1}`)
      .send({ innings: 1, over: 1, bucket: "1-4" });
    expect(badBucket.status).toBe(400);

    const ok1 = await request(app)
      .post("/api/matches/demo/predictions")
      .set("Authorization", `Bearer ${token1}`)
      .send({ innings: 1, over: 1, bucket: "0-5" });
    expect(ok1.status).toBe(201);

    const dup = await request(app)
      .post("/api/matches/demo/predictions")
      .set("Authorization", `Bearer ${token1}`)
      .send({ innings: 1, over: 1, bucket: "6-10" });
    expect(dup.status).toBe(409);
    expect(dup.body.error).toBe("duplicate_prediction");

    // Lock over 2 and verify late prediction is rejected.
    store.markOverStarted(1, 1, 2);
    const late = await request(app)
      .post("/api/matches/demo/predictions")
      .set("Authorization", `Bearer ${token2}`)
      .send({ innings: 1, over: 2, bucket: "6-10" });
    expect(late.status).toBe(409);
    expect(late.body.error).toBe("over_locked");

    // Advance simulator cycle: same fan can now predict over 1 again!
    store.setCycle(2);
    const nextCycle = await request(app)
      .post("/api/matches/demo/predictions")
      .set("Authorization", `Bearer ${token1}`)
      .send({ innings: 1, over: 1, bucket: "11+" });
    expect(nextCycle.status).toBe(201);
    expect(nextCycle.body.prediction.cycle).toBe(2);
  });

  it("settles idempotently on over completion & early 10-wicket innings end and broadcasts leaderboard", async () => {
    const store = createInMemoryPredictionsRepo();
    const broadcastEvents: MatchEvent[] = [];
    const service = createPredictionsService(store.repo, {
      publish(_id, evt) {
        broadcastEvents.push(evt);
      },
    });

    await service.submitPrediction({
      matchId: "demo",
      userId: "u1",
      innings: 1,
      over: 1,
      bucket: "6-10",
    });
    await service.submitPrediction({
      matchId: "demo",
      userId: "u2",
      innings: 1,
      over: 1,
      bucket: "0-5",
    });

    // Incomplete over (5 legal balls, 7 wickets): should NOT settle yet.
    store.setOverStats(1, 1, 1, { legalBalls: 5, totalRuns: 8, inningsWickets: 7 });
    const notYet = await service.settleAfterBall(makeBall({ over: 1 }));
    expect(notYet.settled).toBe(0);

    // 10th wicket falls on 5th legal ball (early innings termination): settles ONCE!
    store.setOverStats(1, 1, 1, { legalBalls: 5, totalRuns: 8, inningsWickets: 10 });
    const firstSettle = await service.settleAfterBall(makeBall({ over: 1, wicket: true }));
    expect(firstSettle.settled).toBe(2);

    // Calling settlement again must NOT double-score!
    const secondSettle = await service.settleAfterBall(makeBall({ over: 1 }));
    expect(secondSettle.settled).toBe(0);

    const lb = await service.getLeaderboard("demo");
    expect(lb).toEqual([
      { userId: "u1", name: "Aarav", points: 10, correct: 1, predictions: 1 },
      { userId: "u2", name: "Diya", points: 3, correct: 0, predictions: 1 },
    ]);

    expect(broadcastEvents).toHaveLength(1);
    expect(broadcastEvents[0].type).toBe("leaderboard");
    expect(broadcastEvents[0].entries).toEqual(lb);
  });
});
