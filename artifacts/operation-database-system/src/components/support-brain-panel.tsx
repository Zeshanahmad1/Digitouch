// @ts-nocheck -- loosely typed API payloads (see the note at the top of src/App.tsx)
import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Bot, Copy, Loader2, ThumbsDown } from "lucide-react";
import { apiFetch } from "@/lib/api-fetch";

const SENTIMENT = { negative: "Upset", neutral: "Neutral", positive: "Happy" };
const PRIORITY_COLOR = { urgent: "#dc2626", high: "#ea580c", medium: "#ca8a04", low: "#16a34a" };

/**
 * Free "AI help" for the person answering one ticket (live support console).
 * Shows language, mood, category, why a person is needed, a suggested chat reply (one click),
 * matching knowledge-base articles, similar tickets and next steps. Nothing is sent automatically from here.
 */
export function SupportBrainPanel({ ticketId, onUse, onReject }: { ticketId: number; onUse: (text: string) => void; onReject: () => void }) {
  const qc = useQueryClient();
  const q = useQuery({
    queryKey: ["support-brain", ticketId],
    queryFn: () => apiFetch<any>(`/support/brain/${ticketId}`),
    enabled: Number.isInteger(ticketId),
    staleTime: 15_000,
    retry: false,
  });
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState("");
  const d = q.data;
  const a = d?.analysis;

  const toggleBot = async () => {
    setBusy(true);
    try {
      await apiFetch(`/support/brain/${ticketId}/bot`, { method: "POST", body: JSON.stringify({ off: !d.bot.off }) });
      await q.refetch();
    } catch (e) { setNote(e?.message || "Could not change that."); } finally { setBusy(false); }
  };

  return (
    <section className="sb-panel" aria-label="AI help" style={{ border: "2px solid hsl(var(--border))", borderRadius: 10, padding: 10, margin: "0 0 12px", fontSize: 12 }}>
      <h4 style={{ display: "flex", alignItems: "center", gap: 6, margin: 0 }}><Bot size={14} aria-hidden="true" /> AI help <small style={{ fontWeight: 400, opacity: 0.7 }}>(free, built in)</small></h4>
      {q.isLoading && <p style={{ margin: "6px 0 0" }}><Loader2 size={12} className="animate-spin" style={{ display: "inline" }} /> Reading the conversation…</p>}
      {q.isError && <p role="alert" style={{ margin: "6px 0 0" }}>AI help is not available right now. You can still reply normally.</p>}
      {a && (
        <>
          <p style={{ margin: "6px 0" }}>
            <strong>{a.category}</strong> · <span style={{ color: PRIORITY_COLOR[a.priority] || "inherit", fontWeight: 700 }}>{a.priority}</span> · {a.langName} · {SENTIMENT[a.sentiment] || "Neutral"} · {Math.round((a.confidence || 0) * 100)}% sure
          </p>
          {a.needsHuman && a.reasons?.length > 0 && <p style={{ margin: "0 0 6px", color: "#dc2626", fontWeight: 700 }}>Needs a person: {a.reasons.join(", ")}</p>}
          {d.bot && (
            <p style={{ margin: "0 0 6px" }}>
              Chat assistant: {d.bot.auto ? (d.bot.off ? "off for this ticket" : "on") : "off in settings"}
              {d.bot.handoffWhy ? ` · handed over (${d.bot.handoffWhy})` : ""}
              {d.bot.auto && <button type="button" disabled={busy} onClick={toggleBot} style={{ marginLeft: 8, textDecoration: "underline", background: "none", border: 0, cursor: "pointer", color: "inherit" }}>{d.bot.off ? "Turn on" : "Turn off"}</button>}
            </p>
          )}
          <p style={{ margin: "6px 0 2px", fontWeight: 700 }}>Suggested chat reply</p>
          <p style={{ whiteSpace: "pre-wrap", margin: 0 }}>{d.chatDraft}</p>
          <div style={{ display: "flex", gap: 6, margin: "6px 0", flexWrap: "wrap" }}>
            <button type="button" className="tk-btn" onClick={() => onUse(d.chatDraft)}>Use in reply</button>
            <button type="button" className="tk-btn tk-btn-ghost" onClick={() => { void navigator.clipboard?.writeText(d.emailDraft).then(() => setNote("E-mail draft copied.")).catch(() => setNote("Could not copy.")); }}><Copy size={11} /> Copy e-mail draft</button>
            <button type="button" className="tk-btn tk-btn-ghost" title="Not helpful" onClick={() => { onReject(); setNote("Thanks, noted."); }}><ThumbsDown size={11} /></button>
          </div>
          {note && <p className="pf-ok" style={{ margin: 0 }}>{note}</p>}
          {d.hits?.length > 0 && (
            <>
              <p style={{ margin: "6px 0 2px", fontWeight: 700 }}>Matching articles</p>
              <ul style={{ margin: 0, paddingLeft: 16 }}>{d.hits.map((h) => <li key={h.id}><button type="button" onClick={() => onUse(h.excerpt)} title="Use this text in the reply" style={{ textDecoration: "underline", background: "none", border: 0, cursor: "pointer", color: "inherit", textAlign: "left" }}>{h.title}</button> <small>({h.source === "learned" ? "approved earlier" : "article"} · {Math.round(h.coverage * 100)}%)</small></li>)}</ul>
            </>
          )}
          {d.similar?.length > 0 && (
            <>
              <p style={{ margin: "6px 0 2px", fontWeight: 700 }}>Similar tickets</p>
              <ul style={{ margin: 0, paddingLeft: 16 }}>{d.similar.map((s) => <li key={s.id}>#{s.id} {s.title}</li>)}</ul>
            </>
          )}
          <p style={{ margin: "6px 0 2px", fontWeight: 700 }}>Next steps</p>
          <ul style={{ margin: 0, paddingLeft: 16 }}>{d.nextSteps.map((s, i) => <li key={i}>{s}</li>)}</ul>
          <button type="button" className="tk-btn tk-btn-ghost" style={{ marginTop: 6 }} onClick={() => qc.invalidateQueries({ queryKey: ["support-brain", ticketId] })}>Refresh</button>
        </>
      )}
    </section>
  );
}
