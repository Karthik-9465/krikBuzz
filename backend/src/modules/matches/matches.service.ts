import { getPool } from "../../db/pool.js";
import { computeScoreboard } from "../cricket/scoreboard.js";
import type { BallRecord, ExtraType, Scoreboard, WicketType } from "../cricket/types.js";

export interface MatchSummary {
  id: string;
  teamA: string;
  teamB: string;
  oversPerInnings: number;
  status: string;
  lastSeq: number;
  cycle: number;
  scoreboard: Scoreboard;
}

export interface MatchesRepository {
  listMatches(): Promise<MatchSummary[]>;
  matchExists(matchId: string): Promise<boolean>;
  getBallsSince(matchId: string, since: number): Promise<BallRecord[]>;
}

interface MatchDbRow {
  id: string;
  team_a: string;
  team_b: string;
  overs_per_innings: number;
  status: string;
  last_seq: string | number;
  cycle: number;
}

interface BallWithCommentaryRow {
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
  commentary_text: string | null;
  commentary_source: "ai" | "template" | null;
}

function mapBallWithCommentary(row: BallWithCommentaryRow): BallRecord {
  return {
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
    createdAt: row.created_at instanceof Date ? row.created_at.toISOString() : String(row.created_at),
    commentary: row.commentary_text
      ? {
          text: row.commentary_text,
          source: row.commentary_source ?? "template",
        }
      : null,
  };
}

export const pgMatchesRepository: MatchesRepository = {
  async listMatches(): Promise<MatchSummary[]> {
    const pool = getPool();
    const matchRes = await pool.query<MatchDbRow>(
      `SELECT id, team_a, team_b, overs_per_innings, status, last_seq, cycle
       FROM matches
       ORDER BY id ASC`
    );

    const summaries: MatchSummary[] = [];
    for (const m of matchRes.rows) {
      const ballsRes = await pool.query<BallWithCommentaryRow>(
        `SELECT b.match_id, b.seq, b.cycle, b.innings, b.over, b.ball_in_over, b.is_legal,
                b.batter, b.bowler, b.runs_bat, b.extras, b.extra_type,
                b.wicket, b.wicket_type, b.dismissed, b.created_at,
                NULL::text AS commentary_text, NULL::text AS commentary_source
         FROM balls b
         WHERE b.match_id = $1 AND b.cycle = $2
         ORDER BY b.seq ASC`,
        [m.id, m.cycle]
      );
      const balls = ballsRes.rows.map(mapBallWithCommentary);
      const scoreboard = computeScoreboard(balls, { cycle: m.cycle });

      summaries.push({
        id: m.id,
        teamA: m.team_a,
        teamB: m.team_b,
        oversPerInnings: m.overs_per_innings,
        status: m.status,
        lastSeq: Number(m.last_seq),
        cycle: m.cycle,
        scoreboard,
      });
    }

    return summaries;
  },

  async matchExists(matchId: string): Promise<boolean> {
    const res = await getPool().query("SELECT 1 FROM matches WHERE id = $1", [matchId]);
    return (res.rowCount ?? 0) > 0;
  },

  async getBallsSince(matchId: string, since: number): Promise<BallRecord[]> {
    const res = await getPool().query<BallWithCommentaryRow>(
      `SELECT b.match_id, b.seq, b.cycle, b.innings, b.over, b.ball_in_over, b.is_legal,
              b.batter, b.bowler, b.runs_bat, b.extras, b.extra_type,
              b.wicket, b.wicket_type, b.dismissed, b.created_at,
              c.text AS commentary_text, c.source AS commentary_source
       FROM balls b
       LEFT JOIN commentary c
         ON c.match_id = b.match_id AND c.seq = b.seq
       WHERE b.match_id = $1 AND b.seq > $2
       ORDER BY b.seq ASC`,
      [matchId, since]
    );
    return res.rows.map(mapBallWithCommentary);
  },
};
