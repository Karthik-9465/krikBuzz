import { getPool } from "../../../db/pool.js";
import type { Broadcaster } from "../../../ws/broadcaster.js";
import { computeScoreboard } from "../../cricket/scoreboard.js";
import type { BallRecord } from "../../cricket/types.js";

export interface InningsSummaryRecord {
  matchId: string;
  cycle: number;
  innings: 1 | 2;
  highlights: [string, string, string];
  createdAt: string;
}

export interface SummaryRepository {
  saveSummary(record: Omit<InningsSummaryRecord, "createdAt">): Promise<InningsSummaryRecord>;
  getLatestSummary(matchId: string): Promise<InningsSummaryRecord | null>;
}

export const pgSummaryRepository: SummaryRepository = {
  async saveSummary({ matchId, cycle, innings, highlights }) {
    const res = await getPool().query<{ created_at: Date }>(
      `INSERT INTO innings_summaries (match_id, cycle, innings, highlights)
       VALUES ($1, $2, $3, $4::jsonb)
       ON CONFLICT (match_id, cycle, innings)
       DO UPDATE SET highlights = EXCLUDED.highlights
       RETURNING created_at`,
      [matchId, cycle, innings, JSON.stringify(highlights)]
    );
    return {
      matchId,
      cycle,
      innings,
      highlights,
      createdAt: res.rows[0].created_at.toISOString(),
    };
  },

  async getLatestSummary(matchId) {
    const res = await getPool().query<{
      match_id: string;
      cycle: number;
      innings: 1 | 2;
      highlights: [string, string, string];
      created_at: Date;
    }>(
      `SELECT match_id, cycle, innings, highlights, created_at
       FROM innings_summaries
       WHERE match_id = $1
       ORDER BY cycle DESC, innings DESC
       LIMIT 1`,
      [matchId]
    );
    const row = res.rows[0];
    if (!row) return null;
    return {
      matchId: row.match_id,
      cycle: row.cycle,
      innings: row.innings,
      highlights: row.highlights,
      createdAt: row.created_at.toISOString(),
    };
  },
};

/**
 * Generates EXACTLY three database-grounded highlights from recorded innings balls.
 */
export function buildGroundedHighlights(
  cycle: number,
  innings: 1 | 2,
  balls: readonly BallRecord[]
): [string, string, string] {
  const sb = computeScoreboard(balls, { cycle, innings });
  const scoped = balls.filter((b) => b.cycle === cycle && b.innings === innings);

  const highlight1 = `Innings ${innings} total: ${sb.runs}/${sb.wickets} in ${sb.overs} overs (RR ${sb.runRate.toFixed(2)}, ${sb.extras.total} extras).`;

  const topBatter = [...sb.batters].sort((a, b) => b.runs - a.runs || a.balls - b.balls)[0];
  const highlight2 = topBatter
    ? `Top scorer: ${topBatter.name} with ${topBatter.runs} runs off ${topBatter.balls} balls (${topBatter.fours} fours, ${topBatter.sixes} sixes).`
    : "Top scorer: No batting runs recorded yet.";

  const topBowler = [...sb.bowlers].sort((a, b) => b.wickets - a.wickets || a.runsConceded - b.runsConceded)[0];
  const fours = scoped.filter((b) => b.runsBat === 4).length;
  const sixes = scoped.filter((b) => b.runsBat === 6).length;
  const highlight3 =
    topBowler && topBowler.wickets > 0
      ? `Pick of the bowlers: ${topBowler.name} with ${topBowler.wickets}/${topBowler.runsConceded} in ${topBowler.overs} overs.`
      : `Boundary tally: ${fours} fours and ${sixes} sixes scored in this innings.`;

  return [highlight1, highlight2, highlight3];
}

export class SummaryService {
  private readonly repo: SummaryRepository;
  private readonly broadcaster?: Broadcaster;

  constructor(options: { repo?: SummaryRepository; broadcaster?: Broadcaster } = {}) {
    this.repo = options.repo ?? pgSummaryRepository;
    this.broadcaster = options.broadcaster;
  }

  public async generateAndSave(
    matchId: string,
    cycle: number,
    innings: 1 | 2,
    balls: readonly BallRecord[]
  ): Promise<InningsSummaryRecord> {
    const highlights = buildGroundedHighlights(cycle, innings, balls);
    const saved = await this.repo.saveSummary({ matchId, cycle, innings, highlights });
    if (this.broadcaster) {
      await this.broadcaster.publish(matchId, {
        type: "innings_summary",
        matchId,
        cycle,
        innings,
        highlights,
        emittedAt: saved.createdAt,
      });
    }
    return saved;
  }

  public getLatest(matchId: string): Promise<InningsSummaryRecord | null> {
    return this.repo.getLatestSummary(matchId);
  }
}
