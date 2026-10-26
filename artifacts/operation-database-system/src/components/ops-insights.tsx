// @ts-nocheck -- loosely typed API payloads (see note at the top of src/App.tsx)
import { useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { BarChart3, Download, Loader2 } from "lucide-react";
import { apiFetch, apiUrl, deviceId } from "@/lib/api-fetch";
import { useCurrentMemberState } from "@/hooks/use-current-member";
import { poll } from "@/lib/poll";

const fmt = (iso: string) => (iso ? new Date(iso).toLocaleString() : "—");
const GRADE = { good: "#16a34a", watch: "#d97706", poor: "#dc2626" };
const LEVEL = { ok: "#16a34a", warning: "#d97706", critical: "#dc2626" };

/** Downloads a file from an authenticated endpoint (CSV or JSON) without leaving the page. */
async function download(path: string, method = "GET"): Promise<void> {
  const res = await fetch(apiUrl(path), { method, credentials: "include", headers: { "X-Device-Id": deviceId() } });
  if (!res.ok) throw new Error(`The download failed (HTTP ${res.status}).`);
  const name = /filename="([^"]+)"/.exec(res.headers.get("Content-Disposition") ?? "")?.[1] ?? "download";
  const url = URL.createObjectURL(await res.blob());
  const a = document.createElement("a");
  a.href = url; a.download = name; document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}

function Workload() {
  const q = useQuery({ queryKey: ["ops-workload"], queryFn: () => apiFetch<any>("/ops/workload"), refetchInterval: poll(60000) });
  if (q.isLoading) return <Loader2 className="animate-spin" size={18} />;
  if (q.isError) return <p className="tk-error" role="alert">Could not load the workload.</p>;
  return (
    <div className="tk-card tk-detail" style={{ overflowX: "auto" }}>
      <p className="tk-muted">{q.data.scope === "all" ? `${q.data.openTotal} open tickets. Overdue means past the due time. Resolved counts tickets resolved in the last 7 days.` : "Your own open tickets, and the unassigned queue."}</p>
      <table className="tk-table"><thead><tr><th>Agent</th><th>Status</th><th>Open</th><th>High / urgent</th><th>Overdue</th><th>Oldest open</th><th>Resolved (7d)</th></tr></thead>
        <tbody>{q.data.rows.map((r: any) => (
          <tr key={r.agentId ?? "none"}><td><strong>{r.name}</strong></td><td>{r.agentId === null ? "" : `${r.availability || "—"}${r.onDuty === true ? " · on duty" : ""}`}</td><td>{r.open}</td><td>{r.urgent}</td>
            <td style={{ color: r.overdue ? "#dc2626" : undefined, fontWeight: r.overdue ? 700 : 400 }}>{r.overdue}</td><td>{r.oldestOpenHours === null ? "—" : r.oldestOpenHours >= 48 ? `${Math.round(r.oldestOpenHours / 24)} d` : `${r.oldestOpenHours} h`}</td><td>{r.resolved7d}</td></tr>
        ))}</tbody></table>
    </div>
  );
}

function Weekly() {
  const q = useQuery({ queryKey: ["ops-weekly"], queryFn: () => apiFetch<any>("/ops/weekly-report") });
  const dl = useMutation({ mutationFn: () => download("/ops/weekly-report?format=csv") });
  if (q.isLoading) return <Loader2 className="animate-spin" size={18} />;
  if (q.isError) return <p className="tk-error" role="alert">The weekly report is available to admins and the CEO.</p>;
  const r = q.data;
  const Tile = ({ label, value }: any) => <div className="tk-card tk-detail" style={{ minWidth: 130 }}><div className="tk-muted" style={{ fontSize: 12 }}>{label}</div><div style={{ fontSize: 24, fontWeight: 700 }}>{value}</div></div>;
  return (
    <div style={{ display: "grid", gap: 12 }}>
      <p className="tk-muted">{fmt(r.from)} to {fmt(r.to)}</p>
      <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
        <Tile label="Tickets created" value={r.tickets.created} /><Tile label="Tickets resolved" value={r.tickets.resolved} /><Tile label="Open now" value={r.tickets.stillOpen} />
        <Tile label="Urgent / high created" value={`${r.tickets.byPriority.urgent} / ${r.tickets.byPriority.high}`} />
        <Tile label="Alarms (P1 / P2)" value={`${r.alarms.total} (${r.alarms.p1} / ${r.alarms.p2})`} /><Tile label="During planned work" value={r.alarms.suppressed} /><Tile label="Grouped" value={r.alarms.grouped} />
        <Tile label="Planned windows" value={r.plannedWindows} /><Tile label="Changes logged" value={r.changes} /><Tile label="IPs blocked" value={r.blockedIps} />
        <Tile label="Customer rating" value={r.csat.count ? `${r.csat.average} (${r.csat.count})` : "—"} />
      </div>
      {r.alarms.topHosts.length > 0 && <div className="tk-card tk-detail"><h3>Noisiest hosts</h3>{r.alarms.topHosts.map((h: any) => <div key={h.host}>{h.host}: {h.count} alarms</div>)}</div>}
      {dl.isError && <p className="tk-error" role="alert">{(dl.error as Error).message}</p>}
      <div style={{ display: "flex", gap: 8 }}>
        <button className="tk-btn" disabled={dl.isPending} onClick={() => dl.mutate()}><Download size={14} /> Download CSV</button>
        <button className="tk-btn" onClick={() => window.print()}>Print</button>
      </div>
    </div>
  );
}

function Audit() {
  const [f, setF] = useState({ q: "", source: "all", from: "", to: "" });
  const [applied, setApplied] = useState(f);
  const params = (x: any, extra = "") => `/ops/audit?${new URLSearchParams({ q: x.q, source: x.source, from: x.from, to: x.to }).toString()}${extra}`;
  const q = useQuery({ queryKey: ["ops-audit", applied], queryFn: () => apiFetch<any>(params(applied)) });
  const dl = useMutation({ mutationFn: () => download(params(applied, "&format=csv")) });
  const set = (k: string) => (e: any) => setF((x) => ({ ...x, [k]: e.target.value }));
  return (
    <div style={{ display: "grid", gap: 10 }}>
      <form onSubmit={(e) => { e.preventDefault(); setApplied(f); }} style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
        <input aria-label="Search" placeholder="Search…" value={f.q} onChange={set("q")} maxLength={100} />
        <select aria-label="Source" value={f.source} onChange={set("source")}><option value="all">All sources</option>{(q.data?.sources ?? []).map((s: string) => <option key={s} value={s}>{s}</option>)}</select>
        <input aria-label="From" type="date" value={f.from} onChange={set("from")} /><input aria-label="To" type="date" value={f.to} onChange={set("to")} />
        <button className="tk-btn tk-btn-primary" type="submit">Apply</button>
        <button className="tk-btn" type="button" disabled={dl.isPending} onClick={() => dl.mutate()}><Download size={14} /> CSV</button>
      </form>
      {q.isLoading && <Loader2 className="animate-spin" size={18} />}
      {q.isError && <p className="tk-error" role="alert">The audit trail is available to admins and the CEO.</p>}
      {dl.isError && <p className="tk-error" role="alert">{(dl.error as Error).message}</p>}
      {q.data && !q.data.items.length && <p className="tk-muted">Nothing matches.</p>}
      {q.data && q.data.items.length > 0 && (
        <div className="tk-card tk-detail" style={{ overflowX: "auto" }}>
          <table className="tk-table"><thead><tr><th>Time</th><th>Source</th><th>Action</th><th>Detail</th><th>By</th></tr></thead>
            <tbody>{q.data.items.map((i: any, n: number) => <tr key={n}><td style={{ whiteSpace: "nowrap" }}>{fmt(i.at)}</td><td>{i.source}</td><td>{i.action}</td><td>{i.detail}</td><td>{i.by}</td></tr>)}</tbody></table>
          <p className="tk-muted" style={{ fontSize: 12 }}>Newest 300 matches are shown. The CSV holds up to 2000.</p>
        </div>
      )}
    </div>
  );
}

function RouteQuality() {
  const q = useQuery({ queryKey: ["ops-route-quality"], queryFn: () => apiFetch<any>("/ops/route-quality"), refetchInterval: poll(120000) });
  if (q.isLoading) return <Loader2 className="animate-spin" size={18} />;
  if (q.isError) return <p className="tk-error" role="alert">Could not load route quality.</p>;
  return (
    <div className="tk-card tk-detail" style={{ overflowX: "auto" }}>
      <p className="tk-muted">Score starts at 100 and drops by 25 for each P1 and 8 for each P2 route alarm in the last 7 days, and by 30 while the route is isolated. Alarms raised during planned work do not count.</p>
      {!q.data.length ? <p className="tk-muted">No routes have reported yet.</p> : (
        <table className="tk-table"><thead><tr><th>Route</th><th>Score</th><th>P1</th><th>P2</th><th>Last issue</th><th>Isolated</th></tr></thead>
          <tbody>{q.data.map((r: any) => <tr key={r.route}><td><strong>{r.route}</strong></td><td><span style={{ color: GRADE[r.grade], fontWeight: 700 }}>{r.score}</span> <span className="tk-muted">{r.grade}</span></td><td>{r.p1}</td><td>{r.p2}</td><td>{fmt(r.lastIssueAt)}</td><td>{r.quarantined ? "Yes" : "No"}</td></tr>)}</tbody></table>
      )}
    </div>
  );
}

function Backup() {
  const q = useQuery({ queryKey: ["ops-backup"], queryFn: () => apiFetch<any>("/ops/backup") });
  const dl = useMutation({ mutationFn: () => download("/ops/backup/export", "POST"), onSuccess: () => void q.refetch() });
  if (q.isLoading) return <Loader2 className="animate-spin" size={18} />;
  if (q.isError) return <p className="tk-error" role="alert">The backup check is available to the Cloud Administrator.</p>;
  const h = q.data.health;
  return (
    <div style={{ display: "grid", gap: 12 }}>
      <div className="tk-card tk-detail">
        <p style={{ fontWeight: 700, color: LEVEL[h.level] }}>{h.level === "ok" ? "Backup status: good" : h.level === "warning" ? "Backup status: needs attention" : "Backup status: critical"}</p>
        {h.messages.map((m: string) => <p key={m} style={{ margin: "2px 0" }}>{m}</p>)}
        {q.data.last && <p className="tk-muted">Last export: {fmt(q.data.last.at)} by {q.data.last.by} ({q.data.last.records} records)</p>}
        <p className="tk-muted" style={{ fontSize: 12 }}>{q.data.note}</p>
        {dl.isError && <p className="tk-error" role="alert">{(dl.error as Error).message}</p>}
        <button className="tk-btn tk-btn-primary" disabled={dl.isPending} onClick={() => dl.mutate()}>{dl.isPending ? <Loader2 size={14} className="animate-spin" /> : <Download size={14} />} Download export (JSON)</button>
      </div>
      <div className="tk-card tk-detail" style={{ overflowX: "auto" }}>
        <table className="tk-table"><thead><tr><th>Record type</th><th>Count</th><th>Newest change</th></tr></thead>
          <tbody>{q.data.stats.map((s: any) => <tr key={s.entity}><td>{s.entity}</td><td>{s.count}</td><td>{fmt(s.newestAt)}</td></tr>)}</tbody></table>
      </div>
    </div>
  );
}

export default function OpsInsights() {
  const { member } = useCurrentMemberState();
  const role = member?.role;
  const staff = ["admin", "super_admin", "superadmin", "ceo", "director"].includes(role);
  const tabs = [["workload", "Workload"], ["route", "Route quality"], ...(staff ? [["weekly", "Weekly report"], ["audit", "Audit trail"]] : []), ...(role === "superadmin" ? [["backup", "Backup check"]] : [])];
  const [tab, setTab] = useState("workload");
  return (
    <div className="tk-page" style={{ display: "grid", gap: 12 }}>
      <h1 className="tk-title"><BarChart3 size={20} /> Ops Insights</h1>
      <div role="tablist" style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
        {tabs.map(([id, label]) => <button key={id} role="tab" aria-selected={tab === id} className={`tk-btn${tab === id ? " tk-btn-primary" : ""}`} onClick={() => setTab(id)}>{label}</button>)}
      </div>
      {tab === "workload" ? <Workload /> : tab === "route" ? <RouteQuality /> : tab === "weekly" ? <Weekly /> : tab === "audit" ? <Audit /> : <Backup />}
    </div>
  );
}
