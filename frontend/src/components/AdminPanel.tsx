import { useState } from "react";
import { Play, RotateCcw, Shield, Square } from "lucide-react";

export interface AdminPanelProps {
  matchId: string;
  token: string;
  cycle: number;
  lastSeq: number;
}

export function AdminPanel({ matchId, token, cycle, lastSeq }: AdminPanelProps) {
  const [busy, setBusy] = useState(false);
  const [confirmReset, setConfirmReset] = useState(false);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);

  const runAction = async (action: "start" | "stop" | "reset") => {
    if (action === "reset" && !confirmReset) {
      setConfirmReset(true);
      return;
    }
    setConfirmReset(false);
    setBusy(true);
    setStatusMsg(null);
    try {
      const res = await fetch(`/api/matches/${encodeURIComponent(matchId)}/simulate`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ action }),
      });
      const body = (await res.json()) as {
        status?: { running: boolean; cycle: number; lastSeq: number };
        message?: string;
      };
      if (!res.ok) {
        setStatusMsg(body.message ?? `Action '${action}' failed.`);
        return;
      }
      if (body.status) {
        setStatusMsg(
          `Simulator ${body.status.running ? "running" : "stopped"} • Cycle ${body.status.cycle} • Seq ${body.status.lastSeq}`
        );
      }
    } catch {
      setStatusMsg("Network error contacting admin simulator API.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <section
      aria-label="Admin Simulator Controls"
      className="rounded-2xl border border-amber-500/30 bg-[#151F30] p-4 sm:p-5"
    >
      <div className="flex items-center justify-between gap-2 mb-3">
        <div className="flex items-center gap-2">
          <Shield className="h-4 w-4 text-amber-400" />
          <h2 className="text-sm font-semibold text-[#F8FAFC]">Admin Simulator</h2>
        </div>
        <span className="text-[11px] text-[#94A3B8] tabular-nums">
          Cycle {cycle} • Seq {lastSeq}
        </span>
      </div>

      <div className="grid grid-cols-3 gap-2">
        <button
          type="button"
          disabled={busy}
          onClick={() => void runAction("start")}
          className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-emerald-500/15 border border-emerald-500/40 px-3 py-2 text-xs font-semibold text-emerald-200 hover:bg-emerald-500/25 disabled:opacity-50"
        >
          <Play className="h-3.5 w-3.5" /> Start
        </button>
        <button
          type="button"
          disabled={busy}
          onClick={() => void runAction("stop")}
          className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-rose-500/15 border border-rose-500/40 px-3 py-2 text-xs font-semibold text-rose-200 hover:bg-rose-500/25 disabled:opacity-50"
        >
          <Square className="h-3.5 w-3.5" /> Stop
        </button>
        <button
          type="button"
          disabled={busy}
          onClick={() => void runAction("reset")}
          className={`inline-flex items-center justify-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-semibold disabled:opacity-50 ${
            confirmReset
              ? "bg-amber-500 text-[#0B1220] border-amber-400"
              : "bg-amber-500/15 border-amber-500/40 text-amber-200 hover:bg-amber-500/25"
          }`}
        >
          <RotateCcw className="h-3.5 w-3.5" />
          {confirmReset ? "Confirm?" : "New Cycle"}
        </button>
      </div>

      {confirmReset && (
        <div className="mt-2 flex items-center justify-between text-[11px] text-amber-200">
          <span>Advance to Cycle {cycle + 1}? History is preserved.</span>
          <button
            type="button"
            onClick={() => setConfirmReset(false)}
            className="underline hover:text-white"
          >
            Cancel
          </button>
        </div>
      )}

      {statusMsg && (
        <p role="status" className="mt-2.5 text-xs text-slate-300">
          {statusMsg}
        </p>
      )}
    </section>
  );
}
