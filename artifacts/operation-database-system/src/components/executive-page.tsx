// @ts-nocheck -- loosely typed API payloads (see the note at the top of src/App.tsx)
// Read-only executive dashboard for the CEO (also Senior Operations Manager and Cloud Administrator).
import { Suspense, lazy, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "wouter";
import { Loader2, Copy, Printer, X, Eye, Send } from "lucide-react";
import { apiFetch } from "@/lib/api-fetch";
import { HideShow, SortTh, useSort } from "@/components/page-tools";
import { printExecutiveReport } from "@/components/executive-report";
import { poll } from "@/lib/poll";
import { useCurrentMemberState } from "@/hooks/use-current-member";

/** Confidential bonus section: mounted for the CEO only (the API answers 404 to everyone else). */
const CeoBonus = lazy(() => import("@/components/ceo-bonus"));

/** Audit & Compliance: mounted for the CEO and Director Operations only (the API answers 404 to everyone else). */
const ComplianceSection = lazy(() => import("@/components/compliance-section"));

const TOTALS = [
  ["open", "Open tickets"], ["slaBreached", "SLA breached"], ["slaRisk", "SLA at risk (<1h)"], ["escalated", "Escalated"],
  ["managementEscalations", "With management"], ["customerWaiting", "Customers waiting"], ["unassigned", "Unassigned"], ["resolved", "Resolved"],
];

function Bars({ data, total }: { data: Array<[string, number]>; total: number }) {
  return (
    <ul className="space-y-1.5 p-4">
      {data.map(([label, n]) => (
        <li key={label} className="flex items-center gap-2 text-xs">
          <span className="w-20 shrink-0 capitalize">{label}</span>
          <span className="h-2.5 flex-1 overflow-hidden rounded bg-muted"><span className="block h-full bg-primary" style={{ width: `${total ? Math.round((n / total) * 100) : 0}%` }} /></span>
          <span className="w-8 text-right font-bold">{n}</span>
        </li>
      ))}
    </ul>
  );
}

/** Raised (bars) and resolved (line) per day, drawn with plain SVG. */
function Trend({ data }: { data: Array<{ day: string; raised: number; resolved: number }> }) {
  const W = 560, H = 120, pad = 18;
  const max = Math.max(1, ...data.map((d) => Math.max(d.raised, d.resolved)));
  const bw = (W - pad * 2) / Math.max(1, data.length);
  const y = (n: number) => H - pad - (n / max) * (H - pad * 2);
  const line = data.map((d, i) => `${i ? "L" : "M"}${(pad + i * bw + bw / 2).toFixed(1)},${y(d.resolved).toFixed(1)}`).join(" ");
  return (
    <div className="p-3">
      <svg viewBox={`0 0 ${W} ${H}`} className="w-full" role="img" aria-label="Tickets raised and resolved per day">
        {data.map((d, i) => <rect key={d.day} x={pad + i * bw + bw * 0.15} y={y(d.raised)} width={bw * 0.7} height={H - pad - y(d.raised)} className="fill-primary/70"><title>{`${d.day}: raised ${d.raised}, resolved ${d.resolved}`}</title></rect>)}
        <path d={line} fill="none" strokeWidth="2" className="stroke-emerald-500" />
        <text x={pad} y={H - 4} fontSize="9" className="fill-muted-foreground">{data[0]?.day.slice(5)}</text>
        <text x={W - pad} y={H - 4} fontSize="9" textAnchor="end" className="fill-muted-foreground">{data[data.length - 1]?.day.slice(5)}</text>
      </svg>
      <p className="text-[10px] text-muted-foreground"><span className="inline-block h-2 w-2 rounded-sm bg-primary/70" /> Raised &nbsp; <span className="inline-block h-0.5 w-3 bg-emerald-500 align-middle" /> Resolved</p>
    </div>
  );
}

function Kpi({ label, value, sub, tone = "" }) {
  return (
    <div className="tk-card tk-pad">
      <div className="text-[11px] font-bold uppercase text-muted-foreground">{label}</div>
      <div className={`text-2xl font-black tabular-nums ${tone}`}>{value}</div>
      {sub && <div className="text-[10px] text-muted-foreground tabular-nums">{sub}</div>}
    </div>
  );
}

export function TicketDrawer({ kind, id, onClose }: { kind: string; id: number; onClose: () => void }) {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ["exec-ticket", kind, id], queryFn: () => apiFetch(`/executive/ticket/${kind}/${id}`) });
  const t = q.data?.ticket;
  const [ask, setAsk] = useState("");
  const [msg, setMsg] = useState("");
  const send = useMutation({
    mutationFn: () => apiFetch(`/executive/ticket/${kind}/${id}/ask`, { method: "POST", body: JSON.stringify({ text: ask }) }),
    onSuccess: () => { setAsk(""); setMsg("Sent. The ticket owner has been notified."); void qc.invalidateQueries({ queryKey: ["exec-ticket", kind, id] }); },
    onError: (e) => setMsg(e?.message || "Could not send."),
  });
  const watch = useMutation({
    mutationFn: () => apiFetch("/ceo-shares", { method: "POST", body: JSON.stringify({ watch: true, kind, ticketId: id, title: `Watching ${t.ref}: ${t.subject}`.slice(0, 140) }) }),
    onSuccess: () => { setMsg("Added to your watch list (CEO Desk > Shared with me)."); void qc.invalidateQueries({ queryKey: ["ceo-shares"] }); },
    onError: (e) => setMsg(e?.message || "Only the CEO can watch a ticket."),
  });
  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-black/40" role="dialog" aria-modal="true" aria-label="Ticket detail" onClick={onClose}>
      <div className="h-full w-full max-w-md overflow-y-auto bg-background p-4 shadow-xl" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-start justify-between gap-2">
          <h2 className="text-base font-black">{t ? t.ref : "Ticket"}</h2>
          <button type="button" className="rounded p-1 hover:bg-muted" onClick={onClose} aria-label="Close"><X size={16} /></button>
        </div>
        {q.isLoading && <p className="tk-muted"><Loader2 className="inline animate-spin" size={14} /> Loading…</p>}
        {q.isError && <p role="alert" className="text-sm font-bold text-destructive">{q.error?.message || "Could not load the ticket."}</p>}
        {t && (
          <div className="space-y-3 text-xs">
            <p className="text-sm font-bold">{t.subject}</p>
            <dl className="grid grid-cols-2 gap-x-3 gap-y-1.5">
              <dt className="text-muted-foreground">Customer</dt><dd>{t.company || t.requesterName || "—"}</dd>
              <dt className="text-muted-foreground">Priority</dt><dd className="capitalize">{t.priority}</dd>
              <dt className="text-muted-foreground">Status</dt><dd>{t.status}</dd>
              <dt className="text-muted-foreground">Owner</dt><dd>{t.assigneeName ?? "Unassigned"}{t.level ? ` · ${t.level}` : ""}</dd>
              <dt className="text-muted-foreground">Team</dt><dd>{t.teamName ?? "—"}</dd>
              <dt className="text-muted-foreground">Raised</dt><dd>{new Date(t.createdAt).toLocaleString()}</dd>
              <dt className="text-muted-foreground">Due</dt><dd className={t.dueAt && Date.parse(t.dueAt) <= Date.now() && t.open ? "font-bold text-destructive" : ""}>{t.dueAt ? new Date(t.dueAt).toLocaleString() : "—"}</dd>
              <dt className="text-muted-foreground">Escalations</dt><dd>{t.escalationCount}</dd>
            </dl>
            {t.body && <p className="whitespace-pre-wrap rounded bg-muted/50 p-2 text-muted-foreground">{t.body}</p>}
            {q.data.routeReason && <p className="text-muted-foreground">Routing: {q.data.routeReason}</p>}
            <div>
              <h3 className="mb-1 text-[11px] font-bold uppercase text-muted-foreground">What happened</h3>
              {q.data.timeline.length === 0 ? <p className="tk-muted">No recorded steps yet.</p> : (
                <ol className="space-y-1.5 border-l border-border pl-3">
                  {q.data.timeline.map((e, i) => <li key={i}><strong className="capitalize">{e.type.replace(/[-_]/g, " ")}</strong>{e.by ? ` · ${e.by}` : ""}<div className="text-[10px] text-muted-foreground">{new Date(e.at).toLocaleString()}</div>{e.detail && <div>{e.detail}</div>}</li>)}
                </ol>
              )}
            </div>
            <div className="space-y-1.5 rounded border border-border p-2">
              <h3 className="text-[11px] font-bold uppercase text-muted-foreground">Ask for an update</h3>
              <textarea className="tk-input w-full" rows={2} maxLength={1000} value={ask} onChange={(e) => setAsk(e.target.value)} placeholder="e.g. What is the ETA? Is the customer informed?" />
              <div className="flex flex-wrap items-center gap-2">
                <button type="button" className="tk-btn tk-btn-primary" disabled={!ask.trim() || send.isPending} onClick={() => send.mutate()}><Send size={13} /> Ask the owner</button>
                <button type="button" className="tk-btn" disabled={watch.isPending} onClick={() => watch.mutate()}><Eye size={13} /> Watch</button>
                {msg && <span role="status" className="text-[11px] text-muted-foreground">{msg}</span>}
              </div>
            </div>
            <p className="text-[10px] text-muted-foreground">Read-only view. The NOC team works the ticket in NOC Operations.</p>
          </div>
        )}
      </div>
    </div>
  );
}

export default function ExecutivePage() {
  const [days, setDays] = useState(7);
  const [open, setOpen] = useState(null);
  const [copied, setCopied] = useState(false);
  const { member } = useCurrentMemberState();
  const q = useQuery({ queryKey: ["executive-summary", days], queryFn: () => apiFetch(`/executive/summary?days=${days}`), refetchInterval: poll(30000) });
  const shares = useQuery({ queryKey: ["ceo-shares"], queryFn: () => apiFetch("/ceo-shares"), refetchInterval: poll(30000) });
  const cust = useSort(q.data?.customers ?? [], { name: (c) => c.name, open: (c) => c.open, breached: (c) => c.breached, raised: (c) => c.raised }, { key: "breached", dir: "desc" });
  const ppl = useSort(q.data?.people ?? [], { name: (p) => p.name, open: (p) => p.open, resolved: (p) => p.resolved, breached: (p) => p.breached }, { key: "open", dir: "desc" });
  if (q.isLoading) return <p className="tk-center"><Loader2 className="animate-spin" size={16} /> Loading…</p>;
  if (q.isError) return <p className="tk-center" role="alert">{q.error?.message || "The executive summary could not be loaded."}</p>;
  const { dash, attention, appRequests, sla, avgHours, trend, network, sources, digest } = q.data;
  const total = dash.totals.open;
  const copy = async () => { try { await navigator.clipboard.writeText(digest); setCopied(true); setTimeout(() => setCopied(false), 1800); } catch { window.prompt("Copy this brief:", digest); } };
  const slaTone = sla.compliancePct == null ? "" : sla.compliancePct >= 90 ? "text-emerald-600" : sla.compliancePct >= 75 ? "text-amber-600" : "text-destructive";
  return (
    <div className="tk-page space-y-4">
      <div className="tk-card tk-pad flex flex-wrap items-center gap-3">
        <div className="min-w-[220px] flex-1">
          <h1 className="tk-title">Executive dashboard</h1>
          <p className="tk-muted">Read-only view of the NOC: {total} open · {q.data.last7Days.raised} raised in the last {days} days. Refreshes every 30 seconds.</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <select className="tk-input" value={days} onChange={(e) => setDays(Number(e.target.value))} aria-label="Period">
            <option value={7}>Last 7 days</option><option value={30}>Last 30 days</option><option value={90}>Last 90 days</option>
          </select>
          <button type="button" className="tk-btn" onClick={() => void copy()}><Copy size={13} /> {copied ? "Copied" : "Copy brief"}</button>
          <button type="button" className="tk-btn" onClick={() => printExecutiveReport(q.data, days)}><Printer size={13} /> Download PDF report</button>
        </div>
      </div>

      {shares.data?.isCeo && shares.data.newCount > 0 && (
        <Link href="/ceo-desk" className="tk-card tk-pad flex items-center justify-between gap-3 border-primary/50 bg-primary/5">
          <span><strong className="tabular-nums">{shares.data.newCount}</strong> issue{shares.data.newCount === 1 ? "" : "s"} shared with you are waiting.</span>
          <span className="tk-btn tk-btn-primary">Open CEO Desk</span>
        </Link>
      )}

      <div className="grid grid-cols-2 gap-2 md:grid-cols-4">
        <Kpi label="SLA compliance" value={sla.compliancePct == null ? "—" : `${sla.compliancePct}%`} tone={slaTone} sub={`${sla.withinSla} in time · ${sla.late} late · ${sla.stillBreached} open past due`} />
        <Kpi label="Avg time to resolve" value={avgHours == null ? "—" : `${avgHours} h`} sub={`${sla.resolved} resolved in ${days} days`} />
        <Kpi label="Devices down" value={network.down} tone={network.down > 0 ? "text-destructive" : ""} sub={`${network.degraded} degraded · ${network.devices} total`} />
        <Kpi label="Alarms firing" value={network.alarmsFiring} tone={network.alarmsFiring > 0 ? "text-destructive" : ""} sub="from your monitoring tools" />
      </div>

      <div className="grid grid-cols-2 gap-2 md:grid-cols-4">
        {TOTALS.map(([k, label]) => (
          <div key={k} className="tk-card tk-pad">
            <div className="text-[11px] font-bold uppercase text-muted-foreground">{label}</div>
            <div className={`text-2xl font-black tabular-nums ${(k === "slaBreached" || k === "managementEscalations") && dash.totals[k] > 0 ? "text-destructive" : ""}`}>{dash.totals[k]}</div>
          </div>
        ))}
      </div>

      <HideShow id="trend" title={`Raised vs resolved (${trend.length} days)`} className="tk-card"><Trend data={trend} /></HideShow>

      <HideShow id="attention" title={`Needs attention (${attention.length})`} className="tk-card">
        {attention.length === 0 ? <p className="tk-muted tk-pad">No urgent or SLA-breached tickets right now.</p> : (
          <div className="overflow-x-auto"><table className="w-full text-left text-xs">
            <thead className="bg-muted/50 text-[10px] font-bold uppercase text-muted-foreground"><tr><th className="px-3 py-2">Ticket</th><th className="px-3 py-2">Customer</th><th className="px-3 py-2">Priority</th><th className="px-3 py-2">Owner</th><th className="px-3 py-2">Raised</th></tr></thead>
            <tbody className="divide-y divide-border">
              {attention.map((t) => (
                <tr key={`${t.kind}-${t.id}`} className="cursor-pointer hover:bg-muted/40" tabIndex={0} onClick={() => setOpen(t)} onKeyDown={(e) => { if (e.key === "Enter") setOpen(t); }}>
                  <td className="px-3 py-2"><strong>{t.ref}</strong> {t.breached && <span className="tk-pill">SLA breached</span>}<div className="text-muted-foreground">{t.subject}</div></td>
                  <td className="px-3 py-2">{t.company || t.requesterName}</td>
                  <td className="px-3 py-2 capitalize">{t.priority}</td>
                  <td className="px-3 py-2">{t.assigneeName ?? "Unassigned"}{t.teamName ? ` · ${t.teamName}` : ""}</td>
                  <td className="px-3 py-2">{new Date(t.createdAt).toLocaleString()}</td>
                </tr>
              ))}
            </tbody>
          </table></div>
        )}
        <p className="px-4 pb-3 text-[10px] text-muted-foreground">Click a row to see the full ticket story.</p>
      </HideShow>

      <div className="grid gap-4 md:grid-cols-2">
        <HideShow id="customers" title="Customers needing attention" className="tk-card">
          {cust.sorted.length === 0 ? <p className="tk-muted tk-pad">No customer has open tickets.</p> : (
            <div className="overflow-x-auto"><table className="w-full text-left text-xs">
              <thead className="bg-muted/50 text-[10px] font-bold uppercase text-muted-foreground"><tr><SortTh api={cust} k="name" className="px-3 py-2">Customer</SortTh><SortTh api={cust} k="open" className="px-3 py-2">Open</SortTh><SortTh api={cust} k="breached" className="px-3 py-2">Past due</SortTh><SortTh api={cust} k="raised" className="px-3 py-2">Raised</SortTh></tr></thead>
              <tbody className="divide-y divide-border tabular-nums">{cust.sorted.map((c) => <tr key={c.name}><td className="px-3 py-2 font-bold">{c.name}</td><td className="px-3 py-2">{c.open}</td><td className={`px-3 py-2 ${c.breached ? "font-bold text-destructive" : ""}`}>{c.breached}</td><td className="px-3 py-2">{c.raised}</td></tr>)}</tbody>
            </table></div>
          )}
        </HideShow>
        <HideShow id="people" title="Team workload" className="tk-card">
          {ppl.sorted.length === 0 ? <p className="tk-muted tk-pad">No assigned tickets yet.</p> : (
            <div className="overflow-x-auto"><table className="w-full text-left text-xs">
              <thead className="bg-muted/50 text-[10px] font-bold uppercase text-muted-foreground"><tr><SortTh api={ppl} k="name" className="px-3 py-2">Person</SortTh><SortTh api={ppl} k="open" className="px-3 py-2">Open</SortTh><SortTh api={ppl} k="resolved" className="px-3 py-2">Resolved</SortTh><SortTh api={ppl} k="breached" className="px-3 py-2">Past due</SortTh></tr></thead>
              <tbody className="divide-y divide-border tabular-nums">{ppl.sorted.map((p) => <tr key={p.name}><td className="px-3 py-2 font-bold">{p.name}</td><td className="px-3 py-2">{p.open}</td><td className="px-3 py-2">{p.resolved}</td><td className={`px-3 py-2 ${p.breached ? "font-bold text-destructive" : ""}`}>{p.breached}</td></tr>)}</tbody>
            </table></div>
          )}
        </HideShow>
        <HideShow id="priority" title="Open by priority" className="tk-card"><Bars data={Object.entries(dash.byPriority)} total={total} /></HideShow>
        <HideShow id="aging" title="How long they have been open" className="tk-card"><Bars data={Object.entries(dash.aging)} total={total} /></HideShow>
        <HideShow id="levels" title="Open by NOC level" className="tk-card"><Bars data={dash.byLevel.map((l) => [l.name, l.count])} total={total} /></HideShow>
        <HideShow id="teams" title="Open by team" className="tk-card"><Bars data={dash.byTeam.map((t) => [`${t.name} (${t.agents})`, t.open])} total={total} /></HideShow>
        <HideShow id="sources" title={`Where tickets come from (${days} days)`} className="tk-card"><Bars data={sources} total={sources.reduce((a, [, n]) => a + n, 0)} /></HideShow>
      </div>

      <HideShow id="requests" title="App Requests" className="tk-card">
        <div className="flex flex-wrap items-center gap-4 p-4 text-sm">
          <span>Waiting <strong>{appRequests.pending}</strong></span><span>Needs details <strong>{appRequests.needs_info ?? 0}</strong></span><span>Approved <strong>{appRequests.approved}</strong></span>
          <span>Being built <strong>{appRequests.in_progress}</strong></span><span>Done <strong>{appRequests.done}</strong></span><span>Rejected <strong>{appRequests.rejected}</strong></span>
          <Link href="/app-requests" className="tk-btn tk-btn-primary ml-auto">Open App Requests</Link>
        </div>
        <p className="px-4 pb-3 text-[10px] text-muted-foreground">Approvers get a reminder after 4 hours and then every 8 hours (up to 3) while a request is still waiting.</p>
      </HideShow>

      {member?.role === "ceo" && <Suspense fallback={null}><CeoBonus /></Suspense>}

      {(member?.role === "ceo" || member?.role === "director") && <Suspense fallback={null}><ComplianceSection /></Suspense>}

      {open && <TicketDrawer kind={open.kind} id={open.id} onClose={() => setOpen(null)} />}
    </div>
  );
}
