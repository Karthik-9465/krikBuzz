import { describe, it, expect } from "vitest";
import request from "supertest";
import { createApp } from "../src/app.js";
import { signAuthToken } from "../src/middleware/auth.js";
import { computeScoreboard } from "../src/modules/cricket/scoreboard.js";
import type { BallRecord } from "../src/modules/cricket/types.js";
import type { MatchesRepository } from "../src/modules/matches/matches.service.js";
import type { SimulatorController } from "../src/modules/matches/matches.routes.js";

process.env.NODE_ENV = "test";
process.env.DATABASE_URL = "postgresql://test:test@localhost:5432/test";
process.env.JWT_SECRET = "test-jwt-secret-key-that-is-at-least-32-chars";

const sampleBalls: BallRecord[] = [
  {
    matchId: "demo",
    seq: 1,
    cycle: 1,
    innings: 1,
    over: 1,
    ballInOver: 1,
    isLegal: true,
    batter: "R. Sharma",
    bowler: "M. Starc",
    runsBat: 4,
    extras: 0,
    extraType: null,
    wicket: false,
    wicketType: null,
    dismissed: null,
    createdAt: "2026-12-21T00:00:01.000Z",
    commentary: { text: "Cracked through cover for four.", source: "template" },
  },
  {
    matchId: "demo",
    seq: 2,
    cycle: 1,
    innings: 1,
    over: 1,
    ballInOver: 2,
    isLegal: true,
    batter: "R. Sharma",
    bowler: "M. Starc",
    runsBat: 1,
    extras: 0,
    extraType: null,
    wicket: false,
    wicketType: null,
    dismissed: null,
    createdAt: "2026-12-21T00:00:03.000Z",
    commentary: null,
  },
];

function createStubMatchesRepo(): MatchesRepository {
  return {
    async listMatches() {
      return [
        {
          id: "demo",
          teamA: "India",
          teamB: "Australia",
          oversPerInnings: 10,
          status: "live",
          lastSeq: 2,
          cycle: 1,
          scoreboard: computeScoreboard(sampleBalls),
        },
      ];
    },
    async matchExists(matchId) {
      return matchId === "demo";
    },
    async getBallsSince(matchId, since) {
      if (matchId !== "demo") return [];
      return sampleBalls.filter((b) => b.seq > since).sort((a, b) => a.seq - b.seq);
    },
  };
}

function createStubSimulator(): SimulatorController {
  let state = {
    matchId: "demo",
    running: false,
    hasLock: false,
    intervalMs: 2000,
    cycle: 1,
    innings: 1 as 1 | 2,
    lastSeq: 2,
    pausedBetweenCycles: false,
  };
  return {
    async start() {
      state = { ...state, running: true, hasLock: true };
      return state;
    },
    async stop() {
      state = { ...state, running: false, hasLock: false };
      return state;
    },
    async reset() {
      state = { ...state, cycle: state.cycle + 1, innings: 1 };
      return state;
    },
    getStatus() {
      return state;
    },
  };
}

describe("Matches, Balls History, and Admin Simulate API", () => {
  const sim = createStubSimulator();
  const app = createApp({
    matchesRepo: createStubMatchesRepo(),
    getSimulator: (id) => (id === "demo" ? sim : null),
  });

  const fanToken = signAuthToken({
    id: "fan-1",
    email: "fan@example.com",
    name: "Fan",
    role: "fan",
  });

  const adminToken = signAuthToken({
    id: "admin-1",
    email: "admin@example.com",
    name: "Admin",
    role: "admin",
  });

  it("GET /api/matches includes demo match", async () => {
    const res = await request(app).get("/api/matches");
    expect(res.status).toBe(200);
    expect(res.body.matches).toHaveLength(1);
    expect(res.body.matches[0].id).toBe("demo");
    expect(res.body.matches[0].scoreboard.runs).toBe(5);
  });

  it("GET /api/matches/demo/balls?since=<seq> filters and sorts ascending with commentary", async () => {
    const all = await request(app).get("/api/matches/demo/balls?since=0");
    expect(all.status).toBe(200);
    expect(all.body.balls.map((b: BallRecord) => b.seq)).toEqual([1, 2]);
    expect(all.body.balls[0].commentary.text).toBe("Cracked through cover for four.");

    const incremental = await request(app).get("/api/matches/demo/balls?since=1");
    expect(incremental.status).toBe(200);
    expect(incremental.body.balls.map((b: BallRecord) => b.seq)).toEqual([2]);
  });

  it("validates since parameter and unknown match IDs", async () => {
    const badSince = await request(app).get("/api/matches/demo/balls?since=-1");
    expect(badSince.status).toBe(400);

    const notFound = await request(app).get("/api/matches/unknown/balls?since=0");
    expect(notFound.status).toBe(404);
  });

  it("POST /api/matches/demo/simulate enforces admin auth and handles start/stop/reset", async () => {
    const unauth = await request(app)
      .post("/api/matches/demo/simulate")
      .send({ action: "start" });
    expect(unauth.status).toBe(401);

    const fanRes = await request(app)
      .post("/api/matches/demo/simulate")
      .set("Authorization", `Bearer ${fanToken}`)
      .send({ action: "start" });
    expect(fanRes.status).toBe(403);

    const badAction = await request(app)
      .post("/api/matches/demo/simulate")
      .set("Authorization", `Bearer ${adminToken}`)
      .send({ action: "destroy" });
    expect(badAction.status).toBe(400);

    const startRes = await request(app)
      .post("/api/matches/demo/simulate")
      .set("Authorization", `Bearer ${adminToken}`)
      .send({ action: "start" });
    expect(startRes.status).toBe(200);
    expect(startRes.body.status.running).toBe(true);

    const resetRes = await request(app)
      .post("/api/matches/demo/simulate")
      .set("Authorization", `Bearer ${adminToken}`)
      .send({ action: "reset" });
    expect(resetRes.status).toBe(200);
    expect(resetRes.body.status.cycle).toBe(2);

    const stopRes = await request(app)
      .post("/api/matches/demo/simulate")
      .set("Authorization", `Bearer ${adminToken}`)
      .send({ action: "stop" });
    expect(stopRes.status).toBe(200);
    expect(stopRes.body.status.running).toBe(false);
  });
});
