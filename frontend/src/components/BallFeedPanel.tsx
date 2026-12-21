import { Radio } from "lucide-react";
import type { BallRecordUI } from "../types/match.ts";

export interface BallFeedPanelProps {
  balls: BallRecordUI[];
  loading?: boolean;
}

function ballBadgeStyle(ball: BallRecordUI): string {
  if (ball.wicket) return "border-rose-500/50 bg-rose-500/20 text-rose-200";
  if (ball.runsBat === 6) return "border-purple-500/50 bg-purple-500/20 text-purple-200";
  if (ball.runsBat === 4) return "border-sky-500/50 bg-sky-500/20 text-sky-200";
  if (ball.extraType) return "border-amber-500/40 bg-amber-500/15 text-amber-200";
  if (ball.runsBat === 0) return "border-slate-700 bg-slate-800/70 text-slate-300";
  return "border-emerald-500/40 bg-emerald-500/15 text-emerald-200";
}

function ballLabel(ball: BallRecordUI): string {
  if (ball.wicket) return "W";
  if (ball.extraType === "wide") return `${ball.extras}wd`;
  if (ball.extraType === "noball") return `${ball.runsBat + ball.extras}nb`;
  if (ball.extraType === "bye") return `${ball.extras}b`;
  if (ball.extraType === "legbye") return `${ball.extras}lb`;
  return String(ball.runsBat);
}

export function BallFeedPanel({ balls, loading }: BallFeedPanelProps) {
  // Show newest deliveries first.
  const newestFirst = [...balls].sort((a, b) => b.seq - a.seq);

  return (
    <section
      aria-label="Ball-by-Ball Commentary"
      className="rounded-2xl border border-slate-800 bg-slate-900/80 p-4 sm:p-5"
    >
      <div className="flex items-center justify-between mb-3">
        <div className="flex items-center gap-2">
          <Radio className="h-4 w-4 text-emerald-400" />
          <h2 className="text-sm font-semibold text-white">Ball-by-Ball Feed</h2>
        </div>
        <span className="text-xs text-slate-400 tabular-nums">
          {balls.length} deliveries
        </span>
      </div>

      {loading ? (
        <div className="space-y-2.5" aria-busy="true">
          {[1, 2, 3, 4].map((i) => (
            <div key={i} className="h-14 rounded-xl bg-slate-800/60 animate-pulse" />
          ))}
        </div>
      ) : newestFirst.length === 0 ? (
        <p className="text-xs text-slate-400 py-8 text-center">
          Waiting for the first delivery of the match...
        </p>
      ) : (
        <ul className="space-y-2 max-h-[520px] overflow-y-auto pr-1" aria-live="polite">
          {newestFirst.slice(0, 40).map((ball) => (
            <li
              key={ball.seq}
              className="flex items-start gap-3 rounded-xl border border-slate-800/80 bg-slate-950/60 p-3"
            >
              <div className="flex flex-col items-center shrink-0 w-11">
                <span
                  className={`inline-flex h-8 w-8 items-center justify-center rounded-lg border text-xs font-bold tabular-nums ${ballBadgeStyle(ball)}`}
                >
                  {ballLabel(ball)}
                </span>
                <span className="mt-1 text-[10px] text-slate-500 tabular-nums">
                  {ball.over}.{ball.ballInOver}
                </span>
              </div>

              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center justify-between gap-1 text-xs">
                  <span className="font-semibold text-slate-100">
                    {ball.bowler} to {ball.batter}
                  </span>
                  <span className="text-[10px] uppercase tracking-wider text-slate-500">
                    #{ball.seq}
                    {ball.commentary ? ` • ${ball.commentary.source}` : ""}
                  </span>
                </div>
                <p className="mt-1 text-xs text-slate-300 leading-relaxed">
                  {ball.commentary?.text ??
                    (ball.wicket
                      ? `Wicket (${ball.wicketType ?? "out"})!`
                      : ball.extraType
                      ? `${ball.extraType.toUpperCase()} — ${ball.runsBat + ball.extras} run(s)`
                      : `${ball.runsBat} run(s) off the bat.`)}
                </p>
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
