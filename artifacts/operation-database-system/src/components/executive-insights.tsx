// @ts-nocheck -- loosely typed API payloads (see note at the top of src/App.tsx)
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link } from "wouter";
import { AlertTriangle, CheckCircle2, FileText, Loader2, Printer, Users, X } from "lucide-react";
import { apiFetch } from "@/lib/api-fetch";
import { poll } from "@/lib/poll";
import { useCurrentMemberState } from "@/hooks/use-current-member";
import { useGetOrgSettings } from "@/lib/api-client-react";
import { LOGO_FALLBACK_SVG, resolveBrandLogo } from "@/lib/org-branding";
const LEVEL = { good: "#16a34a", watch: "#d97706", problem: "#dc2626" };
const GRADE = { green: "#16a34a", amber: "#d97706", red: "#dc2626" };
const GRADE_LABEL = { green: "Healthy", amber: "Watch", red: "At risk" };
const when = (iso: string) => (iso ? new Date(iso).toLocaleString() : "—");
const day = (iso: string) => (iso ? new Date(iso).toLocaleDateString() : "—");
const trend = (now: number, prev: number) => (now === prev ? "same as the week before" : `${now > prev ? "up" : "down"} ${Math.abs(now - prev)} from ${prev} the week before`);

function Pill({ color, children }: any) {
  return <span className="hx-pill" style={{ background: color }}>{children}</span>;
}

function Brief() {
  const q = useQuery({ queryKey: ["exec-brief"], queryFn: () => apiFetch<any>("/executive/brief"), refetchInterval: poll(60000) });
  if (q.isLoading) return <Loader2 className="animate-spin" size={18} />;
  if (q.isError) return <p className="tk-error" role="alert">The daily brief could not be loaded.</p>;
  const b = q.data;
  return (
    <div style={{ display: "grid", gap: 12 }}>
      <div className="tk-card tk-detail" style={{ borderLeft: `6px solid ${LEVEL[b.verdict]}` }}>
        <strong style={{ fontSize: 18 }}>{b.headline}</strong>
        <div className="tk-muted" style={{ fontSize: 12 }}>Updated {when(b.at)}. It refreshes by itself every minute.</div>
      </div>
      <div style={{ display: "grid", gap: 10, gridTemplateColumns: "repeat(auto-fit, minmax(210px, 1fr))" }}>
        {b.cards.map((c: any) => (
          <div key={c.key} className="tk-card tk-detail" style={{ borderTop: `4px solid ${LEVEL[c.level]}` }}>
            <div className="tk-muted" style={{ fontSize: 12 }}>{c.label}</div>
            <div style={{ fontSize: 26, fontWeight: 800 }}>{c.value}</div>
            <div className="tk-muted" style={{ fontSize: 12 }}>{c.note}</div>
          </div>
        ))}
      </div>
      <div className="tk-card tk-detail">
        <h3 style={{ margin: "0 0 6px", fontSize: 15 }}><AlertTriangle size={14} style={{ verticalAlign: -2 }} /> Needs attention</h3>
        {b.attention.length === 0 && <p style={{ margin: 0 }}><CheckCircle2 size={14} style={{ verticalAlign: -2, color: LEVEL.good }} /> Nothing right now.</p>}
        {b.attention.map((a: any, i: number) => <div key={i} style={{ padding: "3px 0" }}><Pill color={LEVEL[a.level]}>{a.level === "problem" ? "Now" : "Watch"}</Pill> {a.text}</div>)}
      </div>
      <div className="tk-card tk-detail">
        <h3 style={{ margin: "0 0 6px", fontSize: 15 }}>This week compared with last week</h3>
        <div>New tickets: <strong>{b.week.created}</strong>, {trend(b.week.created, b.week.createdPrev)}.</div>
        <div>Resolved: <strong>{b.week.resolved}</strong>, {trend(b.week.resolved, b.week.resolvedPrev)}.</div>
        <div>Customer rating: <strong>{b.week.rating === null ? "no ratings yet" : `${b.week.rating} / 5`}</strong>{b.week.ratingPrev !== null && b.week.rating !== null ? ` (week before: ${b.week.ratingPrev})` : ""}.</div>
      </div>
    </div>
  );
}

function Health() {
  const [filter, setFilter] = useState("all");
  const q = useQuery({ queryKey: ["exec-customers"], queryFn: () => apiFetch<any>("/executive/customers"), refetchInterval: poll(120000) });
  if (q.isLoading) return <Loader2 className="animate-spin" size={18} />;
  if (q.isError) return <p className="tk-error" role="alert">Customer health could not be loaded.</p>;
  const d = q.data;
  const shown = d.customers.filter((c: any) => filter === "all" || c.grade === filter);
  return (
    <div style={{ display: "grid", gap: 12 }}>
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
        <button className={`tk-btn${filter === "all" ? " tk-btn-primary" : ""}`} onClick={() => setFilter("all")}>All ({d.customers.length})</button>
        {["red", "amber", "green"].map((g) => <button key={g} className={`tk-btn${filter === g ? " tk-btn-primary" : ""}`} onClick={() => setFilter(g)}><span style={{ width: 9, height: 9, borderRadius: 99, background: GRADE[g], display: "inline-block", marginRight: 6 }} />{GRADE_LABEL[g]} ({d.counts[g]})</button>)}
      </div>
      {!d.customers.length && <p className="tk-muted">No customer company appears on any ticket yet, so there is nothing to score.</p>}
      <div className="tk-card tk-detail" style={{ overflowX: "auto" }}>
        <table className="tk-table"><thead><tr><th>Customer</th><th>Health</th><th>Open</th><th>Late</th><th>Urgent</th><th>Escalations</th><th>Why</th></tr></thead>
          <tbody>{shown.map((c: any) => (
            <tr key={c.company}>
              <td><strong>{c.company}</strong></td>
              <td style={{ minWidth: 150 }}><div style={{ display: "flex", alignItems: "center", gap: 8 }}><div style={{ flex: 1, height: 8, borderRadius: 99, background: "hsl(var(--muted))" }}><div style={{ width: `${c.score}%`, height: "100%", borderRadius: 99, background: GRADE[c.grade] }} /></div><Pill color={GRADE[c.grade]}>{c.score}</Pill></div></td>
              <td>{c.open}</td><td style={{ color: c.late ? "#dc2626" : undefined, fontWeight: c.late ? 700 : 400 }}>{c.late}</td><td>{c.urgent}</td><td>{c.escalations}</td>
              <td className="tk-muted" style={{ fontSize: 12 }}>{c.reasons.length ? c.reasons.join(" · ") : "No problems"}</td>
            </tr>
          ))}</tbody></table>
      </div>
      <p className="tk-muted" style={{ fontSize: 12, margin: 0 }}>How the score works: it starts at 100. Late tickets (-10 each), urgent or high tickets still open (-8), escalations (-5), a very busy month (more than 5 tickets in 30 days) and a customer rating below 4 out of 5 take points off. Green is 80 and above, amber 60 to 79, red below 60. It uses only your real ticket data.</p>
    </div>
  );
}

function List({ title, items, href, linkLabel, render }: any) {
  return (
    <div className="tk-card tk-detail">
      <h3 style={{ margin: "0 0 6px", fontSize: 15 }}>{title} ({items.length})</h3>
      {!items.length && <p className="tk-muted" style={{ margin: 0 }}>Nothing is waiting.</p>}
      {items.map((x: any) => <div key={x.id} style={{ padding: "4px 0", borderTop: "2px solid hsl(var(--border))" }}>{render(x)}</div>)}
      {items.length > 0 && <div style={{ marginTop: 8 }}><Link href={href} className="tk-btn">{linkLabel}</Link></div>}
    </div>
  );
}

function Decisions() {
  const q = useQuery({ queryKey: ["exec-decisions"], queryFn: () => apiFetch<any>("/executive/decisions"), refetchInterval: poll(60000) });
  if (q.isLoading) return <Loader2 className="animate-spin" size={18} />;
  if (q.isError) return <p className="tk-error" role="alert">The decisions list could not be loaded.</p>;
  const d = q.data;
  return (
    <div style={{ display: "grid", gap: 12 }}>
      {!d.canDecide && <p className="tk-muted" style={{ margin: 0 }}>You can see everything that is waiting. The decisions themselves are made by the CEO.</p>}
      <List title="App Requests waiting for approval" items={d.appRequests} href="/app-requests" linkLabel="Open App Requests"
        render={(x) => <><strong>{x.title}</strong> <span className="tk-muted">from {x.by || "—"}{x.priority ? ` · ${x.priority}` : ""} · {day(x.createdAt)}</span></>} />
      <List title="New issues shared with the CEO" items={d.shares} href="/ceo-desk" linkLabel="Open CEO Desk"
        render={(x) => <><strong>{x.title || "Shared issue"}</strong> <span className="tk-muted">{x.company ? `${x.company} · ` : ""}from {x.by || "—"} · {day(x.createdAt)}</span></>} />
      <List title="Open escalations" items={d.escalations} href="/ceo-desk" linkLabel="Open CEO Desk"
        render={(x) => <><strong>{x.ref}</strong> {x.subject} <span className="tk-muted">{x.company ? `· ${x.company} ` : ""}from {x.from || "—"}{x.toMe ? " · sent to you" : ""} · {day(x.createdAt)}</span></>} />
    </div>
  );
}

const esc = (s: unknown) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));

/** The board report: built on this page from live data, printed or saved as PDF with the browser's own print dialog. */
function BoardReport({ onClose }: { onClose: () => void }) {
  const { data: org } = useGetOrgSettings();
  const companyName = String(org?.companyName ?? "").trim() || "Digi-Touch";
  const logoSrc = resolveBrandLogo(org?.logoUrl);
  const brief = useQuery({ queryKey: ["exec-brief"], queryFn: () => apiFetch<any>("/executive/brief") });
  const health = useQuery({ queryKey: ["exec-customers"], queryFn: () => apiFetch<any>("/executive/customers") });
  const weekly = useQuery({ queryKey: ["ops-weekly"], queryFn: () => apiFetch<any>("/ops/weekly-report"), retry: false });
  const ready = brief.data && health.data && !weekly.isLoading;
  const b = brief.data, h = health.data, w = weekly.data;
  const risky = h ? h.customers.filter((c: any) => c.grade !== "green").slice(0, 10) : [];
  return (
    <div role="dialog" aria-modal="true" aria-label="Board report" style={{ position: "fixed", inset: 0, zIndex: 1000, background: "rgba(0,0,0,.7)", overflow: "auto", padding: 16 }}>
      <style>{`
        #board-print { background:#fff; color:#10223d; max-width:820px; margin:0 auto; padding:34px 38px; border-radius:10px; font-family: "DM Sans", system-ui, sans-serif; line-height:1.5; }
        #board-print h1 { margin:0; font-size:26px } #board-print h2 { font-size:16px; margin:22px 0 8px; border-left:4px solid #14b8a6; padding-left:8px }
        #board-print table { width:100%; border-collapse:collapse; font-size:13px } #board-print th, #board-print td { text-align:left; padding:5px 8px; border-bottom:2px solid #e3e9f1; vertical-align:top }
        #board-print .top { display:flex; align-items:center; gap:14px; padding:16px; border-radius:12px; background:linear-gradient(135deg,#0b1a30,#17365a); color:#fff }
        #board-print .top img { width:56px; height:56px; border-radius:12px; object-fit:cover }
        #board-print .grid { display:grid; grid-template-columns:repeat(4,1fr); gap:10px } #board-print .tile { border:2px solid #d9e0ea; border-radius:10px; padding:8px 10px }
        #board-print .tile b { display:block; font-size:20px }
        #board-print .foot { margin-top:26px; padding-top:8px; border-top:2px solid #d9e0ea; font-size:11px; color:#5b6b82; display:flex; justify-content:space-between }
        @media print { body * { visibility:hidden !important } #board-print, #board-print * { visibility:visible !important } #board-print { position:absolute; left:0; top:0; width:100%; max-width:none; border-radius:0; padding:0 } .no-print { display:none !important } }
      `}</style>
      <div className="no-print" style={{ maxWidth: 820, margin: "0 auto 10px", display: "flex", gap: 8, justifyContent: "flex-end" }}>
        <button className="tk-btn tk-btn-primary" disabled={!ready} onClick={() => window.print()}><Printer size={14} /> Print / Save as PDF</button>
        <button className="tk-btn" onClick={onClose}><X size={14} /> Close</button>
      </div>
      {!ready ? <div style={{ color: "#fff", textAlign: "center", padding: 40 }}><Loader2 className="animate-spin" size={20} /> Building the report…</div> : (
        <div id="board-print">
          <div className="top"><img src={logoSrc} alt="" onError={(e) => { (e.currentTarget as HTMLImageElement).src = LOGO_FALLBACK_SVG; }} /><div><div style={{ fontSize: 11, letterSpacing: ".16em", textTransform: "uppercase", color: "#5eead4", fontWeight: 700 }}>{companyName} Operations</div><h1>Operations report for management</h1><div style={{ fontSize: 12, opacity: .85 }}>Created {when(b.at)}</div></div></div>
          <h2>Summary</h2>
          <p style={{ margin: "0 0 10px", fontWeight: 700 }}>{esc(b.headline)}</p>
          <div className="grid">{b.cards.map((c: any) => <div className="tile" key={c.key}><span style={{ fontSize: 11, color: "#5b6b82" }}>{esc(c.label)}</span><b>{esc(c.value)}</b><span style={{ fontSize: 11, color: "#5b6b82" }}>{esc(c.note)}</span></div>)}</div>
          <h2>Needs attention</h2>
          {b.attention.length ? <ul style={{ margin: 0, paddingLeft: 18 }}>{b.attention.map((a: any, i: number) => <li key={i}>{esc(a.text)}</li>)}</ul> : <p style={{ margin: 0 }}>Nothing needs attention right now.</p>}
          <h2>This week compared with last week</h2>
          <p style={{ margin: 0 }}>New tickets {b.week.created} ({trend(b.week.created, b.week.createdPrev)}). Resolved {b.week.resolved} ({trend(b.week.resolved, b.week.resolvedPrev)}). Customer rating {b.week.rating === null ? "not available yet" : `${b.week.rating} out of 5`}.</p>
          {w && <><h2>Operations in the last 7 days</h2><p style={{ margin: 0 }}>Alarms {w.alarms.total} (critical {w.alarms.p1}, major {w.alarms.p2}). Planned work windows {w.plannedWindows}. Changes logged {w.changes}. IP addresses blocked {w.blockedIps}.</p></>}
          <h2>Customer health</h2>
          <p style={{ margin: "0 0 6px" }}>{h.counts.red} at risk, {h.counts.amber} to watch, {h.counts.green} healthy.</p>
          {risky.length ? <table><thead><tr><th>Customer</th><th>Score</th><th>Open</th><th>Late</th><th>Why</th></tr></thead><tbody>{risky.map((c: any) => <tr key={c.company}><td>{esc(c.company)}</td><td>{c.score} ({GRADE_LABEL[c.grade]})</td><td>{c.open}</td><td>{c.late}</td><td>{esc(c.reasons.join(", "))}</td></tr>)}</tbody></table> : <p style={{ margin: 0 }}>No customer is at risk or on watch.</p>}
          <h2>Waiting for decision</h2>
          <p style={{ margin: 0 }}>{b.decisions.appRequests} App Requests, {b.decisions.shares} new shared issues, {b.decisions.escalations} escalations sent to the reader.</p>
          <div className="foot"><span>Developed by Zeshan-Lab</span><span>© 2026 · Confidential</span></div>
        </div>
      )}
    </div>
  );
}

const TABS = [["brief", "Daily Brief"], ["health", "Customer Health"], ["decisions", "Decisions"], ["board", "Board Report"]];

export default function ExecutiveInsights() {
  const { member } = useCurrentMemberState();
  const [tab, setTab] = useState("brief");
  const [report, setReport] = useState(false);
  return (
    <div className="tk-page" style={{ display: "grid", gap: 12 }}>
      <h1 className="tk-title"><Users size={20} /> Executive Insights</h1>
      <p className="tk-muted" style={{ margin: 0 }}>{member?.role === "director" ? "A read-only view for Director Operations." : "A plain-language view for management."} Everything here comes from live ticket, alarm and team data.</p>
      <div role="tablist" aria-label="Executive Insights" style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
        {TABS.map(([key, label]) => <button key={key} role="tab" aria-selected={tab === key} className={`tk-btn${tab === key ? " tk-btn-primary" : ""}`} onClick={() => setTab(key)}>{label}</button>)}
      </div>
      {tab === "brief" && <Brief />}
      {tab === "health" && <Health />}
      {tab === "decisions" && <Decisions />}
      {tab === "board" && (
        <div className="tk-card tk-detail" style={{ display: "grid", gap: 8 }}>
          <h3 style={{ margin: 0, fontSize: 15 }}><FileText size={14} style={{ verticalAlign: -2 }} /> Board report</h3>
          <p className="tk-muted" style={{ margin: 0 }}>A branded one-page summary built from today's live numbers: the daily brief, this week against last week, operations, customer health and decisions waiting. Press Print and choose "Save as PDF".</p>
          <div><button className="tk-btn tk-btn-primary" onClick={() => setReport(true)}>Create report</button></div>
        </div>
      )}
      {report && <BoardReport onClose={() => setReport(false)} />}
    </div>
  );
}
