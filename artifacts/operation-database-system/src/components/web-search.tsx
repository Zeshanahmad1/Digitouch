// @ts-nocheck -- loosely typed API payloads (see the note at the top of src/App.tsx)
/**
 * Search: ask anything and read the answer, with the pages it came from, without leaving the app.
 * The answer comes from the server (POST /web-search). Only the typed question is sent. Links open in a new tab because
 * most sites refuse to be shown inside another site.
 */
import { useEffect, useRef, useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { Loader2, Search, ExternalLink, Copy, X } from "lucide-react";
import { apiFetch } from "@/lib/api-fetch";

const KEY = "web-search-recent-v1";
const readRecent = (): string[] => { try { const v = JSON.parse(localStorage.getItem(KEY) || "[]"); return Array.isArray(v) ? v.filter((x) => typeof x === "string").slice(0, 8) : []; } catch { return []; } };
const writeRecent = (list: string[]) => { try { localStorage.setItem(KEY, JSON.stringify(list.slice(0, 8))); } catch { /* private window: history just is not kept */ } };
const IDEAS = ["What is BGP route flapping?", "SMS delivery receipt (DLR) status codes", "How does SIP OPTIONS keep-alive work?", "Latest news about telecom fraud (SIM box)"];

/** Plain text only: paragraphs and "- " lists, no HTML from the answer is ever inserted. */
function AnswerText({ text }: { text: string }) {
  return <div style={{ display: "grid", gap: 10, lineHeight: 1.6, fontSize: 14.5 }}>{text.split(/\n{2,}/).map((para, i) => {
    const lines = para.split("\n").map((l) => l.trim()).filter(Boolean);
    if (lines.length > 1 && lines.every((l) => /^[-*•]\s+/.test(l))) return <ul key={i} style={{ margin: 0, paddingLeft: 20 }}>{lines.map((l, j) => <li key={j}>{l.replace(/^[-*•]\s+/, "")}</li>)}</ul>;
    return <p key={i} style={{ margin: 0, whiteSpace: "pre-wrap" }}>{para}</p>;
  })}</div>;
}

export default function WebSearchPage() {
  const [q, setQ] = useState("");
  const [recent, setRecent] = useState<string[]>(readRecent);
  const [copied, setCopied] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const status = useQuery({ queryKey: ["web-search-status"], queryFn: () => apiFetch<any>("/web-search/status"), staleTime: 60_000 });
  const [extra, setExtra] = useState<any[]>([]);
  const ask = useMutation({
    mutationFn: (query: string) => apiFetch<any>("/web-search", { method: "POST", body: JSON.stringify({ query, offset: 0 }) }),
    onSuccess: (d: any) => { setExtra([]); const next = [d.query, ...recent.filter((x) => x !== d.query)].slice(0, 8); setRecent(next); writeRecent(next); },
  });
  const more = useMutation({
    mutationFn: () => apiFetch<any>("/web-search", { method: "POST", body: JSON.stringify({ query: ask.data.query, offset: Math.ceil((ask.data.sources.length + extra.length) / 10) }) }),
    onSuccess: (d: any) => setExtra((e) => [...e, ...(d.sources ?? [])]),
  });
  useEffect(() => { input.current?.focus(); }, []);
  const run = (text: string) => { const t = text.trim(); if (t.length < 3 || ask.isPending) return; setQ(t); setCopied(false); setExtra([]); ask.mutate(t); };
  const off = status.data && status.data.enabled === false;
  return (
    <div className="fx-form" style={{ maxWidth: 860, margin: "0 auto" }}>
      <div><h1 className="fx-title" style={{ fontSize: 20 }}>Search</h1><p className="fx-sub">Ask a question. You get a short answer and the pages it came from, right here.</p></div>
      <form className="fx-section" onSubmit={(e) => { e.preventDefault(); run(q); }} role="search">
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
          <div className="fx-field" style={{ flex: "1 1 280px" }}>
            <input ref={input} value={q} onChange={(e) => setQ(e.target.value)} maxLength={300} placeholder="Search the web, e.g. what does DLR status 'UNDELIV' mean?" aria-label="Search" disabled={off} />
          </div>
          <button type="submit" className="fx-btn primary" disabled={ask.isPending || q.trim().length < 3 || off}>{ask.isPending ? <><Loader2 className="animate-spin" size={14} /> Searching…</> : <><Search size={14} /> Search</>}</button>
        </div>
        {status.data?.mode === "free" && <div className="fx-note">Narrow free search: short answers and links from Wikipedia and DuckDuckGo only (best for definitions, not general topics). Ask an Admin to add <code>BRAVE_SEARCH_API_KEY</code> (free, 2,000 searches/month) for real Google-style results, or <code>ANTHROPIC_API_KEY</code> for an AI summary too.</div>}\n        {status.data?.mode === "brave" && <div className="fx-note">Real web search (Brave), shown as ranked results with no AI summary.</div>}
        {off && <div className="fx-note warn">Search is not switched on yet. An Admin needs to add the <code>ANTHROPIC_API_KEY</code> secret and restart.</div>}
        {!ask.data && !ask.isPending && (
          <div className="fx-chips" aria-label="Ideas">{IDEAS.map((i) => <button key={i} type="button" className="fx-chip" onClick={() => run(i)}>{i}</button>)}</div>
        )}
        {recent.length > 0 && (
          <div style={{ display: "grid", gap: 6 }}>
            <div className="fx-hint" style={{ display: "flex", gap: 8, alignItems: "center" }}>Recent <button type="button" className="fx-btn small ghost" onClick={() => { setRecent([]); writeRecent([]); }}>Clear</button></div>
            <div className="fx-chips">{recent.map((r) => <button key={r} type="button" className="fx-chip" onClick={() => run(r)}>{r}</button>)}</div>
          </div>)}
      </form>
      {ask.isPending && <div className="fx-note" role="status"><Loader2 className="animate-spin" size={14} /> Searching the web and reading pages. This takes 10 to 30 seconds.</div>}
      {ask.error && <div className="fx-note err" role="alert">{ask.error.message || "Search failed."} <button type="button" className="fx-btn small" onClick={() => run(q)}>Try again</button></div>}
      {ask.data && (() => {
        const all = [...(ask.data.sources ?? []), ...extra];
        return (
        <>
          {ask.data.answer && (
            <section className="fx-section" aria-live="polite">
              <div className="fx-section-head" style={{ justifyContent: "space-between" }}>
                <h2 className="fx-title">{ask.data.query}</h2>
                <button type="button" className="fx-btn small" onClick={async () => { try { await navigator.clipboard.writeText(ask.data.answer); setCopied(true); } catch { /* clipboard blocked */ } }}><Copy size={13} /> {copied ? "Copied" : "Copy"}</button>
              </div>
              <AnswerText text={ask.data.answer} />
              <div className="fx-hint">An AI summary of the results below. Check important facts at the source.</div>
            </section>)}
          {all.length > 0 && (
            <section className="fx-section">
              <h2 className="fx-title">{ask.data.answer ? `Sources (${all.length})` : `Results for "${ask.data.query}"`}</h2>
              <div className="ws-results" style={{ display: "grid", gap: 16 }}>
                {all.map((s: any, i: number) => (
                  <a key={s.url + i} href={s.url} target="_blank" rel="noopener noreferrer" className="ws-result" style={{ display: "grid", gap: 2, textDecoration: "none", color: "inherit" }}>
                    <span className="ws-result-domain" style={{ fontSize: 12.5, color: "hsl(var(--muted-foreground))", display: "flex", alignItems: "center", gap: 4 }}>{s.domain} <ExternalLink size={11} aria-hidden="true" /></span>
                    <span className="ws-result-title" style={{ fontSize: 17, fontWeight: 600, color: "hsl(217 90% 55%)", overflowWrap: "anywhere" }}>{s.title}</span>
                    {s.snippet && <span className="ws-result-snippet" style={{ fontSize: 13.5, lineHeight: 1.5, color: "hsl(var(--foreground) / .85)" }}>{s.snippet}</span>}
                  </a>))}
              </div>
              {!ask.data.answer && all.length >= 10 && (
                <div><button type="button" className="fx-btn" disabled={more.isPending} onClick={() => more.mutate()}>{more.isPending ? <><Loader2 className="animate-spin" size={14} /> Loading…</> : "Load more results"}</button></div>)}
              <div className="fx-hint">Opens in a new tab. Most sites do not allow being shown inside another site.</div>
            </section>)}
        </>);
      })()}
    </div>
  );
}
