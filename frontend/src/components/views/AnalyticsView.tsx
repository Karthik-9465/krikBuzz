import { useMemo } from "react";
import type { BallRecordUI } from "../../types/match.ts";

export interface AnalyticsViewProps {
  balls: BallRecordUI[];
  cycle: number;
  teamA: string;
  teamB: string;
}

interface OverPoint {
  over: number;
  runs: number;
  wickets: number;
  cumRuns: number;
  runRate: number;
}

function buildOverSeries(
  balls: BallRecordUI[],
  cycle: number,
  innings: 1 | 2
): OverPoint[] {
  const scoped = balls
    .filter((b) => b.cycle === cycle && b.innings === innings)
    .sort((a, b) => a.seq - b.seq);

  const byOver = new Map<number, { runs: number; wickets: number; legal: number }>();
  for (const b of scoped) {
    const entry = byOver.get(b.over) ?? { runs: 0, wickets: 0, legal: 0 };
    entry.runs += b.runsBat + b.extras;
    if (b.wicket) entry.wickets += 1;
    if (b.isLegal) entry.legal += 1;
    byOver.set(b.over, entry);
  }

  let cumRuns = 0;
  let cumLegal = 0;
  const points: OverPoint[] = [];
  const overs = Array.from(byOver.keys()).sort((a, b) => a - b);

  for (const over of overs) {
    const d = byOver.get(over)!;
    cumRuns += d.runs;
    cumLegal += d.legal;
    points.push({
      over,
      runs: d.runs,
      wickets: d.wickets,
      cumRuns,
      runRate: cumLegal > 0 ? Number((cumRuns / (cumLegal / 6)).toFixed(2)) : 0,
    });
  }
  return points;
}

export function AnalyticsView({ balls, cycle, teamA, teamB }: AnalyticsViewProps) {
  const inn1 = useMemo(() => buildOverSeries(balls, cycle, 1), [balls, cycle]);
  const inn2 = useMemo(() => buildOverSeries(balls, cycle, 2), [balls, cycle]);

  const cycleBalls = balls.filter((b) => b.cycle === cycle);
  const fours = cycleBalls.filter((b) => b.runsBat === 4).length;
  const sixes = cycleBalls.filter((b) => b.runsBat === 6).length;
  const dots = cycleBalls.filter((b) => b.isLegal && b.runsBat === 0 && b.extras === 0).length;
  const totalRuns = cycleBalls.reduce((s, b) => s + b.runsBat + b.extras, 0);
  const boundaryRuns = fours * 4 + sixes * 6;
  const boundaryPct = totalRuns > 0 ? Math.round((boundaryRuns / totalRuns) * 100) : 0;
  const legalCount = cycleBalls.filter((b) => b.isLegal).length;
  const dotPct = legalCount > 0 ? Math.round((dots / legalCount) * 100) : 0;
  const maxOverRuns = Math.max(
    12,
    ...inn1.map((p) => p.runs),
    ...inn2.map((p) => p.runs)
  );
  const maxRR = Math.max(
    12,
    ...inn1.map((p) => p.runRate),
    ...inn2.map((p) => p.runRate)
  );

  const svgWidth = 520;
  const svgHeight = 190;
  const padX = 34;
  const padY = 20;

  const polylineFor = (series: OverPoint[]) =>
    series
      .map((p, idx) => {
        const x =
          series.length === 1
            ? svgWidth / 2
            : padX + (idx / Math.max(1, series.length - 1)) * (svgWidth - padX * 2);
        const y =
          svgHeight - padY - (p.runRate / maxRR) * (svgHeight - padY * 2);
        return `${x.toFixed(1)},${y.toFixed(1)}`;
      })
      .join(" ");

  return (
    <div className="space-y-4">
      <div>
        <h2 className="text-lg font-bold text-[#F8FAFC]">Match Analytics</h2>
        <p className="text-xs text-[#94A3B8]">
          Deterministic statistics computed strictly from recorded Cycle {cycle} deliveries
        </p>
      </div>

      {/* Stat tiles */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        {[
          { label: "Total Deliveries", value: String(cycleBalls.length), tone: "text-[#F8FAFC]" },
          { label: "Boundaries (4s / 6s)", value: `${fours} / ${sixes}`, tone: "text-sky-300" },
          { label: "Boundary Run %", value: `${boundaryPct}%`, tone: "text-[#22C55E]" },
          { label: "Dot Ball %", value: `${dotPct}%`, tone: "text-amber-300" },
        ].map((tile) => (
          <div key={tile.label} className="kb-card p-4">
            <p className="text-[11px] font-medium text-[#94A3B8]">{tile.label}</p>
            <p className={`mt-1 text-2xl font-extrabold tabular-nums ${tile.tone}`}>
              {tile.value}
            </p>
          </div>
        ))}
      </div>

      {/* Run-Rate Progression SVG Chart */}
      <section className="kb-card p-4 sm:p-5">
        <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
          <h3 className="text-xs font-semibold uppercase tracking-wider text-[#F8FAFC]">
            Run-Rate Progression
          </h3>
          <div className="flex items-center gap-4 text-[11px] text-[#94A3B8]">
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2 w-2 rounded-full bg-[#22C55E]" /> {teamA} (Inn 1)
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2 w-2 rounded-full bg-sky-400" /> {teamB} (Inn 2)
            </span>
          </div>
        </div>

        {inn1.length === 0 && inn2.length === 0 ? (
          <p className="py-10 text-center text-xs text-[#94A3B8]">
            Not enough deliveries yet to render progression chart.
          </p>
        ) : (
          <div className="w-full">
            <svg
              viewBox={`0 0 ${svgWidth} ${svgHeight}`}
              className="w-full h-auto"
              role="img"
              aria-label="Run rate progression line chart"
            >
              {[0, 0.25, 0.5, 0.75, 1].map((frac) => {
                const y = svgHeight - padY - frac * (svgHeight - padY * 2);
                const val = (frac * maxRR).toFixed(0);
                return (
                  <g key={frac}>
                    <line
                      x1={padX}
                      x2={svgWidth - padX}
                      y1={y}
                      y2={y}
                      stroke="rgba(148,163,184,0.12)"
                      strokeDasharray="3 3"
                    />
                    <text
                      x={padX - 6}
                      y={y + 4}
                      textAnchor="end"
                      fill="#94A3B8"
                      fontSize="10"
                    >
                      {val}
                    </text>
                  </g>
                );
              })}
              {/* X-axis over labels */}
              {Array.from(
                { length: Math.max(inn1.length, inn2.length) },
                (_, idx) => {
                  const total = Math.max(inn1.length, inn2.length);
                  const x =
                    total === 1
                      ? svgWidth / 2
                      : padX + (idx / Math.max(1, total - 1)) * (svgWidth - padX * 2);
                  return (
                    <text
                      key={idx}
                      x={x}
                      y={svgHeight - 4}
                      textAnchor="middle"
                      fill="#94A3B8"
                      fontSize="10"
                    >
                      Ov {idx + 1}
                    </text>
                  );
                }
              )}
              {inn1.length > 0 && (
                <polyline
                  fill="none"
                  stroke="#22C55E"
                  strokeWidth="2.5"
                  strokeLinejoin="round"
                  points={polylineFor(inn1)}
                />
              )}
              {inn2.length > 0 && (
                <polyline
                  fill="none"
                  stroke="#38BDF8"
                  strokeWidth="2.5"
                  strokeLinejoin="round"
                  points={polylineFor(inn2)}
                />
              )}
            </svg>
          </div>
        )}
      </section>

      {/* Over-by-Over Runs & Wickets Timeline */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {[
          { label: `${teamA} • Over-by-Over`, series: inn1, bar: "bg-[#22C55E]/80" },
          { label: `${teamB} • Over-by-Over`, series: inn2, bar: "bg-sky-400/80" },
        ].map((panel) => (
          <section key={panel.label} className="kb-card p-4">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-[#F8FAFC] mb-4">
              {panel.label}
            </h3>
            {panel.series.length === 0 ? (
              <p className="py-8 text-center text-xs text-[#94A3B8]">
                No overs recorded yet.
              </p>
            ) : (
              <div className="flex items-end gap-1 sm:gap-2 h-36 pt-4 overflow-x-auto kb-scrollbar">
                {panel.series.map((p) => {
                  const pct = Math.max(8, Math.round((p.runs / maxOverRuns) * 100));
                  return (
                    <div
                      key={p.over}
                      className="flex flex-col items-center justify-end h-full min-w-[20px] sm:min-w-[26px] flex-1"
                    >
                      {p.wickets > 0 && (
                        <span
                          title={`${p.wickets} wicket(s)`}
                          className="mb-1 inline-flex h-4 w-4 items-center justify-center rounded-full bg-[#EF4444] text-[9px] font-bold text-white"
                        >
                          {p.wickets > 1 ? p.wickets : "W"}
                        </span>
                      )}
                      <span className="text-[10px] text-[#94A3B8] tabular-nums mb-1">
                        {p.runs}
                      </span>
                      <div
                        className={`w-full max-w-[26px] rounded-t-md ${panel.bar}`}
                        style={{ height: `${pct}%` }}
                      />
                      <span className="mt-1.5 text-[10px] text-[#94A3B8] tabular-nums">
                        {p.over}
                      </span>
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        ))}
      </div>
    </div>
  );
}
