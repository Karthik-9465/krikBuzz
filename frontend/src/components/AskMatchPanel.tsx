import { useState } from "react";
import { Mic, MicOff, Sparkles, Send } from "lucide-react";

const SUGGESTED_QUESTIONS = [
  "What is the current score?",
  "Who is the top scorer?",
  "Who is the top bowler?",
  "How many boundaries?",
];

interface SpeechRecognitionLike {
  lang: string;
  interimResults: boolean;
  onresult: ((e: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
  onerror: (() => void) | null;
  onend: (() => void) | null;
  start(): void;
}

export interface AskMatchPanelProps {
  matchId: string;
}

export function AskMatchPanel({ matchId }: AskMatchPanelProps) {
  const [question, setQuestion] = useState("");
  const [answer, setAnswer] = useState<string | null>(null);
  const [lastAsked, setLastAsked] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [listening, setListening] = useState(false);
  const [error, setError] = useState<string | null>(null);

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

  const ask = async (rawQuestion: string) => {
    const trimmed = rawQuestion.trim();
    if (!trimmed || loading) return;

    setLoading(true);
    setError(null);
    setLastAsked(trimmed);
    setQuestion(trimmed);

    try {
      const res = await fetch(`/api/matches/${encodeURIComponent(matchId)}/ask`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ question: trimmed }),
      });

      const body = (await res.json()) as { answer?: string; message?: string };
      if (!res.ok) {
        setError(body.message ?? "Could not answer question.");
        return;
      }
      setAnswer(body.answer ?? "No answer returned.");
    } catch {
      setError("Network error while querying match data.");
    } finally {
      setLoading(false);
    }
  };

  return (
    <section
      aria-label="Ask the Match AI Assistant"
      className="rounded-2xl border border-slate-800 bg-slate-900/80 p-4 sm:p-5"
    >
      <div className="flex items-center gap-2 mb-3">
        <Sparkles className="h-4 w-4 text-emerald-400" />
        <h2 className="text-sm font-semibold text-white">Ask the Match</h2>
      </div>

      <p className="text-xs text-slate-400 mb-3">
        Database-grounded answers only. Unsupported trivia and predictions are safely refused.
      </p>

      <div className="flex flex-wrap gap-1.5 mb-3">
        {SUGGESTED_QUESTIONS.map((q) => (
          <button
            key={q}
            type="button"
            onClick={() => void ask(q)}
            disabled={loading}
            className="rounded-lg border border-slate-700 bg-slate-950/70 px-2.5 py-1 text-[11px] text-slate-300 transition hover:border-emerald-500/60 hover:text-emerald-200 disabled:opacity-50"
          >
            {q}
          </button>
        ))}
      </div>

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
          className="flex-1 rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white placeholder-slate-500 focus:border-emerald-500 focus:outline-none focus:ring-1 focus:ring-emerald-500"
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
                : "border-slate-700 bg-slate-950 text-slate-300 hover:border-emerald-500/60 hover:text-emerald-200"
            }`}
          >
            {listening ? <MicOff className="h-3.5 w-3.5" /> : <Mic className="h-3.5 w-3.5" />}
          </button>
        )}
        <button
          type="submit"
          disabled={loading || !question.trim()}
          aria-label="Submit question"
          className="inline-flex items-center justify-center rounded-xl bg-emerald-500 px-3.5 py-2 text-slate-950 transition hover:bg-emerald-400 disabled:bg-slate-700 disabled:text-slate-400"
        >
          <Send className="h-3.5 w-3.5" />
        </button>
      </form>

      {loading && (
        <div className="mt-3 h-10 rounded-xl bg-slate-800/70 animate-pulse" aria-busy="true" />
      )}
      {error && (
        <p role="alert" className="mt-3 text-xs text-rose-300">
          {error}
        </p>
      )}
      {!loading && answer && (
        <div
          role="status"
          aria-live="polite"
          className="mt-3 rounded-xl border border-emerald-500/25 bg-slate-950/70 p-3"
        >
          {lastAsked && (
            <p className="text-[11px] text-slate-400 mb-1">Q: {lastAsked}</p>
          )}
          <p className="text-xs text-slate-100 leading-relaxed">{answer}</p>
        </div>
      )}
    </section>
  );
}
