import { Radio } from "lucide-react";
import type { BallRecordUI } from "../types/match.ts";

export interface BallFeedPanelProps {
  balls: BallRecordUI[];
  loading?: boolean;
  maxItems?: number;
}

function ballBadgeStyle(ball: BallRecordUI): string {
  if (ball.wicket) return "border-rose-500/50 bg-rose-500/20 text-rose-200";
  if (ball.runsBat === 6) return "border-purple-500/50 bg-purple-500/20 text-purple-200";
  if (ball.runsBat === 4) return "border-sky-500/50 bg-sky-500/20 text-sky-200";
  if (ball.extraType) return "border-amber-500/40 bg-amber-500/15 text-amber-200";
  if (ball.runsBat === 0) return "border-slate-700 bg-[#1D293B] text-slate-300";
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

function rowHighlight(ball: BallRecordUI): string {
  if (ball.wicket) return "border-rose-500/35 bg-rose-500/5";
  if (ball.runsBat === 6) return "border-purple-500/30 bg-purple-500/5";
  if (ball.runsBat === 4) return "border-sky-500/30 bg-sky-500/5";
  return "border-slate-800/80 bg-[#0B1220]/70";
}

export function BallFeedPanel({ balls, loading, maxItems = 40 }: BallFeedPanelProps) {
  const newestFirst = [...balls].sort((a, b) => b.seq - a.seq).slice(0, maxItems);

  return (
    <section
      aria-label="Ball-by-Ball Commentary"
      className="kb-card p-4 sm:p-5"
    >
      <div className="flex items-center justify-between mb-4">
        <div className="flex items-center gap-2">
          <Radio className="h-4 w-4 text-[#22C55E]" />
          <h2 className="text-sm font-semibold text-[#F8FAFC]">
            Ball-by-Ball Commentary
          </h2>
        </div>
        <span className="rounded-md bg-[#1D293B] px-2 py-0.5 text-[11px] font-medium text-[#94A3B8] tabular-nums">
          {balls.length} deliveries
        </span>
      </div>

      {loading ? (
        <div className="space-y-2.5" aria-busy="true">
          {[1, 2, 3, 4].map((i) => (
            <div key={i} className="h-16 rounded-xl bg-[#1D293B]/60 animate-pulse" />
          ))}
        </div>
      ) : newestFirst.length === 0 ? (
        <p className="py-10 text-center text-xs text-[#94A3B8]">
          Waiting for the first delivery of the match...
        </p>
      ) : (
        <div
          className="kb-scrollbar space-y-2 max-h-[580px] xl:max-h-[920px] overflow-y-auto pr-1"
          aria-live="polite"
        >
          {newestFirst.map((ball, idx) => {
            const prev = newestFirst[idx - 1];
            const showOverHeader =
              idx === 0 ||
              prev.cycle !== ball.cycle ||
              prev.innings !== ball.innings ||
              prev.over !== ball.over;

            return (
              <div key={ball.seq}>
                {showOverHeader && (
                  <div className="flex items-center gap-2 py-2 first:pt-0">
                    <span className="text-[10px] font-bold uppercase tracking-wider text-[#22C55E]">
                      Inn {ball.innings} • Over {ball.over}
                    </span>
                    <span className="h-px flex-1 bg-slate-800/90" />
                  </div>
                )}

                <article
                  className={`flex items-start gap-3 rounded-xl border p-3 transition ${rowHighlight(ball)}`}
                >
                  <div className="flex flex-col items-center shrink-0 w-11">
                    <span
                      className={`inline-flex h-8 w-8 items-center justify-center rounded-lg border text-xs font-bold tabular-nums ${ballBadgeStyle(ball)}`}
                    >
                      {ballLabel(ball)}
                    </span>
                    <span className="mt-1 text-[10px] text-[#94A3B8] tabular-nums">
                      {ball.over}.{ball.ballInOver}
                    </span>
                  </div>

                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center justify-between gap-1 text-xs">
                      <span className="font-semibold text-[#F8FAFC]">
                        {ball.bowler} to {ball.batter}
                      </span>
                      <div className="flex items-center gap-1.5 text-[10px] text-[#94A3B8] tabular-nums">
                        <span>#{ball.seq}</span>
                        {ball.commentary && (
                          <span className="rounded bg-[#1D293B] px-1.5 py-0.5 uppercase tracking-wide text-[9px] font-semibold text-slate-300">
                            {ball.commentary.source}
                          </span>
                        )}
                      </div>
                    </div>
                    <p className="mt-1 text-xs text-slate-300 leading-relaxed">
                      {ball.commentary?.text ??
                        (ball.wicket
                          ? `Wicket (${(ball.wicketType ?? "out").replace("_", " ")})!`
                          : ball.extraType
                          ? `${ball.extraType.toUpperCase()} — ${ball.runsBat + ball.extras} run(s)`
                          : `${ball.runsBat} run(s) off the bat.`)}
                    </p>
                  </div>
                </article>
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}
