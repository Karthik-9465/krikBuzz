import {
  ArrowRight,
  BarChart3,
  MessageSquare,
  Sparkles,
  Target,
  Trophy,
} from "lucide-react";
import { outcomeTone, TeamBadge } from "../ui/TeamBadge.tsx";
import type { MatchSummaryUI, ScoreboardUI } from "../../types/match.ts";

export type AppView =
  | "home"
  | "live"
  | "scorecard"
  | "analytics"
  | "commentary"
  | "chat"
  | "ask"
  | "predictions"
  | "leaderboard"
  | "profile";

export interface HomeDashboardViewProps {
  matches: MatchSummaryUI[];
  featuredScoreboard: ScoreboardUI;
  loading: boolean;
  onNavigate: (view: AppView) => void;
}

export function HomeDashboardView({
  matches,
  featuredScoreboard,
  loading,
  onNavigate,
}: HomeDashboardViewProps) {
  const liveMatches = matches.filter((m) => m.status === "live");
  const upcomingMatches = matches.filter((m) => m.status === "upcoming");
  const completedMatches = matches.filter((m) => m.status === "completed");
  const featured = liveMatches[0] ?? matches[0] ?? null;

  const quickLinks: Array<{
    view: AppView;
    label: string;
    desc: string;
    icon: typeof Target;
  }> = [
    {
      view: "predictions",
      label: "Over Predictions",
      desc: "Predict upcoming over totals for 10 pts",
      icon: Target,
    },
    {
      view: "leaderboard",
      label: "Leaderboard",
      desc: "Live fan rankings & accuracy",
      icon: Trophy,
    },
    {
      view: "analytics",
      label: "Match Analytics",
      desc: "Run rate & over-by-over charts",
      icon: BarChart3,
    },
    {
      view: "ask",
      label: "Ask the Match",
      desc: "Database-grounded AI Q&A",
      icon: Sparkles,
    },
  ];

  return (
    <div className="space-y-6">
      {/* Featured Live Match Hero */}
      {loading ? (
        <div className="kb-card h-56 animate-pulse" aria-busy="true" />
      ) : featured ? (
        <section
          aria-label="Featured Live Match"
          className="kb-card overflow-hidden p-5 sm:p-6"
        >
          <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
            <div className="flex items-center gap-2">
              <span className="inline-flex items-center gap-1.5 rounded-full bg-red-500/15 border border-red-500/40 px-2.5 py-0.5 text-[11px] font-semibold uppercase tracking-wide text-red-400">
                <span className="h-1.5 w-1.5 rounded-full bg-[#EF4444] animate-pulse" />
                Live
              </span>
              <span className="text-xs text-[#94A3B8]">
                {featured.oversPerInnings}-Over Exhibition • Cycle {featured.cycle}
              </span>
            </div>
            <span className="text-xs font-medium text-[#94A3B8] tabular-nums">
              Innings {featuredScoreboard.innings ?? 1}
            </span>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-12 gap-5 items-center">
            <div className="md:col-span-7 space-y-3">
              <div className="flex items-center gap-3">
                <TeamBadge
                  name={
                    (featuredScoreboard.innings ?? 1) === 1
                      ? featured.teamA
                      : featured.teamB
                  }
                  size="lg"
                />
                <div>
                  <p className="text-base sm:text-lg font-bold text-[#F8FAFC]">
                    {featured.teamA} vs {featured.teamB}
                  </p>
                  <p className="text-xs text-[#94A3B8]">
                    {((featuredScoreboard.innings ?? 1) === 1
                      ? featured.teamA
                      : featured.teamB) + " batting"}
                  </p>
                </div>
              </div>

              <div className="flex flex-wrap items-baseline gap-3">
                <span className="text-4xl sm:text-5xl font-extrabold tracking-tight text-[#F8FAFC] tabular-nums">
                  {featuredScoreboard.runs}/{featuredScoreboard.wickets}
                </span>
                <span className="text-lg font-medium text-[#94A3B8] tabular-nums">
                  ({featuredScoreboard.overs} ov)
                </span>
                <span className="rounded-lg bg-[#1D293B] border border-[#243247] px-2.5 py-1 text-xs font-semibold text-[#22C55E] tabular-nums">
                  CRR {featuredScoreboard.runRate.toFixed(2)}
                </span>
              </div>

              {featuredScoreboard.recentBalls.length > 0 && (
                <div className="flex flex-wrap items-center gap-1.5 pt-1">
                  <span className="text-[10px] font-semibold uppercase tracking-wider text-[#94A3B8] mr-1">
                    Recent
                  </span>
                  {featuredScoreboard.recentBalls.map((tok, i) => (
                    <span
                      key={`${tok}-${i}`}
                      className={`inline-flex h-7 min-w-[28px] items-center justify-center rounded-md border px-1.5 text-[11px] font-bold tabular-nums ${outcomeTone(tok)}`}
                    >
                      {tok}
                    </span>
                  ))}
                </div>
              )}
            </div>

            <div className="md:col-span-5 flex flex-col sm:flex-row md:flex-col gap-2.5 md:items-end">
              <button
                type="button"
                onClick={() => onNavigate("live")}
                className="inline-flex w-full md:w-56 items-center justify-center gap-2 rounded-xl bg-[#22C55E] px-5 py-3 text-sm font-semibold text-[#0B1220] transition hover:bg-emerald-400"
              >
                Open Live Match Center
                <ArrowRight className="h-4 w-4" />
              </button>
              <button
                type="button"
                onClick={() => onNavigate("scorecard")}
                className="inline-flex w-full md:w-56 items-center justify-center gap-2 rounded-xl border border-[#243247] bg-[#1D293B] px-5 py-2.5 text-xs font-semibold text-[#F8FAFC] transition hover:border-slate-500"
              >
                View Full Scorecard
              </button>
            </div>
          </div>
        </section>
      ) : (
        <section className="kb-card p-8 text-center">
          <p className="text-sm font-medium text-[#F8FAFC]">No matches available yet</p>
          <p className="mt-1 text-xs text-[#94A3B8]">
            Start the backend simulator to begin live ball-by-ball coverage.
          </p>
        </section>
      )}

      {/* Quick Access Grid */}
      <section aria-label="Quick Access">
        <h2 className="text-sm font-semibold text-[#F8FAFC] mb-3">Quick Access</h2>
        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3">
          {quickLinks.map(({ view, label, desc, icon: Icon }) => (
            <button
              key={view}
              type="button"
              onClick={() => onNavigate(view)}
              className="kb-card group flex flex-col items-start p-4 text-left transition hover:border-[#22C55E]/50 hover:bg-[#1D293B]/80"
            >
              <span className="mb-3 inline-flex h-9 w-9 items-center justify-center rounded-lg bg-[#22C55E]/15 text-[#22C55E]">
                <Icon className="h-4 w-4" />
              </span>
              <span className="text-sm font-semibold text-[#F8FAFC] group-hover:text-[#22C55E] transition">
                {label}
              </span>
              <span className="mt-1 text-xs text-[#94A3B8]">{desc}</span>
            </button>
          ))}
        </div>
      </section>

      {/* Live / Upcoming / Completed Sections */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        <section className="kb-card p-4">
          <div className="flex items-center justify-between mb-3">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-[#F8FAFC]">
              Live Matches
            </h3>
            <span className="rounded-full bg-red-500/15 px-2 py-0.5 text-[10px] font-semibold text-red-400 tabular-nums">
              {liveMatches.length}
            </span>
          </div>
          {liveMatches.length === 0 ? (
            <p className="text-xs text-[#94A3B8] py-4">No live matches right now.</p>
          ) : (
            <div className="space-y-2.5">
              {liveMatches.map((m) => (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => onNavigate("live")}
                  className="kb-card-elevated w-full p-3 text-left transition hover:border-[#22C55E]/50"
                >
                  <div className="flex items-center justify-between text-xs font-semibold text-[#F8FAFC]">
                    <span>
                      {m.teamA} vs {m.teamB}
                    </span>
                    <span className="text-[#22C55E] tabular-nums">
                      {featuredScoreboard.runs}/{featuredScoreboard.wickets}
                    </span>
                  </div>
                  <p className="mt-1 text-[11px] text-[#94A3B8] tabular-nums">
                    {featuredScoreboard.overs} ov • Cycle {m.cycle}
                  </p>
                </button>
              ))}
            </div>
          )}
        </section>

        <section className="kb-card p-4">
          <div className="flex items-center justify-between mb-3">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-[#F8FAFC]">
              Upcoming
            </h3>
            <span className="rounded-full bg-[#1D293B] px-2 py-0.5 text-[10px] font-semibold text-[#94A3B8] tabular-nums">
              {upcomingMatches.length}
            </span>
          </div>
          {upcomingMatches.length === 0 ? (
            <p className="text-xs text-[#94A3B8] py-4">
              No upcoming fixtures scheduled. The featured demo match runs continuously.
            </p>
          ) : null}
        </section>

        <section className="kb-card p-4">
          <div className="flex items-center justify-between mb-3">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-[#F8FAFC]">
              Completed
            </h3>
            <span className="rounded-full bg-[#1D293B] px-2 py-0.5 text-[10px] font-semibold text-[#94A3B8] tabular-nums">
              {completedMatches.length}
            </span>
          </div>
          {completedMatches.length === 0 ? (
            <div className="flex items-center justify-between py-4">
              <p className="text-xs text-[#94A3B8]">
                Previous cycles are archived inside Match Analytics &amp; History.
              </p>
              <MessageSquare className="hidden h-4 w-4 text-slate-600" />
            </div>
          ) : null}
        </section>
      </div>
    </div>
  );
}
