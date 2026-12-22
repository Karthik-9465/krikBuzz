import { useState } from "react";
import { MessageSquare, Send } from "lucide-react";

export interface ChatMessageUI {
  id: string;
  user: { id: string; name: string };
  text: string;
  createdAt: string;
}

export interface ChatPanelProps {
  matchId: string;
  messages: ChatMessageUI[];
  token: string | null;
}

const MAX_LENGTH = 280;

export function ChatPanel({ matchId, messages, token }: ChatPanelProps) {
  const [text, setText] = useState("");
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSend = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = text.trim();
    if (!token || !trimmed || sending) return;

    setSending(true);
    setError(null);

    try {
      const res = await fetch(`/api/matches/${encodeURIComponent(matchId)}/chat`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ text: trimmed }),
      });

      const body = (await res.json()) as { message?: string; reason?: string };

      if (res.status === 429) {
        const retryAfter = res.headers.get("Retry-After");
        setError(
          retryAfter
            ? `Slow down! Rate limit reached. Retry in ${retryAfter}s.`
            : "Slow down! Max 5 messages per 10 seconds."
        );
        return;
      }

      if (res.status === 422) {
        setError(`Message blocked: ${body.reason ?? "Violates chat guidelines."}`);
        return;
      }

      if (!res.ok) {
        setError(body.message ?? "Could not send message.");
        return;
      }

      setText("");
    } catch {
      setError("Network error sending message.");
    } finally {
      setSending(false);
    }
  };

  return (
    <section
      aria-label="Live Fan Chat"
      className="flex flex-col rounded-2xl border border-slate-800 bg-slate-900/80 p-4 sm:p-5"
    >
      <div className="flex items-center gap-2 mb-3">
        <MessageSquare className="h-4 w-4 text-emerald-400" />
        <h2 className="text-sm font-semibold text-white">Fan Chat</h2>
      </div>

      <div
        className="mb-3 max-h-64 min-h-[160px] space-y-2 overflow-y-auto pr-1"
        aria-live="polite"
      >
        {messages.length === 0 ? (
          <p className="text-xs text-slate-400 py-8 text-center">
            No messages yet. Start the conversation!
          </p>
        ) : (
          messages.map((msg) => (
            <div
              key={msg.id}
              className="rounded-xl border border-slate-800/80 bg-slate-950/60 px-3 py-2"
            >
              <div className="flex items-center justify-between gap-2 mb-0.5">
                <span className="text-xs font-semibold text-emerald-300 truncate">
                  {msg.user.name}
                </span>
                <span className="text-[11px] text-slate-500">
                  {new Date(msg.createdAt).toLocaleTimeString([], {
                    hour: "2-digit",
                    minute: "2-digit",
                  })}
                </span>
              </div>
              {/* Rendered as plain React text node — never dangerouslySetInnerHTML */}
              <p className="text-xs text-slate-200 break-words">{msg.text}</p>
            </div>
          ))
        )}
      </div>

      <form onSubmit={(e) => void handleSend(e)} className="space-y-2">
        <div className="flex gap-2">
          <label htmlFor="chat-message-input" className="sr-only">
            Chat message
          </label>
          <input
            id="chat-message-input"
            name="chatMessage"
            type="text"
            value={text}
            maxLength={MAX_LENGTH}
            onChange={(e) => setText(e.target.value)}
            disabled={!token || sending}
            placeholder={token ? "Say something about the match..." : "Sign in to chat"}
            className="flex-1 rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white placeholder-slate-500 focus:border-emerald-500 focus:outline-none focus:ring-1 focus:ring-emerald-500 disabled:opacity-50"
          />
          <button
            type="submit"
            disabled={!token || sending || text.trim().length === 0}
            aria-label="Send message"
            className="inline-flex items-center justify-center rounded-xl bg-emerald-500 px-3.5 py-2 text-slate-950 transition hover:bg-emerald-400 disabled:cursor-not-allowed disabled:bg-slate-700 disabled:text-slate-400"
          >
            <Send className="h-3.5 w-3.5" />
          </button>
        </div>

        <div className="flex items-center justify-between text-[11px]">
          <span className={error ? "text-rose-300 font-medium" : "text-slate-500"}>
            {error ?? "Moderated • Max 5 messages / 10s"}
          </span>
          <span className="text-slate-500">
            {text.length}/{MAX_LENGTH}
          </span>
        </div>
      </form>
    </section>
  );
}
