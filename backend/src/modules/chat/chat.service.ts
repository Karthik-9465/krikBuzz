import { getPool } from "../../db/pool.js";
import { HttpError } from "../../middleware/errorHandler.js";
import type { Broadcaster } from "../../ws/broadcaster.js";
import {
  moderateChatMessage,
  type ModerationClassifier,
} from "./moderation.js";

export interface ChatMessageRecord {
  id: string;
  matchId: string;
  user: {
    id: string;
    name: string;
  };
  text: string;
  createdAt: string;
}

export interface ChatRepository {
  matchExists(matchId: string): Promise<boolean>;
  saveMessage(input: {
    matchId: string;
    userId: string;
    userName: string;
    text: string;
  }): Promise<ChatMessageRecord>;
  listRecentMessages(matchId: string, limit: number): Promise<ChatMessageRecord[]>;
}

interface ChatDbRow {
  id: string;
  match_id: string;
  user_id: string;
  user_name: string;
  text: string;
  created_at: Date;
}

export const pgChatRepository: ChatRepository = {
  async matchExists(matchId) {
    const res = await getPool().query("SELECT 1 FROM matches WHERE id = $1", [matchId]);
    return (res.rowCount ?? 0) > 0;
  },

  async saveMessage({ matchId, userId, userName, text }) {
    const res = await getPool().query<ChatDbRow>(
      `INSERT INTO chat_messages (match_id, user_id, text)
       VALUES ($1, $2, $3)
       RETURNING id, match_id, user_id, $4::text AS user_name, text, created_at`,
      [matchId, userId, text, userName]
    );
    const row = res.rows[0];
    return {
      id: row.id,
      matchId: row.match_id,
      user: { id: row.user_id, name: row.user_name },
      text: row.text,
      createdAt: row.created_at.toISOString(),
    };
  },

  async listRecentMessages(matchId, limit) {
    const res = await getPool().query<ChatDbRow>(
      `SELECT c.id, c.match_id, c.user_id, u.name AS user_name, c.text, c.created_at
       FROM chat_messages c
       JOIN users u ON u.id = c.user_id
       WHERE c.match_id = $1
       ORDER BY c.created_at DESC
       LIMIT $2`,
      [matchId, limit]
    );
    return res.rows.reverse().map((row) => ({
      id: row.id,
      matchId: row.match_id,
      user: { id: row.user_id, name: row.user_name },
      text: row.text,
      createdAt: row.created_at.toISOString(),
    }));
  },
};

export function createChatService(options: {
  repo?: ChatRepository;
  broadcaster?: Broadcaster;
  classifier?: ModerationClassifier;
} = {}) {
  const repo = options.repo ?? pgChatRepository;

  return {
    async listMessages(matchId: string, limit = 50): Promise<ChatMessageRecord[]> {
      const exists = await repo.matchExists(matchId);
      if (!exists) {
        throw new HttpError(404, "match_not_found", `Match '${matchId}' not found`);
      }
      return repo.listRecentMessages(matchId, limit);
    },

    async postMessage(input: {
      matchId: string;
      userId: string;
      userName: string;
      text: string;
    }): Promise<ChatMessageRecord> {
      const exists = await repo.matchExists(input.matchId);
      if (!exists) {
        throw new HttpError(404, "match_not_found", `Match '${input.matchId}' not found`);
      }

      // Run moderation BEFORE saving or broadcasting.
      const decision = await moderateChatMessage(input.text, options.classifier);
      if (decision.abusive) {
        throw new HttpError(422, "moderation_rejected", decision.reason);
      }

      const saved = await repo.saveMessage(input);

      if (options.broadcaster) {
        await options.broadcaster.publish(input.matchId, {
          type: "chat",
          matchId: input.matchId,
          id: saved.id,
          user: saved.user,
          text: saved.text,
          createdAt: saved.createdAt,
        });
      }

      return saved;
    },
  };
}
