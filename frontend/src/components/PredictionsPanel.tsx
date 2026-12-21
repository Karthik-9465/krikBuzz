import { useState } from "react";
import { Lock, Target } from "lucide-react";

const BUCKETS = ["0-5", "6-10", "11+"] as const;
type Bucket = (typeof BUCKETS)[number];

export interface PredictionsPanelProps {
  matchId: string;
  innings: 1 | 2;
  nextOpenOver: number;
  maxOvers: number;
  locked: boolean;
  token: string | null;
  onSubmitted?: (over: number, bucket: Bucket) => void;
}

export function PredictionsPanel({
  matchId,
  innings,
  nextOpenOver,
  maxOvers,
  locked,
  token,
  onSubmitted,
}: PredictionsPanelProps) {
  const [selected, setSelected] = useState<Bucket>("6-10");
  const [submitting, setSubmitting] = useState(false);
  const [feedback, setFeedback] = useState<{ kind: "ok" | "err"; text: string } | null>(null);

  const canPredict = !locked && nextOpenOver <= maxOvers && Boolean(token);

  const handleSubmit = async () => {
    if (!canPredict || !token) return;
    setSubmitting(true);
    setFeedback(null);
    try {
      const res = await fetch(`/api/matches/${encodeURIComponent(matchId)}/predictions`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ innings, over: nextOpenOver, bucket: selected }),
      });
      const body = (await res.json()) as { message?: string };
      if (!res.ok) {
        setFeedback({ kind: "err", text: body.message ?? "Could not submit prediction" });
        return;
      }
      setFeedback({
        kind: "ok",
        text: `Locked in ${selected} runs for Inn ${innings}, Over ${nextOpenOver}.`,
      });
      onSubmitted?.(nextOpenOver, selected);
    } catch {
      setFeedback({ kind: "err", text: "Network error submitting prediction." });
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <section
      aria-label="Over Predictions"
      className="rounded-2xl border border-slate-800 bg-slate-900/80 p-4 sm:p-5"
    >
      <div className="flex items-center justify-between gap-2 mb-3">
        <div className="flex items-center gap-2">
          <Target className="h-4 w-4 text-emerald-400" />
          <h2 className="text-sm font-semibold text-white">Predict Next Over</h2>
        </div>
        <span
          className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-xs font-medium ${
            locked
              ? "border-amber-500/40 bg-amber-500/10 text-amber-300"
              : "border-emerald-500/40 bg-emerald-500/10 text-emerald-300"
          }`}
        >
          {locked && <Lock className="h-3 w-3" />}
          {locked ? "Locked" : `Inn ${innings} • Over ${nextOpenOver} Open`}
        </span>
      </div>

      <p className="text-xs text-slate-400 mb-3">
        Exact bucket: <span className="text-emerald-300 font-medium">10 pts</span> • Adjacent:{" "}
        <span className="text-slate-200 font-medium">3 pts</span> (includes extras).
      </p>

      <div className="grid grid-cols-3 gap-2 mb-3">
        {BUCKETS.map((bucket) => {
          const active = selected === bucket;
          return (
            <button
              key={bucket}
              type="button"
              onClick={() => setSelected(bucket)}
              disabled={locked || submitting}
              className={`rounded-xl border px-3 py-2.5 text-sm font-semibold transition focus:outline-none focus:ring-2 focus:ring-emerald-400 ${
                active
                  ? "border-emerald-500 bg-emerald-500/15 text-emerald-200"
                  : "border-slate-700 bg-slate-950/60 text-slate-300 hover:border-slate-500"
              } disabled:opacity-50`}
            >
              {bucket}
            </button>
          );
        })}
      </div>

      <button
        type="button"
        onClick={() => void handleSubmit()}
        disabled={!canPredict || submitting}
        className="w-full rounded-xl bg-emerald-500 px-4 py-2.5 text-sm font-semibold text-slate-950 transition hover:bg-emerald-400 focus:outline-none focus:ring-2 focus:ring-emerald-300 disabled:cursor-not-allowed disabled:bg-slate-700 disabled:text-slate-400"
      >
        {!token
          ? "Sign in to predict"
          : locked
          ? "Over in progress"
          : submitting
          ? "Submitting..."
          : `Submit ${selected} runs`}
      </button>

      {feedback && (
        <p
          role="status"
          aria-live="polite"
          className={`mt-3 text-xs font-medium ${
            feedback.kind === "ok" ? "text-emerald-300" : "text-rose-300"
          }`}
        >
          {feedback.text}
        </p>
      )}
    </section>
  );
}
