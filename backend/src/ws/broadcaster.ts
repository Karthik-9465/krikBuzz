/**
 * Provider-agnostic event broadcaster interface.
 * Phase 3 uses an in-memory MatchRoomHub.
 * Phase 8 can plug in a Redis Pub/Sub implementation behind this same interface.
 */
export interface MatchEvent {
  type: "ball" | "commentary" | "leaderboard" | "chat" | "innings_summary" | "hello";
  matchId?: string;
  seq?: number;
  emittedAt?: string;
  [key: string]: unknown;
}

export interface Broadcaster {
  publish(matchId: string, event: MatchEvent): void | Promise<void>;
}
