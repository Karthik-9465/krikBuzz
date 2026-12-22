import { useEffect, useMemo, useState } from "react";
import {
  LogOut,
  Radio,
  RefreshCw,
  User,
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
import type {
  AuthUser,
  BallRecordUI,
  MatchSummaryUI,
  ScoreboardUI,
} from "./types/match.ts";

const MATCH_ID = "demo";
const TOKEN_STORAGE_KEY = "krikbuzz_token";

type MobileTab = "feed" | "predict" | "chat" | "ask";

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

function badgeClassForToken(tok: string): string {
  if (tok.startsWith("W")) return "border-rose-500/50 bg-rose-500/20 text-rose-200";
  if (tok === "6") return "border-purple-500/50 bg-purple-500/20 text-purple-200";
  if (tok === "4") return "border-sky-500/50 bg-sky-500/20 text-sky-200";
  if (tok.includes("wd") || tok.includes("nb") || tok.includes("b"))
    return "border-amber-500/40 bg-amber-500/15 text-amber-200";
  if (tok === "0") return "border-slate-700 bg-slate-800 text-slate-300";
  return "border-emerald-500/40 bg-emerald-500/15 text-emerald-200";
}

export default function App() {
  const [token, setToken] = useState<string | null>(() =>
    localStorage.getItem(TOKEN_STORAGE_KEY)
  );
  const [user, setUser] = useState<AuthUser | null>(null);
  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [mobileTab, setMobileTab] = useState<MobileTab>("feed");

  const [match, setMatch] = useState<MatchSummaryUI | null>(null);
  const [scoreboard, setScoreboard] = useState<ScoreboardUI>(emptyScoreboard);
  const [balls, setBalls] = useState<BallRecordUI[]>([]);
  const [leaderboard, setLeaderboard] = useState<LeaderboardEntryUI[]>([]);
  const [chatMessages, setChatMessages] = useState<ChatMessageUI[]>([]);

  const [loadingInitial, setLoadingInitial] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [wsStatus, setWsStatus] = useState<LiveConnectionState>("connecting");
  const [lastSeq, setLastSeq] = useState(0);
  const [wicketAlert, setWicketAlert] = useState<string | null>(null);

  // Restore signed-in user session if a token exists in localStorage.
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

  // Initial REST snapshot load for match, balls, leaderboard, and chat.
  useEffect(() => {
    let active = true;
    const loadAll = async () => {
      setLoadingInitial(true);
      setLoadError(null);
      try {
        const [matchesRes, ballsRes, lbRes, chatRes] = await Promise.all([
          fetch("/api/matches"),
          fetch(`/api/matches/${MATCH_ID}/balls?since=0`),
          fetch(`/api/matches/${MATCH_ID}/leaderboard`),
          fetch(`/api/matches/${MATCH_ID}/chat`),
        ]);

        if (!active) return;

        if (matchesRes.ok) {
          const data = (await matchesRes.json()) as { matches?: MatchSummaryUI[] };
          const demo = data.matches?.find((m) => m.id === MATCH_ID) ?? data.matches?.[0];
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
        if (active) setLoadError("Unable to reach the live match server. Please retry.");
      } finally {
        if (active) setLoadingInitial(false);
      }
    };

    void loadAll();
    return () => {
      active = false;
    };
  }, []);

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
            setWicketAlert(
              `WICKET! ${incomingBall.batter} dismissed (${incomingBall.wicketType ?? "out"}) by ${incomingBall.bowler}`
            );
            window.setTimeout(() => {
              if (active) setWicketAlert(null);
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

        if (msg.type === "commentary" && typeof msg.seq === "number" && typeof msg.text === "string") {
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
            createdAt: typeof msg.createdAt === "string" ? msg.createdAt : new Date().toISOString(),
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

  const predictionState = useMemo(() => {
    const activeInnings: 1 | 2 = scoreboard.innings ?? 1;
    const completedOvers = Math.floor(scoreboard.legalBalls / 6);
    const maxOvers = match?.oversPerInnings ?? 10;
    const currentCycle = match?.cycle ?? scoreboard.cycle ?? 1;
    // Account for both legal and illegal first deliveries of an over.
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
  }, [scoreboard.innings, scoreboard.legalBalls, scoreboard.lastBall, scoreboard.cycle, scoreboard.wickets, match?.oversPerInnings, match?.cycle]);

  const activeBatters = scoreboard.batters.filter((b) => !b.out).slice(-2);
  const currentBowler = scoreboard.lastBall
    ? scoreboard.bowlers.find((b) => b.name === scoreboard.lastBall?.bowler)
    : undefined;

  const handleAuthenticated = (newToken: string, newUser: AuthUser) => {
    localStorage.setItem(TOKEN_STORAGE_KEY, newToken);
    setToken(newToken);
    setUser(newUser);
  };

  const handleLogout = () => {
    localStorage.removeItem(TOKEN_STORAGE_KEY);
    setToken(null);
    setUser(null);
  };

  const teamA = match?.teamA ?? "India";
  const teamB = match?.teamB ?? "Australia";
  const battingTeam = (scoreboard.innings ?? 1) === 1 ? teamA : teamB;

  return (
    <div className="min-h-screen bg-[#070B14] text-slate-100">
      {/* Top Broadcast Navigation */}
      <header className="sticky top-0 z-30 border-b border-slate-800/80 bg-[#070B14]/95 backdrop-blur-xs">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-3 px-4 py-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <span className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-emerald-500/15 text-emerald-400">
              <Radio className="h-4 w-4" />
            </span>
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <h1 className="text-sm sm:text-base font-bold tracking-tight text-white truncate">
                  Krikbuzz Live
                </h1>
                <span
                  className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide ${
                    wsStatus === "live"
                      ? "border-emerald-500/40 bg-emerald-500/10 text-emerald-300"
                      : wsStatus === "reconnecting"
                      ? "border-amber-500/40 bg-amber-500/10 text-amber-300"
                      : "border-slate-700 bg-slate-800 text-slate-400"
                  }`}
                >
                  <span
                    className={`h-1.5 w-1.5 rounded-full ${
                      wsStatus === "live"
                        ? "bg-emerald-400"
                        : wsStatus === "reconnecting"
                        ? "bg-amber-400"
                        : "bg-slate-500"
                    }`}
                  />
                  {wsStatus}
                </span>
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {user ? (
              <>
                <span className="hidden sm:inline-flex items-center gap-1.5 rounded-lg border border-slate-800 bg-slate-900 px-2.5 py-1.5 text-xs text-slate-200">
                  <User className="h-3.5 w-3.5 text-emerald-400" />
                  {user.name}
                  {user.role === "admin" && (
                    <span className="rounded bg-amber-500/20 px-1.5 py-0.5 text-[10px] font-semibold text-amber-300">
                      admin
                    </span>
                  )}
                </span>
                <button
                  type="button"
                  onClick={handleLogout}
                  aria-label="Sign out"
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1.5 text-xs font-medium text-slate-200 hover:bg-slate-800 focus:outline-none focus:ring-2 focus:ring-emerald-400"
                >
                  <LogOut className="h-3.5 w-3.5" />
                  <span className="hidden sm:inline">Sign out</span>
                </button>
              </>
            ) : (
              <button
                type="button"
                onClick={() => setAuthModalOpen(true)}
                className="rounded-lg bg-emerald-500 px-3 py-1.5 text-xs font-semibold text-slate-950 hover:bg-emerald-400 focus:outline-none focus:ring-2 focus:ring-emerald-300"
              >
                Sign in
              </button>
            )}
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-6xl px-4 py-4 sm:py-6 space-y-4 sm:space-y-5">
        {/* Wicket notification toast */}
        {wicketAlert && (
          <div
            role="status"
            aria-live="polite"
            className="rounded-xl border border-rose-500/50 bg-rose-500/15 px-4 py-2.5 text-xs font-semibold text-rose-100"
          >
            {wicketAlert}
          </div>
        )}

        {/* Reconnecting banner */}
        {wsStatus === "reconnecting" && (
          <div
            role="status"
            aria-live="polite"
            className="flex items-center gap-2 rounded-xl border border-amber-500/40 bg-amber-500/10 px-4 py-2.5 text-xs font-medium text-amber-200"
          >
            <RefreshCw className="h-3.5 w-3.5 animate-spin shrink-0" />
            Reconnecting to live feed — any missed deliveries will replay automatically.
          </div>
        )}

        {loadError && (
          <div
            role="alert"
            className="rounded-xl border border-rose-500/40 bg-rose-500/10 px-4 py-3 text-xs text-rose-200"
          >
            {loadError}
          </div>
        )}

        {/* Live Match Scoreboard Hero */}
        <section
          aria-label="Live Match Scoreboard"
          aria-live="polite"
          className="rounded-2xl border border-slate-800 bg-slate-900/90 p-4 sm:p-6 shadow-xl"
        >
          <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
            <p className="text-xs font-medium uppercase tracking-wider text-slate-400">
              {teamA} vs {teamB} • Cycle {match?.cycle ?? 1} • Innings{" "}
              {scoreboard.innings ?? 1}
            </p>
            <span className="text-xs text-slate-500 tabular-nums">
              Seq #{lastSeq}
            </span>
          </div>

          <div className="flex flex-wrap items-baseline justify-between gap-4">
            <div>
              <p className="text-xs font-semibold text-emerald-400 mb-0.5">
                {battingTeam} batting
              </p>
              <div className="flex items-baseline gap-2.5">
                <span className="text-4xl sm:text-5xl font-bold tracking-tight text-white tabular-nums">
                  {scoreboard.runs}/{scoreboard.wickets}
                </span>
                <span className="text-base sm:text-lg font-medium text-slate-300 tabular-nums">
                  ({scoreboard.overs} ov)
                </span>
              </div>
            </div>

            <div className="flex gap-5 text-right">
              <div>
                <p className="text-[11px] uppercase tracking-wider text-slate-400">Run Rate</p>
                <p className="text-lg font-bold text-white tabular-nums">
                  {scoreboard.runRate.toFixed(2)}
                </p>
              </div>
              <div>
                <p className="text-[11px] uppercase tracking-wider text-slate-400">Extras</p>
                <p className="text-lg font-bold text-slate-200 tabular-nums">
                  {scoreboard.extras.total}
                </p>
              </div>
            </div>
          </div>

          {/* Active batters & bowler */}
          <div className="mt-4 grid grid-cols-1 sm:grid-cols-2 gap-3 border-t border-slate-800/80 pt-3.5 text-xs">
            <div className="space-y-1">
              <p className="text-[10px] uppercase tracking-wider text-slate-500">At the crease</p>
              {activeBatters.length === 0 ? (
                <p className="text-slate-400">Waiting for batters...</p>
              ) : (
                activeBatters.map((b) => (
                  <div key={b.name} className="flex justify-between text-slate-200">
                    <span className="font-medium">{b.name}</span>
                    <span className="tabular-nums text-slate-300">
                      <strong className="text-white">{b.runs}</strong> ({b.balls})
                    </span>
                  </div>
                ))
              )}
            </div>

            <div className="space-y-1">
              <p className="text-[10px] uppercase tracking-wider text-slate-500">Bowling</p>
              {currentBowler ? (
                <div className="flex justify-between text-slate-200">
                  <span className="font-medium">{currentBowler.name}</span>
                  <span className="tabular-nums text-slate-300">
                    {currentBowler.wickets}-{currentBowler.runsConceded} ({currentBowler.overs})
                  </span>
                </div>
              ) : (
                <p className="text-slate-400">Waiting for bowler...</p>
              )}
            </div>
          </div>

          {/* Recent 6 balls strip */}
          {scoreboard.recentBalls.length > 0 && (
            <div className="mt-4 flex flex-wrap items-center gap-1.5 border-t border-slate-800/80 pt-3">
              <span className="text-[10px] uppercase tracking-wider text-slate-500 mr-1">
                Recent
              </span>
              {scoreboard.recentBalls.map((tok, i) => (
                <span
                  key={`${tok}-${i}`}
                  className={`inline-flex h-7 min-w-[28px] items-center justify-center rounded-md border px-1.5 text-[11px] font-bold tabular-nums ${badgeClassForToken(tok)}`}
                >
                  {tok}
                </span>
              ))}
            </div>
          )}
        </section>

        {/* Admin Simulator Panel (only visible for admin role; server enforces RBAC too) */}
        {user?.role === "admin" && token && (
          <AdminPanel
            matchId={MATCH_ID}
            token={token}
            cycle={match?.cycle ?? 1}
            lastSeq={lastSeq}
          />
        )}

        {/* Mobile Tab Switcher (hidden on lg+) */}
        <nav
          aria-label="Match centre sections"
          className="grid grid-cols-4 gap-1 rounded-xl border border-slate-800 bg-slate-900 p-1 lg:hidden"
        >
          {(
            [
              ["feed", "Feed"],
              ["predict", "Predict"],
              ["chat", "Chat"],
              ["ask", "Ask AI"],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              onClick={() => setMobileTab(id)}
              className={`rounded-lg py-2 text-xs font-semibold transition ${
                mobileTab === id
                  ? "bg-emerald-500 text-slate-950"
                  : "text-slate-400 hover:text-white"
              }`}
            >
              {label}
            </button>
          ))}
        </nav>

        {/* Desktop 2-column broadcast grid / Mobile tabbed view */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 sm:gap-5">
          <div className={`lg:col-span-7 space-y-4 ${mobileTab !== "feed" ? "hidden lg:block" : ""}`}>
            <BallFeedPanel balls={balls} loading={loadingInitial} />
          </div>

          <div className="lg:col-span-5 space-y-4">
            <div className={mobileTab !== "predict" ? "hidden lg:block" : ""}>
              <div className="space-y-4">
                <PredictionsPanel
                  matchId={MATCH_ID}
                  innings={predictionState.activeInnings}
                  nextOpenOver={predictionState.nextOpenOver}
                  maxOvers={predictionState.maxOvers}
                  locked={predictionState.locked}
                  token={token}
                />
                <LeaderboardPanel entries={leaderboard} loading={loadingInitial} />
              </div>
            </div>

            <div className={mobileTab !== "ask" ? "hidden lg:block" : ""}>
              <AskMatchPanel matchId={MATCH_ID} />
            </div>

            <div className={mobileTab !== "chat" ? "hidden lg:block" : ""}>
              <ChatPanel matchId={MATCH_ID} messages={chatMessages} token={token} />
            </div>
          </div>
        </div>
      </main>

      <AuthModal
        open={authModalOpen}
        onClose={() => setAuthModalOpen(false)}
        onAuthenticated={handleAuthenticated}
      />
    </div>
  );
}
