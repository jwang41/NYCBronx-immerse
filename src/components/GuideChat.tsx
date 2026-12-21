import { FormEvent, useEffect, useRef, useState } from "react";
import type { Site } from "@/data/sites";
import { guideEndpoint } from "@/lib/media";

interface Message {
  role: "user" | "model";
  text: string;
}

const suggestions = (site?: Site) =>
  site
    ? [`Who built ${site.name}, and why?`, "What should I look for when I visit?", "Tell me a lesser-known story."]
    : ["Which site is the oldest?", "Suggest a route through Asia's sites.", "What links these sites together?"];

/** Floating "Ask the guide" panel, backed by Gemini on Vertex AI via the Cloud Run server. */
export function GuideChat({ site }: { site?: Site }) {
  const [open, setOpen] = useState(false);
  const [messages, setMessages] = useState<Message[]>([]);
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const scroller = useRef<HTMLDivElement>(null);

  useEffect(() => setMessages([]), [site?.slug]);
  useEffect(() => scroller.current?.scrollTo({ top: scroller.current.scrollHeight, behavior: "smooth" }), [messages]);

  async function ask(question: string) {
    const text = question.trim();
    if (!text || busy) return;
    const history = [...messages, { role: "user" as const, text }];
    setMessages(history);
    setInput("");
    setBusy(true);
    try {
      const res = await fetch(guideEndpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ slug: site?.slug ?? null, messages: history.slice(-12) }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || `Guide unavailable (${res.status})`);
      setMessages([...history, { role: "model", text: data.reply }]);
    } catch (e) {
      setMessages([...history, { role: "model", text: `⚠️ ${(e as Error).message}` }]);
    } finally {
      setBusy(false);
    }
  }

  const submit = (e: FormEvent) => {
    e.preventDefault();
    void ask(input);
  };

  return (
    <>
      <button
        onClick={() => setOpen((o) => !o)}
        className="fixed bottom-6 right-6 z-50 rounded-full bg-gold px-5 py-3 font-semibold text-ink shadow-2xl hover:brightness-110"
      >
        {open ? "✕ Close" : "🧭 Ask the guide"}
      </button>

      {open && (
        <div className="fixed bottom-24 right-6 z-50 flex h-[520px] w-[min(380px,calc(100vw-3rem))] flex-col overflow-hidden rounded-2xl border border-gold/30 bg-ink/95 shadow-2xl backdrop-blur">
          <header className="border-b border-parchment/10 px-4 py-3">
            <p className="font-serif text-xl">Heritage Guide</p>
            <p className="text-xs text-parchment/60">{site ? `Exploring ${site.name}` : "Ask about any site"}</p>
          </header>

          <div ref={scroller} className="flex-1 space-y-3 overflow-y-auto p-4 text-sm">
            {messages.length === 0 && (
              <div className="space-y-2">
                {suggestions(site).map((s) => (
                  <button
                    key={s}
                    onClick={() => void ask(s)}
                    className="block w-full rounded-lg border border-parchment/15 px-3 py-2 text-left text-parchment/80 hover:border-gold hover:text-gold"
                  >
                    {s}
                  </button>
                ))}
              </div>
            )}
            {messages.map((m, i) => (
              <div
                key={i}
                className={`whitespace-pre-wrap rounded-xl px-3 py-2 ${
                  m.role === "user" ? "ml-8 bg-gold/20 text-parchment" : "mr-8 bg-parchment/10 text-parchment/90"
                }`}
              >
                {m.text}
              </div>
            ))}
            {busy && <p className="animate-pulse text-parchment/50">The guide is thinking…</p>}
          </div>

          <form onSubmit={submit} className="flex gap-2 border-t border-parchment/10 p-3">
            <input
              value={input}
              onChange={(e) => setInput(e.target.value)}
              maxLength={500}
              placeholder="Ask a question…"
              className="flex-1 rounded-full bg-parchment/10 px-4 py-2 text-sm outline-none placeholder:text-parchment/40 focus:ring-1 focus:ring-gold"
            />
            <button disabled={busy} className="rounded-full bg-gold px-4 text-sm font-semibold text-ink disabled:opacity-50">
              Send
            </button>
          </form>
        </div>
      )}
    </>
  );
}
