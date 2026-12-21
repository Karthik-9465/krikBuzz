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
}

export function LeaderboardPanel({ entries, loading }: LeaderboardPanelProps) {
  return (
    <section
      aria-label="Prediction Leaderboard"
      className="rounded-2xl border border-slate-800 bg-slate-900/80 p-4 sm:p-5"
    >
      <div className="flex items-center gap-2 mb-3">
        <Trophy className="h-4 w-4 text-amber-400" />
        <h2 className="text-sm font-semibold text-white">Leaderboard</h2>
      </div>

      {loading ? (
        <div className="space-y-2" aria-busy="true">
          {[1, 2, 3].map((i) => (
            <div key={i} className="h-9 rounded-lg bg-slate-800/70 animate-pulse" />
          ))}
        </div>
      ) : entries.length === 0 ? (
        <p className="text-xs text-slate-400 py-4 text-center">
          No predictions scored yet. Predict the next over to claim the top spot.
        </p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-slate-800 text-slate-400">
                <th className="py-2 pr-2 font-medium">#</th>
                <th className="py-2 pr-2 font-medium">Fan</th>
                <th className="py-2 px-2 text-right font-medium">Pts</th>
                <th className="py-2 px-2 text-right font-medium">Exact</th>
                <th className="py-2 pl-2 text-right font-medium">Total</th>
              </tr>
            </thead>
            <tbody>
              {entries.map((entry, idx) => (
                <tr key={entry.userId} className="border-b border-slate-800/60 last:border-0">
                  <td className="py-2.5 pr-2 font-semibold text-slate-400">{idx + 1}</td>
                  <td className="py-2.5 pr-2 font-medium text-slate-100 truncate max-w-[140px]">
                    {entry.name}
                  </td>
                  <td className="py-2.5 px-2 text-right font-bold text-emerald-300">
                    {entry.points}
                  </td>
                  <td className="py-2.5 px-2 text-right text-slate-300">{entry.correct}</td>
                  <td className="py-2.5 pl-2 text-right text-slate-400">{entry.predictions}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
