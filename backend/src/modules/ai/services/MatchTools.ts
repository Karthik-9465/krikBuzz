import { getPool } from "../../../db/pool.js";
import { computeScoreboard } from "../../cricket/scoreboard.js";
import type { BallRecord, ExtraType, WicketType } from "../../cricket/types.js";
import type { AIToolDefinition } from "../providers/AIProvider.interface.js";
import type { MatchToolName } from "../constants/ai.constants.js";

export interface MatchToolArgs {
  innings?: 1 | 2;
  over?: number;
  batter?: string;
  bowler?: string;
  n?: number;
}

export interface MatchToolsDataSource {
  getMatchCycleBalls(matchId: string): Promise<{ cycle: number; balls: BallRecord[] } | null>;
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

export const pgMatchToolsDataSource: MatchToolsDataSource = {
  async getMatchCycleBalls(matchId) {
    const matchRes = await getPool().query<{ cycle: number }>(
      "SELECT cycle FROM matches WHERE id = $1",
      [matchId]
    );
    if (!matchRes.rows[0]) return null;
    const cycle = matchRes.rows[0].cycle;

    const ballsRes = await getPool().query<BallRow>(
      `SELECT match_id, seq, cycle, innings, over, ball_in_over, is_legal,
              batter, bowler, runs_bat, extras, extra_type,
              wicket, wicket_type, dismissed, created_at
       FROM balls
       WHERE match_id = $1 AND cycle = $2
       ORDER BY seq ASC`,
      [matchId, cycle]
    );

    const balls: BallRecord[] = ballsRes.rows.map((r) => ({
      matchId: r.match_id,
      seq: Number(r.seq),
      cycle: r.cycle,
      innings: r.innings,
      over: r.over,
      ballInOver: r.ball_in_over,
      isLegal: r.is_legal,
      batter: r.batter,
      bowler: r.bowler,
      runsBat: r.runs_bat,
      extras: r.extras,
      extraType: r.extra_type,
      wicket: r.wicket,
      wicketType: r.wicket_type,
      dismissed: r.dismissed,
      createdAt: r.created_at.toISOString(),
    }));

    return { cycle, balls };
  },
};

export const MATCH_TOOL_DEFINITIONS: AIToolDefinition[] = [
  {
    name: "get_score",
    description: "Get the current score, wickets, overs, and run rate.",
    parameters: {
      type: "object",
      properties: { innings: { type: "integer", enum: [1, 2] } },
    },
  },
  {
    name: "top_scorer",
    description: "Find the batter with the most runs in the current or given innings.",
    parameters: {
      type: "object",
      properties: { innings: { type: "integer", enum: [1, 2] } },
    },
  },
  {
    name: "top_bowler",
    description: "Find the bowler with the most wickets in the current or given innings.",
    parameters: {
      type: "object",
      properties: { innings: { type: "integer", enum: [1, 2] } },
    },
  },
  {
    name: "wickets_by_bowler",
    description: "Get wickets and runs conceded by a specific bowler.",
    parameters: {
      type: "object",
      properties: {
        bowler: { type: "string" },
        innings: { type: "integer", enum: [1, 2] },
      },
      required: ["bowler"],
    },
  },
  {
    name: "runs_by_batter",
    description: "Get runs, balls faced, fours, and sixes for a specific batter.",
    parameters: {
      type: "object",
      properties: {
        batter: { type: "string" },
        innings: { type: "integer", enum: [1, 2] },
      },
      required: ["batter"],
    },
  },
  {
    name: "over_runs",
    description: "Get total runs (including extras) and wickets in a specific over.",
    parameters: {
      type: "object",
      properties: {
        over: { type: "integer" },
        innings: { type: "integer", enum: [1, 2] },
      },
      required: ["over"],
    },
  },
  {
    name: "boundary_count",
    description: "Get total fours and sixes hit in the current or given innings.",
    parameters: {
      type: "object",
      properties: { innings: { type: "integer", enum: [1, 2] } },
    },
  },
  {
    name: "extras_summary",
    description: "Get breakdown of extras (wides, no-balls, byes, leg-byes).",
    parameters: {
      type: "object",
      properties: { innings: { type: "integer", enum: [1, 2] } },
    },
  },
  {
    name: "last_n_balls",
    description: "Get the last N deliveries recorded in the current cycle.",
    parameters: {
      type: "object",
      properties: { n: { type: "integer" } },
    },
  },
  {
    name: "fall_of_wickets",
    description: "List wickets fallen with score, over, batter, and dismissal type.",
    parameters: {
      type: "object",
      properties: { innings: { type: "integer", enum: [1, 2] } },
    },
  },
];

export interface ExecutedToolResult {
  tool: MatchToolName;
  data: Record<string, unknown>;
  deterministicAnswer: string;
}

/**
 * Executes one of the 10 allowlisted, parameterized match-stat tools.
 * Zero arbitrary SQL is ever constructed or accepted.
 */
export function executeMatchTool(
  tool: MatchToolName,
  args: MatchToolArgs,
  cycle: number,
  balls: readonly BallRecord[]
): ExecutedToolResult {
  const scoreboard = computeScoreboard(balls, {
    cycle,
    innings: args.innings,
  });
  const scopedInnings = scoreboard.innings ?? args.innings ?? 1;
  const scopedBalls = balls.filter(
    (b) => b.cycle === cycle && b.innings === scopedInnings
  );

  switch (tool) {
    case "get_score": {
      const data = {
        innings: scopedInnings,
        runs: scoreboard.runs,
        wickets: scoreboard.wickets,
        overs: scoreboard.overs,
        runRate: scoreboard.runRate,
      };
      return {
        tool,
        data,
        deterministicAnswer:
          scoreboard.legalBalls === 0 && scoreboard.runs === 0
            ? `No balls have been recorded yet in innings ${scopedInnings} (0/0 in 0.0 overs).`
            : `The score is ${scoreboard.runs}/${scoreboard.wickets} in ${scoreboard.overs} overs (run rate ${scoreboard.runRate}).`,
      };
    }

    case "top_scorer": {
      const sorted = [...scoreboard.batters].sort(
        (a, b) => b.runs - a.runs || a.balls - b.balls
      );
      const top = sorted[0];
      if (!top) {
        return {
          tool,
          data: { innings: scopedInnings, topScorer: null },
          deterministicAnswer: "No batting data has been recorded yet in this innings.",
        };
      }
      return {
        tool,
        data: {
          innings: scopedInnings,
          batter: top.name,
          runs: top.runs,
          balls: top.balls,
          fours: top.fours,
          sixes: top.sixes,
        },
        deterministicAnswer: `${top.name} is the top scorer with ${top.runs} runs off ${top.balls} balls (${top.fours} fours, ${top.sixes} sixes).`,
      };
    }

    case "top_bowler": {
      const sorted = [...scoreboard.bowlers].sort(
        (a, b) => b.wickets - a.wickets || a.runsConceded - b.runsConceded
      );
      const top = sorted[0];
      if (!top) {
        return {
          tool,
          data: { innings: scopedInnings, topBowler: null },
          deterministicAnswer: "No bowling data has been recorded yet in this innings.",
        };
      }
      return {
        tool,
        data: {
          innings: scopedInnings,
          bowler: top.name,
          wickets: top.wickets,
          runsConceded: top.runsConceded,
          overs: top.overs,
        },
        deterministicAnswer: `${top.name} leads the bowling with ${top.wickets} wicket${top.wickets === 1 ? "" : "s"} for ${top.runsConceded} runs in ${top.overs} overs.`,
      };
    }

    case "wickets_by_bowler": {
      const query = (args.bowler ?? "").toLowerCase();
      const bowler = scoreboard.bowlers.find((b) =>
        b.name.toLowerCase().includes(query)
      );
      if (!bowler || !query) {
        return {
          tool,
          data: { bowler: args.bowler ?? null, found: false },
          deterministicAnswer: `I could not find recorded bowling figures for ${args.bowler ?? "that bowler"} in this innings.`,
        };
      }
      return {
        tool,
        data: {
          bowler: bowler.name,
          wickets: bowler.wickets,
          runsConceded: bowler.runsConceded,
          overs: bowler.overs,
        },
        deterministicAnswer: `${bowler.name} has taken ${bowler.wickets} wicket${bowler.wickets === 1 ? "" : "s"} for ${bowler.runsConceded} runs in ${bowler.overs} overs.`,
      };
    }

    case "runs_by_batter": {
      const query = (args.batter ?? "").toLowerCase();
      const batter = scoreboard.batters.find((b) =>
        b.name.toLowerCase().includes(query)
      );
      if (!batter || !query) {
        return {
          tool,
          data: { batter: args.batter ?? null, found: false },
          deterministicAnswer: `I could not find recorded batting figures for ${args.batter ?? "that batter"} in this innings.`,
        };
      }
      return {
        tool,
        data: {
          batter: batter.name,
          runs: batter.runs,
          balls: batter.balls,
          fours: batter.fours,
          sixes: batter.sixes,
        },
        deterministicAnswer: `${batter.name} has scored ${batter.runs} runs off ${batter.balls} balls (${batter.fours} fours, ${batter.sixes} sixes).`,
      };
    }

    case "over_runs": {
      const overNum = args.over ?? 1;
      const overBalls = scopedBalls.filter((b) => b.over === overNum);
      if (overBalls.length === 0) {
        return {
          tool,
          data: { innings: scopedInnings, over: overNum, recorded: false },
          deterministicAnswer: `No deliveries have been recorded yet for over ${overNum} of innings ${scopedInnings}.`,
        };
      }
      const runs = overBalls.reduce((sum, b) => sum + b.runsBat + b.extras, 0);
      const wickets = overBalls.filter((b) => b.wicket).length;
      return {
        tool,
        data: { innings: scopedInnings, over: overNum, runs, wickets, deliveries: overBalls.length },
        deterministicAnswer: `Over ${overNum} of innings ${scopedInnings} produced ${runs} runs and ${wickets} wicket${wickets === 1 ? "" : "s"} (${overBalls.length} deliveries).`,
      };
    }

    case "boundary_count": {
      const fours = scopedBalls.filter((b) => b.runsBat === 4).length;
      const sixes = scopedBalls.filter((b) => b.runsBat === 6).length;
      return {
        tool,
        data: { innings: scopedInnings, fours, sixes, totalBoundaries: fours + sixes },
        deterministicAnswer: `There have been ${fours} fours and ${sixes} sixes (${fours + sixes} total boundaries) in innings ${scopedInnings}.`,
      };
    }

    case "extras_summary": {
      const e = scoreboard.extras;
      return {
        tool,
        data: { innings: scopedInnings, ...e },
        deterministicAnswer: `Extras total ${e.total}: ${e.wides} wides, ${e.noBalls} no-balls, ${e.byes} byes, and ${e.legByes} leg-byes.`,
      };
    }

    case "last_n_balls": {
      const n = Math.min(Math.max(args.n ?? 5, 1), 20);
      const recent = balls.filter((b) => b.cycle === cycle).slice(-n);
      if (recent.length === 0) {
        return {
          tool,
          data: { count: 0, balls: [] },
          deterministicAnswer: "No balls have been recorded in this match cycle yet.",
        };
      }
      const summary = recent
        .map((b) => {
          const runDesc = b.wicket
            ? "W"
            : b.extraType
            ? `${b.runsBat + b.extras}${b.extraType}`
            : String(b.runsBat);
          return `${b.over}.${b.ballInOver}: ${runDesc}`;
        })
        .join(", ");
      return {
        tool,
        data: {
          count: recent.length,
          summary,
          balls: recent.map((b) => ({
            seq: b.seq,
            over: b.over,
            ballInOver: b.ballInOver,
            runs: b.runsBat + b.extras,
            wicket: b.wicket,
          })),
        },
        deterministicAnswer: `Last ${recent.length} recorded deliveries: ${summary}.`,
      };
    }

    case "fall_of_wickets": {
      const running: BallRecord[] = [];
      const falls: Array<{ wicketNo: number; score: number; over: number; dismissed: string; type: string }> = [];
      for (const ball of scopedBalls) {
        running.push(ball);
        if (ball.wicket) {
          const sb = computeScoreboard(running, { cycle, innings: scopedInnings });
          falls.push({
            wicketNo: sb.wickets,
            score: sb.runs,
            over: ball.over,
            dismissed: ball.dismissed ?? ball.batter,
            type: ball.wicketType ?? "out",
          });
        }
      }
      if (falls.length === 0) {
        return {
          tool,
          data: { innings: scopedInnings, count: 0, falls: [] },
          deterministicAnswer: `No wickets have fallen yet in innings ${scopedInnings}.`,
        };
      }
      const text = falls
        .map((f) => `${f.wicketNo}-${f.score} (${f.dismissed}, ${f.type})`)
        .join(", ");
      return {
        tool,
        data: { innings: scopedInnings, count: falls.length, falls },
        deterministicAnswer: `Fall of wickets in innings ${scopedInnings}: ${text}.`,
      };
    }
  }
}
