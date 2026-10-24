// @ts-nocheck -- loosely typed API payloads (see the note at the top of src/App.tsx)
import { downloadStyledRows } from "@/lib/styled-export";
import { Fragment, useEffect, useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { AlertTriangle, ArrowRight, Check, ChevronDown, ChevronRight, Clock, Download, Loader2, RefreshCw, Trash2, X } from "lucide-react";
import { apiFetch } from "@/lib/api-fetch";
import { CopyButton, toolbarButtonClass } from "@/components/toolbar-bits";
import { useCurrentMember } from "@/hooks/use-current-member";
import { canDeleteEscalation, deliveryView, escalationStats, escalationsRows, matchesFilter, minutesText, statusText } from "@/lib/escalation-ui";
import { poll } from "@/lib/poll";

const when = (iso?: string) => (iso ? new Date(iso).toLocaleString([], { dateStyle: "medium", timeStyle: "short" }) : "—");
const TONE: Record<string, string> = {
  green: "border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300",
  amber: "border-amber-500/40 bg-amber-500/10 text-amber-700 dark:text-amber-300",
  red: "border-red-500/40 bg-red-500/10 text-red-700 dark:text-red-300",
  grey: "border-border bg-muted text-muted-foreground",
};
const PRIORITY_TONE: Record<string, string> = {
  urgent: TONE.red,
  high: "border-orange-500/40 bg-orange-500/10 text-orange-700 dark:text-orange-300",
  medium: TONE.amber,
  low: TONE.grey,
};
const AVAIL_DOT: Record<string, string> = { available: "bg-emerald-500", busy: "bg-amber-500", away: "bg-amber-500", offline: "bg-zinc-400", on_leave: "bg-zinc-400", dnd: "bg-red-500" };
const input = "w-full rounded-lg border border-input bg-background px-3 py-2 text-xs outline-none focus:border-primary";
const label = "text-[10px] font-bold uppercase tracking-wide text-muted-foreground";

function Pill({ tone, children }) {
  return <span className={`inline-flex items-center rounded-full border px-2 py-0.5 text-[10px] font-extrabold uppercase ${tone}`}>{children}</span>;
}

function DeliveryCell({ d, canRetry, busy, onRetry }) {
  const v = deliveryView(d);
  const Icon = v.icon === "check" ? Check : v.icon === "x" ? X : v.icon === "alert" ? AlertTriangle : Clock;
  return (
    <div>
      <span className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-full border px-2.5 py-1 text-[11px] font-extrabold ${TONE[v.tone]}`}>
        <Icon size={12} aria-hidden="true" /> {v.label}
      </span>
      {v.channels.length > 0 && (
        <p className="mt-1 text-[10px] leading-snug text-muted-foreground">
          {v.channels.map((c, i) => (
            <span key={c.name}>{i > 0 && " · "}{c.name} {c.ok === true ? "✓" : c.ok === false ? "✗" : "–"} {c.text}</span>
          ))}
        </p>
      )}
      {v.errors.map((e) => <p key={e} role="alert" className="mt-1 text-[11px] font-bold leading-snug text-red-600 dark:text-red-400">{e}</p>)}
      {v.canRetry && canRetry && (
        <button type="button" disabled={busy} onClick={onRetry} className={`${toolbarButtonClass} mt-1.5 !px-2 !py-1 !text-[10px]`}>
          {busy ? <Loader2 size={11} className="animate-spin" /> : <RefreshCw size={11} />} Send again
        </button>
      )}
    </div>
  );
}

function Detail({ label: l, children }) {
  return children ? <div><dt className={label}>{l}</dt><dd className="mt-0.5 whitespace-pre-wrap text-xs">{children}</dd></div> : null;
}

/** A list of escalations (sent / received / all). One compact table: Ticket, Route, Reason, Status, Alert, Action. */
function EscalationTable({ query, mode, filter, onRetry, onAck, busyId, rows, selectable, canDelete, selectedIds, onToggle, onToggleAll }) {
  const [open, setOpen] = useState<number | null>(null);
  const cols = mode === "received" ? 7 : 6;
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[860px] table-fixed text-left text-xs">
        <colgroup>
          <col className={selectable ? "w-[68px]" : "w-9"} /><col className="w-[22%]" /><col className="w-[20%]" /><col /><col className="w-[17%]" /><col className="w-[19%]" />
          {mode === "received" && <col className="w-[120px]" />}
        </colgroup>
        <thead className="bg-muted/60 text-[10px] font-bold uppercase tracking-wide text-muted-foreground">
          <tr>
            <th className="px-2 py-2.5">
              {selectable ? (
                <input type="checkbox" aria-label="Select all shown" checked={rows.some(canDelete) && rows.filter(canDelete).every((r) => selectedIds.includes(r.id))} disabled={!rows.some(canDelete)} onChange={onToggleAll} />
              ) : <span className="sr-only">Details</span>}
            </th>
            <th className="px-3 py-2.5">Ticket</th>
            <th className="px-3 py-2.5">Route</th>
            <th className="px-3 py-2.5">Reason</th>
            <th className="px-3 py-2.5">Status</th>
            <th className="px-3 py-2.5">Alert</th>
            {mode === "received" && <th className="px-3 py-2.5">Action</th>}
          </tr>
        </thead>
        <tbody className="divide-y divide-border align-top">
          {query.isLoading && <tr><td colSpan={cols} className="px-4 py-8 text-center text-muted-foreground"><Loader2 className="inline animate-spin" size={14} /> Loading…</td></tr>}
          {query.isError && <tr><td colSpan={cols} className="px-4 py-8 text-center font-bold text-red-600" role="alert">Could not load escalations. <button type="button" className="underline" onClick={() => void query.refetch()}>Retry</button></td></tr>}
          {!query.isLoading && !query.isError && !rows.length && <tr><td colSpan={cols} className="px-4 py-8 text-center text-muted-foreground">{filter ? "Nothing matches the filter." : "Nothing here yet."}</td></tr>}
          {rows.map((r) => {
            const waiting = r.status !== "acknowledged";
            return (
              <Fragment key={r.id}>
                <tr className={waiting && mode === "received" ? "bg-amber-500/5" : ""}>
                  <td className="px-2 py-3">
                    {selectable && <input type="checkbox" className="mr-1.5 align-middle" aria-label={`Select ${r.ticketRef}`} checked={selectedIds.includes(r.id)} disabled={!canDelete(r)} title={canDelete(r) ? "" : "Only management can delete open escalations"} onChange={() => onToggle(r.id)} />}
                    <button type="button" aria-label={open === r.id ? "Hide details" : "Show details"} aria-expanded={open === r.id} onClick={() => setOpen(open === r.id ? null : r.id)} className="rounded p-1 hover:bg-muted">
                      {open === r.id ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
                    </button>
                  </td>
                  <td className="px-3 py-3">
                    <strong className="block">{r.ticketRef}</strong>
                    <span className="mt-0.5 line-clamp-2 break-words text-muted-foreground" title={r.subject}>{r.subject}</span>
                    {r.priority && <span className="mt-1.5 inline-block"><Pill tone={PRIORITY_TONE[String(r.priority).toLowerCase()] ?? TONE.grey}>{r.priority}</Pill></span>}
                  </td>
                  <td className="px-3 py-3">
                    <span className="block font-bold">{r.fromName}</span>
                    <span className="block text-[10px] text-muted-foreground">{r.fromDesignation || r.fromLabel}</span>
                    <ArrowRight size={12} className="my-0.5 text-muted-foreground" aria-label="to" />
                    <span className="block font-bold">{r.toName}</span>
                    <span className="block text-[10px] text-muted-foreground">{r.toDesignation || r.toLabel}</span>
                  </td>
                  <td className="px-3 py-3"><span className="line-clamp-4 break-words" title={r.reason}>{r.reason}</span></td>
                  <td className="px-3 py-3">
                    <span className={`inline-flex items-center gap-1.5 text-[11px] font-bold ${waiting ? "text-amber-600 dark:text-amber-400" : "text-emerald-600 dark:text-emerald-400"}`}>
                      <span className={`h-2 w-2 shrink-0 rounded-full ${waiting ? "bg-amber-500" : "bg-emerald-500"}`} aria-hidden="true" /> {statusText(r)}
                    </span>
                    <span className="mt-1 block text-[10px] text-muted-foreground">Raised {when(r.createdAt)}</span>
                    {r.ackAt && <span className="block text-[10px] text-muted-foreground">Acknowledged {when(r.ackAt)}</span>}
                    {waiting && Number(r.reminders) > 0 && <span className="block text-[10px] text-muted-foreground">Reminded {r.reminders}× · last {when(r.lastRemindedAt)}</span>}
                    {waiting && r.senderTold && <span className="mt-1 block text-[10px] font-bold text-red-600 dark:text-red-400">No answer after 3 reminders. Consider escalating to someone else.</span>}
                  </td>
                  <td className="px-3 py-3"><DeliveryCell d={r.delivery} canRetry={mode !== "received"} busy={busyId === r.id} onRetry={() => onRetry(r.id)} /></td>
                  {mode === "received" && (
                    <td className="px-3 py-3">
                      {!waiting ? <span className="text-[11px] text-muted-foreground">Done</span> : (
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
                    <td colSpan={cols - 1} className="px-3 py-4">
                      <dl className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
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
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

export default function EscalationCenter() {
  const qc = useQueryClient();
  const me = useCurrentMember();
  const [tab, setTab] = useState<"new" | "received" | "sent" | "all">("new");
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
  const [selectedIds, setSelectedIds] = useState<number[]>([]);
  const [confirming, setConfirming] = useState(false);
  const [typed, setTyped] = useState("");
  const [deleting, setDeleting] = useState(false);
  const [delMsg, setDelMsg] = useState("");

  const tickets = useQuery({ queryKey: ["esc-tickets"], queryFn: () => apiFetch<any[]>("/noc/tickets?state=open"), refetchInterval: poll(20000) });
  const targets = useQuery({ queryKey: ["esc-targets"], queryFn: () => apiFetch<any>("/noc/escalations/targets"), refetchInterval: poll(30000) });
  const sent = useQuery({ queryKey: ["esc", "sent"], queryFn: () => apiFetch<any[]>("/noc/escalations?scope=sent"), refetchInterval: poll(10000) });
  const received = useQuery({ queryKey: ["esc", "received"], queryFn: () => apiFetch<any[]>("/noc/escalations?scope=received"), refetchInterval: poll(10000) });
  const all = useQuery({ queryKey: ["esc", "all"], queryFn: () => apiFetch<any[]>("/noc/escalations?scope=all"), refetchInterval: poll(15000), enabled: Boolean(me?.isAdmin), retry: false });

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
  const stats = useMemo(() => escalationStats(received.data ?? [], sent.data ?? [], Date.now()), [received.data, sent.data]);
  const listQuery = tab === "received" ? received : tab === "sent" ? sent : all;
  const exportCsv = () => {
    const rows = (listQuery.data ?? []).filter((r) => matchesFilter(r, filter));
    downloadStyledRows(`escalations-${tab}-${new Date().toISOString().slice(0, 10)}`, escalationsRows(rows), "Escalations");
  };
  const rv = result ? deliveryView(result.delivery) : null;

  const myId = Number(me?.id) || 0;
  const mgmt = Boolean(me?.isAdmin);
  const canDelete = (r) => canDeleteEscalation(r, myId, mgmt);
  const shownRows = (listQuery.data ?? []).filter((r) => matchesFilter(r, filter));
  const deletable = shownRows.filter(canDelete);
  const allSelected = deletable.length > 0 && deletable.every((r) => selectedIds.includes(r.id));
  const toggleOne = (id) => setSelectedIds((cur) => (cur.includes(id) ? cur.filter((x) => x !== id) : [...cur, id]));
  const toggleAll = () => setSelectedIds(allSelected ? [] : deletable.map((r) => r.id));
  const clearAll = () => { setFilter(""); setSelectedIds([]); setConfirming(false); setTyped(""); setDelMsg(""); setRowError(""); };
  const switchTab = (k) => { setTab(k); setSelectedIds([]); setConfirming(false); setTyped(""); setDelMsg(""); setRowError(""); };
  const deleteSelected = async () => {
    setDeleting(true); setRowError(""); setDelMsg("");
    try {
      const res = await apiFetch<{ deleted: number; skipped: number }>("/noc/escalations/delete", { method: "POST", body: JSON.stringify({ ids: selectedIds }) });
      setDelMsg(`${res.deleted} deleted${res.skipped ? `, ${res.skipped} not allowed or already gone` : ""}.`);
      setSelectedIds([]); setConfirming(false); setTyped("");
      refreshAll();
    } catch (e) { setRowError(e?.message || "Could not delete."); }
    setDeleting(false);
  };

  const tabs = [
    ["new", "New escalation", null],
    ["received", "Received by me", received.data?.length ?? 0],
    ["sent", "Sent by me", sent.data?.length ?? 0],
    ...(me?.isAdmin ? [["all", "All escalations", all.data?.length ?? 0]] : []),
  ];
  const tabHint = {
    received: "Tickets escalated to you. Acknowledge each one so the sender knows.",
    sent: "Escalations you raised, and whether each alert arrived.",
    all: "Every escalation across the ladder, from L1 up to the Cloud Administrator (management view).",
  };

  return (
    <div className="mx-auto w-full max-w-[1400px] space-y-5">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="text-[10px] font-bold uppercase tracking-[.16em] text-muted-foreground">NOC governance</p>
          <h1 className="text-xl font-extrabold">Escalations</h1>
          <p className="max-w-2xl text-xs text-muted-foreground">Hand a ticket you cannot resolve to a named person on a higher layer. They are alerted in the app and by e-mail, and every escalation shows whether that alert really arrived.</p>
        </div>
        <button type="button" className={toolbarButtonClass} onClick={refreshAll}><RefreshCw size={12} /> Refresh all</button>
      </header>

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-6" aria-label="Escalation numbers">
        {[
          ["Waiting for me", stats.waitingForMe, stats.waitingForMe ? "text-amber-600 dark:text-amber-400" : ""],
          ["Sent, still open", stats.sentOpen, ""],
          ["No answer", stats.noAnswer, stats.noAnswer ? "text-red-600 dark:text-red-400" : ""],
          ["Not delivered", stats.notDelivered, stats.notDelivered ? "text-red-600 dark:text-red-400" : ""],
          ["Acknowledged (24 h)", stats.acknowledgedToday, ""],
          ["Average ack time", minutesText(stats.avgAckMinutes), ""],
        ].map(([l, value, tone]) => (
          <div key={l} className="rounded-xl border border-border bg-card px-4 py-3">
            <p className={label}>{l}</p>
            <p className={`mt-1 text-xl font-extrabold ${tone}`}>{value}</p>
          </div>
        ))}
      </div>

      {waiting > 0 && tab !== "received" && (
        <div role="status" className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-amber-500/40 bg-amber-500/10 px-4 py-3 text-xs font-bold text-amber-800 dark:text-amber-200">
          <span>{waiting} escalation{waiting === 1 ? " is" : "s are"} waiting for you to acknowledge.</span>
          <button type="button" className={toolbarButtonClass} onClick={() => switchTab("received")}>Open “Received by me”</button>
        </div>
      )}

      <div role="tablist" aria-label="Escalation views" className="flex flex-wrap gap-1 border-b border-border">
        {tabs.map(([k, l, n]) => (
          <button key={k} type="button" role="tab" aria-selected={tab === k} onClick={() => switchTab(k)}
            className={`-mb-px inline-flex items-center gap-2 border-b-2 px-4 py-2.5 text-xs font-extrabold ${tab === k ? "border-primary text-foreground" : "border-transparent text-muted-foreground hover:text-foreground"}`}>
            {l}{n !== null && <span className="rounded-full bg-muted px-2 py-0.5 text-[10px] font-bold text-muted-foreground">{n}</span>}
          </button>
        ))}
      </div>

      {tab === "new" ? (
        <div className="grid items-start gap-5 xl:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)]">
          {/* LEFT: pick the ticket */}
          <section className="rounded-xl border border-border bg-card" aria-label="Choose the ticket">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border px-5 py-4">
              <div>
                <h2 className="text-sm font-extrabold">1 · Choose the ticket</h2>
                <p className="text-[11px] text-muted-foreground">{visibleTickets.length} open ticket{visibleTickets.length === 1 ? "" : "s"}{ticketFilter ? " match" : ""}</p>
              </div>
              <input aria-label="Filter your tickets" value={ticketFilter} onChange={(e) => setTicketFilter(e.target.value)} placeholder="Filter by ID, subject, customer…" className={`${input} sm:w-64`} />
            </div>
            <div className="max-h-[30rem] overflow-auto">
              <table className="w-full text-left text-xs">
                <thead className="sticky top-0 z-10 bg-muted text-[10px] font-bold uppercase tracking-wide text-muted-foreground">
                  <tr>
                    <th className="w-10 px-4 py-2.5"><span className="sr-only">Select</span></th>
                    <th className="px-3 py-2.5">Ticket</th>
                    <th className="px-3 py-2.5">Priority</th>
                    <th className="hidden px-3 py-2.5 sm:table-cell">Status</th>
                    <th className="hidden px-3 py-2.5 md:table-cell">Received</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {tickets.isLoading && <tr><td colSpan={5} className="px-4 py-8 text-center text-muted-foreground"><Loader2 className="inline animate-spin" size={14} /> Loading tickets…</td></tr>}
                  {tickets.isError && <tr><td colSpan={5} role="alert" className="px-4 py-8 text-center font-bold text-red-600">Could not load your tickets. <button type="button" className="underline" onClick={() => void tickets.refetch()}>Retry</button></td></tr>}
                  {!tickets.isLoading && !tickets.isError && !visibleTickets.length && <tr><td colSpan={5} className="px-4 py-8 text-center text-muted-foreground">No open tickets match.</td></tr>}
                  {visibleTickets.map((t) => {
                    const key = `${t.kind}:${t.id}`;
                    const on = selected === key;
                    const pick = () => { setSelected(key); setResult(null); escalate.reset(); };
                    return (
                      <tr key={key} onClick={pick} className={`cursor-pointer transition-colors ${on ? "bg-primary/10" : "hover:bg-muted/50"}`}>
                        <td className="px-4 py-3"><input type="radio" name="esc-ticket" aria-label={`Select ${t.ref}`} checked={on} onChange={pick} onClick={(e) => e.stopPropagation()} /></td>
                        <td className="px-3 py-3">
                          <strong className="block">{t.ref}</strong>
                          <span className="line-clamp-2 break-words text-muted-foreground" title={t.subject}>{t.subject}</span>
                          {(t.requesterName || t.company) && <span className="block truncate text-[10px] text-muted-foreground">{[t.requesterName, t.company].filter(Boolean).join(" · ")}</span>}
                        </td>
                        <td className="px-3 py-3"><Pill tone={PRIORITY_TONE[String(t.priority).toLowerCase()] ?? TONE.grey}>{t.priority}</Pill></td>
                        <td className="hidden whitespace-nowrap px-3 py-3 capitalize sm:table-cell">{t.status}</td>
                        <td className="hidden whitespace-nowrap px-3 py-3 text-muted-foreground md:table-cell">{when(t.createdAt)}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </section>

          {/* RIGHT: the escalation itself */}
          <section className="rounded-xl border border-border bg-card xl:sticky xl:top-4" aria-label="Raise an escalation">
            <div className="border-b border-border px-5 py-4">
              <h2 className="text-sm font-extrabold">2 · Raise the escalation</h2>
              <p className="text-[11px] text-muted-foreground">From: <strong>{targets.data?.from?.name ?? me?.name ?? "…"}</strong>{targets.data?.from?.designation ? ` · ${targets.data.from.designation}` : ""}{targets.data?.from?.label ? ` · ${targets.data.from.label}` : ""}</p>
            </div>

            <div className="divide-y divide-border">
              {/* chosen ticket */}
              <div className="px-5 py-4" aria-live="polite">
                {!selected && <p className="rounded-lg border border-dashed border-border px-4 py-5 text-center text-xs text-muted-foreground">Choose a ticket on the left.</p>}
                {selected && detail.isLoading && !ticket && <p className="text-xs text-muted-foreground"><Loader2 className="inline animate-spin" size={12} /> Loading ticket…</p>}
                {selected && ticket && (
                  <div className="space-y-3">
                    <div className="flex items-start justify-between gap-3">
                      <p className="text-sm font-extrabold">{ticket.ref} <span className="font-normal text-muted-foreground">· {ticket.subject}</span></p>
                      <CopyButton label="Copy details" text={`${ticket.ref} - ${ticket.subject}\nStatus: ${ticket.status}  Priority: ${ticket.priority}\nRequester: ${ticket.requesterName} ${ticket.requesterEmail} ${ticket.company}\n\n${ticket.body ?? ""}`} />
                    </div>
                    <dl className="grid grid-cols-2 gap-x-5 gap-y-3 sm:grid-cols-3">
                      <Detail label="Status">{ticket.status}</Detail>
                      <Detail label="Priority">{ticket.priority}</Detail>
                      <Detail label="Now with">{ticket.assigneeName ? `${ticket.assigneeName}${ticket.level ? ` (${ticket.level})` : ""}` : "Unassigned"}</Detail>
                      <Detail label="Requester">{[ticket.requesterName, ticket.requesterEmail].filter(Boolean).join(" · ")}</Detail>
                      <Detail label="Company">{ticket.company}</Detail>
                      <Detail label="Escalated before">{ticket.escalationCount ? `${ticket.escalationCount} time(s)` : "Never"}</Detail>
                      <Detail label="Received">{when(ticket.createdAt)}</Detail>
                      <Detail label="Due">{ticket.dueAt ? when(ticket.dueAt) : ""}</Detail>
                      <Detail label="Source">{ticket.source}</Detail>
                    </dl>
                    {ticket.body && (
                      <details className="rounded-lg border border-border bg-background">
                        <summary className="cursor-pointer px-3 py-2 text-[11px] font-bold">Full description</summary>
                        <p className="max-h-44 overflow-auto whitespace-pre-wrap border-t border-border px-3 py-2.5 text-xs leading-relaxed">{ticket.body}</p>
                      </details>
                    )}
                  </div>
                )}
              </div>

              {/* who */}
              <div className="space-y-2 px-5 py-4">
                <label htmlFor="esc-to" className={label}>Escalate to</label>
                {targets.isLoading && <p className="text-xs text-muted-foreground"><Loader2 className="inline animate-spin" size={12} /> Loading people…</p>}
                {targets.isError && <p role="alert" className="text-xs font-bold text-red-600">Could not load the list of people.</p>}
                {targets.data && !targets.data.targets.length && <p role="status" className="rounded-lg border border-amber-500/40 bg-amber-500/10 px-3 py-2.5 text-xs font-bold text-amber-800 dark:text-amber-200">{targets.data.emptyReason || "There is nobody active above your layer to escalate to."}</p>}
                {Boolean(targets.data?.targets?.length) && (
                  <select id="esc-to" value={toId ?? ""} onChange={(e) => setToId(e.target.value ? Number(e.target.value) : null)} className={input}>
                    <option value="">Choose a person on a higher layer…</option>
                    {targets.data.targets.map((a) => (
                      <option key={a.id} value={a.id}>{a.name} — {[a.designation, a.label].filter(Boolean).join(" · ")} ({a.availability}{a.onDuty === false ? ", off shift" : ""})</option>
                    ))}
                  </select>
                )}
                {chosenTarget && (
                  <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-muted-foreground">
                    <span className="inline-flex items-center gap-1.5"><span className={`h-2 w-2 rounded-full ${AVAIL_DOT[chosenTarget.availability] ?? "bg-zinc-400"}`} aria-hidden="true" />{chosenTarget.availability}{chosenTarget.onDuty === false ? " · off shift" : ""}</span>
                    <span>{chosenTarget.load} open</span>
                    <span>{chosenTarget.canEmail ? "e-mail + in-app alert" : "in-app alert only"}</span>
                  </p>
                )}
              </div>

              {/* what */}
              <div className="space-y-4 px-5 py-4">
                <label className="block">
                  <span className="flex items-baseline justify-between"><span className={label}>Problem <span className="normal-case text-red-600">(required)</span></span><span className="text-[10px] text-muted-foreground">{problem.length}/800</span></span>
                  <textarea value={problem} onChange={(e) => setProblem(e.target.value)} maxLength={800} rows={4} className={`${input} mt-1.5 resize-y py-2.5 leading-relaxed`} />
                </label>
                <label className="block">
                  <span className="flex items-baseline justify-between"><span className={label}>Reason for escalating <span className="normal-case text-red-600">(required)</span></span><span className="text-[10px] text-muted-foreground">{reason.length}/600</span></span>
                  <textarea value={reason} onChange={(e) => setReason(e.target.value)} maxLength={600} rows={3} className={`${input} mt-1.5 resize-y py-2.5 leading-relaxed`} />
                </label>
                <label className="block">
                  <span className="flex items-baseline justify-between"><span className={label}>Already tried <span className="normal-case">(optional)</span></span><span className="text-[10px] text-muted-foreground">{actions.length}/600</span></span>
                  <textarea value={actions} onChange={(e) => setActions(e.target.value)} maxLength={600} rows={2} className={`${input} mt-1.5 resize-y py-2.5 leading-relaxed`} />
                </label>
              </div>

              {/* submit */}
              <div className="space-y-3 px-5 py-4">
                <div className="flex flex-wrap items-center gap-3">
                  <button type="button" disabled={!canSubmit || escalate.isPending} onClick={() => escalate.mutate()} className="inline-flex items-center gap-2 rounded-lg bg-primary px-5 py-2.5 text-xs font-extrabold text-primary-foreground hover:opacity-90 disabled:opacity-50">
                    {escalate.isPending ? <Loader2 size={14} className="animate-spin" /> : <AlertTriangle size={14} />} Escalate{chosenTarget ? ` to ${chosenTarget.name}` : ""}
                  </button>
                  {!canSubmit && <span className="text-[11px] text-muted-foreground">{!selected ? "Choose a ticket." : !toId ? "Choose who to escalate to." : !problemOk ? "Describe the problem." : "Write the reason."}</span>}
                </div>
                {escalate.isError && <p role="alert" className="rounded-lg border border-red-500/40 bg-red-500/10 px-3.5 py-2.5 text-xs font-bold text-red-700 dark:text-red-300"><X size={12} className="mr-1 inline" /> {escalate.error?.message || "The escalation failed."}</p>}
                {result && rv && (
                  <div role="status" className={`rounded-lg border px-3.5 py-2.5 text-xs font-bold ${TONE[rv.tone]}`}>
                    {rv.tone === "green" ? <Check size={12} className="mr-1 inline" /> : <AlertTriangle size={12} className="mr-1 inline" />}
                    {result.ticketRef} escalated to {result.toName}. Alert: {rv.label}.
                    {rv.errors.map((e) => <span key={e} className="block font-normal">{e}</span>)}
                  </div>
                )}
              </div>
            </div>
          </section>
        </div>
      ) : (
        <section className="rounded-xl border border-border bg-card" aria-label={tabs.find((t) => t[0] === tab)?.[1]}>
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border px-5 py-4">
            <p className="text-[11px] text-muted-foreground">{tabHint[tab]}</p>
            <div className="flex flex-wrap items-center gap-2">
              <input aria-label="Filter escalations" value={filter} onChange={(e) => setFilter(e.target.value)} placeholder="Filter by ticket, person or reason…" className={`${input} sm:w-64`} />
              <button type="button" className={toolbarButtonClass} disabled={!filter && !selectedIds.length && !delMsg} onClick={clearAll}>Clear</button>
              <button type="button" className={toolbarButtonClass} onClick={exportCsv}><Download size={12} /> Download Excel</button>
              <button type="button" className={toolbarButtonClass} onClick={() => void listQuery.refetch()} disabled={listQuery.isFetching}>
                {listQuery.isFetching ? <Loader2 size={12} className="animate-spin" /> : <RefreshCw size={12} />} Refresh
              </button>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-3 border-b border-border bg-muted/30 px-5 py-2.5">
            <label className="inline-flex items-center gap-2 text-xs font-bold">
              <input type="checkbox" checked={allSelected} disabled={!deletable.length} onChange={toggleAll} /> Select all{deletable.length ? ` (${deletable.length})` : ""}
            </label>
            <button type="button" disabled={!selectedIds.length || deleting} onClick={() => { setConfirming(true); setTyped(""); setDelMsg(""); }} className="inline-flex items-center gap-1.5 rounded-lg border border-red-500/40 px-3 py-1.5 text-[11px] font-extrabold text-red-600 hover:bg-red-500/10 disabled:opacity-40 dark:text-red-400">
              <Trash2 size={12} /> Delete selected{selectedIds.length ? ` (${selectedIds.length})` : ""}
            </button>
            {selectedIds.length > 0 && <button type="button" className={toolbarButtonClass} onClick={() => { setSelectedIds([]); setConfirming(false); }}>Unselect</button>}
            {delMsg && <span role="status" className="text-xs font-bold text-emerald-600 dark:text-emerald-400">{delMsg}</span>}
            {!mgmt && <span className="text-[10px] text-muted-foreground">You can delete only closed (acknowledged) escalations you sent or received.</span>}
          </div>
          {confirming && selectedIds.length > 0 && (
            <div role="alertdialog" aria-label="Confirm delete" className="flex flex-wrap items-center gap-3 border-b border-red-500/30 bg-red-500/5 px-5 py-3 text-xs">
              <span className="font-bold">Delete {selectedIds.length} escalation{selectedIds.length === 1 ? "" : "s"}? This cannot be undone. Type <code className="rounded bg-muted px-1.5 py-0.5">DELETE</code> to confirm.</span>
              <input value={typed} onChange={(e) => setTyped(e.target.value)} placeholder="DELETE" aria-label="Type DELETE" className={`${input} w-32`} autoFocus />
              <button type="button" disabled={typed !== "DELETE" || deleting} onClick={() => void deleteSelected()} className="inline-flex items-center gap-1.5 rounded-lg bg-red-600 px-3 py-2 text-[11px] font-extrabold text-white hover:bg-red-700 disabled:opacity-40">
                {deleting ? <Loader2 size={12} className="animate-spin" /> : <Trash2 size={12} />} Delete
              </button>
              <button type="button" className={toolbarButtonClass} onClick={() => { setConfirming(false); setTyped(""); }}>Cancel</button>
            </div>
          )}
          {rowError && <p role="alert" className="border-b border-border px-5 py-2.5 text-xs font-bold text-red-600">{rowError}</p>}
          <EscalationTable query={listQuery} mode={tab} filter={filter} onRetry={retry} onAck={ack} busyId={busyId} rows={shownRows} selectable canDelete={canDelete} selectedIds={selectedIds} onToggle={toggleOne} onToggleAll={toggleAll} />
        </section>
      )}
    </div>
  );
}
