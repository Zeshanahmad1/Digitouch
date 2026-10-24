// @ts-nocheck -- loosely typed API payloads (see note at the top of src/App.tsx)
import { useState } from "react";
import { Link } from "wouter";
import { useQuery } from "@tanstack/react-query";
import { Loader2, Search } from "lucide-react";
import { apiFetch } from "@/lib/api-fetch";
import { PortalShell } from "@/components/portal";
import { poll } from "@/lib/poll";

const OVERALL = {
  operational: ["All systems operational", "#16a34a"],
  degraded: ["Some services are degraded", "#d97706"],
  outage: ["We are experiencing an outage", "#dc2626"],
  unknown: ["Status not available yet", "#64748b"],
};
const NODE = { operational: ["Operational", "#16a34a"], degraded: ["Degraded", "#d97706"], outage: ["Outage", "#dc2626"], unknown: ["Unknown", "#64748b"] };
const dot = (c: string) => <span style={{ display: "inline-block", width: 10, height: 10, borderRadius: 10, background: c, marginRight: 8 }} />;

/** Public status page (no sign-in): only the nodes the Cloud Administrator chose to show, with name, place and state. */
export function StatusPage() {
  const q = useQuery({ queryKey: ["public-status"], queryFn: () => apiFetch<any>("/public/status"), refetchInterval: poll(30000), retry: 1 });
  const d = q.data;
  const [label, color] = OVERALL[d?.overall] ?? OVERALL.unknown;
  return (
    <PortalShell embed={false}>
      <h1 className="pt-title">Service status</h1>
      {q.isLoading && <p className="pt-center"><Loader2 className="animate-spin" size={18} /></p>}
      {q.isError && <p className="pt-error" role="alert">The status could not be loaded. Please try again in a moment.</p>}
      {d && (
        <>
          <p style={{ fontWeight: 700, color, margin: "8px 0" }}>{dot(color)}{label}</p>
          {d.notice && <p className="pt-muted" role="status" style={{ borderLeft: `3px solid ${d.notice.level === "outage" ? "#dc2626" : d.notice.level === "warning" ? "#d97706" : "#2563eb"}`, paddingLeft: 10 }}>{d.notice.message}</p>}
          {!d.nodes.length ? <p className="pt-muted">No locations are listed yet.</p> : (
            <ul style={{ listStyle: "none", padding: 0, margin: "12px 0", display: "grid", gap: 8 }}>
              {d.nodes.map((n: any) => {
                const [t, c] = NODE[n.status] ?? NODE.unknown;
                return <li key={n.name} style={{ display: "flex", justifyContent: "space-between", gap: 8 }}><span><strong>{n.name}</strong>{n.place ? <span className="pt-muted"> · {n.place}</span> : null}</span><span style={{ color: c, fontWeight: 600 }}>{dot(c)}{t}</span></li>;
              })}
            </ul>
          )}
          <p className="pt-muted" style={{ fontSize: 12 }}>Updated {new Date(d.updatedAt).toLocaleTimeString()}. This page refreshes by itself.</p>
        </>
      )}
      <p><Link href="/portal" className="pt-btn pt-btn-primary">Report a problem</Link></p>
    </PortalShell>
  );
}

/** Public help center (no sign-in): search and read the published knowledge base articles. */
export function HelpCenter() {
  const articleId = Number(new URLSearchParams(window.location.search).get("a")) || 0;
  const [text, setText] = useState("");
  const [query, setQuery] = useState("");
  const list = useQuery({ queryKey: ["public-kb", query], queryFn: () => apiFetch<any>(`/public/kb?q=${encodeURIComponent(query)}`), enabled: !articleId, retry: 1 });
  const one = useQuery({ queryKey: ["public-kb-one", articleId], queryFn: () => apiFetch<any>(`/public/kb/${articleId}`), enabled: !!articleId, retry: false });
  if (articleId) {
    return (
      <PortalShell embed={false}>
        {one.isLoading && <p className="pt-center"><Loader2 className="animate-spin" size={18} /></p>}
        {one.isError && <p className="pt-error" role="alert">This article was not found.</p>}
        {one.data && (<><p className="pt-ref-sm">{one.data.category}</p><h1 className="pt-title">{one.data.title}</h1><div style={{ whiteSpace: "pre-wrap", lineHeight: 1.6 }}>{one.data.body}</div></>)}
        <p><a href="/help" className="pt-btn">All articles</a> <Link href="/portal" className="pt-btn pt-btn-primary">Still need help?</Link></p>
      </PortalShell>
    );
  }
  return (
    <PortalShell embed={false}>
      <h1 className="pt-title">Help center</h1>
      <form onSubmit={(e) => { e.preventDefault(); setQuery(text.trim()); }} className="pt-form" style={{ display: "flex", gap: 8 }}>
        <input aria-label="Search help articles" placeholder="Search for an answer…" value={text} onChange={(e) => setText(e.target.value)} maxLength={120} style={{ flex: 1 }} />
        <button type="submit" className="pt-btn pt-btn-primary"><Search size={15} /> Search</button>
      </form>
      {list.isLoading && <p className="pt-center"><Loader2 className="animate-spin" size={18} /></p>}
      {list.data && !list.data.length && <p className="pt-muted">{query ? "No article matches your search." : "No articles have been published yet."}</p>}
      <ul style={{ listStyle: "none", padding: 0, margin: "12px 0", display: "grid", gap: 10 }}>
        {(list.data ?? []).map((a: any) => (
          <li key={a.id}><a href={`/help?a=${a.id}`} style={{ fontWeight: 700 }}>{a.title}</a><div className="pt-muted" style={{ fontSize: 13 }}>{a.category} · {a.snippet}</div></li>
        ))}
      </ul>
      <p><Link href="/portal" className="pt-btn pt-btn-primary">Contact support</Link></p>
    </PortalShell>
  );
}
