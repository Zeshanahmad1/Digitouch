// @ts-nocheck -- loosely typed API payloads (see the note at the top of src/App.tsx)
import { useEffect, useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Eye, EyeOff, Loader2, MessageSquare, Plus, RefreshCw, Trash2, X } from "lucide-react";
import { apiFetch } from "@/lib/api-fetch";
import { pruneSelection, toggleAll, toggleId } from "@/lib/selection";
import { useUndoDelete } from "@/components/ui-bits";
import { useCurrentMember } from "@/hooks/use-current-member";
import { poll } from "@/lib/poll";

const COLUMNS = [
  { key: "todo", label: "To do", dot: "bg-slate-400" },
  { key: "in_progress", label: "In progress", dot: "bg-blue-500" },
  { key: "blocked", label: "Blocked", dot: "bg-red-500" },
  { key: "done", label: "Done", dot: "bg-emerald-500" },
];
const TONE = { urgent: "bg-red-500/15 text-red-700 dark:text-red-300", high: "bg-amber-500/15 text-amber-700 dark:text-amber-300", medium: "bg-muted text-muted-foreground", low: "bg-muted text-muted-foreground" };
const field = "w-full rounded-md border bg-background px-2 py-1.5 text-sm outline-none focus:border-primary";
const toLocalInput = (iso) => {
  if (!iso) return "";
  const d = new Date(iso); const p = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
};
const readHidden = () => { try { return JSON.parse(localStorage.getItem("board-hidden-cols") || "[]"); } catch { return []; } };

/** Card detail: edit the task, tick the checklist, discuss in comments. */
function CardDialog({ id, onClose, onChanged, members }) {
  const qc = useQueryClient();
  const card = useQuery({ queryKey: ["board", "card", id], queryFn: async () => (await apiFetch("/tasks?scope=all").catch(() => apiFetch("/tasks?scope=mine"))).find((t) => t.id === id) });
  const t = card.data;
  const [form, setForm] = useState(null);
  const [comment, setComment] = useState("");
  const [err, setErr] = useState("");
  useEffect(() => { if (t && !form) setForm({ title: t.title, notes: t.notes, priority: t.priority, status: t.status, dueAt: toLocalInput(t.dueAt), ownerId: t.ownerId ?? "", checklist: t.checklist ?? [] }); }, [t]);
  const done = () => { qc.invalidateQueries({ queryKey: ["board"] }); qc.invalidateQueries({ queryKey: ["tasks"] }); onChanged?.(); };
  const save = useMutation({
    mutationFn: () => apiFetch(`/tasks/${id}`, { method: "PATCH", body: JSON.stringify({ ...form, ownerId: form.ownerId ? Number(form.ownerId) : null, dueAt: form.dueAt ? new Date(form.dueAt).toISOString() : null }) }),
    onSuccess: () => { setErr(""); done(); onClose(); },
    onError: (e) => setErr(e?.message || "Could not save."),
  });
  const post = useMutation({
    mutationFn: () => apiFetch(`/tasks/${id}/comments`, { method: "POST", body: JSON.stringify({ body: comment }) }),
    onSuccess: () => { setComment(""); setErr(""); qc.invalidateQueries({ queryKey: ["board", "card", id] }); },
    onError: (e) => setErr(e?.message || "Could not post the comment."),
  });
  useEffect(() => { const k = (e) => e.key === "Escape" && onClose(); window.addEventListener("keydown", k); return () => window.removeEventListener("keydown", k); }, []);
  return (
    <div className="fixed inset-0 z-[65] flex items-start justify-center overflow-y-auto bg-black/50 p-4" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div role="dialog" aria-label="Card details" className="w-full max-w-lg rounded-xl border bg-background shadow-2xl">
        <div className="flex items-center justify-between border-b px-4 py-2"><h2 className="text-sm font-semibold">Card details</h2><button type="button" aria-label="Close" onClick={onClose} className="rounded p-1 hover:bg-accent"><X className="h-4 w-4" /></button></div>
        {!form ? <div className="p-6 text-sm text-muted-foreground"><Loader2 className="mr-2 inline h-4 w-4 animate-spin" />Loading…</div> : (
          <div className="space-y-3 p-4">
            <input className={field + " font-medium"} value={form.title} maxLength={160} onChange={(e) => setForm({ ...form, title: e.target.value })} aria-label="Title" />
            <textarea className={field} rows={3} placeholder="Notes" value={form.notes} maxLength={2000} onChange={(e) => setForm({ ...form, notes: e.target.value })} />
            <div className="grid grid-cols-2 gap-2">
              <label className="text-xs">Status<select className={field} value={form.status} onChange={(e) => setForm({ ...form, status: e.target.value })}>{COLUMNS.map((c) => <option key={c.key} value={c.key}>{c.label}</option>)}</select></label>
              <label className="text-xs">Priority<select className={field} value={form.priority} onChange={(e) => setForm({ ...form, priority: e.target.value })}>{["low", "medium", "high", "urgent"].map((p) => <option key={p}>{p}</option>)}</select></label>
              <label className="text-xs">Due<input type="datetime-local" className={field} value={form.dueAt} onChange={(e) => setForm({ ...form, dueAt: e.target.value })} /></label>
              <label className="text-xs">Owner<select className={field} value={form.ownerId} onChange={(e) => setForm({ ...form, ownerId: e.target.value })}><option value="">Me</option>{(members ?? []).map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}</select></label>
            </div>
            <div>
              <p className="mb-1 text-xs font-semibold">Checklist {form.checklist.length ? `(${form.checklist.filter((c) => c.done).length}/${form.checklist.length})` : ""}</p>
              {form.checklist.map((c, i) => (
                <label key={i} className="flex items-center gap-2 py-0.5 text-sm"><input type="checkbox" checked={c.done} onChange={() => setForm({ ...form, checklist: form.checklist.map((x, j) => (j === i ? { ...x, done: !x.done } : x)) })} /><span className={c.done ? "line-through text-muted-foreground" : ""}>{c.text}</span></label>
              ))}
              <form className="mt-1 flex gap-1" onSubmit={(e) => { e.preventDefault(); const v = e.currentTarget.elements.item.value.trim(); if (v) { setForm({ ...form, checklist: [...form.checklist, { text: v.slice(0, 120), done: false }].slice(0, 30) }); e.currentTarget.reset(); } }}>
                <input name="item" className={field} placeholder="Add a checklist item" maxLength={120} /><button className="rounded-md border px-2 text-sm hover:bg-accent">Add</button>
              </form>
            </div>
            {err && <p className="text-xs text-red-600">{err}</p>}
            <div className="flex justify-end gap-2"><button type="button" onClick={onClose} className="rounded-md border px-3 py-1.5 text-sm hover:bg-accent">Cancel</button><button type="button" disabled={save.isPending || !form.title.trim()} onClick={() => save.mutate()} className="rounded-md bg-primary px-3 py-1.5 text-sm text-primary-foreground disabled:opacity-50">Save</button></div>
            <div className="border-t pt-3">
              <p className="mb-2 flex items-center gap-1 text-xs font-semibold"><MessageSquare className="h-3.5 w-3.5" /> Comments ({t?.comments?.length ?? 0})</p>
              <ul className="max-h-48 space-y-2 overflow-y-auto">
                {(t?.comments ?? []).map((c) => (
                  <li key={c.id} className="rounded-md bg-muted px-2.5 py-1.5 text-sm"><span className="mr-2 text-xs font-semibold">{String(c.byName).split(" ")[0]}</span><span className="text-[10px] text-muted-foreground">{new Date(c.at).toLocaleString([], { dateStyle: "short", timeStyle: "short" })}</span><p className="whitespace-pre-wrap break-words">{c.body}</p></li>
                ))}
                {!t?.comments?.length && <li className="text-xs text-muted-foreground">No comments yet.</li>}
              </ul>
              <form className="mt-2 flex gap-1" onSubmit={(e) => { e.preventDefault(); if (comment.trim()) post.mutate(); }}>
                <input className={field} placeholder="Write a comment…" maxLength={1000} value={comment} onChange={(e) => setComment(e.target.value)} /><button disabled={post.isPending || !comment.trim()} className="rounded-md bg-primary px-3 text-sm text-primary-foreground disabled:opacity-50">Post</button>
              </form>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

/** Trello-style board over the Tasks API. Drag cards, open one for details and comments, hide columns, select and delete with Undo. */
export default function BoardPage() {
  const qc = useQueryClient();
  const me = useCurrentMember();
  const [scope, setScope] = useState("mine");
  const [dragId, setDragId] = useState(null);
  const [over, setOver] = useState("");
  const [adding, setAdding] = useState("");
  const [title, setTitle] = useState("");
  const [search, setSearch] = useState("");
  const [prio, setPrio] = useState("");
  const [selected, setSelected] = useState([]);
  const [selectMode, setSelectMode] = useState(false);
  const [openId, setOpenId] = useState(null);
  const [hiddenCols, setHiddenCols] = useState(readHidden);
  const q = useQuery({ queryKey: ["board", scope], queryFn: () => apiFetch(`/tasks?scope=${scope}`), refetchInterval: poll(30000) });
  const members = useQuery({ queryKey: ["tasks", "members"], queryFn: () => apiFetch("/team/members"), retry: false, staleTime: 60000 });
  const refresh = () => { qc.invalidateQueries({ queryKey: ["board"] }); qc.invalidateQueries({ queryKey: ["tasks"] }); };
  const move = useMutation({ mutationFn: ({ id, status }) => apiFetch(`/tasks/${id}`, { method: "PATCH", body: JSON.stringify({ status }) }), onSettled: refresh });
  const add = useMutation({
    mutationFn: ({ status, title }) => apiFetch("/tasks", { method: "POST", body: JSON.stringify({ title, status }) }),
    onSuccess: () => { setTitle(""); setAdding(""); }, onSettled: refresh,
  });
  const undo = useUndoDelete(async (ids) => { await Promise.allSettled(ids.map((id) => apiFetch(`/tasks/${id}`, { method: "DELETE" }))); refresh(); });

  const all = Array.isArray(q.data) ? q.data : [];
  const list = useMemo(() => all
    .filter((t) => !undo.hidden.includes(t.id))
    .filter((t) => (prio ? t.priority === prio : true))
    .filter((t) => (search.trim() ? `${t.title} ${t.notes} ${t.ownerName}`.toLowerCase().includes(search.trim().toLowerCase()) : true)), [all, undo.hidden, prio, search]);
  const visibleIds = list.map((t) => t.id);
  useEffect(() => { setSelected((s) => pruneSelection(s, visibleIds)); }, [list.length]);
  const hideCol = (key) => setHiddenCols((h) => { const n = h.includes(key) ? h.filter((x) => x !== key) : [...h, key]; try { localStorage.setItem("board-hidden-cols", JSON.stringify(n)); } catch { /* ignore */ } return n; });
  const canDelete = (t) => t.createdById === me?.id || t.ownerId === me?.id || me?.isAdmin;

  const drop = (status) => {
    const id = dragId; setDragId(null); setOver("");
    const card = list.find((t) => t.id === id);
    if (card && card.status !== status) move.mutate({ id, status });
  };
  const deleteSelected = () => {
    const ids = selected.filter((id) => canDelete(list.find((t) => t.id === id) ?? {}));
    if (!ids.length) return;
    undo.schedule(ids, `${ids.length} card${ids.length > 1 ? "s" : ""} deleted`);
    setSelected([]);
  };

  return (
    <div className="space-y-3 p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h1 className="text-2xl font-semibold">Board</h1>
          <p className="text-sm text-muted-foreground">Drag cards, click one for details and comments. Same tasks as the Tasks page.</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search cards" aria-label="Search cards" className="w-36 rounded-md border bg-background px-2 py-1.5 text-sm outline-none focus:border-primary" />
          <select value={prio} onChange={(e) => setPrio(e.target.value)} aria-label="Priority filter" className="rounded-md border bg-background px-2 py-1.5 text-sm"><option value="">All priorities</option>{["urgent", "high", "medium", "low"].map((p) => <option key={p}>{p}</option>)}</select>
          <div className="inline-flex overflow-hidden rounded-md border text-sm">
            {[["mine", "Mine"], ["created", "I created"], ["all", "Everyone"]].map(([k, l]) => (
              <button key={k} type="button" onClick={() => setScope(k)} className={`px-3 py-1.5 ${scope === k ? "bg-primary text-primary-foreground" : "hover:bg-accent"}`}>{l}</button>
            ))}
          </div>
          <button type="button" onClick={() => { setSelectMode((v) => !v); setSelected([]); }} className={`rounded-md border px-3 py-1.5 text-sm ${selectMode ? "bg-primary text-primary-foreground" : "hover:bg-accent"}`}>Select</button>
          <button type="button" aria-label="Refresh" onClick={() => q.refetch()} className="rounded-md border p-2 hover:bg-accent"><RefreshCw className={`h-4 w-4 ${q.isFetching ? "animate-spin" : ""}`} /></button>
        </div>
      </div>

      {selectMode && (
        <div className="flex flex-wrap items-center gap-2 rounded-lg border bg-card px-3 py-2 text-sm">
          <span className="font-medium">{selected.length} selected</span>
          <button type="button" onClick={() => setSelected((s) => toggleAll(s, visibleIds))} className="rounded border px-2 py-1 text-xs hover:bg-accent">Select all</button>
          <button type="button" onClick={() => setSelected([])} disabled={!selected.length} className="rounded border px-2 py-1 text-xs hover:bg-accent disabled:opacity-50">Clear</button>
          <button type="button" onClick={deleteSelected} disabled={!selected.length} className="ml-auto flex items-center gap-1 rounded bg-red-600 px-2.5 py-1 text-xs font-semibold text-white disabled:opacity-50"><Trash2 className="h-3.5 w-3.5" /> Delete selected</button>
          <span className="w-full text-[11px] text-muted-foreground">Deleted cards can be restored with Undo for a few seconds.</span>
        </div>
      )}
      {hiddenCols.length > 0 && (
        <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">Hidden columns:
          {hiddenCols.map((k) => <button key={k} type="button" onClick={() => hideCol(k)} className="flex items-center gap-1 rounded-full border px-2 py-0.5 hover:bg-accent"><Eye className="h-3 w-3" /> Show {COLUMNS.find((c) => c.key === k)?.label}</button>)}
        </div>
      )}
      {q.isLoading && <div className="flex items-center gap-2 text-sm text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" /> Loading…</div>}
      {q.isError && <div className="rounded-md border border-red-500/40 bg-red-500/10 p-3 text-sm">{scope === "all" ? "Only management can see everyone's tasks." : "Could not load the board."}</div>}
      {move.isError && <div className="rounded-md border border-red-500/40 bg-red-500/10 p-2 text-xs">{String(move.error?.message ?? "Could not move the card.")}</div>}

      <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-4">
        {COLUMNS.filter((c) => !hiddenCols.includes(c.key)).map((col) => {
          const cards = list.filter((t) => t.status === col.key);
          return (
            <section key={col.key} onDragOver={(e) => { e.preventDefault(); setOver(col.key); }} onDragLeave={() => setOver((o) => (o === col.key ? "" : o))} onDrop={(e) => { e.preventDefault(); drop(col.key); }}
              className={`flex min-h-[12rem] flex-col rounded-2xl border bg-muted/30 p-2 transition ${over === col.key ? "border-primary bg-primary/5" : ""}`}>
              <header className="mb-2 flex items-center justify-between px-1">
                <span className="flex items-center gap-2 text-xs font-bold uppercase tracking-wide"><span className={`h-2 w-2 rounded-full ${col.dot}`} />{col.label}</span>
                <span className="flex items-center gap-1">
                  <span className="rounded-full bg-background px-2 text-xs tabular-nums">{cards.length}</span>
                  <button type="button" aria-label={`Hide ${col.label}`} title="Hide column" onClick={() => hideCol(col.key)} className="rounded p-1 text-muted-foreground hover:bg-accent"><EyeOff className="h-3.5 w-3.5" /></button>
                </span>
              </header>
              <div className="flex-1 space-y-2">
                {cards.map((t) => (
                  <article key={t.id} draggable={!selectMode} onDragStart={() => setDragId(t.id)} onDragEnd={() => { setDragId(null); setOver(""); }}
                    onClick={() => (selectMode ? setSelected((s) => toggleId(s, t.id)) : setOpenId(t.id))}
                    className={`clay-sm cursor-pointer border bg-card p-2.5 text-sm ${dragId === t.id ? "opacity-50" : ""} ${selected.includes(t.id) ? "ring-2 ring-primary" : ""}`}>
                    <div className="flex items-start gap-2">
                      {selectMode && <input type="checkbox" readOnly checked={selected.includes(t.id)} className="mt-1" aria-label="Select card" />}
                      <p className="flex-1 font-medium leading-snug">{t.title}</p>
                    </div>
                    <div className="mt-1.5 flex flex-wrap items-center gap-1.5 text-[11px]">
                      <span className={`rounded px-1.5 py-0.5 font-semibold ${TONE[t.priority] ?? TONE.medium}`}>{t.priority}</span>
                      {t.dueAt && <span className={t.state === "overdue" ? "font-semibold text-red-600" : "text-muted-foreground"}>{new Date(t.dueAt).toLocaleDateString()}</span>}
                      {t.checklist?.length > 0 && <span className="text-muted-foreground">☑ {t.checklist.filter((c) => c.done).length}/{t.checklist.length}</span>}
                      {t.comments?.length > 0 && <span className="text-muted-foreground">💬 {t.comments.length}</span>}
                      {t.ownerName && <span className="ml-auto truncate text-muted-foreground">{String(t.ownerName).split(" ")[0]}</span>}
                    </div>
                    {!selectMode && (
                      <div className="mt-1.5 flex gap-1 md:hidden" onClick={(e) => e.stopPropagation()}>
                        {COLUMNS.filter((c) => c.key !== col.key).map((c) => <button key={c.key} type="button" onClick={() => move.mutate({ id: t.id, status: c.key })} className="rounded border px-1.5 py-0.5 text-[10px] hover:bg-accent">→ {c.label}</button>)}
                      </div>
                    )}
                  </article>
                ))}
              </div>
              {adding === col.key ? (
                <form className="mt-2 flex gap-1" onSubmit={(e) => { e.preventDefault(); if (title.trim()) add.mutate({ status: col.key, title: title.trim() }); }}>
                  <input autoFocus value={title} onChange={(e) => setTitle(e.target.value)} onKeyDown={(e) => e.key === "Escape" && setAdding("")} maxLength={160} placeholder="Card title" className="min-w-0 flex-1 rounded-md border bg-background px-2 py-1 text-sm outline-none focus:border-primary" />
                  <button type="submit" disabled={add.isPending || !title.trim()} className="rounded-md bg-primary px-2 text-sm text-primary-foreground disabled:opacity-50">Add</button>
                </form>
              ) : (
                <button type="button" onClick={() => { setAdding(col.key); setTitle(""); }} className="mt-2 flex items-center gap-1 rounded-md px-2 py-1 text-left text-xs text-muted-foreground hover:bg-accent"><Plus className="h-3.5 w-3.5" /> Add card</button>
              )}
            </section>
          );
        })}
      </div>
      {openId && <CardDialog id={openId} members={members.data} onClose={() => setOpenId(null)} onChanged={refresh} />}
      {undo.view}
    </div>
  );
}
