import { getPool } from "../../../db/pool.js";
import type { Broadcaster } from "../../../ws/broadcaster.js";
import type { BallRecord, Scoreboard } from "../../cricket/types.js";
import { MAX_COMMENTARY_WORDS } from "../constants/ai.constants.js";
import { buildCommentaryUserPrompt, COMMENTARY_SYSTEM_PROMPT } from "../prompts/commentary.prompt.js";
import { commentaryOutputSchema } from "../validators/AIResponse.schema.js";
import type { AIOrchestrator } from "./AIOrchestrator.js";

export interface CommentaryRepository {
  saveCommentary(input: {
    matchId: string;
    seq: number;
    text: string;
    source: "ai" | "template";
  }): Promise<void>;
}

export const pgCommentaryRepository: CommentaryRepository = {
  async saveCommentary({ matchId, seq, text, source }) {
    await getPool().query(
      `INSERT INTO commentary (match_id, seq, text, source)
       VALUES ($1, $2, $3, $4)
       ON CONFLICT (match_id, seq) DO NOTHING`,
      [matchId, seq, text, source]
    );
  },
};

/**
 * Extracts all numeric tokens from generated text (including decimals like 3.1).
 */
export function extractNumbers(text: string): string[] {
  return text.match(/\d+(?:\.\d+)?/g) ?? [];
}

/**
 * Verifies every numeric claim in AI commentary exists in the supplied facts.
 * Also rejects overly long lines so commentary stays crisp one-sentence broadcast style.
 */
export function validateCommentaryGrounding(
  text: string,
  ball: BallRecord,
  scoreboard: Scoreboard
): boolean {
  const words = text.trim().split(/\s+/).filter(Boolean);
  if (words.length === 0 || words.length > MAX_COMMENTARY_WORDS) {
    return false;
  }

  const allowedNumbers = new Set<string>([
    String(ball.innings),
    String(ball.over),
    String(ball.ballInOver),
    String(ball.runsBat),
    String(ball.extras),
    String(ball.runsBat + ball.extras),
    String(scoreboard.runs),
    String(scoreboard.wickets),
    scoreboard.overs,
    String(scoreboard.legalBalls),
    ...scoreboard.overs.split("."),
  ]);

  const claimed = extractNumbers(text);
  return claimed.every((num) => allowedNumbers.has(num));
}

/**
 * Deterministic template fallback used whenever AI fails, times out,
 * or introduces an unsupported numeric claim.
 */
export function buildTemplateCommentary(ball: BallRecord, scoreboard: Scoreboard): string {
  const score = `${scoreboard.runs}/${scoreboard.wickets} (${scoreboard.overs})`;

  if (ball.wicket) {
    const how = ball.wicketType ? ball.wicketType.replace("_", " ") : "out";
    return `Wicket! ${ball.batter} is dismissed (${how}) off ${ball.bowler}; score moves to ${score}.`;
  }
  if (ball.extraType === "wide") {
    return `Wide ball from ${ball.bowler}, extra run added; ${score}.`;
  }
  if (ball.extraType === "noball") {
    return ball.runsBat > 0
      ? `No-ball from ${ball.bowler} and ${ball.batter} takes ${ball.runsBat} off the bat; ${score}.`
      : `No-ball from ${ball.bowler}, extra run added; ${score}.`;
  }
  if (ball.extraType === "bye") {
    return `${ball.extras} bye${ball.extras > 1 ? "s" : ""} sneak through off ${ball.bowler}; ${score}.`;
  }
  if (ball.extraType === "legbye") {
    return `${ball.extras} leg-bye${ball.extras > 1 ? "s" : ""} off ${ball.batter}'s pads; ${score}.`;
  }
  if (ball.runsBat === 6) {
    return `Six! ${ball.batter} launches ${ball.bowler} over the ropes; ${score}.`;
  }
  if (ball.runsBat === 4) {
    return `Four! ${ball.batter} finds the boundary off ${ball.bowler}; ${score}.`;
  }
  if (ball.runsBat === 0) {
    return `Dot ball from ${ball.bowler} to ${ball.batter}; ${score}.`;
  }
  return `${ball.batter} takes ${ball.runsBat} run${ball.runsBat > 1 ? "s" : ""} off ${ball.bowler}; ${score}.`;
}

interface CommentaryJob {
  ball: BallRecord;
  scoreboard: Scoreboard;
}

/**
 * Asynchronous, bounded-queue per-ball commentary generator.
 * NEVER blocks the live ball WebSocket broadcast.
 */
export class CommentaryService {
  private readonly orchestrator?: AIOrchestrator;
  private readonly repo: CommentaryRepository;
  private readonly broadcaster?: Broadcaster;
  private readonly maxQueueSize: number;
  private readonly queue: CommentaryJob[] = [];
  private processing = false;

  constructor(options: {
    orchestrator?: AIOrchestrator;
    repo?: CommentaryRepository;
    broadcaster?: Broadcaster;
    maxQueueSize?: number;
  }) {
    this.orchestrator = options.orchestrator;
    this.repo = options.repo ?? pgCommentaryRepository;
    this.broadcaster = options.broadcaster;
    this.maxQueueSize = options.maxQueueSize ?? 200;
  }

  public enqueue(ball: BallRecord, scoreboard: Scoreboard): void {
    if (this.queue.length >= this.maxQueueSize) {
      // Drop oldest pending item under extreme pressure; live feed stays unaffected.
      this.queue.shift();
    }
    this.queue.push({ ball, scoreboard });
    void this.drainQueue();
  }

  private async drainQueue(): Promise<void> {
    if (this.processing) return;
    this.processing = true;
    try {
      while (this.queue.length > 0) {
        const job = this.queue.shift()!;
        await this.processBall(job.ball, job.scoreboard);
      }
    } finally {
      this.processing = false;
    }
  }

  public async processBall(
    ball: BallRecord,
    scoreboard: Scoreboard
  ): Promise<{ text: string; source: "ai" | "template" }> {
    let text = "";
    let source: "ai" | "template" = "template";

    if (this.orchestrator) {
      try {
        const res = await this.orchestrator.json(
          "commentary",
          {
            systemPrompt: COMMENTARY_SYSTEM_PROMPT,
            userPrompt: buildCommentaryUserPrompt(ball, scoreboard),
            temperature: 0.2,
            maxTokens: 100,
          },
          commentaryOutputSchema
        );

        if (validateCommentaryGrounding(res.data.text, ball, scoreboard)) {
          text = res.data.text;
          source = "ai";
        } else {
          console.warn(
            `Commentary failed numeric grounding for match=${ball.matchId} seq=${ball.seq}; using template.`
          );
        }
      } catch {
        // Fallback to deterministic template commentary without breaking the feed.
      }
    }

    if (!text) {
      text = buildTemplateCommentary(ball, scoreboard);
      source = "template";
    }

    await this.repo.saveCommentary({
      matchId: ball.matchId,
      seq: ball.seq,
      text,
      source,
    });

    if (this.broadcaster) {
      await this.broadcaster.publish(ball.matchId, {
        type: "commentary",
        matchId: ball.matchId,
        seq: ball.seq,
        text,
        source,
      });
    }

    return { text, source };
  }
}
