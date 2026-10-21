// @ts-nocheck
import { useEffect, useMemo, useState } from "react";
import {
  Activity,
  AlertTriangle,
  ArrowRight,
  Check,
  CheckCircle2,
  ChevronRight,
  Clock3,
  Filter,
  Link2,
  Loader2,
  MessageSquare,
  Pencil,
  RefreshCw,
  Search,
  UserCheck,
  Users,
  ExternalLink,
  X,
} from "lucide-react";
import { apiFetch } from "@/lib/api-fetch";
import { useCurrentMember } from "@/hooks/use-current-member";
import { InlineSelect, InlineText } from "@/components/inline-cell";

const STATUS = ["New", "Acknowledged", "In Progress", "Pending", "Resolved", "Closed"];
const SOURCES = ["all", "client", "customer", "vendor", "internal", "monitoring", "other"];
const STAGES = ["New", "Triage", "Investigation", "Vendor/Customer Coordination", "Monitoring", "Resolution in Progress", "Resolved"];
const PENDING = ["Waiting for Customer", "Waiting for Vendor", "Waiting for Supplier", "Waiting for Internal Team", "Waiting for Monitoring", "Waiting for Approval", "Technical Investigation", "Scheduled Work", "Other"];
const RESOLUTION = ["Fixed", "Customer Confirmed", "Vendor Confirmed", "Monitoring Clear", "Duplicate", "No Fault Found", "Other"];

function badge(value: string) {
  const v = String(value || "").toLowerCase();
  if (v.includes("resolved") || v.includes("closed") || v === "acknowledged") return "bg-success/10 text-success border-success/30";
  if (v.includes("pending") || v.includes("waiting") || v.includes("overdue")) return "bg-warning/10 text-warning border-warning/30";
  if (v.includes("progress") || v.includes("investigation")) return "bg-primary/10 text-primary border-primary/30";
  return "bg-muted/50 text-foreground border-border";
}

function StatusBadge({ value }: { value: string }) {
  return <span className={`inline-flex items-center rounded-full border px-2 py-1 text-[10px] font-extrabold ${badge(value)}`}>{value}</span>;
}

function Metric({ label, value, onClick }: { label: string; value: number | string; onClick?: () => void }) {
  return <button type="button" onClick={onClick} className="rounded-2xl border border-border bg-card p-4 text-left shadow-sm transition hover:-translate-y-0.5 hover:border-primary/30 hover:shadow-md">
    <div className="text-[9px] font-black uppercase tracking-[.18em] text-muted-foreground">{label}</div>
    <div className="mt-2 text-2xl font-black tracking-tight">{value}</div>
  </button>;
}

function Section({ title, detail, children, action }: any) {
  return <section className="overflow-hidden rounded-2xl border border-border bg-card shadow-sm">
    <div className="flex flex-col justify-between gap-2 border-b border-border px-4 py-3 sm:flex-row sm:items-center">
      <div><h2 className="text-sm font-extrabold">{title}</h2>{detail && <p className="mt-0.5 text-[10px] text-muted-foreground">{detail}</p>}</div>
      {action}
    </div>
    {children}
  </section>;
}

function fmt(value: any) {
  if (!value) return "Not set";
  try { return new Intl.DateTimeFormat("en-GB", { dateStyle: "medium", timeStyle: "short", timeZone: "UTC" }).format(new Date(value)) + " GMT+0"; } catch { return String(value); }
}

function ManagementCenter() {
  const me = useCurrentMember();
  const isManager = Boolean(me?.isAdmin);
  const [summary, setSummary] = useState<any>(null);
  const [tickets, setTickets] = useState<any[]>([]);
  const [team, setTeam] = useState<any[]>([]);
  const [members, setMembers] = useState<any[]>([]);
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [detail, setDetail] = useState<any>(null);
  const [notes, setNotes] = useState<any[]>([]);
  const [q, setQ] = useState("");
  const [status, setStatus] = useState("all");
  const [source, setSource] = useState("all");
  const [direction, setDirection] = useState("all");
  const [assigned, setAssigned] = useState("all");
  const [busy, setBusy] = useState(false);
  const [initialLoading, setInitialLoading] = useState(true);
  const [ticketsLoading, setTicketsLoading] = useState(false);
  const [ticketsError, setTicketsError] = useState("");
  const [message, setMessage] = useState("");
  const [note, setNote] = useState("");
  const [pendingReason, setPendingReason] = useState("");
  const [pendingNote, setPendingNote] = useState("");
  const [resolutionSummary, setResolutionSummary] = useState("");
  const [resolutionCategory, setResolutionCategory] = useState("Fixed");
  const [progress, setProgress] = useState(0);
  const [stage, setStage] = useState("Triage");
  const [requester, setRequester] = useState<any>({ requesterType: "other", requesterName: "", requesterEmail: "", requesterCompany: "", requesterPhone: "", requesterReference: "" });

  const loadSummary = async () => setSummary(await apiFetch("/support/management/summary"));
  const loadTickets = async () => {
    const params = new URLSearchParams();
    if (q.trim()) params.set("q", q.trim());
    if (status !== "all") params.set("status", status);
    if (source !== "all") params.set("source", source);
    if (direction !== "all") params.set("direction", direction);
    if (assigned !== "all") params.set("assigned", assigned);
    setTicketsLoading(true);
    setTicketsError("");
    try {
      setTickets((await apiFetch(`/support/management/tickets?${params.toString()}`)) ?? []);
    } catch (e) {
      const reason = e instanceof Error ? e.message : "Could not load tickets.";
      setTicketsError(reason);
      throw e;
    } finally {
      setTicketsLoading(false);
    }
  };
  const loadTeam = async () => {
    if (!isManager) return;
    setTeam((await apiFetch("/support/management/team-workload")) ?? []);
  };
  const loadMembers = async () => setMembers((await apiFetch("/support/management/team-members")) ?? []);
  const loadDetail = async (id: number) => {
    const data = await apiFetch(`/support/management/tickets/${id}`);
    setDetail(data);
    setProgress(Number(data?.ticket?.progressPercent ?? 0));
    setStage(data?.ticket?.progressStage ?? "Triage");
    setPendingReason(data?.ticket?.pendingReason ?? "");
    setPendingNote(data?.ticket?.pendingNote ?? "");
    setResolutionSummary(data?.ticket?.resolutionSummary ?? "");
    setResolutionCategory(data?.ticket?.resolutionCategory ?? "Fixed");
    setRequester({ requesterType: data?.ticket?.requesterType ?? "other", requesterName: data?.ticket?.requesterName === "Not available" ? "" : data?.ticket?.requesterName ?? "", requesterEmail: data?.ticket?.requesterEmail === "Not available" ? "" : data?.ticket?.requesterEmail ?? "", requesterCompany: data?.ticket?.requesterCompany === "Not available" ? "" : data?.ticket?.requesterCompany ?? "", requesterPhone: data?.ticket?.requesterPhone ?? "", requesterReference: data?.ticket?.requesterReference ?? "" });
    setNotes((await apiFetch(`/support/management/tickets/${id}/notes`)) ?? []);
  };

  const refresh = async () => {
    try {
      await Promise.all([loadSummary(), loadTickets(), loadTeam(), loadMembers()]);
      if (selectedId) await loadDetail(selectedId);
      setMessage("");
    } catch (e) { setMessage(e instanceof Error ? e.message : "Could not load management data."); }
    finally { setInitialLoading(false); }
  };

  useEffect(() => { void refresh(); const timer = window.setInterval(() => void refresh(), 15000); return () => window.clearInterval(timer); }, [isManager]);
  useEffect(() => { const timer = window.setTimeout(() => void loadTickets().catch(() => {}), 250); return () => window.clearTimeout(timer); }, [q, status, source, direction, assigned]);
  useEffect(() => { if (selectedId) void loadDetail(selectedId); }, [selectedId]);

  const selected = detail?.ticket;
  const run = async (fn: () => Promise<any>) => {
    setBusy(true); setMessage("");
    try { await fn(); await refresh(); }
    catch (e) { setMessage(e instanceof Error ? e.message : "Action failed."); }
    finally { setBusy(false); }
  };

  const summaryTotals = summary?.totals ?? {};
  const managerTeam = useMemo(() => team, [team]);

  return <div className="space-y-5">
    <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
      <div>
        <p className="font-mono text-[9px] font-black uppercase tracking-[.22em] text-primary">Support · NOC management</p>
        <h1 className="mt-1 text-2xl font-black tracking-[-.04em] sm:text-3xl">Ticket Management</h1>
        <p className="mt-1 max-w-3xl text-xs text-muted-foreground">Operational ownership, DTI/DTO traceability, acknowledgement, progress, pending reasons and audit history.</p>
      </div>
      <button type="button" onClick={() => void refresh()} className="inline-flex items-center justify-center gap-2 rounded-xl border border-border bg-card px-3 py-2 text-xs font-extrabold hover:bg-muted"><RefreshCw size={13} /> Refresh</button>
    </div>

    {message && <div role="alert" className="flex items-start gap-2 rounded-xl border border-warning/30 bg-warning/10 p-3 text-xs text-warning"><AlertTriangle size={15} className="mt-0.5 shrink-0" />{message}</div>}

    <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 xl:grid-cols-8">
      <Metric label="Total open" value={summary ? summaryTotals.totalOpen ?? 0 : initialLoading ? "…" : "—"} onClick={() => setStatus("all")} />
      <Metric label="New" value={summary ? summaryTotals.new ?? 0 : initialLoading ? "…" : "—"} onClick={() => setStatus("New")} />
      <Metric label="Acknowledged" value={summary ? summaryTotals.acknowledged ?? 0 : initialLoading ? "…" : "—"} onClick={() => setStatus("Acknowledged")} />
      <Metric label="In progress" value={summary ? summaryTotals.inProgress ?? 0 : initialLoading ? "…" : "—"} onClick={() => setStatus("In Progress")} />
      <Metric label="Pending" value={summary ? summaryTotals.pending ?? 0 : initialLoading ? "…" : "—"} onClick={() => setStatus("Pending")} />
      <Metric label="Resolved" value={summary ? summaryTotals.resolved ?? 0 : initialLoading ? "…" : "—"} onClick={() => setStatus("Resolved")} />
      <Metric label="Closed" value={summary ? summaryTotals.closed ?? 0 : initialLoading ? "…" : "—"} onClick={() => setStatus("Closed")} />
      <Metric label="Unassigned" value={summary ? summaryTotals.unassigned ?? 0 : initialLoading ? "…" : "—"} onClick={() => setAssigned("unassigned")} />
    </div>

    {isManager && <div className="grid gap-3 sm:grid-cols-3">
      <div className="rounded-2xl border border-border bg-card p-4"><div className="text-[9px] font-black uppercase tracking-[.18em] text-muted-foreground">Pending customer</div><div className="mt-2 text-xl font-black">{summary ? summaryTotals.pendingCustomer ?? 0 : initialLoading ? "…" : "—"}</div></div>
      <div className="rounded-2xl border border-border bg-card p-4"><div className="text-[9px] font-black uppercase tracking-[.18em] text-muted-foreground">Pending vendor</div><div className="mt-2 text-xl font-black">{summary ? summaryTotals.pendingVendor ?? 0 : initialLoading ? "…" : "—"}</div></div>
      <div className="rounded-2xl border border-border bg-card p-4"><div className="text-[9px] font-black uppercase tracking-[.18em] text-muted-foreground">SLA overdue</div><div className="mt-2 text-xl font-black">{summary ? summaryTotals.overdue ?? 0 : initialLoading ? "…" : "—"}</div><div className="mt-1 text-[10px] text-muted-foreground">Only populated when an actual SLA due time exists.</div></div>
    </div>}

    {isManager && <Section title="NOC team workload" detail="Operational workload only — no employee ranking.">
      <div role="region" aria-label="Team workload table"><table className="zd-table"><colgroup><col style={{ width: "26%" }} /><col /><col /><col /><col /><col /><col /><col style={{ width: "16%" }} /></colgroup><thead><tr><th>NOC personnel</th><th>Assigned</th><th>New</th><th>In progress</th><th>Pending</th><th>Resolved</th><th>Overdue</th><th>Last activity</th></tr></thead><tbody>{managerTeam.map((row) => <tr key={row.id} className="zd-row"><td><button type="button" onClick={() => { setAssigned("all"); setQ(row.name); }} className="text-left font-extrabold hover:text-primary">{row.name}</button><p className="zd-sub">{row.designation} · {row.role === "member" ? "NOC Agent" : row.role === "superadmin" ? "Cloud Administrator" : row.role === "super_admin" ? "Super Admin" : row.role}</p></td><td>{row.assigned}</td><td>{row.new}</td><td>{row.inProgress}</td><td>{row.pending}</td><td>{row.resolved}</td><td>{row.overdue}</td><td className="zd-date">{fmt(row.lastActivity)}</td></tr>)}</tbody></table></div>
    </Section>}

    <div className="grid gap-5 xl:grid-cols-[minmax(0,1.1fr)_minmax(420px,.9fr)]">
      <Section title="Management ticket register" detail={ticketsLoading ? "Loading tickets…" : `${tickets.length} visible tickets · search and filters are server-backed`} action={<div className="flex flex-wrap items-center gap-2">
        <button type="button" className="rounded-lg border border-border px-2.5 py-1.5 text-[10px] font-extrabold hover:bg-muted disabled:opacity-50" disabled={!q && status === "all" && source === "all" && direction === "all" && assigned === "all"} onClick={() => { setQ(""); setStatus("all"); setSource("all"); setDirection("all"); setAssigned("all"); }}>Clear filters</button>
        <button type="button" className="rounded-lg border border-border px-2.5 py-1.5 text-[10px] font-extrabold hover:bg-muted disabled:opacity-50" disabled={!tickets.length} onClick={() => {
          const quote = (v: any) => { const t = String(v ?? ""); return `"${(/^[=+\-@\t\r]/.test(t) ? `'${t}` : t).replace(/"/g, '""')}"`; };
          const rows = [["Reference", "Subject", "Status", "Priority", "Source", "Created"], ...tickets.map((t: any) => [t.dtReference ?? t.id, t.subject, t.status, t.priority, t.source, t.createdAt])];
          const url = URL.createObjectURL(new Blob([rows.map((r) => r.map(quote).join(",")).join("\n")], { type: "text/csv;charset=utf-8" }));
          const a = document.createElement("a"); a.href = url; a.download = `management-tickets-${new Date().toISOString().slice(0, 10)}.csv`; a.click(); URL.revokeObjectURL(url);
        }}>Export CSV ({tickets.length})</button>
        {<div className="text-[10px] font-bold text-muted-foreground">Role: {me?.roleLabel ?? "Operator"}</div>}</div>}>
        <div className="grid gap-2 border-b border-border p-3 sm:grid-cols-2 lg:grid-cols-6">
          <label className="relative lg:col-span-2"><Search size={13} className="absolute left-3 top-2.5 text-muted-foreground" /><input aria-label="Search management tickets" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Reference, requester, email, company, subject, agent…" className="w-full rounded-xl border border-input bg-background py-2 pl-8 pr-3 text-xs outline-none focus:border-primary" /></label>
          <select aria-label="Filter by ticket status" value={status} onChange={(e) => setStatus(e.target.value)} className="rounded-xl border border-input bg-background px-3 py-2 text-xs font-bold"><option value="all">All status</option>{STATUS.map((x) => <option key={x}>{x}</option>)}</select>
          <select aria-label="Filter by ticket source" value={source} onChange={(e) => setSource(e.target.value)} className="rounded-xl border border-input bg-background px-3 py-2 text-xs font-bold"><option value="all">All sources</option>{SOURCES.slice(1).map((x) => <option key={x} value={x}>{x[0].toUpperCase() + x.slice(1)}</option>)}</select>
          <select aria-label="Filter by ticket direction" value={direction} onChange={(e) => setDirection(e.target.value)} className="rounded-xl border border-input bg-background px-3 py-2 text-xs font-bold"><option value="all">Direction</option><option value="incoming">DTI · Incoming</option><option value="outgoing">DTO · Outgoing</option></select>
          <select aria-label="Filter by ticket owner" value={assigned} onChange={(e) => setAssigned(e.target.value)} className="rounded-xl border border-input bg-background px-3 py-2 text-xs font-bold"><option value="all">All ownership</option><option value="mine">My tickets</option><option value="unassigned">Unassigned</option></select>
        </div>
        {ticketsError && <div role="alert" className="flex flex-wrap items-center justify-between gap-2 border-b border-destructive/20 bg-destructive/5 px-4 py-3 text-xs text-destructive"><span>Could not load the latest tickets: {ticketsError}</span><button type="button" onClick={() => void refresh()} className="rounded-lg border border-current/25 px-3 py-1.5 font-bold">Retry</button></div>}
         <div role="region" aria-label="Management tickets table" className="zd-body"><table className="zd-table"><colgroup><col style={{ width: "13%" }} /><col style={{ width: "19%" }} /><col /><col style={{ width: "15%" }} /><col style={{ width: "14%" }} /><col style={{ width: "12%" }} /></colgroup><thead><tr><th>Reference</th><th>Requester</th><th>Subject</th><th>Assigned</th><th>Status</th><th>Progress</th></tr></thead><tbody>{tickets.map((ticket) => <tr key={ticket.id} tabIndex={0} aria-label={`Open ticket ${ticket.dtReference ?? ticket.id}: ${ticket.subject}`} onClick={(e) => { if (e.target.closest("input,select,button,textarea,a")) return; setSelectedId(ticket.id); }} onKeyDown={(e) => { if (e.target === e.currentTarget && (e.key === "Enter" || e.key === " ")) { e.preventDefault(); setSelectedId(ticket.id); } }} data-active={selectedId === ticket.id || undefined} className="zd-row"><td><button type="button" aria-label={`Select ticket ${ticket.dtReference ?? ticket.id}: ${ticket.subject}`} aria-pressed={selectedId === ticket.id} onClick={(event) => { event.stopPropagation(); setSelectedId(ticket.id); }} className="rounded-sm text-left font-mono font-black text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary">{ticket.dtReference ?? "Not set"}</button><p className="zd-sub">#{ticket.id} · {ticket.dtType} · <span className="capitalize">{ticket.source}</span></p></td><td><InlineText label="requester name" value={ticket.requesterName === "Not available" ? "" : ticket.requesterName} disabled={!isManager} onSave={(v) => run(() => apiFetch(`/support/management/tickets/${ticket.id}/requester`, { method: "PATCH", body: JSON.stringify({ requesterType: ticket.requesterType ?? "other", requesterName: v, requesterEmail: ticket.requesterEmail === "Not available" ? "" : ticket.requesterEmail, requesterCompany: ticket.requesterCompany === "Not available" ? "" : ticket.requesterCompany }) }))} className="zd-subject" /><p className="zd-sub">{ticket.requesterEmail}</p></td><td><p className="zd-subject">{ticket.subject}</p><p className="zd-sub">{ticket.requesterCompany}</p></td><td>{isManager ? <InlineSelect label="Assigned to" value={ticket.assignedTo ? String(ticket.assignedTo) : ""} options={[{ value: "", label: "Unassigned" }, ...members.filter((m) => m.status !== "inactive").map((m) => ({ value: String(m.id), label: m.name }))]} onSave={(v) => run(() => apiFetch(`/support/management/tickets/${ticket.id}/assignment`, { method: "PATCH", body: JSON.stringify({ assignedTo: v || null }) }))} /> : <span>{ticket.assignedName ?? "Unassigned"}</span>}</td><td><InlineSelect label="Status" value={ticket.status} options={STATUS} onSave={(v) => run(() => apiFetch(`/support/management/tickets/${ticket.id}/status`, { method: "PATCH", body: JSON.stringify({ status: v, pendingReason: ticket.pendingReason ?? "", resolutionSummary: ticket.resolutionSummary ?? "", resolutionCategory: ticket.resolutionCategory ?? "Fixed" }) }))} /><p className="zd-sub">{fmt(ticket.updatedAt)}</p></td><td><div className="flex justify-between text-[11px] font-bold"><span>{ticket.progressPercent}%</span><span>{ticket.progressStage}</span></div><div className="mt-1 h-1.5 overflow-hidden rounded-full bg-muted"><div className="h-full rounded-full bg-primary" style={{ width: `${ticket.progressPercent}%` }} /></div></td></tr>)}</tbody></table></div>
        {initialLoading && !tickets.length && <div role="status" className="p-10 text-center text-xs text-muted-foreground">Loading management tickets…</div>}
        {!initialLoading && !ticketsError && !tickets.length && <div className="p-10 text-center text-xs text-muted-foreground">No tickets match the current filters.</div>}
      </Section>

      <Section title={selected ? `${selected.dtReference ?? "Ticket"} · ${selected.subject}` : "Ticket management detail"} detail={selected ? `${selected.requesterName} · ${selected.requesterEmail}` : "Select a ticket from the register."} action={selected && <div className="flex items-center gap-2">{selected.portalUrl && <a href={selected.portalUrl} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1.5 rounded-lg border border-border px-2.5 py-1.5 text-[10px] font-extrabold hover:bg-muted"><ExternalLink size={12} /> Customer Portal</a>}<button type="button" onClick={() => setSelectedId(null)} className="rounded-lg p-1.5 text-muted-foreground hover:bg-muted"><X size={14} /></button></div>}>
        {!selected ? <div className="flex min-h-[520px] items-center justify-center p-8 text-center text-xs text-muted-foreground"><div><Activity size={24} className="mx-auto mb-2 opacity-40" /><p>Select a ticket to inspect management data, references and history.</p></div></div> : <div className="max-h-[820px] overflow-y-auto p-4 space-y-4">
          <div className="flex flex-wrap items-center gap-2"><span className="font-mono text-sm font-black text-primary">{selected.dtReference ?? "Not set"}</span><StatusBadge value={selected.status} /><StatusBadge value={selected.acknowledgementStatus} /><span className="rounded-full border border-border px-2 py-1 text-[10px] font-bold">{selected.direction === "outgoing" ? "DTO · Outgoing" : "DTI · Incoming"}</span>{selected.slaRisk === "overdue" && <StatusBadge value="SLA overdue" />}</div>

          <div className="grid gap-3 sm:grid-cols-2">
            <div className="rounded-xl border border-border p-3"><div className="text-[9px] font-black uppercase tracking-wider text-muted-foreground">Requester</div><div className="mt-2 text-sm font-extrabold">{selected.requesterName}</div><div className="text-[11px] text-muted-foreground">{selected.requesterEmail}</div><div className="text-[11px] text-muted-foreground">{selected.requesterCompany}</div><div className="mt-2 text-[10px]">Type: <b>{selected.requesterType ?? "Not set"}</b></div></div>
            <div className="rounded-xl border border-border p-3"><div className="text-[9px] font-black uppercase tracking-wider text-muted-foreground">Ownership</div><div className="mt-2 text-sm font-extrabold">{selected.assignedName ?? "Unassigned"}</div><div className="text-[10px] text-muted-foreground">Assigned: {fmt(selected.assignedAt)}</div>{isManager && <select aria-label="Assign ticket owner" value={selected.assignedTo ?? ""} onChange={(e) => void run(() => apiFetch(`/support/management/tickets/${selected.id}/assignment`, { method: "PATCH", body: JSON.stringify({ assignedTo: e.target.value || null }) }))} className="mt-3 w-full rounded-lg border border-input bg-background px-2 py-2 text-[10px] font-bold"><option value="">Unassigned</option>{members.filter((m) => m.status !== "inactive").map((m) => <option key={m.id} value={m.id}>{m.name} · {m.role}</option>)}</select>}</div>
          </div>

          <div className="rounded-xl border border-border p-3"><div className="flex flex-wrap items-center justify-between gap-2"><div><div className="text-[9px] font-black uppercase tracking-wider text-muted-foreground">Progress</div><div className="mt-1 text-sm font-black">{progress}% · {stage}</div></div><div className="flex gap-2"><input aria-label="Ticket progress percentage" type="number" min="0" max="100" value={progress} onChange={(e) => setProgress(Math.max(0, Math.min(100, Number(e.target.value))))} className="w-20 rounded-lg border border-input bg-background px-2 py-1.5 text-xs" /><select aria-label="Ticket progress stage" value={stage} onChange={(e) => setStage(e.target.value)} className="rounded-lg border border-input bg-background px-2 py-1.5 text-[10px] font-bold">{STAGES.map((x) => <option key={x}>{x}</option>)}</select><button type="button" disabled={busy} onClick={() => void run(() => apiFetch(`/support/management/tickets/${selected.id}/progress`, { method: "PATCH", body: JSON.stringify({ progressPercent: progress, progressStage: stage }) }))} className="rounded-lg bg-primary px-2.5 py-1.5 text-[10px] font-extrabold text-primary-foreground">Update</button></div></div><div className="mt-3 h-2 overflow-hidden rounded-full bg-muted"><div className="h-full rounded-full bg-primary" style={{ width: `${progress}%` }} /></div></div>

          <div className="grid gap-3 sm:grid-cols-2"><div className="rounded-xl border border-border p-3"><div className="text-[9px] font-black uppercase tracking-wider text-muted-foreground">Acknowledgement</div><div className="mt-2 flex items-center gap-2"><StatusBadge value={selected.acknowledgementStatus} />{selected.acknowledgedAt && <span className="text-[10px] text-muted-foreground">{fmt(selected.acknowledgedAt)}</span>}</div>{selected.acknowledgementStatus !== "Acknowledged" && <button type="button" disabled={busy} onClick={() => void run(() => apiFetch(`/support/management/tickets/${selected.id}/acknowledge`, { method: "POST", body: JSON.stringify({ note: "" }) }))} className="mt-3 inline-flex items-center gap-1.5 rounded-lg bg-primary px-3 py-2 text-[10px] font-extrabold text-primary-foreground"><UserCheck size={12} /> Acknowledge</button>}</div>
             <div className="rounded-xl border border-border p-3"><div className="text-[9px] font-black uppercase tracking-wider text-muted-foreground">Management status</div><div className="mt-2 flex flex-wrap gap-2"><select aria-label="Ticket status" value={selected.status} onChange={(e) => void run(() => apiFetch(`/support/management/tickets/${selected.id}/status`, { method: "PATCH", body: JSON.stringify({ status: e.target.value, pendingReason, resolutionSummary, resolutionCategory }) }))} className="rounded-lg border border-input bg-background px-2 py-2 text-xs font-bold">{STATUS.map((x) => <option key={x}>{x}</option>)}</select></div></div></div>

          {selected.status === "Pending" && <div className="rounded-xl border border-warning/30 bg-warning/10 p-3"><div className="text-[9px] font-black uppercase tracking-wider text-warning">Pending management</div><div className="mt-2 grid gap-2 sm:grid-cols-[1fr_1.4fr_auto]"><select aria-label="Pending reason" value={pendingReason} onChange={(e) => setPendingReason(e.target.value)} className="rounded-lg border border-warning/30 bg-background px-2 py-2 text-xs font-bold"><option value="">Select reason</option>{PENDING.map((x) => <option key={x}>{x}</option>)}</select><input aria-label="Pending details" value={pendingNote} onChange={(e) => setPendingNote(e.target.value)} placeholder="What are we waiting for?" className="rounded-lg border border-warning/30 bg-background px-2 py-2 text-xs" /><button type="button" disabled={busy || !pendingReason} onClick={() => void run(() => apiFetch(`/support/management/tickets/${selected.id}/pending`, { method: "PATCH", body: JSON.stringify({ pendingReason, pendingNote }) }))} className="rounded-lg bg-amber-600 px-3 py-2 text-[10px] font-extrabold text-white">Save</button></div></div>}

          {selected.status === "Resolved" && <div className="rounded-xl border border-success/30 bg-success/10 p-3"><div className="text-[9px] font-black uppercase tracking-wider text-success">Resolution</div><div className="mt-2 grid gap-2 sm:grid-cols-2"><select aria-label="Resolution category" value={resolutionCategory} onChange={(e) => setResolutionCategory(e.target.value)} className="rounded-lg border border-success/30 bg-background px-2 py-2 text-xs font-bold">{RESOLUTION.map((x) => <option key={x}>{x}</option>)}</select><input aria-label="Resolution summary" value={resolutionSummary} onChange={(e) => setResolutionSummary(e.target.value)} placeholder="Resolution summary" className="rounded-lg border border-success/30 bg-background px-2 py-2 text-xs" /></div><button type="button" disabled={busy || !resolutionSummary.trim()} onClick={() => void run(() => apiFetch(`/support/management/tickets/${selected.id}/resolve`, { method: "PATCH", body: JSON.stringify({ resolutionSummary, resolutionCategory }) }))} className="mt-2 rounded-lg bg-emerald-600 px-3 py-2 text-[10px] font-extrabold text-white">Save resolution</button></div>}

          {isManager && <div className="rounded-xl border border-border p-3"><div className="mb-2 flex items-center justify-between"><div><div className="text-[9px] font-black uppercase tracking-wider text-muted-foreground">Requester / source metadata</div><div className="mt-0.5 text-[10px] text-muted-foreground">Do not invent missing customer/vendor information.</div></div><Pencil size={13} className="text-muted-foreground" /></div><div className="grid gap-2 sm:grid-cols-2"><select aria-label="Requester type" value={requester.requesterType} onChange={(e) => setRequester({ ...requester, requesterType: e.target.value })} className="rounded-lg border border-input bg-background px-2 py-2 text-xs font-bold">{SOURCES.slice(1).map((x) => <option key={x} value={x}>{x[0].toUpperCase() + x.slice(1)}</option>)}</select><input aria-label="Requester name" value={requester.requesterName} onChange={(e) => setRequester({ ...requester, requesterName: e.target.value })} placeholder="Requester name" className="rounded-lg border border-input bg-background px-2 py-2 text-xs" /><input aria-label="Requester email" value={requester.requesterEmail} onChange={(e) => setRequester({ ...requester, requesterEmail: e.target.value })} placeholder="Requester email" className="rounded-lg border border-input bg-background px-2 py-2 text-xs" /><input aria-label="Requester company" value={requester.requesterCompany} onChange={(e) => setRequester({ ...requester, requesterCompany: e.target.value })} placeholder="Company" className="rounded-lg border border-input bg-background px-2 py-2 text-xs" /><input aria-label="Requester phone" value={requester.requesterPhone} onChange={(e) => setRequester({ ...requester, requesterPhone: e.target.value })} placeholder="Phone" className="rounded-lg border border-input bg-background px-2 py-2 text-xs" /><input aria-label="External requester reference" value={requester.requesterReference} onChange={(e) => setRequester({ ...requester, requesterReference: e.target.value })} placeholder="External reference" className="rounded-lg border border-input bg-background px-2 py-2 text-xs" /></div><button type="button" disabled={busy} onClick={() => void run(() => apiFetch(`/support/management/tickets/${selected.id}/requester`, { method: "PATCH", body: JSON.stringify(requester) }))} className="mt-2 rounded-lg border border-border px-3 py-2 text-[10px] font-extrabold hover:bg-muted">Save requester</button></div>}

          <div className="rounded-xl border border-border p-3"><div className="text-[9px] font-black uppercase tracking-wider text-muted-foreground">DTI / DTO relationship</div><div className="mt-3 flex flex-wrap items-center gap-2"><span className="rounded-lg bg-primary/10 px-2.5 py-1.5 font-mono text-[10px] font-black text-primary">{selected.linkedDti ?? (selected.dtType === "DTI" ? selected.dtReference : "No DTI")}</span>{selected.linkedDtos?.map((dto: string) => <span key={dto} className="inline-flex items-center gap-1 rounded-lg bg-primary/10 px-2.5 py-1.5 font-mono text-[10px] font-black text-primary"><ArrowRight size={11} />{dto}</span>)}{!selected.linkedDtos?.length && selected.dtType === "DTO" && <span className="text-[10px] text-muted-foreground">Standalone DTO or no DTO link recorded.</span>}</div><div className="mt-2 text-[10px] text-muted-foreground">Reason: {selected.reason ?? "Not set"} · Delivery: {selected.deliveryStatus ?? "Not set"}</div></div>

          <div className="rounded-xl border border-border p-3"><div className="mb-3 flex items-center gap-2"><Activity size={14} className="text-primary" /><div className="text-[9px] font-black uppercase tracking-wider text-muted-foreground">Activity / audit timeline</div></div><div className="space-y-3">{(detail.activity ?? []).length ? detail.activity.slice().reverse().map((event: any) => <div key={event.id} className="relative pl-5"><span className="absolute left-0 top-1.5 h-2 w-2 rounded-full bg-primary" /><div className="flex flex-wrap items-center gap-2"><span className="text-[11px] font-extrabold">{event.action}</span><span className="text-[9px] text-muted-foreground">{event.actorName ?? "System"} · {event.actorRole ?? "system"} · {fmt(event.timestamp ?? event.createdAt)}</span></div>{(event.note || event.oldValue || event.newValue) && <div className="mt-1 text-[10px] leading-5 text-muted-foreground">{event.note ?? ""}{event.oldValue != null && <span> Old: {typeof event.oldValue === "object" ? JSON.stringify(event.oldValue) : String(event.oldValue)}.</span>}{event.newValue != null && <span> New: {typeof event.newValue === "object" ? JSON.stringify(event.newValue) : String(event.newValue)}.</span>}</div>}</div>) : <p className="text-[10px] text-muted-foreground">No management audit events have been recorded yet.</p>}</div></div>

          <div className="rounded-xl border border-border p-3"><div className="mb-3 flex items-center gap-2"><MessageSquare size={14} className="text-primary" /><div className="text-[9px] font-black uppercase tracking-wider text-muted-foreground">Communication history</div></div>{(detail.communications ?? []).length ? <div className="space-y-2">{detail.communications.map((mail: any) => <div key={mail.id} className="rounded-lg border border-border bg-background/60 p-3"><div className="flex flex-wrap items-center justify-between gap-2"><span className="text-[10px] font-extrabold">{mail.senderName ?? "Operator"} · {mail.senderRole ?? "member"}</span><StatusBadge value={mail.deliveryStatus ?? "unknown"} /><span className="text-[9px] text-muted-foreground">{fmt(mail.sentAt ?? mail.createdAt)}</span></div><p className="mt-2 whitespace-pre-wrap text-[11px] leading-5 text-muted-foreground">{mail.body}</p>{mail.deliveryMessage && <p className="mt-1 text-[10px] text-destructive">{mail.deliveryMessage}</p>}</div>)}</div> : <p className="text-[10px] text-muted-foreground">No outgoing replies recorded.</p>}<div className="mt-3 rounded-lg bg-muted/40 p-3 text-[10px] text-muted-foreground">Customer/vendor replies remain in the existing Support Inbox reply flow so the working email normalization and delivery logic is not replaced.</div></div>

          <div className="rounded-xl border border-border p-3"><div className="text-[9px] font-black uppercase tracking-wider text-muted-foreground">Internal notes</div><div className="mt-2 space-y-2">{notes.map((n) => <div key={n.id} className="rounded-lg bg-muted/40 p-2.5"><div className="text-[10px] font-extrabold">{n.actorName} · {n.actorRole}</div><div className="mt-1 text-[11px] leading-5">{n.note}</div><div className="mt-1 text-[9px] text-muted-foreground">{fmt(n.createdAt)}</div></div>)}{!notes.length && <p className="text-[10px] text-muted-foreground">No internal notes yet.</p>}</div><div className="mt-3 flex gap-2"><input aria-label="Internal note" value={note} onChange={(e) => setNote(e.target.value)} placeholder="Add an internal note — never emailed automatically" className="min-w-0 flex-1 rounded-lg border border-input bg-background px-3 py-2 text-xs" /><button type="button" disabled={busy || !note.trim()} onClick={() => void run(async () => { await apiFetch(`/support/management/tickets/${selected.id}/notes`, { method: "POST", body: JSON.stringify({ note }) }); setNote(""); })} className="rounded-lg bg-primary px-3 py-2 text-[10px] font-extrabold text-primary-foreground">Add note</button></div></div>
        </div>}
      </Section>
    </div>
  </div>;
}

export default ManagementCenter;