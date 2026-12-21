import { useEffect, useState } from "react";
import { Activity, Radio, RefreshCw, ShieldCheck } from "lucide-react";
import { createLiveSocket, type LiveConnectionState } from "./lib/liveSocket.ts";

type ApiState = "connecting" | "connected" | "error";

export default function App() {
  const [apiStatus, setApiStatus] = useState<ApiState>("connecting");
  const [wsStatus, setWsStatus] = useState<LiveConnectionState>("connecting");
  const [lastSeq, setLastSeq] = useState<number | null>(null);

  useEffect(() => {
    let active = true;
    fetch("/api/health")
      .then((res) => (res.ok ? res.json() : Promise.reject(new Error("API unavailable"))))
      .then((data: { status?: string }) => {
        if (active) setApiStatus(data.status === "ok" ? "connected" : "error");
      })
      .catch(() => {
        if (active) setApiStatus("error");
      });

    const live = createLiveSocket({
      matchId: "demo",
      onStatusChange: (status, seq) => {
        if (!active) return;
        setWsStatus(status);
        setLastSeq(seq);
      },
      onMessage: () => {
        // Full scoreboard/feed UI arrives in Phase 7.
      },
    });

    return () => {
      active = false;
      live.close();
    };
  }, []);

  const apiBadge =
    apiStatus === "connected"
      ? "border-emerald-500/40 bg-emerald-500/10 text-emerald-300"
      : apiStatus === "error"
      ? "border-rose-500/40 bg-rose-500/10 text-rose-300"
      : "border-slate-700 bg-slate-800/60 text-slate-300";

  const wsBadge =
    wsStatus === "live"
      ? "border-emerald-500/40 bg-emerald-500/10 text-emerald-300"
      : wsStatus === "reconnecting"
      ? "border-amber-500/40 bg-amber-500/10 text-amber-300"
      : wsStatus === "offline"
      ? "border-rose-500/40 bg-rose-500/10 text-rose-300"
      : "border-slate-700 bg-slate-800/60 text-slate-300";

  return (
    <main className="min-h-screen bg-slate-950 text-slate-100 flex items-center justify-center p-6">
      <section className="w-full max-w-lg rounded-2xl border border-slate-800 bg-slate-900/80 p-6 sm:p-8 shadow-xl">
        {wsStatus === "reconnecting" && (
          <div
            role="status"
            aria-live="polite"
            className="mb-4 flex items-center gap-2 rounded-xl border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-xs font-medium text-amber-200"
          >
            <RefreshCw className="h-3.5 w-3.5 animate-spin" />
            Reconnecting to live stream… missed balls will replay automatically.
          </div>
        )}

        <div className="flex items-center gap-3 mb-4">
          <span className="inline-flex h-10 w-10 items-center justify-center rounded-xl bg-emerald-500/15 text-emerald-400">
            <Radio className="h-5 w-5" />
          </span>
          <div>
            <h1 className="text-xl font-semibold tracking-tight">Krikbuzz Live</h1>
            <p className="text-sm text-slate-400">Phase 3 Foundation &bull; Realtime Stream</p>
          </div>
        </div>

        <p className="text-sm text-slate-300 mb-6 leading-relaxed">
          Match rooms, transactional outbox broadcasting, reconnect replay, and gap recovery are
          wired up. The full broadcast UI designed in Google Stitch will be integrated in Phase 7.
        </p>

        <div className="space-y-3" aria-live="polite">
          <div className="flex items-center justify-between rounded-xl border border-slate-800 bg-slate-950/60 px-4 py-3">
            <span className="flex items-center gap-2 text-sm text-slate-200">
              <ShieldCheck className="h-4 w-4 text-slate-400" />
              REST API (/api/health)
            </span>
            <span className={`rounded-full border px-2.5 py-0.5 text-xs font-medium ${apiBadge}`}>
              {apiStatus}
            </span>
          </div>

          <div className="flex items-center justify-between rounded-xl border border-slate-800 bg-slate-950/60 px-4 py-3">
            <span className="flex items-center gap-2 text-sm text-slate-200">
              <Activity className="h-4 w-4 text-slate-400" />
              WebSocket (/ws?matchId=demo)
            </span>
            <span className={`rounded-full border px-2.5 py-0.5 text-xs font-medium ${wsBadge}`}>
              {wsStatus === "live" && lastSeq !== null ? `live (seq ${lastSeq})` : wsStatus}
            </span>
          </div>
        </div>
      </section>
    </main>
  );
}
