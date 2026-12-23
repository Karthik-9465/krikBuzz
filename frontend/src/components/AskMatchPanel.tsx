import { useState } from "react";
import { Mic, MicOff, RotateCcw, Send, Sparkles } from "lucide-react";

const SUGGESTED_QUESTIONS = [
  "What is the current score?",
  "Who is the top scorer?",
  "Who is the top bowler?",
  "How many boundaries?",
  "How many extras so far?",
];

interface SpeechRecognitionLike {
  lang: string;
  interimResults: boolean;
  onresult: ((e: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
  onerror: (() => void) | null;
  onend: (() => void) | null;
  start(): void;
}

interface Exchange {
  id: number;
  question: string;
  answer: string;
}

export interface AskMatchPanelProps {
  matchId: string;
  expanded?: boolean;
}

export function AskMatchPanel({ matchId, expanded = false }: AskMatchPanelProps) {
  const [question, setQuestion] = useState("");
  const [history, setHistory] = useState<Exchange[]>([]);
  const [loading, setLoading] = useState(false);
  const [listening, setListening] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [lastFailedQuestion, setLastFailedQuestion] = useState<string | null>(null);

  const SpeechCtor =
    typeof window !== "undefined"
      ? (window as unknown as {
          SpeechRecognition?: new () => SpeechRecognitionLike;
          webkitSpeechRecognition?: new () => SpeechRecognitionLike;
        }).SpeechRecognition ??
        (window as unknown as {
          webkitSpeechRecognition?: new () => SpeechRecognitionLike;
        }).webkitSpeechRecognition
      : undefined;

  const ask = async (rawQuestion: string) => {
    const trimmed = rawQuestion.trim();
    if (!trimmed || loading) return;

    setLoading(true);
    setError(null);
    setLastFailedQuestion(null);
    setQuestion("");

    try {
      const res = await fetch(`/api/matches/${encodeURIComponent(matchId)}/ask`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ question: trimmed }),
      });

      const body = (await res.json()) as { answer?: string; message?: string };
      if (!res.ok) {
        setError(body.message ?? "Could not answer question.");
        setLastFailedQuestion(trimmed);
        return;
      }

      setHistory((prev) => [
        ...prev,
        { id: Date.now(), question: trimmed, answer: body.answer ?? "No answer returned." },
      ]);
    } catch {
      setError("Network error while querying match data.");
      setLastFailedQuestion(trimmed);
    } finally {
      setLoading(false);
    }
  };

  const startVoiceInput = () => {
    if (!SpeechCtor || listening) return;
    try {
      const recognition = new SpeechCtor();
      recognition.lang = "en-IN";
      recognition.interimResults = false;
      recognition.onresult = (event) => {
        const transcript = event.results?.[0]?.[0]?.transcript?.trim();
        if (transcript) {
          void ask(transcript);
        }
      };
      recognition.onerror = () => setListening(false);
      recognition.onend = () => setListening(false);
      setListening(true);
      recognition.start();
    } catch {
      setListening(false);
    }
  };

  return (
    <section
      aria-label="Ask the Match AI Assistant"
      className="kb-card p-4 sm:p-5"
    >
      <div className="flex items-center justify-between gap-2 mb-2">
        <div className="flex items-center gap-2">
          <Sparkles className="h-4 w-4 text-[#22C55E]" />
          <h2 className="text-sm font-semibold text-[#F8FAFC]">Ask the Match</h2>
        </div>
        <span className="rounded-md bg-[#1D293B] px-2 py-0.5 text-[10px] font-medium text-[#94A3B8]">
          SQL-Grounded
        </span>
      </div>

      <p className="text-xs text-[#94A3B8] mb-3">
        Answers strictly from recorded PostgreSQL match data. Trivia &amp; future predictions
        are safely refused.
      </p>

      <div className="flex flex-wrap gap-1.5 mb-3">
        {SUGGESTED_QUESTIONS.map((q) => (
          <button
            key={q}
            type="button"
            onClick={() => void ask(q)}
            disabled={loading}
            className="rounded-lg border border-[#243247] bg-[#0B1220] px-2.5 py-1.5 text-[11px] text-slate-300 transition hover:border-[#22C55E]/60 hover:text-[#22C55E] disabled:opacity-50"
          >
            {q}
          </button>
        ))}
      </div>

      {history.length > 0 && (
        <div
          className={`kb-scrollbar mb-3 space-y-2.5 overflow-y-auto pr-1 ${
            expanded ? "max-h-[400px]" : "max-h-56"
          }`}
          aria-live="polite"
        >
          {history.map((ex) => (
            <div key={ex.id} className="space-y-1.5">
              <div className="flex justify-end">
                <p className="max-w-[85%] rounded-2xl border border-[#22C55E]/30 bg-[#22C55E]/10 px-3 py-2 text-xs text-[#F8FAFC]">
                  {ex.question}
                </p>
              </div>
              <div className="flex justify-start">
                <p className="max-w-[90%] rounded-2xl border border-slate-800 bg-[#0B1220]/90 px-3 py-2 text-xs text-slate-200 leading-relaxed">
                  {ex.answer}
                </p>
              </div>
            </div>
          ))}
        </div>
      )}

      {loading && (
        <div className="mb-3 h-10 rounded-xl bg-[#1D293B]/70 animate-pulse" aria-busy="true" />
      )}

      {error && (
        <div
          role="alert"
          className="mb-3 flex items-center justify-between gap-2 rounded-xl border border-rose-500/40 bg-rose-500/10 px-3 py-2 text-xs text-rose-200"
        >
          <span>{error}</span>
          {lastFailedQuestion && (
            <button
              type="button"
              onClick={() => void ask(lastFailedQuestion)}
              className="inline-flex shrink-0 items-center gap-1 rounded-lg bg-rose-500/20 px-2 py-1 text-[11px] font-semibold hover:bg-rose-500/30"
            >
              <RotateCcw className="h-3 w-3" /> Retry
            </button>
          )}
        </div>
      )}

      <form
        onSubmit={(e) => {
          e.preventDefault();
          void ask(question);
        }}
        className="flex gap-2"
      >
        <label htmlFor="ask-match-input" className="sr-only">
          Ask a question about the match
        </label>
        <input
          id="ask-match-input"
          name="question"
          type="text"
          value={question}
          maxLength={300}
          onChange={(e) => setQuestion(e.target.value)}
          placeholder="Ask about score, wickets, extras..."
          className="flex-1 rounded-xl border border-[#243247] bg-[#0B1220] px-3 py-2.5 text-xs text-[#F8FAFC] placeholder-slate-500 focus:border-[#22C55E] focus:outline-none"
        />
        {SpeechCtor && (
          <button
            type="button"
            onClick={startVoiceInput}
            disabled={loading || listening}
            aria-label="Ask by voice"
            title="Ask by voice"
            className={`inline-flex items-center justify-center rounded-xl border px-3 py-2 transition ${
              listening
                ? "border-rose-500/50 bg-rose-500/20 text-rose-200 animate-pulse"
                : "border-[#243247] bg-[#0B1220] text-[#94A3B8] hover:border-[#22C55E]/60 hover:text-[#22C55E]"
            }`}
          >
            {listening ? <MicOff className="h-3.5 w-3.5" /> : <Mic className="h-3.5 w-3.5" />}
          </button>
        )}
        <button
          type="submit"
          disabled={loading || !question.trim()}
          aria-label="Submit question"
          className="inline-flex items-center justify-center rounded-xl bg-[#22C55E] px-4 py-2.5 text-[#0B1220] transition hover:bg-emerald-400 disabled:bg-[#1D293B] disabled:text-slate-500"
        >
          <Send className="h-3.5 w-3.5" />
        </button>
      </form>
    </section>
  );
}
