import { LogOut, Shield, Target, Trophy, User } from "lucide-react";
import type { AuthUser } from "../../types/match.ts";
import type { LeaderboardEntryUI } from "../LeaderboardPanel.tsx";

export interface ProfileViewProps {
  user: AuthUser | null;
  leaderboard: LeaderboardEntryUI[];
  onSignIn: () => void;
  onLogout: () => void;
  onGoPredictions: () => void;
}

export function ProfileView({
  user,
  leaderboard,
  onSignIn,
  onLogout,
  onGoPredictions,
}: ProfileViewProps) {
  if (!user) {
    return (
      <section className="kb-card p-8 text-center">
        <span className="mx-auto mb-3 inline-flex h-12 w-12 items-center justify-center rounded-2xl bg-[#1D293B] text-[#94A3B8]">
          <User className="h-6 w-6" />
        </span>
        <h2 className="text-lg font-bold text-[#F8FAFC]">Sign in to view your profile</h2>
        <p className="mt-1.5 text-xs text-[#94A3B8] max-w-sm mx-auto">
          Track your over prediction points, accuracy, leaderboard rank, and participate in
          moderated fan chat.
        </p>
        <button
          type="button"
          onClick={onSignIn}
          className="mt-5 rounded-xl bg-[#22C55E] px-5 py-2.5 text-sm font-semibold text-[#0B1220] hover:bg-emerald-400"
        >
          Sign in / Sign up
        </button>
      </section>
    );
  }

  const rankIndex = leaderboard.findIndex((e) => e.userId === user.id);
  const entry = rankIndex >= 0 ? leaderboard[rankIndex] : null;
  const accuracy =
    entry && entry.predictions > 0
      ? Math.round((entry.correct / entry.predictions) * 100)
      : 0;

  return (
    <div className="space-y-4">
      <section className="kb-card flex flex-wrap items-center justify-between gap-4 p-5 sm:p-6">
        <div className="flex items-center gap-4">
          <span className="inline-flex h-14 w-14 items-center justify-center rounded-2xl bg-[#22C55E]/20 border border-[#22C55E]/40 text-lg font-bold text-[#22C55E]">
            {user.name.slice(0, 2).toUpperCase()}
          </span>
          <div>
            <div className="flex items-center gap-2">
              <h2 className="text-lg font-bold text-[#F8FAFC]">{user.name}</h2>
              <span
                className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-semibold uppercase ${
                  user.role === "admin"
                    ? "bg-amber-500/20 text-amber-300 border border-amber-500/40"
                    : "bg-[#1D293B] text-[#94A3B8] border border-[#243247]"
                }`}
              >
                {user.role === "admin" && <Shield className="h-2.5 w-2.5" />}
                {user.role}
              </span>
            </div>
            <p className="text-xs text-[#94A3B8] mt-0.5">{user.email}</p>
          </div>
        </div>

        <button
          type="button"
          onClick={onLogout}
          className="inline-flex items-center gap-2 rounded-xl border border-[#243247] bg-[#1D293B] px-4 py-2 text-xs font-semibold text-[#F8FAFC] hover:border-rose-500/50 hover:text-rose-200"
        >
          <LogOut className="h-3.5 w-3.5" />
          Sign out
        </button>
      </section>

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        {[
          { label: "Rank", value: rankIndex >= 0 ? `#${rankIndex + 1}` : "—", icon: Trophy },
          { label: "Points", value: String(entry?.points ?? 0), icon: Trophy },
          { label: "Predictions", value: String(entry?.predictions ?? 0), icon: Target },
          { label: "Exact Accuracy", value: `${accuracy}%`, icon: Target },
        ].map(({ label, value, icon: Icon }) => (
          <div key={label} className="kb-card p-4">
            <div className="flex items-center justify-between text-[#94A3B8]">
              <span className="text-[11px] font-medium">{label}</span>
              <Icon className="h-3.5 w-3.5 text-[#22C55E]" />
            </div>
            <p className="mt-1.5 text-2xl font-extrabold text-[#F8FAFC] tabular-nums">
              {value}
            </p>
          </div>
        ))}
      </div>

      <section className="kb-card p-5 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="text-sm font-semibold text-[#F8FAFC]">Ready for the next over?</h3>
          <p className="text-xs text-[#94A3B8] mt-0.5">
            Exact bucket matches earn 10 points; adjacent buckets earn 3 points.
          </p>
        </div>
        <button
          type="button"
          onClick={onGoPredictions}
          className="rounded-xl bg-[#22C55E] px-4 py-2 text-xs font-semibold text-[#0B1220] hover:bg-emerald-400"
        >
          Predict Next Over
        </button>
      </section>
    </div>
  );
}
