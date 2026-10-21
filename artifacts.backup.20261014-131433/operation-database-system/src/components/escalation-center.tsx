// @ts-nocheck -- loosely typed API payloads (see the note at the top of src/App.tsx)
import { Fragment, useEffect, useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { AlertTriangle, Check, ChevronDown, ChevronRight, Clock, Loader2, RefreshCw, X } from "lucide-react";
import { apiFetch } from "@/lib/api-fetch";
import { CopyButton, toolbarButtonClass } from "@/components/toolbar-bits";
import { useCurrentMember } from "@/hooks/use-current-member";
import { deliveryView, matchesFilter, statusText } from "@/lib/escalation-ui";

const when = (iso?: string) => (iso ? new Date(iso).toLocaleString([], { dateStyle: "medium", timeStyle: "short" }) : "—");
const TONE: Record<string, string> = {
  green: "border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300",
  amber: "border-amber-500/40 bg-amber-500/10 text-amber-700 dark:text-amber-300",
  red: "border-red-500/40 bg-red-500/10 text-red-700 dark:text-red-300",
  grey: "border-border bg-muted text-muted-foreground",
};
const AVAIL_DOT: Record<string, string> = { available: "bg-emerald-500", busy: "bg-amber-500", away: "bg-amber-500", offline: "bg-zinc-400", on_leave: "bg-zinc-400", dnd: "bg-red-500" };

function DeliveryCell({ d, canRetry, busy, onRetry }) {
  const v = deliveryView(d);
  const Icon = v.icon === "check" ? Check : v.icon === "x" ? X : v.icon === "alert" ? AlertTriangle : Clock;
  return (
    <div className="min-w-[190px]">
      <span className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-extrabold ${TONE[v.tone]}`}>
        <Icon size={12} aria-hidden="true" /> {v.label}
      </span>
      {v.channels.length > 0 && (
        <p className="mt-1 text-[10px] text-muted-foreground">
          {v.channels.map((c, i) => (
            <span key={c.name}>{i > 0 && " · "}{c.name} {c.ok === true ? "✓" : c.ok === false ? "✗" : "–"} {c.text}</span>
          ))}
        </p>
      )}
      {v.errors.map((e) => <p key={e} role="alert" className="mt-1 max-w-[260px] text-[11px] font-bold text-red-600 dark:text-red-400">{e}</p>)}
      {v.canRetry && canRetry && (
        <button type="button" disabled={busy} onClick={onRetry} className={`${toolbarButtonClass} mt-1.5 !px-2 !py-1 !text-[10px]`}>
          {busy ? <Loader2 size={11} className="animate-spin" /> : <RefreshCw size={11} />} Send again
        </button>
      )}
    </div>
  );
}

function Detail({ label, children }) {
  return children ? <div><dt className="text-[10px] font-bold uppercase tracking-wide text-muted-foreground">{label}</dt><dd className="mt-0.5 whitespace-pre-wrap text-xs">{children}</dd></div> : null;
}

function EscalationTable({ title, hint, query, mode, filter, me, onRetry, onAck, busyId }) {
  const [open, setOpen] = useState<number | null>(null);
  const rows = (query.data ?? []).filter((r) => matchesFilter(r, filter));
  return (
    <section className="rounded-xl border border-border bg-card" aria-label={title}>
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border px-4 py-3">
        <div>
          <h2 className="text-sm font-extrabold">{title} <span className="ml-1 rounded-full bg-muted px-2 py-0.5 text-[10px] font-bold text-muted-foreground">{rows.length}</span></h2>
          <p className="text-[11px] text-muted-foreground">{hint}</p>
        </div>
        <button type="button" className={toolbarButtonClass} onClick={() => void query.refetch()} disabled={query.isFetching}>
          {query.isFetching ? <Loader2 size={12} className="animate-spin" /> : <RefreshCw size={12} />} Refresh
        </button>
      </div>
      <div className="overflow-x-auto">
        <table className="w-full min-w-[980px] text-left text-xs">
          <thead className="bg-muted/50 text-[10px] font-bold uppercase tracking-wide text-muted-foreground">
            <tr>
              <th className="w-8 px-2 py-2" aria-label="Expand" />
              <th className="px-3 py-2">Ticket</th>
              <th className="px-3 py-2">Layer</th>
              <th className="px-3 py-2">From</th>
              <th className="px-3 py-2">To</th>
              <th className="px-3 py-2">Reason</th>
              <th className="px-3 py-2">Status</th>
              <th className="px-3 py-2">Delivery</th>
              <th className="px-3 py-2">When</th>
              {mode === "received" && <th className="px-3 py-2">Action</th>}
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {query.isLoading && <tr><td colSpan={10} className="px-4 py-6 text-center text-muted-foreground"><Loader2 className="inline animate-spin" size={14} /> Loading…</td></tr>}
            {query.isError && <tr><td colSpan={10} className="px-4 py-6 text-center font-bold text-red-600" role="alert">Could not load escalations. <button type="button" className="underline" onClick={() => void query.refetch()}>Retry</button></td></tr>}
            {!query.isLoading && !query.isError && !rows.length && <tr><td colSpan={10} className="px-4 py-6 text-center text-muted-foreground">Nothing here yet.</td></tr>}
            {rows.map((r) => (
              <Fragment key={r.id}>
                <tr className={r.status !== "acknowledged" && mode === "received" ? "bg-amber-500/5" : ""}>
                  <td className="px-2 py-3">
                    <button type="button" aria-label={open === r.id ? "Hide details" : "Show details"} aria-expanded={open === r.id} onClick={() => setOpen(open === r.id ? null : r.id)} className="rounded p-1 hover:bg-muted">
                      {open === r.id ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
                    </button>
                  </td>
                  <td className="px-3 py-3"><strong>{r.ticketRef}</strong><span className="block max-w-[200px] truncate text-muted-foreground" title={r.subject}>{r.subject}</span></td>
                  <td className="px-3 py-3 font-bold">{r.hop}</td>
                  <td className="px-3 py-3">{r.fromName}<span className="block text-[10px] text-muted-foreground">{r.fromDesignation || r.fromLabel}</span></td>
                  <td className="px-3 py-3">{r.toName}<span className="block text-[10px] text-muted-foreground">{r.toDesignation || r.toLabel}</span></td>
                  <td className="px-3 py-3"><span className="line-clamp-2 max-w-[220px]" title={r.reason}>{r.reason}</span></td>
                  <td className="px-3 py-3">
                    <span className={`inline-flex items-center gap-1.5 text-[11px] font-bold ${r.status === "acknowledged" ? "text-emerald-600 dark:text-emerald-400" : "text-amber-600 dark:text-amber-400"}`}>
                      <span className={`h-2 w-2 rounded-full ${r.status === "acknowledged" ? "bg-emerald-500" : "bg-amber-500"}`} aria-hidden="true" /> {statusText(r)}
                    </span>
                    {r.ackAt && <span className="block text-[10px] text-muted-foreground">{when(r.ackAt)}</span>}
                  </td>
                  <td className="px-3 py-3"><DeliveryCell d={r.delivery} canRetry={mode !== "received"} busy={busyId === r.id} onRetry={() => onRetry(r.id)} /></td>
                  <td className="whitespace-nowrap px-3 py-3 text-muted-foreground">{when(r.createdAt)}</td>
                  {mode === "received" && (
                    <td className="px-3 py-3">
                      {r.status === "acknowledged" ? <span className="text-[11px] text-muted-foreground">Done</span> : (
                        <button type="button" disabled={busyId === r.id} onClick={() => onAck(r.id)} className="inline-flex items-center gap-1.5 rounded-lg bg-primary px-3 py-2 text-[11px] font-extrabold text-primary-foreground hover:opacity-90 disabled:opacity-50">
                          {busyId === r.id ? <Loader2 size={12} className="animate-spin" /> : <Check size={12} />} Acknowledge
                        </button>
                      )}
                    </td>
                  )}
                </tr>
                {open === r.id && (
                  <tr className="bg-muted/30">
                    <td />
                    <td colSpan={9} className="px-3 py-3">
                      <dl className="grid gap-3 sm:grid-cols-2">
                        <Detail label="Problem">{r.problem}</Detail>
                        <Detail label="Reason for escalation">{r.reason}</Detail>
                        <Detail label="Already tried">{r.actionsTaken}</Detail>
                        <Detail label="Ticket">{`${r.ticketRef} · ${r.subject} · ${r.priority} · ${r.ticketStatus}`}</Detail>
                        <Detail label="Requester">{[r.requesterName, r.requesterEmail, r.company].filter(Boolean).join(" · ")}</Detail>
                        <Detail label="Ticket description">{r.description}</Detail>
                      </dl>
                    </td>
                  </tr>
                )}
              </Fragment>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

export default function EscalationCenter() {
  const qc = useQueryClient();
  const me = useCurrentMember();
  const [selected, setSelected] = useState("");
  const [ticketFilter, setTicketFilter] = useState("");
  const [toId, setToId] = useState<number | null>(null);
  const [problem, setProblem] = useState("");
  const [reason, setReason] = useState("");
  const [actions, setActions] = useState("");
  const [filter, setFilter] = useState("");
  const [result, setResult] = useState<any>(null);
  const [busyId, setBusyId] = useState<number | null>(null);
  const [rowError, setRowError] = useState("");

  const tickets = useQuery({ queryKey: ["esc-tickets"], queryFn: () => apiFetch<any[]>("/noc/tickets?state=open"), refetchInterval: 20000 });
  const targets = useQuery({ queryKey: ["esc-targets"], queryFn: () => apiFetch<any>("/noc/escalations/targets"), refetchInterval: 30000 });
  const sent = useQuery({ queryKey: ["esc", "sent"], queryFn: () => apiFetch<any[]>("/noc/escalations?scope=sent"), refetchInterval: 10000 });
  const received = useQuery({ queryKey: ["esc", "received"], queryFn: () => apiFetch<any[]>("/noc/escalations?scope=received"), refetchInterval: 10000 });
  const all = useQuery({ queryKey: ["esc", "all"], queryFn: () => apiFetch<any[]>("/noc/escalations?scope=all"), refetchInterval: 15000, enabled: Boolean(me?.isAdmin), retry: false });

  const [kind, ticketId] = selected ? selected.split(":") : ["", ""];
  const detail = useQuery({ queryKey: ["esc-ticket", selected], queryFn: () => apiFetch<any>(`/noc/tickets/${kind}/${ticketId}`), enabled: Boolean(selected) });
  const ticket = detail.data?.ticket ?? (tickets.data ?? []).find((t) => `${t.kind}:${t.id}` === selected);

  // Start the problem text from the ticket, so the person only edits what is different.
  useEffect(() => {
    if (!detail.data?.ticket) return;
    const t = detail.data.ticket;
    setProblem(`${t.subject}${t.body ? `\n${String(t.body).slice(0, 400)}` : ""}`.slice(0, 800));
    setReason(""); setActions(""); setResult(null);
  }, [detail.data?.ticket?.id, detail.data?.ticket?.kind]);

  const visibleTickets = useMemo(
    () => (tickets.data ?? []).filter((t) => !ticketFilter.trim() || `${t.ref} ${t.subject} ${t.requesterName} ${t.company}`.toLowerCase().includes(ticketFilter.trim().toLowerCase())),
    [tickets.data, ticketFilter],
  );
  const chosenTarget = (targets.data?.targets ?? []).find((a) => a.id === toId);
  const problemOk = problem.trim().length >= 5;
  const reasonOk = reason.trim().length >= 5;
  const canSubmit = Boolean(selected && toId && problemOk && reasonOk);

  const refreshAll = () => { void qc.invalidateQueries({ queryKey: ["esc"] }); void qc.invalidateQueries({ queryKey: ["esc-tickets"] }); void qc.invalidateQueries({ queryKey: ["esc-targets"] }); };

  const escalate = useMutation({
    mutationFn: () => apiFetch<any>("/noc/escalations", { method: "POST", body: JSON.stringify({ kind, ticketId: Number(ticketId), toAgentId: toId, reason, problem, actionsTaken: actions }) }),
    onSuccess: (record) => {
      setResult(record);
      setSelected(""); setToId(null); setProblem(""); setReason(""); setActions("");
      refreshAll();
      void qc.invalidateQueries({ queryKey: ["noc-notifications"] });
    },
  });
  const retry = async (id: number) => {
    setBusyId(id); setRowError("");
    try { await apiFetch(`/noc/escalations/${id}/retry`, { method: "POST", body: "{}" }); refreshAll(); }
    catch (e) { setRowError(e?.message || "Could not send the alert again."); }
    setBusyId(null);
  };
  const ack = async (id: number) => {
    setBusyId(id); setRowError("");
    try { await apiFetch(`/noc/escalations/${id}/ack`, { method: "POST", body: "{}" }); refreshAll(); }
    catch (e) { setRowError(e?.message || "Could not acknowledge."); }
    setBusyId(null);
  };

  const waiting = (received.data ?? []).filter((r) => r.status !== "acknowledged").length;
  const rv = result ? deliveryView(result.delivery) : null;

  return (
    <div className="space-y-6">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="text-[10px] font-bold uppercase tracking-[.16em] text-muted-foreground">NOC governance</p>
          <h1 className="text-xl font-extrabold">Escalations</h1>
          <p className="max-w-2xl text-xs text-muted-foreground">Hand a ticket you cannot resolve to a named person on a higher layer. They are alerted in the app and by e-mail, and every escalation below shows whether that alert really arrived.</p>
        </div>
        <button type="button" className={toolbarButtonClass} onClick={refreshAll}><RefreshCw size={12} /> Refresh all</button>
      </header>

      {waiting > 0 && (
        <div role="status" className="rounded-lg border border-amber-500/40 bg-amber-500/10 px-4 py-3 text-xs font-bold text-amber-800 dark:text-amber-200">
          {waiting} escalation{waiting === 1 ? " is" : "s are"} waiting for you to acknowledge (see “Received by me”).
        </div>
      )}

      <section className="rounded-xl border border-border bg-card" aria-label="Raise an escalation">
        <div className="border-b border-border px-4 py-3">
          <h2 className="text-sm font-extrabold">Raise an escalation</h2>
          <p className="text-[11px] text-muted-foreground">From: <strong>{targets.data?.from?.name ?? me?.name ?? "…"}</strong>{targets.data?.from?.designation ? ` · ${targets.data.from.designation}` : ""}{targets.data?.from?.label ? ` · ${targets.data.from.label}` : ""}</p>
        </div>
        <div className="grid gap-5 p-4 lg:grid-cols-2">
          <div className="space-y-3">
            <p className="text-[10px] font-bold uppercase tracking-wide text-muted-foreground">1 · Choose the ticket</p>
            <input aria-label="Filter your tickets" value={ticketFilter} onChange={(e) => setTicketFilter(e.target.value)} placeholder="Filter by ID, subject, customer or company…" className="w-full rounded-lg border border-input bg-background px-3 py-2 text-xs outline-none focus:border-primary" />
            <select aria-label="Ticket to escalate" value={selected} onChange={(e) => { setSelected(e.target.value); setResult(null); escalate.reset(); }} size={6} className="w-full rounded-lg border border-input bg-background p-1 text-xs">
              {tickets.isLoading && <option disabled>Loading tickets…</option>}
              {!tickets.isLoading && !visibleTickets.length && <option disabled>No open tickets match</option>}
              {visibleTickets.map((t) => (
                <option key={`${t.kind}:${t.id}`} value={`${t.kind}:${t.id}`}>{t.ref} · {t.subject} · {t.priority} · {t.status}</option>
              ))}
            </select>
            {tickets.isError && <p role="alert" className="text-xs font-bold text-red-600">Could not load your tickets.</p>}

            {selected && (
              <div className="rounded-lg border border-border bg-background p-3" aria-live="polite">
                {detail.isLoading && !ticket ? <p className="text-xs text-muted-foreground"><Loader2 className="inline animate-spin" size={12} /> Loading ticket…</p> : ticket && (
                  <>
                    <div className="mb-2 flex items-start justify-between gap-2">
                      <p className="text-sm font-extrabold">{ticket.ref} <span className="font-normal text-muted-foreground">· {ticket.subject}</span></p>
                      <CopyButton label="Copy details" text={`${ticket.ref} - ${ticket.subject}\nStatus: ${ticket.status}  Priority: ${ticket.priority}\nRequester: ${ticket.requesterName} ${ticket.requesterEmail} ${ticket.company}\n\n${ticket.body ?? ""}`} />
                    </div>
                    <dl className="grid grid-cols-2 gap-x-4 gap-y-2">
                      <Detail label="Status">{ticket.status}</Detail>
                      <Detail label="Priority">{ticket.priority}</Detail>
                      <Detail label="Requester">{[ticket.requesterName, ticket.requesterEmail].filter(Boolean).join(" · ")}</Detail>
                      <Detail label="Company">{ticket.company}</Detail>
                      <Detail label="Source">{ticket.source}</Detail>
                      <Detail label="Category">{ticket.category}</Detail>
                      <Detail label="Now with">{ticket.assigneeName ? `${ticket.assigneeName}${ticket.level ? ` (${ticket.level})` : ""}` : "Unassigned"}</Detail>
                      <Detail label="Escalated before">{ticket.escalationCount ? `${ticket.escalationCount} time(s)` : "Never"}</Detail>
                      <Detail label="Received">{when(ticket.createdAt)}</Detail>
                      <Detail label="Due">{ticket.dueAt ? when(ticket.dueAt) : ""}</Detail>
                    </dl>
                    {ticket.body && <div className="mt-3"><p className="text-[10px] font-bold uppercase tracking-wide text-muted-foreground">Full description</p><p className="mt-1 max-h-40 overflow-auto whitespace-pre-wrap rounded-md bg-muted/40 p-2 text-xs">{ticket.body}</p></div>}
                  </>
                )}
              </div>
            )}
          </div>

          <div className="space-y-3">
            <p className="text-[10px] font-bold uppercase tracking-wide text-muted-foreground">2 · Choose who to escalate to</p>
            {targets.isLoading && <p className="text-xs text-muted-foreground"><Loader2 className="inline animate-spin" size={12} /> Loading people…</p>}
            {targets.isError && <p role="alert" className="text-xs font-bold text-red-600">Could not load the list of people.</p>}
            {targets.data && !targets.data.targets.length && <p className="rounded-lg border border-border bg-background p-3 text-xs text-muted-foreground">There is nobody active above your layer to escalate to.</p>}
            <div role="radiogroup" aria-label="Escalate to" className="max-h-56 space-y-1.5 overflow-auto">
              {(targets.data?.targets ?? []).map((a) => (
                <label key={a.id} className={`flex cursor-pointer items-center gap-3 rounded-lg border px-3 py-2 text-xs ${toId === a.id ? "border-primary bg-primary/5" : "border-border hover:bg-muted/50"}`}>
                  <input type="radio" name="esc-target" checked={toId === a.id} onChange={() => setToId(a.id)} />
                  <span className={`h-2 w-2 shrink-0 rounded-full ${AVAIL_DOT[a.availability] ?? "bg-zinc-400"}`} title={a.availability} aria-hidden="true" />
                  <span className="min-w-0 flex-1">
                    <strong>{a.name}</strong>
                    <span className="block truncate text-[10px] text-muted-foreground">{[a.designation, a.label].filter(Boolean).join(" · ")} · {a.availability}{a.onDuty === false ? " · off shift" : ""} · {a.load} open</span>
                  </span>
                  <span className="shrink-0 text-[10px] text-muted-foreground">{a.canEmail ? "e-mail on" : "in-app only"}</span>
                </label>
              ))}
            </div>

            <p className="pt-1 text-[10px] font-bold uppercase tracking-wide text-muted-foreground">3 · Say what is wrong</p>
            <label className="block text-xs font-bold">Problem
              <textarea value={problem} onChange={(e) => setProblem(e.target.value)} maxLength={800} rows={3} className="mt-1 w-full rounded-lg border border-input bg-background px-3 py-2 text-xs font-normal outline-none focus:border-primary" placeholder="What is the issue?" />
            </label>
            <label className="block text-xs font-bold">Reason for escalating <span className="font-normal text-red-600">(required)</span>
              <textarea value={reason} onChange={(e) => setReason(e.target.value)} maxLength={600} rows={2} className="mt-1 w-full rounded-lg border border-input bg-background px-3 py-2 text-xs font-normal outline-none focus:border-primary" placeholder="Why can't you resolve it at your layer?" />
            </label>
            <label className="block text-xs font-bold">Already tried <span className="font-normal text-muted-foreground">(optional)</span>
              <textarea value={actions} onChange={(e) => setActions(e.target.value)} maxLength={600} rows={2} className="mt-1 w-full rounded-lg border border-input bg-background px-3 py-2 text-xs font-normal outline-none focus:border-primary" placeholder="Steps you have already taken" />
            </label>

            <div className="flex flex-wrap items-center gap-3 pt-1">
              <button type="button" disabled={!canSubmit || escalate.isPending} onClick={() => escalate.mutate()} className="inline-flex items-center gap-2 rounded-lg bg-primary px-4 py-2.5 text-xs font-extrabold text-primary-foreground hover:opacity-90 disabled:opacity-50">
                {escalate.isPending ? <Loader2 size={14} className="animate-spin" /> : <AlertTriangle size={14} />} Escalate{chosenTarget ? ` to ${chosenTarget.name}` : ""}
              </button>
              {!canSubmit && <span className="text-[11px] text-muted-foreground">{!selected ? "Choose a ticket." : !toId ? "Choose who to escalate to." : !reasonOk ? "Write the reason." : "Describe the problem."}</span>}
            </div>
            {escalate.isError && <p role="alert" className="rounded-lg border border-red-500/40 bg-red-500/10 px-3 py-2 text-xs font-bold text-red-700 dark:text-red-300"><X size={12} className="mr-1 inline" /> {escalate.error?.message || "The escalation failed."}</p>}
            {result && rv && (
              <div role="status" className={`rounded-lg border px-3 py-2 text-xs font-bold ${TONE[rv.tone]}`}>
                {rv.tone === "green" ? <Check size={12} className="mr-1 inline" /> : <AlertTriangle size={12} className="mr-1 inline" />}
                {result.ticketRef} escalated to {result.toName}. Alert: {rv.label}.
                {rv.errors.map((e) => <span key={e} className="block font-normal">{e}</span>)}
              </div>
            )}
          </div>
        </div>
      </section>

      <div className="flex flex-wrap items-center gap-3">
        <input aria-label="Filter escalations" value={filter} onChange={(e) => setFilter(e.target.value)} placeholder="Filter the tables by ticket, person or reason…" className="w-full max-w-md rounded-lg border border-input bg-background px-3 py-2 text-xs outline-none focus:border-primary" />
        <button type="button" className={toolbarButtonClass} disabled={!filter} onClick={() => setFilter("")}>Clear</button>
        {rowError && <span role="alert" className="text-xs font-bold text-red-600">{rowError}</span>}
      </div>

      <EscalationTable title="Sent by me" hint="Escalations you raised, and whether each alert arrived." query={sent} mode="sent" filter={filter} me={me} onRetry={retry} onAck={ack} busyId={busyId} />
      <EscalationTable title="Received by me" hint="Tickets escalated to you. Acknowledge each one so the sender knows." query={received} mode="received" filter={filter} me={me} onRetry={retry} onAck={ack} busyId={busyId} />
      {me?.isAdmin && <EscalationTable title="All escalations" hint="Every escalation across the ladder, from L1 up to the Cloud Administrator (management view)." query={all} mode="all" filter={filter} me={me} onRetry={retry} onAck={ack} busyId={busyId} />}
    </div>
  );
}
