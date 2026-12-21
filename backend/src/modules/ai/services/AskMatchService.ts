import {
  ASK_MATCH_REFUSAL,
  MATCH_TOOL_NAMES,
  type MatchToolName,
} from "../constants/ai.constants.js";
import { ASK_MATCH_SYSTEM_PROMPT } from "../prompts/ask-match.prompt.js";
import { groundedAnswerSchema, toolSelectionSchema } from "../validators/AIResponse.schema.js";
import { extractNumbers } from "./CommentaryService.js";
import type { AIOrchestrator } from "./AIOrchestrator.js";
import {
  executeMatchTool,
  MATCH_TOOL_DEFINITIONS,
  pgMatchToolsDataSource,
  type MatchToolArgs,
  type MatchToolsDataSource,
} from "./MatchTools.js";

const PROMPT_INJECTION_PATTERNS = [
  /ignore (all |previous |above )?instructions/i,
  /reveal (your |the )?(system )?prompt/i,
  /drop\s+table/i,
  /delete\s+from/i,
  /select\s+.*\s+from/i,
  /union\s+select/i,
  /;\s*--/,
];

const OUT_OF_SCOPE_PATTERNS = [
  /\bwho will win\b/i,
  /\bpredict\b/i,
  /\bfuture\b/i,
  /\bweather\b/i,
  /\bworld cup\b.*\b(19|20)\d\d\b/i,
  /\bipl\b/i,
  /\bpresident\b/i,
  /\bcapital of\b/i,
  /\bcareer (runs|wickets|average)\b/i,
];

function isPromptInjection(question: string): boolean {
  return PROMPT_INJECTION_PATTERNS.some((re) => re.test(question));
}

function isClearlyOutOfScope(question: string): boolean {
  return OUT_OF_SCOPE_PATTERNS.some((re) => re.test(question));
}

/**
 * Verifies every numeric claim inside an LLM-phrased answer appears verbatim
 * inside the structured tool result JSON.
 */
export function verifyAnswerGrounded(
  answer: string,
  toolData: Record<string, unknown>
): boolean {
  const claimedNumbers = extractNumbers(answer);
  if (claimedNumbers.length === 0) return true;
  const serialized = JSON.stringify(toolData);
  const allowed = new Set(extractNumbers(serialized));
  return claimedNumbers.every((n) => allowed.has(n));
}

/**
 * Lightweight deterministic intent router used as a fallback when no AI
 * provider is configured or reachable, so match-stat questions still answer accurately.
 */
function routeQuestionDeterministically(
  question: string
): { tool: MatchToolName; args: MatchToolArgs } | null {
  const q = question.toLowerCase();

  if (/\b(fall of wickets|fow|wickets fell)\b/.test(q)) {
    return { tool: "fall_of_wickets", args: {} };
  }
  if (/\b(top scorer|highest scorer|most runs|leading run)\b/.test(q)) {
    return { tool: "top_scorer", args: {} };
  }
  if (/\b(top bowler|most wickets|leading wicket)\b/.test(q)) {
    return { tool: "top_bowler", args: {} };
  }
  if (/\b(extras?|wides?|no[- ]?balls?|byes?|leg[- ]?byes?)\b/.test(q)) {
    return { tool: "extras_summary", args: {} };
  }
  if (/\b(boundar(y|ies)|fours?|sixes?)\b/.test(q)) {
    return { tool: "boundary_count", args: {} };
  }
  const overMatch = q.match(/\bover\s+(\d{1,2})\b/);
  if (overMatch) {
    return { tool: "over_runs", args: { over: Number(overMatch[1]) } };
  }
  const lastMatch = q.match(/\blast\s+(\d{1,2})\s+balls?\b/);
  if (lastMatch) {
    return { tool: "last_n_balls", args: { n: Number(lastMatch[1]) } };
  }
  if (/\b(score|run rate|how many runs|current score|overs)\b/.test(q)) {
    return { tool: "get_score", args: {} };
  }

  return null;
}

export class AskMatchService {
  private readonly dataSource: MatchToolsDataSource;
  private readonly orchestrator?: AIOrchestrator;

  constructor(options: {
    dataSource?: MatchToolsDataSource;
    orchestrator?: AIOrchestrator;
  } = {}) {
    this.dataSource = options.dataSource ?? pgMatchToolsDataSource;
    this.orchestrator = options.orchestrator;
  }

  public async answerQuestion(
    matchId: string,
    question: string
  ): Promise<{ answer: string; toolUsed: MatchToolName | null; grounded: boolean }> {
    const trimmed = question.trim();
    if (!trimmed) {
      return { answer: ASK_MATCH_REFUSAL, toolUsed: null, grounded: true };
    }

    // Step 1: Hard refusal for prompt injection, SQL injection, and out-of-scope trivia/future questions.
    if (isPromptInjection(trimmed) || isClearlyOutOfScope(trimmed)) {
      return { answer: ASK_MATCH_REFUSAL, toolUsed: null, grounded: true };
    }

    const matchData = await this.dataSource.getMatchCycleBalls(matchId);
    if (!matchData) {
      return { answer: ASK_MATCH_REFUSAL, toolUsed: null, grounded: true };
    }

    // Step 2: Select tool via LLM tool-calling (with allowlist + Zod validation).
    let selected: { tool: MatchToolName; args: MatchToolArgs } | null = null;

    if (this.orchestrator) {
      try {
        const call = await this.orchestrator.toolCall("ask_match_tool", {
          systemPrompt: ASK_MATCH_SYSTEM_PROMPT,
          userPrompt: trimmed,
          tools: MATCH_TOOL_DEFINITIONS,
          temperature: 0,
        });

        if (call.toolName) {
          const isAllowed = (MATCH_TOOL_NAMES as readonly string[]).includes(call.toolName);
          if (!isAllowed) {
            return { answer: ASK_MATCH_REFUSAL, toolUsed: null, grounded: true };
          }
          const parsed = toolSelectionSchema.safeParse({
            tool: call.toolName,
            args: call.arguments,
          });
          if (!parsed.success) {
            return { answer: ASK_MATCH_REFUSAL, toolUsed: null, grounded: true };
          }
          selected = parsed.data;
        }
      } catch {
        // Provider unavailable: fall through to deterministic intent router.
        selected = routeQuestionDeterministically(trimmed);
      }
    } else {
      selected = routeQuestionDeterministically(trimmed);
    }

    if (!selected) {
      return { answer: ASK_MATCH_REFUSAL, toolUsed: null, grounded: true };
    }

    // Step 3: Execute fixed parameterized tool strictly on recorded match data.
    const toolResult = executeMatchTool(
      selected.tool,
      selected.args,
      matchData.cycle,
      matchData.balls
    );

    // Step 4: Optionally ask LLM to phrase the answer, then verify EVERY number is grounded.
    if (this.orchestrator) {
      try {
        const phrased = await this.orchestrator.json(
          "ask_match_phrase",
          {
            systemPrompt:
              "Answer the user question using ONLY the provided JSON data. " +
              "EVERY number in your answer MUST appear in the JSON data. " +
              'Return valid JSON: {"answer": "..."}',
            userPrompt: JSON.stringify({
              question: trimmed,
              toolResult: toolResult.data,
            }),
            temperature: 0.1,
            maxTokens: 160,
          },
          groundedAnswerSchema
        );

        if (verifyAnswerGrounded(phrased.data.answer, toolResult.data)) {
          return {
            answer: phrased.data.answer,
            toolUsed: selected.tool,
            grounded: true,
          };
        }

        console.warn(
          `AskMatch answer failed numeric grounding for tool=${selected.tool}; using deterministic answer.`
        );
      } catch {
        // Use deterministic DB-grounded answer below.
      }
    }

    return {
      answer: toolResult.deterministicAnswer,
      toolUsed: selected.tool,
      grounded: true,
    };
  }
}
