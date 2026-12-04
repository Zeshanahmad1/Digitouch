// @ts-nocheck -- loosely typed API payloads (see the note at the top of src/App.tsx)
import { Fragment, useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { AlertTriangle, CheckCircle2, ChevronDown, ChevronRight, Clock, ListChecks, Loader2, Plus, RefreshCw, Repeat, Trash2 } from "lucide-react";
import { apiFetch } from "@/lib/api-fetch";
import { toolbarButtonClass } from "@/components/toolbar-bits";
import { BulkBar, HideShow, PRIORITY_RANK, SavedViewsBar, SortTh, downloadCsv, useBulkSelect, useSavedViews, useSort } from "@/components/page-tools";
import { useCurrentMember } from "@/hooks/use-current-member";
import { poll } from "@/lib/poll";
import { NoticeBanner } from "@/components/notice-banner";
import { StatusTag, type StatusTone } from "@/design-system/primitives";

const STATUS_LABEL = { todo: "To do", in_progress: "In progress", blocked: "Blocked", done: "Done" };
const PRIORITY_LABEL = { urgent: "Urgent", high: "High", medium: "Medium", low: "Low" };
const PRIORITY_TONE: Record<string, StatusTone> = {
  urgent: "danger",
  high: "warning",
  medium: "neutral",
  low: "neutral",
};
const STATE_TONE: Record<string, StatusTone> = {
  overdue: "danger",
  due_soon: "warning",
  open: "neutral",
  done: "success",
};
const STATE_LABEL = { overdue: "Overdue", due_soon: "Due soon", open: "Open", done: "Done" };
const inputClass = "w-full rounded-lg border border-border bg-background px-2.5 py-1.5 text-xs outline-none focus:border-primary";

const when = (iso) => (iso ? new Date(iso).toLocaleString([], { dateStyle: "medium", timeStyle: "short" }) : "No deadline");
// <input type="datetime-local"> works in local time; the API stores ISO (UTC).
const toLocalInput = (iso) => {
  if (!iso) return "";
  const d = new Date(iso);
  const p = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
};

function Stat({ label, value, tone }) {
  return (
    <div className={`rounded-xl border px-3 py-2 ${tone ?? "border-border bg-card"}`}>
      <p className="text-[10px] font-bold uppercase tracking-wide opacity-70">{label}</p>
      <p className="text-xl font-extrabold tabular-nums">{value ?? "–"}</p>
    </div>
  );
}

function NewTask({ members, me, onCreated }) {
  const [title, setTitle] = useState("");
  const [dueAt, setDueAt] = useState("");
  const [priority, setPriority] = useState("medium");
  const [ownerId, setOwnerId] = useState("");
  const [repeat, setRepeat] = useState("none");
  const [ticketRef, setTicketRef] = useState("");
  const [notes, setNotes] = useState("");
  const [error, setError] = useState("");
  const create = useMutation({
    mutationFn: () =>
      apiFetch("/tasks", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ title, notes, priority, repeat, ticketRef, dueAt: dueAt ? new Date(dueAt).toISOString() : null, ownerId: ownerId ? Number(ownerId) : undefined }),
      }),
    onSuccess: () => {
      setTitle(""); setDueAt(""); setNotes(""); setTicketRef(""); setRepeat("none"); setPriority("medium"); setError("");
      onCreated();
    },
    onError: (e) => setError(e?.message || "Could not save the task."),
  });
  return (
    <form
      className="rounded-xl border border-border bg-card p-4"
      onSubmit={(e) => { e.preventDefault(); if (!title.trim()) return setError("Write what needs to be done."); create.mutate(); }}
    >
      <h2 className="mb-3 flex items-center gap-1.5 text-sm font-extrabold"><Plus size={14} /> New task</h2>
      <div className="grid gap-2 md:grid-cols-6">
        <input className={`${inputClass} md:col-span-3`} placeholder="What needs to be done?" value={title} onChange={(e) => setTitle(e.target.value)} maxLength={160} aria-label="Task title" />
        <input className={`${inputClass} md:col-span-2`} type="datetime-local" value={dueAt} onChange={(e) => setDueAt(e.target.value)} aria-label="Deadline" />
        <select className={inputClass} value={priority} onChange={(e) => setPriority(e.target.value)} aria-label="Priority">
          {Object.entries(PRIORITY_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
        </select>
        <select className={`${inputClass} md:col-span-2`} value={ownerId} onChange={(e) => setOwnerId(e.target.value)} aria-label="Assign to">
          <option value="">Me ({me?.name ?? "—"})</option>
          {(members ?? []).filter((m) => m.id !== me?.id).map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
        </select>
        <select className={inputClass} value={repeat} onChange={(e) => setRepeat(e.target.value)} aria-label="Repeat">
          <option value="none">Does not repeat</option>
          <option value="daily">Every day</option>
          <option value="weekly">Every week</option>
          <option value="monthly">Every month</option>
        </select>
        <input className={inputClass} placeholder="Ticket ref (optional)" value={ticketRef} onChange={(e) => setTicketRef(e.target.value)} maxLength={40} aria-label="Ticket reference" />
        <input className={`${inputClass} md:col-span-6`} placeholder="Notes (optional)" value={notes} onChange={(e) => setNotes(e.target.value)} maxLength={2000} aria-label="Notes" />
      </div>
      {error && <p role="alert" className="mt-2 text-xs font-bold text-red-600">{error}</p>}
      <div className="mt-3">
        <button type="submit" disabled={create.isPending} className={toolbarButtonClass}>
          {create.isPending ? <Loader2 size={12} className="animate-spin" /> : <Plus size={12} />} Add task
        </button>
      </div>
    </form>
  );
}

function TaskRow({ t, open, onToggle, onPatch, onDelete, confirmingDelete, onCancelDelete, onRequestDelete, busy, canEdit, checked, onCheck }) {
  const doneCount = t.checklist.filter((c) => c.done).length;
  return (
    <Fragment>
      <tr className={t.state === "overdue" ? "bg-red-500/5" : ""}>
        <td className="px-2 py-2">
          <div className="flex items-center gap-1">
            {canEdit && <input type="checkbox" checked={Boolean(checked)} onChange={onCheck} aria-label={`Select ${t.title}`} />}
            <button type="button" onClick={onToggle} aria-label={open ? "Hide details" : "Show details"} className="text-muted-foreground">
              {open ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
            </button>
          </div>
        </td>
        <td className="px-3 py-2">
          <p className={`font-bold ${t.status === "done" ? "text-muted-foreground line-through" : ""}`}>{t.title}</p>
          <p className="text-[10px] text-muted-foreground tabular-nums">
            {t.ticketRef && <span className="mr-2">Ticket {t.ticketRef}</span>}
            {t.repeat !== "none" && <span className="mr-2 inline-flex items-center gap-0.5"><Repeat size={10} /> {t.repeat}</span>}
            {t.checklist.length > 0 && <span>{doneCount}/{t.checklist.length} steps</span>}
          </p>
        </td>
        <td className="px-3 py-2">{t.ownerName || "—"}</td>
        <td className="px-3 py-2">
          <StatusTag tone={PRIORITY_TONE[t.priority] ?? "neutral"} dot>{PRIORITY_LABEL[t.priority]}</StatusTag>
        </td>
        <td className="px-3 py-2 tabular-nums">
          <p>{when(t.dueAt)}</p>
          <StatusTag tone={STATE_TONE[t.state] ?? "neutral"} dot className="mt-0.5">{STATE_LABEL[t.state]}</StatusTag>
        </td>
        <td className="px-3 py-2">
          {canEdit ? (
            <select className={inputClass} value={t.status} disabled={busy} onChange={(e) => onPatch({ status: e.target.value })} aria-label={`Status of ${t.title}`}>
              {Object.entries(STATUS_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
            </select>
          ) : STATUS_LABEL[t.status]}
        </td>
        <td className="px-3 py-2">
          {canEdit && (
            <div className="flex flex-wrap items-center gap-1">
              {t.status !== "done" && (
                <button type="button" disabled={busy} onClick={() => onPatch({ status: "done" })} className={`${toolbarButtonClass} !px-2 !py-1 !text-[10px]`} title="Mark done">
                  <CheckCircle2 size={11} /> Done
                </button>
              )}
              {confirmingDelete ? (
                <>
                  <button type="button" disabled={busy} onClick={onDelete} className="rounded border border-destructive/40 bg-destructive px-2 py-1 text-[10px] font-bold text-destructive-foreground">
                    Confirm
                  </button>
                  <button type="button" disabled={busy} onClick={onCancelDelete} className="rounded border border-border px-2 py-1 text-[10px] font-semibold">
                    Cancel
                  </button>
                </>
              ) : (
                <button type="button" disabled={busy} onClick={onRequestDelete} className={`${toolbarButtonClass} !px-2 !py-1 !text-[10px]`} title="Delete">
                  <Trash2 size={11} />
                </button>
              )}
            </div>
          )}
        </td>
      </tr>
      {open && (
        <tr className="bg-muted/30">
          <td />
          <td colSpan={6} className="px-3 py-3">
            {t.notes && <p className="mb-2 whitespace-pre-wrap text-xs">{t.notes}</p>}
            <p className="mb-1 text-[10px] font-bold uppercase tracking-wide text-muted-foreground">Checklist</p>
            {t.checklist.map((c, i) => (
              <label key={i} className="flex items-center gap-2 py-0.5 text-xs">
                <input
                  type="checkbox"
                  checked={c.done}
                  disabled={!canEdit || busy}
                  onChange={() => onPatch({ checklist: t.checklist.map((x, j) => (j === i ? { ...x, done: !x.done } : x)) })}
                />
                <span className={c.done ? "text-muted-foreground line-through" : ""}>{c.text}</span>
              </label>
            ))}
            {canEdit && t.checklist.length < 30 && (
              <form
                className="mt-1 flex gap-2"
                onSubmit={(e) => {
                  e.preventDefault();
                  const input = e.currentTarget.elements.namedItem("step");
                  const text = String(input.value).trim();
                  if (!text) return;
                  onPatch({ checklist: [...t.checklist, { text, done: false }] });
                  input.value = "";
                }}
              >
                <input name="step" className={inputClass} placeholder="Add a step" maxLength={160} aria-label="New checklist step" />
                <button type="submit" className={toolbarButtonClass}>Add</button>
              </form>
            )}
            {canEdit && (
              <label className="mt-3 flex max-w-xs items-center gap-2 text-xs">
                <Clock size={12} /> Deadline
                <input
                  type="datetime-local"
                  className={inputClass}
                  defaultValue={toLocalInput(t.dueAt)}
                  onBlur={(e) => {
                    const v = e.target.value ? new Date(e.target.value).toISOString() : null;
                    if (v !== t.dueAt) onPatch({ dueAt: v });
                  }}
                />
              </label>
            )}
            <p className="mt-2 text-[10px] text-muted-foreground">Created by {t.createdByName} · {when(t.createdAt)}{t.completedAt ? ` · done ${when(t.completedAt)}` : ""}</p>
          </td>
        </tr>
      )}
    </Fragment>
  );
}

export default function TasksCenter() {
  const qc = useQueryClient();
  const me = useCurrentMember();
  const [scope, setScope] = useState("mine");
  const [status, setStatus] = useState("");
  const [q, setQ] = useState("");
  const [hideDone, setHideDone] = useState(true);
  const [open, setOpen] = useState(null);
  const [busyId, setBusyId] = useState(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState(null);
  const [error, setError] = useState("");
  const [doneAlert, setDoneAlert] = useState(null);

  const members = useQuery({ queryKey: ["tasks", "members"], queryFn: () => apiFetch("/team/members"), retry: false, staleTime: 60000 });
  const summary = useQuery({ queryKey: ["tasks", "summary"], queryFn: () => apiFetch("/tasks/summary"), refetchInterval: poll(20000) });
  const list = useQuery({
    queryKey: ["tasks", "list", scope, status, q],
    queryFn: () => apiFetch(`/tasks?scope=${scope}${status ? `&status=${status}` : ""}${q ? `&q=${encodeURIComponent(q)}` : ""}`),
    refetchInterval: poll(20000),
  });
  const refresh = () => { void qc.invalidateQueries({ queryKey: ["tasks"] }); };

  const patch = useMutation({
    mutationFn: ({ id, body }) => apiFetch(`/tasks/${id}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }),
    onMutate: ({ id }) => { setBusyId(id); setError(""); },
    onError: (e) => setError(e?.message || "Could not update the task."),
    // Completion alert: green = finished on time, yellow = finished after the deadline.
    onSuccess: (res, vars) => {
      if (vars?.body?.status === "done" && res?.title) {
        const late = Boolean(res.dueAt && Date.parse(res.dueAt) < Date.now());
        setDoneAlert({ late, title: res.title });
        window.setTimeout(() => setDoneAlert(null), 8000);
      }
    },
    onSettled: () => { setBusyId(null); refresh(); },
  });
  const del = useMutation({
    mutationFn: (id) => apiFetch(`/tasks/${id}`, { method: "DELETE" }),
    onMutate: (id) => { setBusyId(id); setError(""); },
    onError: (e) => setError(e?.message || "Could not delete the task."),
    onSettled: () => { setBusyId(null); refresh(); },
  });

  const rows = useMemo(() => (list.data ?? []).filter((t) => (hideDone && !status ? t.status !== "done" : true)), [list.data, hideDone, status]);
  const s = summary.data;
  const canEdit = (t) => Boolean(me?.isAdmin) || t.ownerId === me?.id || t.createdById === me?.id;
  const sortApi = useSort(rows, {
    title: (t) => t.title, owner: (t) => t.ownerName, priority: (t) => PRIORITY_RANK[t.priority] ?? 0,
    deadline: (t) => (t.dueAt ? Date.parse(t.dueAt) : null), status: (t) => t.status,
  }, { key: "deadline", dir: "asc" });
  const sel = useBulkSelect(rows.filter(canEdit).map((t) => t.id));
  const [bulkBusy, setBulkBusy] = useState(false);
  const views = useSavedViews("tasks");
  const deleteSelected = async (ids) => {
    setBulkBusy(true); setError("");
    const res = await Promise.allSettled(ids.map((id) => apiFetch(`/tasks/${id}`, { method: "DELETE" })));
    const failed = res.filter((r) => r.status === "rejected").length;
    if (failed) setError(`${failed} of ${ids.length} tasks could not be deleted.`);
    setBulkBusy(false); refresh();
  };
  const exportTasks = (ids) => downloadCsv("tasks", rows.filter((t) => !ids.length || ids.includes(t.id)).map((t) => ({ title: t.title, owner: t.ownerName, priority: t.priority, status: t.status, deadline: t.dueAt, ticket: t.ticketRef, repeat: t.repeat })));

  return (
    <div className="space-y-4">
      <NoticeBanner level={1} icon={ListChecks} title="Tasks" detail="Your to-dos and work assigned to you, with deadlines, steps and repeats." action={<button type="button" className={toolbarButtonClass} onClick={refresh} disabled={list.isFetching}>
          {list.isFetching ? <Loader2 size={12} className="animate-spin" /> : <RefreshCw size={12} />} Refresh
        </button>} />

      <HideShow id="summary" title="Summary" className="rounded-xl border border-border bg-card pb-3">
      <div className="grid grid-cols-2 gap-2 px-3 pt-3 md:grid-cols-5">
        <Stat label="Open" value={s?.open} />
        <Stat label="Overdue" value={s?.overdue} tone={s?.overdue ? "border-red-500/40 bg-red-500/10 text-red-700 dark:text-red-300" : undefined} />
        <Stat label="Due in 24 h" value={s?.dueSoon} tone={s?.dueSoon ? "border-amber-500/40 bg-amber-500/10 text-amber-700 dark:text-amber-300" : undefined} />
        <Stat label="Blocked" value={s?.blocked} />
        <Stat label="Done" value={s?.done} />
      </div>
      </HideShow>

      <HideShow id="new-task" title="Add a task" defaultOpen={false} className="rounded-xl border border-border bg-card pb-3">
        <div className="px-3 pt-3"><NewTask members={members.data} me={me} onCreated={refresh} /></div>
      </HideShow>

      <section className="rounded-xl border border-border bg-card" aria-label="Task list">
        <div className="flex flex-wrap items-center gap-2 border-b border-border px-4 py-3">
          <div role="tablist" className="flex gap-1">
            {[["mine", "Assigned to me"], ["created", "Created by me"], ...(me?.isAdmin ? [["all", "Everyone"]] : [])].map(([k, label]) => (
              <button key={k} type="button" role="tab" aria-selected={scope === k} onClick={() => setScope(k)}
                className={`rounded-full border px-3 py-1 text-[11px] font-bold ${scope === k ? "border-primary bg-primary/10 text-primary" : "border-border text-muted-foreground"}`}>{label}</button>
            ))}
          </div>
          <input className={`${inputClass} !w-48`} placeholder="Search tasks" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search tasks" />
          <select className={`${inputClass} !w-36`} value={status} onChange={(e) => setStatus(e.target.value)} aria-label="Filter by status">
            <option value="">All statuses</option>
            {Object.entries(STATUS_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </select>
          <label className="flex items-center gap-1 text-[11px] text-muted-foreground">
            <input type="checkbox" checked={hideDone} onChange={(e) => setHideDone(e.target.checked)} /> Hide finished
          </label>
          {(q || status) && <button type="button" className="text-[11px] underline" onClick={() => { setQ(""); setStatus(""); }}>Clear filters</button>}
        </div>
        <SavedViewsBar api={views} current={{ scope, status, q, hideDone }} onApply={(v) => { setScope(v.scope ?? "mine"); setStatus(v.status ?? ""); setQ(v.q ?? ""); setHideDone(v.hideDone ?? true); }} hasFilters={Boolean(q || status)} onClear={() => { setQ(""); setStatus(""); }} />
        <BulkBar sel={sel} total={rows.length} noun="tasks" busy={bulkBusy} onDelete={deleteSelected} onExport={exportTasks} />
        {error && <p role="alert" className="border-b border-border px-4 py-2 text-xs font-bold text-red-600"><AlertTriangle className="mr-1 inline" size={12} />{error}</p>}
        {doneAlert && (
          <p role="status" className={`border-b px-4 py-2 text-xs font-bold ${doneAlert.late ? "border-amber-500/40 bg-amber-500/10 text-amber-700 dark:text-amber-300" : "border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300"}`}>
            <CheckCircle2 className="mr-1 inline" size={12} />
            {doneAlert.late ? "Completed late: " : "Completed on time: "}{doneAlert.title}
            <button type="button" className="ml-3 underline" onClick={() => setDoneAlert(null)}>Dismiss</button>
          </p>
        )}
        <div className="overflow-x-auto">
          <table className="w-full min-w-[820px] text-left text-xs">
            <thead className="bg-muted/50 text-[10px] font-bold uppercase tracking-wide text-muted-foreground">
              <tr><th className="w-14 px-2 py-2" /><SortTh api={sortApi} k="title" className="px-3 py-2">Task</SortTh><SortTh api={sortApi} k="owner" className="px-3 py-2">Owner</SortTh><SortTh api={sortApi} k="priority" className="px-3 py-2">Priority</SortTh><SortTh api={sortApi} k="deadline" className="px-3 py-2">Deadline</SortTh><SortTh api={sortApi} k="status" className="px-3 py-2">Status</SortTh><th className="px-3 py-2">Actions</th></tr>
            </thead>
            <tbody className="divide-y divide-border">
              {list.isLoading && <tr><td colSpan={7} className="px-4 py-6 text-center text-muted-foreground"><Loader2 className="inline animate-spin" size={14} /> Loading…</td></tr>}
              {list.isError && <tr><td colSpan={7} className="px-4 py-6 text-center font-bold text-red-600" role="alert">Could not load tasks. <button type="button" className="underline" onClick={() => void list.refetch()}>Retry</button></td></tr>}
              {!list.isLoading && !list.isError && !rows.length && <tr><td colSpan={7} className="px-4 py-6 text-center text-muted-foreground">No tasks here. Add one above.</td></tr>}
              {sortApi.sorted.map((t) => (
                <TaskRow
                  key={t.id}
                  t={t}
                  open={open === t.id}
                  onToggle={() => setOpen(open === t.id ? null : t.id)}
                  onPatch={(body) => patch.mutate({ id: t.id, body })}
                  confirmingDelete={confirmDeleteId === t.id}
                  onRequestDelete={() => setConfirmDeleteId(t.id)}
                  onCancelDelete={() => setConfirmDeleteId(null)}
                  onDelete={() => { setConfirmDeleteId(null); del.mutate(t.id); }}
                  busy={busyId === t.id}
                  canEdit={canEdit(t)}
                  checked={sel.has(t.id)}
                  onCheck={() => sel.toggle(t.id)}
                />
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
