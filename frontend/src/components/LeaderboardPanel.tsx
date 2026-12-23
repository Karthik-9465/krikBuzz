import { Trophy } from "lucide-react";

export interface LeaderboardEntryUI {
  userId: string;
  name: string;
  points: number;
  correct: number;
  predictions: number;
}

export interface LeaderboardPanelProps {
  entries: LeaderboardEntryUI[];
  loading?: boolean;
  currentUserId?: string | null;
}

function rankBadge(idx: number): string {
  if (idx === 0) return "bg-amber-400/20 text-amber-300 border-amber-400/40";
  if (idx === 1) return "bg-slate-300/20 text-slate-200 border-slate-300/30";
  if (idx === 2) return "bg-orange-400/20 text-orange-300 border-orange-400/30";
  return "bg-[#1D293B] text-[#94A3B8] border-transparent";
}

export function LeaderboardPanel({
  entries,
  loading,
  currentUserId,
}: LeaderboardPanelProps) {
  return (
    <section
      aria-label="Prediction Leaderboard"
      className="kb-card p-4 sm:p-5"
    >
      <div className="flex items-center justify-between gap-2 mb-3">
        <div className="flex items-center gap-2">
          <Trophy className="h-4 w-4 text-amber-400" />
          <h2 className="text-sm font-semibold text-[#F8FAFC]">Leaderboard</h2>
        </div>
        <span className="text-[11px] text-[#94A3B8] tabular-nums">
          {entries.length} fans
        </span>
      </div>

      {loading ? (
        <div className="space-y-2" aria-busy="true">
          {[1, 2, 3].map((i) => (
            <div key={i} className="h-10 rounded-lg bg-[#1D293B]/70 animate-pulse" />
          ))}
        </div>
      ) : entries.length === 0 ? (
        <p className="py-6 text-center text-xs text-[#94A3B8]">
          No predictions scored yet. Predict the next over to claim #1.
        </p>
      ) : (
        <div className="overflow-x-auto kb-scrollbar -mx-1 px-1">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-slate-800 text-[#94A3B8]">
                <th className="py-2 pr-1.5 font-medium">#</th>
                <th className="py-2 pr-2 font-medium">Fan</th>
                <th className="py-2 px-1.5 text-right font-medium">Pts</th>
                <th className="py-2 px-1.5 text-right font-medium">Exact</th>
                <th className="py-2 pl-1.5 text-right font-medium whitespace-nowrap">Acc</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/60">
              {entries.map((entry, idx) => {
                const isMe = Boolean(currentUserId && entry.userId === currentUserId);
                const acc =
                  entry.predictions > 0
                    ? Math.round((entry.correct / entry.predictions) * 100)
                    : 0;
                return (
                  <tr
                    key={entry.userId}
                    className={isMe ? "bg-[#22C55E]/10" : "hover:bg-[#1D293B]/40"}
                  >
                    <td className="py-2.5 pr-1.5">
                      <span
                        className={`inline-flex h-6 w-6 items-center justify-center rounded-md border text-[11px] font-bold tabular-nums ${rankBadge(idx)}`}
                      >
                        {idx + 1}
                      </span>
                    </td>
                    <td className="py-2.5 pr-2 font-semibold text-[#F8FAFC] truncate max-w-[110px] sm:max-w-[150px]">
                      {entry.name}
                      {isMe && (
                        <span className="ml-1 text-[10px] font-medium text-[#22C55E]">
                          (you)
                        </span>
                      )}
                    </td>
                    <td className="py-2.5 px-1.5 text-right font-bold text-[#22C55E] tabular-nums">
                      {entry.points}
                    </td>
                    <td className="py-2.5 px-1.5 text-right text-slate-300 tabular-nums whitespace-nowrap">
                      {entry.correct}/{entry.predictions}
                    </td>
                    <td className="py-2.5 pl-1.5 text-right text-[#94A3B8] tabular-nums whitespace-nowrap">
                      {acc}%
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
