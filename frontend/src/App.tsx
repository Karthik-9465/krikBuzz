import { useEffect, useState } from "react";
import { Activity, Radio, ShieldCheck } from "lucide-react";

type ConnectionState = "connecting" | "connected" | "error";

export default function App() {
  const [apiStatus, setApiStatus] = useState<ConnectionState>("connecting");
  const [wsStatus, setWsStatus] = useState<ConnectionState>("connecting");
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

    const protocol = window.location.protocol === "https:" ? "wss:" : "ws:";
    const ws = new WebSocket(`${protocol}//${window.location.host}/ws?matchId=demo`);

    ws.onmessage = (event) => {
      try {
        const payload = JSON.parse(event.data as string) as {
          type?: string;
          lastSeq?: number;
        };
        if (payload.type === "hello" && active) {
          setWsStatus("connected");
          setLastSeq(typeof payload.lastSeq === "number" ? payload.lastSeq : 0);
        }
      } catch {
        if (active) setWsStatus("error");
      }
    };

    ws.onerror = () => {
      if (active) setWsStatus("error");
    };

    return () => {
      active = false;
      ws.close();
    };
  }, []);

  const badge = (state: ConnectionState) =>
    state === "connected"
      ? "border-emerald-500/40 bg-emerald-500/10 text-emerald-300"
      : state === "error"
      ? "border-rose-500/40 bg-rose-500/10 text-rose-300"
      : "border-slate-700 bg-slate-800/60 text-slate-300";

  return (
    <main className="min-h-screen bg-slate-950 text-slate-100 flex items-center justify-center p-6">
      <section className="w-full max-w-lg rounded-2xl border border-slate-800 bg-slate-900/80 p-6 sm:p-8 shadow-xl">
        <div className="flex items-center gap-3 mb-4">
          <span className="inline-flex h-10 w-10 items-center justify-center rounded-xl bg-emerald-500/15 text-emerald-400">
            <Radio className="h-5 w-5" />
          </span>
          <div>
            <h1 className="text-xl font-semibold tracking-tight">Krikbuzz Live</h1>
            <p className="text-sm text-slate-400">Phase 1 Foundation &bull; System Status</p>
          </div>
        </div>

        <p className="text-sm text-slate-300 mb-6 leading-relaxed">
          The single-service Node.js backend, PostgreSQL schema, JWT authentication API, and
          native WebSocket endpoint are active. The full broadcast UI designed in Google Stitch
          will be integrated in Phase 7.
        </p>

        <div className="space-y-3" aria-live="polite">
          <div className="flex items-center justify-between rounded-xl border border-slate-800 bg-slate-950/60 px-4 py-3">
            <span className="flex items-center gap-2 text-sm text-slate-200">
              <ShieldCheck className="h-4 w-4 text-slate-400" />
              REST API (/api/health)
            </span>
            <span className={`rounded-full border px-2.5 py-0.5 text-xs font-medium ${badge(apiStatus)}`}>
              {apiStatus}
            </span>
          </div>

          <div className="flex items-center justify-between rounded-xl border border-slate-800 bg-slate-950/60 px-4 py-3">
            <span className="flex items-center gap-2 text-sm text-slate-200">
              <Activity className="h-4 w-4 text-slate-400" />
              WebSocket (/ws?matchId=demo)
            </span>
            <span className={`rounded-full border px-2.5 py-0.5 text-xs font-medium ${badge(wsStatus)}`}>
              {wsStatus === "connected" && lastSeq !== null ? `connected (seq ${lastSeq})` : wsStatus}
            </span>
          </div>
        </div>
      </section>
    </main>
  );
}
