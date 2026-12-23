/**
 * Lightweight brand emblem badge for cricket teams (no external image flakiness).
 */
export interface TeamBadgeProps {
  name: string;
  size?: "sm" | "md" | "lg";
}

const TEAM_COLORS: Record<string, string> = {
  india: "bg-sky-500/20 text-sky-300 border-sky-400/40",
  australia: "bg-amber-500/20 text-amber-300 border-amber-400/40",
  england: "bg-rose-500/20 text-rose-300 border-rose-400/40",
  pakistan: "bg-emerald-500/20 text-emerald-300 border-emerald-400/40",
};

function initialsFor(name: string): string {
  const parts = name.trim().split(/\s+/);
  if (parts.length >= 2) return (parts[0][0] + parts[1][0]).toUpperCase();
  return name.slice(0, 3).toUpperCase();
}

export function TeamBadge({ name, size = "md" }: TeamBadgeProps) {
  const key = name.trim().toLowerCase();
  const tone = TEAM_COLORS[key] ?? "bg-slate-700/60 text-slate-200 border-slate-600/60";
  const dims =
    size === "lg"
      ? "h-12 w-12 text-sm rounded-xl"
      : size === "sm"
      ? "h-7 w-7 text-[10px] rounded-lg"
      : "h-9 w-9 text-xs rounded-lg";

  return (
    <span
      aria-hidden="true"
      className={`inline-flex shrink-0 items-center justify-center border font-bold tracking-wider ${tone} ${dims}`}
    >
      {initialsFor(name)}
    </span>
  );
}

/**
 * Outcome pill token for ball-by-ball and recent over strips.
 */
export function outcomeTone(token: string): string {
  if (token.startsWith("W")) return "border-rose-500/50 bg-rose-500/20 text-rose-200";
  if (token === "6") return "border-purple-500/50 bg-purple-500/20 text-purple-200";
  if (token === "4") return "border-sky-500/50 bg-sky-500/20 text-sky-200";
  if (token.includes("wd") || token.includes("nb") || token.includes("b")) {
    return "border-amber-500/40 bg-amber-500/15 text-amber-200";
  }
  if (token === "0") return "border-slate-700 bg-[#1D293B] text-slate-300";
  return "border-emerald-500/40 bg-emerald-500/15 text-emerald-200";
}

export function ToastBanner({
  toast,
  onDismiss,
}: {
  toast: { id: number; tone: "wicket" | "info" | "error"; text: string } | null;
  onDismiss: () => void;
}) {
  if (!toast) return null;
  const styles =
    toast.tone === "wicket"
      ? "border-rose-500/50 bg-rose-950/90 text-rose-100"
      : toast.tone === "error"
      ? "border-amber-500/50 bg-amber-950/90 text-amber-100"
      : "border-emerald-500/50 bg-emerald-950/90 text-emerald-100";

  return (
    <div
      role="status"
      aria-live="polite"
      className={`fixed bottom-20 right-4 z-50 flex max-w-sm items-center gap-3 rounded-xl border px-4 py-3 text-xs font-semibold shadow-2xl lg:bottom-6 ${styles}`}
    >
      <span className="flex-1">{toast.text}</span>
      <button
        type="button"
        onClick={onDismiss}
        aria-label="Dismiss notification"
        className="text-current opacity-70 hover:opacity-100"
      >
        ✕
      </button>
    </div>
  );
}
