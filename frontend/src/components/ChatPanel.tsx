import { useEffect, useRef, useState } from "react";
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
  currentUserId?: string | null;
  expanded?: boolean;
}

const MAX_LENGTH = 280;

export function ChatPanel({
  matchId,
  messages,
  token,
  currentUserId,
  expanded = false,
}: ChatPanelProps) {
  const [text, setText] = useState("");
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const listRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (listRef.current) {
      listRef.current.scrollTop = listRef.current.scrollHeight;
    }
  }, [messages.length]);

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
      className="kb-card flex flex-col p-4 sm:p-5"
    >
      <div className="flex items-center justify-between gap-2 mb-3">
        <div className="flex items-center gap-2">
          <MessageSquare className="h-4 w-4 text-[#22C55E]" />
          <h2 className="text-sm font-semibold text-[#F8FAFC]">Fan Chat</h2>
        </div>
        <span className="inline-flex items-center gap-1.5 text-[11px] font-medium text-[#22C55E]">
          <span className="h-1.5 w-1.5 rounded-full bg-[#22C55E]" />
          Live
        </span>
      </div>

      <div
        ref={listRef}
        className={`kb-scrollbar mb-3 min-h-[180px] space-y-2.5 overflow-y-auto pr-1 ${
          expanded ? "max-h-[460px]" : "max-h-64"
        }`}
        aria-live="polite"
      >
        {messages.length === 0 ? (
          <p className="py-10 text-center text-xs text-[#94A3B8]">
            No messages yet. Start the match conversation!
          </p>
        ) : (
          messages.map((msg) => {
            const isMine = Boolean(currentUserId && msg.user.id === currentUserId);
            return (
              <div
                key={msg.id}
                className={`flex items-start gap-2.5 ${isMine ? "flex-row-reverse" : ""}`}
              >
                <span
                  aria-hidden="true"
                  className={`inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-[10px] font-bold ${
                    isMine
                      ? "bg-[#22C55E]/20 text-[#22C55E]"
                      : "bg-[#1D293B] text-[#94A3B8]"
                  }`}
                >
                  {msg.user.name.slice(0, 2).toUpperCase()}
                </span>
                <div
                  className={`max-w-[82%] rounded-2xl border px-3 py-2 ${
                    isMine
                      ? "border-[#22C55E]/30 bg-[#22C55E]/10"
                      : "border-slate-800 bg-[#0B1220]/80"
                  }`}
                >
                  <div className="flex items-center gap-2 mb-0.5">
                    <span className="text-[11px] font-semibold text-[#F8FAFC] truncate">
                      {msg.user.name}
                    </span>
                    <span className="text-[10px] text-[#94A3B8] tabular-nums">
                      {new Date(msg.createdAt).toLocaleTimeString([], {
                        hour: "2-digit",
                        minute: "2-digit",
                      })}
                    </span>
                  </div>
                  {/* Rendered as plain React text node — never dangerouslySetInnerHTML */}
                  <p className="text-xs text-slate-200 break-words leading-relaxed">
                    {msg.text}
                  </p>
                </div>
              </div>
            );
          })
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
            className="flex-1 rounded-xl border border-[#243247] bg-[#0B1220] px-3 py-2.5 text-xs text-[#F8FAFC] placeholder-slate-500 focus:border-[#22C55E] focus:outline-none disabled:opacity-50"
          />
          <button
            type="submit"
            disabled={!token || sending || text.trim().length === 0}
            aria-label="Send message"
            className="inline-flex items-center justify-center rounded-xl bg-[#22C55E] px-4 py-2.5 text-[#0B1220] transition hover:bg-emerald-400 disabled:cursor-not-allowed disabled:bg-[#1D293B] disabled:text-slate-500"
          >
            <Send className="h-3.5 w-3.5" />
          </button>
        </div>

        <div className="flex items-center justify-between text-[11px]">
          <span className={error ? "text-rose-300 font-medium" : "text-[#94A3B8]"}>
            {error ?? (sending ? "Checking moderation..." : "Moderated • Max 5 messages / 10s")}
          </span>
          <span className="text-[#94A3B8] tabular-nums">
            {text.length}/{MAX_LENGTH}
          </span>
        </div>
      </form>
    </section>
  );
}
