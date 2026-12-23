import { useCallback, useEffect, useMemo, useState } from "react";
import {
  BarChart3,
  ClipboardList,
  Home,
  Menu,
  MessageSquare,
  Radio,
  RefreshCw,
  RotateCcw,
  Sparkles,
  Target,
  Trophy,
  User,
  X,
} from "lucide-react";
import { createLiveSocket, type LiveConnectionState } from "./lib/liveSocket.ts";
import { AuthModal } from "./components/AuthModal.tsx";
import { BallFeedPanel } from "./components/BallFeedPanel.tsx";
import { PredictionsPanel } from "./components/PredictionsPanel.tsx";
import {
  LeaderboardPanel,
  type LeaderboardEntryUI,
} from "./components/LeaderboardPanel.tsx";
import { ChatPanel, type ChatMessageUI } from "./components/ChatPanel.tsx";
import { AskMatchPanel } from "./components/AskMatchPanel.tsx";
import { AdminPanel } from "./components/AdminPanel.tsx";
import { outcomeTone, TeamBadge, ToastBanner } from "./components/ui/TeamBadge.tsx";
import {
  HomeDashboardView,
  type AppView,
} from "./components/views/HomeDashboardView.tsx";
import { ScorecardView } from "./components/views/ScorecardView.tsx";
import { AnalyticsView } from "./components/views/AnalyticsView.tsx";
import { ProfileView } from "./components/views/ProfileView.tsx";
import type {
  AuthUser,
  BallRecordUI,
  MatchSummaryUI,
  ScoreboardUI,
} from "./types/match.ts";

const MATCH_ID = "demo";
const TOKEN_STORAGE_KEY = "krikbuzz_token";

const emptyScoreboard: ScoreboardUI = {
  cycle: 1,
  innings: 1,
  runs: 0,
  wickets: 0,
  legalBalls: 0,
  overs: "0.0",
  runRate: 0,
  extras: { total: 0, wides: 0, noBalls: 0, byes: 0, legByes: 0 },
  batters: [],
  bowlers: [],
  lastBall: null,
  recentBalls: [],
};

const NAV_ITEMS: Array<{ id: AppView; label: string; icon: typeof Home }> = [
  { id: "home", label: "Home", icon: Home },
  { id: "live", label: "Live Match", icon: Radio },
  { id: "scorecard", label: "Scorecard", icon: ClipboardList },
  { id: "analytics", label: "Analytics", icon: BarChart3 },
  { id: "commentary", label: "Commentary", icon: Radio },
  { id: "predictions", label: "Predictions", icon: Target },
  { id: "leaderboard", label: "Leaderboard", icon: Trophy },
  { id: "chat", label: "Fan Chat", icon: MessageSquare },
  { id: "ask", label: "Ask AI", icon: Sparkles },
  { id: "profile", label: "Profile", icon: User },
];

export default function App() {
  const [activeView, setActiveView] = useState<AppView>("live");
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const [token, setToken] = useState<string | null>(() =>
    localStorage.getItem(TOKEN_STORAGE_KEY)
  );
  const [user, setUser] = useState<AuthUser | null>(null);
  const [authModalOpen, setAuthModalOpen] = useState(false);

  const [matches, setMatches] = useState<MatchSummaryUI[]>([]);
  const [match, setMatch] = useState<MatchSummaryUI | null>(null);
  const [scoreboard, setScoreboard] = useState<ScoreboardUI>(emptyScoreboard);
  const [balls, setBalls] = useState<BallRecordUI[]>([]);
  const [leaderboard, setLeaderboard] = useState<LeaderboardEntryUI[]>([]);
  const [chatMessages, setChatMessages] = useState<ChatMessageUI[]>([]);

  const [loadingInitial, setLoadingInitial] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [wsStatus, setWsStatus] = useState<LiveConnectionState>("connecting");
  const [lastSeq, setLastSeq] = useState(0);
  const [toast, setToast] = useState<{
    id: number;
    tone: "wicket" | "info" | "error";
    text: string;
  } | null>(null);

  const navigate = (view: AppView) => {
    setActiveView(view);
    setMobileMenuOpen(false);
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  // Restore signed-in user session if token exists.
  useEffect(() => {
    if (!token) {
      setUser(null);
      return;
    }
    let active = true;
    fetch("/api/auth/me", {
      headers: { Authorization: `Bearer ${token}` },
    })
      .then((res) => (res.ok ? res.json() : Promise.reject(new Error("expired"))))
      .then((data: { user?: AuthUser }) => {
        if (active && data.user) setUser(data.user);
      })
      .catch(() => {
        if (active) {
          localStorage.removeItem(TOKEN_STORAGE_KEY);
          setToken(null);
          setUser(null);
        }
      });
    return () => {
      active = false;
    };
  }, [token]);

  const loadInitialData = useCallback(async () => {
    setLoadingInitial(true);
    setLoadError(null);
    try {
      const [matchesRes, ballsRes, lbRes, chatRes] = await Promise.all([
        fetch("/api/matches"),
        fetch(`/api/matches/${MATCH_ID}/balls?since=0`),
        fetch(`/api/matches/${MATCH_ID}/leaderboard`),
        fetch(`/api/matches/${MATCH_ID}/chat`),
      ]);

      if (matchesRes.ok) {
        const data = (await matchesRes.json()) as { matches?: MatchSummaryUI[] };
        const list = data.matches ?? [];
        setMatches(list);
        const demo = list.find((m) => m.id === MATCH_ID) ?? list[0];
        if (demo) {
          setMatch(demo);
          setScoreboard(demo.scoreboard);
          setLastSeq(demo.lastSeq);
        }
      }

      if (ballsRes.ok) {
        const data = (await ballsRes.json()) as { balls?: BallRecordUI[] };
        setBalls(data.balls ?? []);
      }

      if (lbRes.ok) {
        const entries = (await lbRes.json()) as LeaderboardEntryUI[];
        setLeaderboard(entries);
      }

      if (chatRes.ok) {
        const data = (await chatRes.json()) as { messages?: ChatMessageUI[] };
        setChatMessages(data.messages ?? []);
      }
    } catch {
      setLoadError("Unable to reach the live match server.");
    } finally {
      setLoadingInitial(false);
    }
  }, []);

  useEffect(() => {
    void loadInitialData();
  }, [loadInitialData]);

  // Resilient WebSocket live updates (ball, commentary, leaderboard, chat).
  useEffect(() => {
    let active = true;
    const live = createLiveSocket({
      matchId: MATCH_ID,
      onStatusChange: (status, seq) => {
        if (!active) return;
        setWsStatus(status);
        setLastSeq((prev) => Math.max(prev, seq));
      },
      onMessage: (msg) => {
        if (!active) return;

        if (msg.type === "ball" && msg.ball && msg.scoreboard) {
          const incomingBall = msg.ball as BallRecordUI;
          const incomingScore = msg.scoreboard as ScoreboardUI;
          setScoreboard(incomingScore);
          setBalls((prev) => {
            if (prev.some((b) => b.seq === incomingBall.seq)) return prev;
            return [...prev, incomingBall];
          });
          if (incomingBall.wicket) {
            setToast({
              id: Date.now(),
              tone: "wicket",
              text: `WICKET! ${incomingBall.batter} (${(incomingBall.wicketType ?? "out").replace("_", " ")}) by ${incomingBall.bowler}`,
            });
            window.setTimeout(() => {
              if (active) setToast(null);
            }, 5000);
          }
          setMatch((prev) =>
            prev
              ? {
                  ...prev,
                  lastSeq: Math.max(prev.lastSeq, incomingBall.seq),
                  cycle: incomingBall.cycle,
                  scoreboard: incomingScore,
                }
              : prev
          );
          return;
        }

        if (
          msg.type === "commentary" &&
          typeof msg.seq === "number" &&
          typeof msg.text === "string"
        ) {
          setBalls((prev) =>
            prev.map((b) =>
              b.seq === msg.seq
                ? {
                    ...b,
                    commentary: {
                      text: msg.text as string,
                      source: msg.source === "ai" ? "ai" : "template",
                    },
                  }
                : b
            )
          );
          return;
        }

        if (msg.type === "leaderboard" && Array.isArray(msg.entries)) {
          setLeaderboard(msg.entries as LeaderboardEntryUI[]);
          return;
        }

        if (msg.type === "chat" && typeof msg.id === "string" && typeof msg.text === "string") {
          const chatMsg: ChatMessageUI = {
            id: msg.id,
            user: (msg.user as { id: string; name: string }) ?? { id: "?", name: "Fan" },
            text: msg.text,
            createdAt:
              typeof msg.createdAt === "string"
                ? msg.createdAt
                : new Date().toISOString(),
          };
          setChatMessages((prev) =>
            prev.some((m) => m.id === chatMsg.id) ? prev : [...prev, chatMsg]
          );
        }
      },
      onRecoveredBalls: (recovered) => {
        if (!active) return;
        const incoming = recovered as BallRecordUI[];
        setBalls((prev) => {
          const seen = new Set(prev.map((b) => b.seq));
          const merged = [...prev];
          for (const b of incoming) {
            if (!seen.has(b.seq)) merged.push(b);
          }
          return merged.sort((a, b) => a.seq - b.seq);
        });
      },
    });

    return () => {
      active = false;
      live.close();
    };
  }, []);

  // Preserved verified final-over prediction locking calculation.
  const predictionState = useMemo(() => {
    const activeInnings: 1 | 2 = scoreboard.innings ?? 1;
    const completedOvers = Math.floor(scoreboard.legalBalls / 6);
    const maxOvers = match?.oversPerInnings ?? 10;
    const currentCycle = match?.cycle ?? scoreboard.cycle ?? 1;
    const lastBallOver =
      scoreboard.lastBall &&
      scoreboard.lastBall.cycle === currentCycle &&
      scoreboard.lastBall.innings === activeInnings
        ? scoreboard.lastBall.over
        : 0;
    const startedThroughOver = Math.max(completedOvers, lastBallOver);
    const nextOpenOver = startedThroughOver + 1;
    const locked = nextOpenOver > maxOvers || scoreboard.wickets >= 10;
    return { activeInnings, nextOpenOver, maxOvers, locked };
  }, [
    scoreboard.innings,
    scoreboard.legalBalls,
    scoreboard.lastBall,
    scoreboard.cycle,
    scoreboard.wickets,
    match?.oversPerInnings,
    match?.cycle,
  ]);

  const activeBatters = scoreboard.batters.filter((b) => !b.out).slice(-2);
  const currentBowler = scoreboard.lastBall
    ? scoreboard.bowlers.find((b) => b.name === scoreboard.lastBall?.bowler)
    : undefined;

  const teamA = match?.teamA ?? "India";
  const teamB = match?.teamB ?? "Australia";
  const activeInnings: 1 | 2 = scoreboard.innings ?? 1;
  const battingTeam = activeInnings === 1 ? teamA : teamB;
  const cycle = match?.cycle ?? scoreboard.cycle ?? 1;

  // Target / required run rate when chasing in Innings 2.
  const innings1Runs = useMemo(() => {
    if (activeInnings !== 2) return null;
    return balls
      .filter((b) => b.cycle === cycle && b.innings === 1)
      .reduce((sum, b) => sum + b.runsBat + b.extras, 0);
  }, [activeInnings, balls, cycle]);

  const target = innings1Runs !== null ? innings1Runs + 1 : null;
  const ballsRemaining =
    (match?.oversPerInnings ?? 10) * 6 - scoreboard.legalBalls;
  const runsNeeded = target !== null ? Math.max(0, target - scoreboard.runs) : null;
  const reqRunRate =
    runsNeeded !== null && ballsRemaining > 0
      ? (runsNeeded / (ballsRemaining / 6)).toFixed(2)
      : null;

  const handleAuthenticated = (newToken: string, newUser: AuthUser) => {
    localStorage.setItem(TOKEN_STORAGE_KEY, newToken);
    setToken(newToken);
    setUser(newUser);
    setToast({ id: Date.now(), tone: "info", text: `Signed in as ${newUser.name}` });
    window.setTimeout(() => setToast(null), 3500);
  };

  const handleLogout = () => {
    localStorage.removeItem(TOKEN_STORAGE_KEY);
    setToken(null);
    setUser(null);
    setToast({ id: Date.now(), tone: "info", text: "Signed out" });
    window.setTimeout(() => setToast(null), 3000);
  };

  const renderScoreboardHero = () => (
    <section
      aria-label="Live Match Scoreboard"
      aria-live="polite"
      className="kb-card p-4 sm:p-6 shadow-xl"
    >
      <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
        <div className="flex flex-wrap items-center gap-2">
          <span className="inline-flex items-center gap-1.5 rounded-full border border-red-500/40 bg-red-500/15 px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wider text-red-400">
            <span className="h-1.5 w-1.5 rounded-full bg-[#EF4444] animate-pulse" />
            Live
          </span>
          <span className="text-xs font-medium text-[#94A3B8]">
            {teamA} vs {teamB} • Cycle {cycle} • Innings {activeInnings}
          </span>
        </div>
        <span className="text-[11px] font-medium text-[#94A3B8] tabular-nums">
          Seq #{lastSeq}
        </span>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-5">
        <div className="flex items-center gap-3.5">
          <TeamBadge name={battingTeam} size="lg" />
          <div>
            <p className="text-xs font-semibold text-[#22C55E]">{battingTeam} batting</p>
            <div className="flex flex-wrap items-baseline gap-2.5">
              <span className="text-4xl sm:text-5xl font-extrabold tracking-tight text-[#F8FAFC] tabular-nums">
                {scoreboard.runs}/{scoreboard.wickets}
              </span>
              <span className="text-base sm:text-lg font-medium text-[#94A3B8] tabular-nums">
                ({scoreboard.overs} ov)
              </span>
            </div>
          </div>
        </div>

        <div className="flex flex-wrap gap-4 sm:gap-6 text-right">
          <div>
            <p className="text-[10px] font-semibold uppercase tracking-wider text-[#94A3B8]">
              CRR
            </p>
            <p className="text-lg font-bold text-[#F8FAFC] tabular-nums">
              {scoreboard.runRate.toFixed(2)}
            </p>
          </div>
          {reqRunRate && (
            <div>
              <p className="text-[10px] font-semibold uppercase tracking-wider text-[#94A3B8]">
                RRR
              </p>
              <p className="text-lg font-bold text-amber-300 tabular-nums">{reqRunRate}</p>
            </div>
          )}
          <div>
            <p className="text-[10px] font-semibold uppercase tracking-wider text-[#94A3B8]">
              Extras
            </p>
            <p className="text-lg font-bold text-slate-200 tabular-nums">
              {scoreboard.extras.total}
            </p>
          </div>
        </div>
      </div>

      {target !== null && runsNeeded !== null && (
        <div className="mt-3 rounded-lg border border-amber-500/25 bg-amber-500/10 px-3 py-1.5 text-xs font-medium text-amber-200 tabular-nums">
          Target {target} • Need {runsNeeded} run{runsNeeded === 1 ? "" : "s"} from{" "}
          {Math.max(0, ballsRemaining)} ball{ballsRemaining === 1 ? "" : "s"}
        </div>
      )}

      {/* Crease & Bowling */}
      <div className="mt-4 grid grid-cols-1 sm:grid-cols-2 gap-3 border-t border-slate-800/80 pt-3.5 text-xs">
        <div className="space-y-1">
          <p className="text-[10px] font-semibold uppercase tracking-wider text-[#94A3B8]">
            At the crease
          </p>
          {activeBatters.length === 0 ? (
            <p className="text-[#94A3B8]">Waiting for batters...</p>
          ) : (
            activeBatters.map((b) => (
              <div key={b.name} className="flex justify-between text-slate-200">
                <span className="font-semibold text-[#F8FAFC]">{b.name}</span>
                <span className="tabular-nums text-[#94A3B8]">
                  <strong className="text-[#F8FAFC]">{b.runs}</strong> ({b.balls})
                </span>
              </div>
            ))
          )}
        </div>

        <div className="space-y-1">
          <p className="text-[10px] font-semibold uppercase tracking-wider text-[#94A3B8]">
            Current bowler
          </p>
          {currentBowler ? (
            <div className="flex justify-between text-slate-200">
              <span className="font-semibold text-[#F8FAFC]">{currentBowler.name}</span>
              <span className="tabular-nums text-[#94A3B8]">
                <strong className="text-[#22C55E]">
                  {currentBowler.wickets}-{currentBowler.runsConceded}
                </strong>{" "}
                ({currentBowler.overs})
              </span>
            </div>
          ) : (
            <p className="text-[#94A3B8]">Waiting for bowler...</p>
          )}
        </div>
      </div>

      {/* Recent 6 deliveries */}
      {scoreboard.recentBalls.length > 0 && (
        <div className="mt-4 flex flex-wrap items-center gap-1.5 border-t border-slate-800/80 pt-3">
          <span className="text-[10px] font-semibold uppercase tracking-wider text-[#94A3B8] mr-1">
            Recent
          </span>
          {scoreboard.recentBalls.map((tok, i) => (
            <span
              key={`${tok}-${i}`}
              className={`inline-flex h-7 min-w-[28px] items-center justify-center rounded-md border px-1.5 text-[11px] font-bold tabular-nums ${outcomeTone(tok)}`}
            >
              {tok}
            </span>
          ))}
        </div>
      )}
    </section>
  );

  return (
    <div className="min-h-screen bg-[#0B1220] text-[#F8FAFC] flex">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:flex lg:w-60 lg:flex-col lg:fixed lg:inset-y-0 border-r border-slate-800/80 bg-[#0E1626] z-30">
        <div className="flex items-center gap-2.5 px-5 py-4 border-b border-slate-800/80">
          <span className="inline-flex h-9 w-9 items-center justify-center rounded-xl bg-[#22C55E]/15 text-[#22C55E]">
            <Radio className="h-5 w-5" />
          </span>
          <div>
            <h1 className="text-sm font-bold tracking-tight text-[#F8FAFC]">
              KrikBuzz Live
            </h1>
            <p className="text-[10px] font-medium text-[#94A3B8]">
              Real-Time Match Centre
            </p>
          </div>
        </div>

        <nav aria-label="Primary navigation" className="flex-1 overflow-y-auto px-3 py-4 space-y-1 kb-scrollbar">
          {NAV_ITEMS.map(({ id, label, icon: Icon }) => {
            const active = activeView === id;
            return (
              <button
                key={id}
                type="button"
                aria-current={active ? "page" : undefined}
                onClick={() => navigate(id)}
                className={`w-full flex items-center gap-3 rounded-xl px-3 py-2.5 text-xs font-semibold transition ${
                  active
                    ? "bg-[#22C55E]/15 text-[#22C55E] border border-[#22C55E]/30"
                    : "text-[#94A3B8] hover:bg-[#151F30] hover:text-[#F8FAFC] border border-transparent"
                }`}
              >
                <Icon className="h-4 w-4 shrink-0" />
                {label}
              </button>
            );
          })}
        </nav>

        <div className="border-t border-slate-800/80 p-3">
          {user ? (
            <button
              type="button"
              onClick={() => navigate("profile")}
              className="w-full flex items-center gap-2.5 rounded-xl bg-[#151F30] p-2.5 text-left hover:bg-[#1D293B]"
            >
              <span className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[#22C55E]/20 text-xs font-bold text-[#22C55E]">
                {user.name.slice(0, 2).toUpperCase()}
              </span>
              <div className="min-w-0 flex-1">
                <p className="text-xs font-semibold text-[#F8FAFC] truncate">{user.name}</p>
                <p className="text-[10px] capitalize text-[#94A3B8]">{user.role}</p>
              </div>
            </button>
          ) : (
            <button
              type="button"
              onClick={() => setAuthModalOpen(true)}
              className="w-full rounded-xl bg-[#22C55E] py-2.5 text-xs font-semibold text-[#0B1220] hover:bg-emerald-400"
            >
              Sign in / Sign up
            </button>
          )}
        </div>
      </aside>

      {/* Main Content Area */}
      <div className="flex-1 flex flex-col min-w-0 lg:pl-60">
        {/* Sticky Top Header */}
        <header className="sticky top-0 z-20 border-b border-slate-800/80 bg-[#0B1220]/95 backdrop-blur-xs">
          <div className="flex items-center justify-between gap-3 px-4 py-3 sm:px-6">
            <div className="flex items-center gap-2.5 min-w-0">
              <button
                type="button"
                onClick={() => setMobileMenuOpen(true)}
                aria-label="Open navigation menu"
                className="lg:hidden rounded-lg border border-[#243247] bg-[#151F30] p-1.5 text-[#F8FAFC]"
              >
                <Menu className="h-4 w-4" />
              </button>
              <span className="lg:hidden text-sm font-bold tracking-tight text-[#F8FAFC] truncate">
                KrikBuzz Live
              </span>
              <span
                className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wider ${
                  wsStatus === "live"
                    ? "border-[#22C55E]/40 bg-[#22C55E]/10 text-[#22C55E]"
                    : wsStatus === "reconnecting"
                    ? "border-amber-500/40 bg-amber-500/10 text-amber-300"
                    : "border-slate-700 bg-[#151F30] text-[#94A3B8]"
                }`}
              >
                <span
                  className={`h-1.5 w-1.5 rounded-full ${
                    wsStatus === "live"
                      ? "bg-[#22C55E]"
                      : wsStatus === "reconnecting"
                      ? "bg-amber-400 animate-pulse"
                      : "bg-slate-500"
                  }`}
                />
                {wsStatus}
              </span>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              {user ? (
                <button
                  type="button"
                  onClick={() => navigate("profile")}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-[#243247] bg-[#151F30] px-2.5 py-1.5 text-xs font-medium text-[#F8FAFC] hover:bg-[#1D293B]"
                >
                  <User className="h-3.5 w-3.5 text-[#22C55E]" />
                  <span className="hidden sm:inline">{user.name}</span>
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => setAuthModalOpen(true)}
                  className="rounded-lg bg-[#22C55E] px-3 py-1.5 text-xs font-semibold text-[#0B1220] hover:bg-emerald-400"
                >
                  Sign in
                </button>
              )}
            </div>
          </div>
        </header>

        {/* Mobile Drawer */}
        {mobileMenuOpen && (
          <div className="fixed inset-0 z-50 lg:hidden flex">
            <div
              className="fixed inset-0 bg-black/70"
              onClick={() => setMobileMenuOpen(false)}
            />
            <div className="relative w-64 max-w-[80vw] bg-[#0E1626] border-r border-slate-800 p-4 flex flex-col">
              <div className="flex items-center justify-between mb-4">
                <span className="text-sm font-bold text-[#F8FAFC]">KrikBuzz Live</span>
                <button
                  type="button"
                  onClick={() => setMobileMenuOpen(false)}
                  aria-label="Close navigation menu"
                  className="rounded-lg p-1 text-[#94A3B8] hover:text-white"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
              <nav className="space-y-1 overflow-y-auto flex-1">
                {NAV_ITEMS.map(({ id, label, icon: Icon }) => (
                  <button
                    key={id}
                    type="button"
                    onClick={() => navigate(id)}
                    className={`w-full flex items-center gap-3 rounded-xl px-3 py-2.5 text-xs font-semibold ${
                      activeView === id
                        ? "bg-[#22C55E]/15 text-[#22C55E]"
                        : "text-[#94A3B8] hover:bg-[#151F30] hover:text-[#F8FAFC]"
                    }`}
                  >
                    <Icon className="h-4 w-4" />
                    {label}
                  </button>
                ))}
              </nav>
            </div>
          </div>
        )}

        {/* Active View Content */}
        <main className="flex-1 mx-auto w-full max-w-6xl px-4 py-5 pb-24 lg:pb-8 sm:px-6 space-y-5">
          {wsStatus === "reconnecting" && (
            <div
              role="status"
              aria-live="polite"
              className="flex items-center gap-2 rounded-xl border border-amber-500/40 bg-amber-500/10 px-4 py-2.5 text-xs font-medium text-amber-200"
            >
              <RefreshCw className="h-3.5 w-3.5 animate-spin shrink-0" />
              Reconnecting to live stream — missed deliveries will replay automatically.
            </div>
          )}

          {loadError && (
            <div
              role="alert"
              className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-rose-500/40 bg-rose-500/10 px-4 py-3 text-xs text-rose-200"
            >
              <span>{loadError}</span>
              <button
                type="button"
                onClick={() => void loadInitialData()}
                className="inline-flex items-center gap-1 rounded-lg bg-rose-500/20 px-2.5 py-1 text-xs font-semibold hover:bg-rose-500/30"
              >
                <RotateCcw className="h-3 w-3" /> Retry
              </button>
            </div>
          )}

          {user?.role === "admin" && token && (activeView === "home" || activeView === "live") && (
            <AdminPanel
              matchId={MATCH_ID}
              token={token}
              cycle={cycle}
              lastSeq={lastSeq}
            />
          )}

          {activeView === "home" && (
            <HomeDashboardView
              matches={matches}
              featuredScoreboard={scoreboard}
              loading={loadingInitial}
              onNavigate={navigate}
            />
          )}

          {activeView === "live" && (
            <div className="space-y-5">
              {renderScoreboardHero()}
              <div className="grid grid-cols-1 xl:grid-cols-12 gap-5">
                <div className="xl:col-span-7">
                  <BallFeedPanel balls={balls} loading={loadingInitial} />
                </div>
                <div className="xl:col-span-5 space-y-5">
                  <PredictionsPanel
                    matchId={MATCH_ID}
                    innings={predictionState.activeInnings}
                    nextOpenOver={predictionState.nextOpenOver}
                    maxOvers={predictionState.maxOvers}
                    locked={predictionState.locked}
                    token={token}
                  />
                  <LeaderboardPanel
                    entries={leaderboard}
                    loading={loadingInitial}
                    currentUserId={user?.id}
                  />
                  <AskMatchPanel matchId={MATCH_ID} />
                  <ChatPanel
                    matchId={MATCH_ID}
                    messages={chatMessages}
                    token={token}
                    currentUserId={user?.id}
                  />
                </div>
              </div>
            </div>
          )}

          {activeView === "scorecard" && (
            <ScorecardView
              balls={balls}
              cycle={cycle}
              teamA={teamA}
              teamB={teamB}
              activeInnings={activeInnings}
            />
          )}

          {activeView === "analytics" && (
            <AnalyticsView balls={balls} cycle={cycle} teamA={teamA} teamB={teamB} />
          )}

          {activeView === "commentary" && (
            <div className="space-y-4">
              {renderScoreboardHero()}
              <BallFeedPanel balls={balls} loading={loadingInitial} maxItems={120} />
            </div>
          )}

          {activeView === "predictions" && (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
              <PredictionsPanel
                matchId={MATCH_ID}
                innings={predictionState.activeInnings}
                nextOpenOver={predictionState.nextOpenOver}
                maxOvers={predictionState.maxOvers}
                locked={predictionState.locked}
                token={token}
              />
              <LeaderboardPanel
                entries={leaderboard}
                loading={loadingInitial}
                currentUserId={user?.id}
              />
            </div>
          )}

          {activeView === "leaderboard" && (
            <LeaderboardPanel
              entries={leaderboard}
              loading={loadingInitial}
              currentUserId={user?.id}
            />
          )}

          {activeView === "chat" && (
            <ChatPanel
              matchId={MATCH_ID}
              messages={chatMessages}
              token={token}
              currentUserId={user?.id}
              expanded
            />
          )}

          {activeView === "ask" && <AskMatchPanel matchId={MATCH_ID} expanded />}

          {activeView === "profile" && (
            <ProfileView
              user={user}
              leaderboard={leaderboard}
              onSignIn={() => setAuthModalOpen(true)}
              onLogout={handleLogout}
              onGoPredictions={() => navigate("predictions")}
            />
          )}
        </main>

        {/* Mobile Bottom Navigation */}
        <nav
          aria-label="Mobile navigation"
          className="lg:hidden fixed bottom-0 inset-x-0 z-30 grid grid-cols-5 border-t border-slate-800/90 bg-[#0E1626]/95 backdrop-blur-xs"
        >
          {(
            [
              ["home", "Home", Home],
              ["live", "Live", Radio],
              ["scorecard", "Card", ClipboardList],
              ["chat", "Chat", MessageSquare],
              ["ask", "Ask AI", Sparkles],
            ] as const
          ).map(([id, label, Icon]) => {
            const active = activeView === id;
            return (
              <button
                key={id}
                type="button"
                aria-current={active ? "page" : undefined}
                onClick={() => navigate(id)}
                className={`flex flex-col items-center justify-center gap-0.5 py-2.5 text-[10px] font-semibold ${
                  active ? "text-[#22C55E]" : "text-[#94A3B8]"
                }`}
              >
                <Icon className="h-4 w-4" />
                {label}
              </button>
            );
          })}
        </nav>
      </div>

      <AuthModal
        open={authModalOpen}
        onClose={() => setAuthModalOpen(false)}
        onAuthenticated={handleAuthenticated}
      />
      <ToastBanner toast={toast} onDismiss={() => setToast(null)} />
    </div>
  );
}
