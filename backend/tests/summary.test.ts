import { describe, it, expect } from "vitest";
import {
  buildGroundedHighlights,
  SummaryService,
  type InningsSummaryRecord,
} from "../src/modules/ai/services/SummaryService.js";
import type { BallRecord } from "../src/modules/cricket/types.js";
import type { MatchEvent } from "../src/ws/broadcaster.js";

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
    runsBat: 6,
    extras: 0,
    extraType: null,
    wicket: false,
    wicketType: null,
    dismissed: null,
    createdAt: "2026-12-21T00:00:00.000Z",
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
    runsBat: 0,
    extras: 0,
    extraType: null,
    wicket: true,
    wicketType: "bowled",
    dismissed: "R. Sharma",
    createdAt: "2026-12-21T00:00:02.000Z",
  },
];

describe("SummaryService (bonus grounded innings summary)", () => {
  it("produces exactly three database-grounded highlights", () => {
    const highlights = buildGroundedHighlights(1, 1, sampleBalls);
    expect(highlights).toHaveLength(3);
    expect(highlights[0]).toContain("6/1");
    expect(highlights[1]).toContain("R. Sharma");
    expect(highlights[2]).toContain("M. Starc");
  });

  it("saves and broadcasts innings_summary event", async () => {
    const broadcasts: MatchEvent[] = [];
    let saved: InningsSummaryRecord | null = null;

    const svc = new SummaryService({
      repo: {
        async saveSummary(rec) {
          saved = { ...rec, createdAt: "2026-12-21T00:00:05.000Z" };
          return saved;
        },
        async getLatestSummary() {
          return saved;
        },
      },
      broadcaster: {
        publish(_id, evt) {
          broadcasts.push(evt);
        },
      },
    });

    const out = await svc.generateAndSave("demo", 1, 1, sampleBalls);
    expect(out.highlights).toHaveLength(3);
    expect(broadcasts[0].type).toBe("innings_summary");
  });
});
