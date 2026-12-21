import type { BallRecord, Scoreboard } from "../../cricket/types.js";

export const COMMENTARY_SYSTEM_PROMPT = `You are a concise cricket commentator.
Write EXACTLY ONE exciting sentence of at most 25 words describing ONLY the current delivery.
CRITICAL RULES:
- Use ONLY the facts provided in the user JSON.
- Do NOT invent player names, runs, wickets, overs, or historical facts.
- Every number you mention MUST appear in the provided JSON facts.
- Return valid JSON in the exact format: {"text": "..."}`;

export function buildCommentaryUserPrompt(ball: BallRecord, scoreboard: Scoreboard): string {
  return JSON.stringify({
    innings: ball.innings,
    over: ball.over,
    ballInOver: ball.ballInOver,
    batter: ball.batter,
    bowler: ball.bowler,
    runsBat: ball.runsBat,
    extras: ball.extras,
    extraType: ball.extraType,
    wicket: ball.wicket,
    wicketType: ball.wicketType,
    score: scoreboard.runs,
    wickets: scoreboard.wickets,
    overs: scoreboard.overs,
  });
}
