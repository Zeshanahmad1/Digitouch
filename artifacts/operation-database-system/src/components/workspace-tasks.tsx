// @ts-nocheck -- loosely typed API payloads (see the note at the top of src/App.tsx)
/**
 * "My tasks" inside the Workspace: every signed-in person (NOC agent up to the CEO) can add a task for themselves and mark their own tasks done here.
 * Uses the existing /tasks API (the same records as the Tasks page). Finishing a task sends the owner a green (on time) or yellow (late) alert.
 */
import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "wouter";
import { apiFetch } from "@/lib/api-fetch";
import { poll } from "@/lib/poll";

const card = "rounded-xl border border-border bg-card";
const TONE = { overdue: "text-red-600", due_soon: "text-yellow-600" };

export default function WorkspaceTasks() {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ["ws", "my-tasks"], queryFn: () => apiFetch<any>("/tasks?scope=mine"), refetchInterval: poll(30000), retry: 1 });
  const [title, setTitle] = useState("");
  const [dueAt, setDueAt] = useState("");
  const [priority, setPriority] = useState("medium");
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const refresh = () => { qc.invalidateQueries({ queryKey: ["ws", "my-tasks"] }); qc.invalidateQueries({ queryKey: ["tasks"] }); qc.invalidateQueries({ queryKey: ["notifications"] }); };
  const add = useMutation({
    mutationFn: () => apiFetch("/tasks", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ title, priority, dueAt: dueAt ? new Date(dueAt).toISOString() : null }) }),
    onSuccess: () => { setTitle(""); setDueAt(""); setMsg({ ok: true, text: "Task added." }); refresh(); },
    onError: (e: any) => setMsg({ ok: false, text: e?.message || "The task could not be saved." }),
  });
  const done = useMutation({
    mutationFn: (id: number) => apiFetch(`/tasks/${id}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ status: "done" }) }),
    onSuccess: () => { setMsg({ ok: true, text: "Marked done. You were sent an alert." }); refresh(); },
    onError: (e: any) => setMsg({ ok: false, text: e?.message || "That could not be saved." }),
  });
  const list = (Array.isArray(q.data) ? q.data : q.data?.tasks ?? []).filter((t: any) => t.status !== "done" && t.status !== "cancelled");
  return (
    <section className={card} aria-label="My tasks">
      <div className="flex items-center justify-between border-b border-border px-4 py-3">
        <h2 className="text-sm font-extrabold">My tasks <span className="ml-1 font-mono text-xs text-muted-foreground">{list.length}</span></h2>
        <Link href="/tasks" className="text-xs font-bold text-primary">All tasks</Link>
      </div>
      <form className="flex flex-wrap items-end gap-2 border-b border-border px-4 py-3" onSubmit={(e) => { e.preventDefault(); setMsg(null); if (!title.trim()) return setMsg({ ok: false, text: "Write what needs to be done." }); add.mutate(); }}>
        <label className="grow text-[11px] font-bold">New task for me<input className="mt-0.5 w-full rounded-md border border-border bg-background px-2 py-1.5 text-xs" value={title} onChange={(e) => setTitle(e.target.value)} maxLength={200} placeholder="What do you need to do?" /></label>
        <label className="text-[11px] font-bold">Due<input type="datetime-local" className="mt-0.5 block rounded-md border border-border bg-background px-2 py-1.5 text-xs" value={dueAt} onChange={(e) => setDueAt(e.target.value)} /></label>
        <label className="text-[11px] font-bold">Priority<select className="mt-0.5 block rounded-md border border-border bg-background px-2 py-1.5 text-xs" value={priority} onChange={(e) => setPriority(e.target.value)}><option value="low">Low</option><option value="medium">Medium</option><option value="high">High</option></select></label>
        <button type="submit" disabled={add.isPending} className="rounded-md bg-primary px-3 py-1.5 text-xs font-bold text-primary-foreground">{add.isPending ? "Adding…" : "Add task"}</button>
      </form>
      {msg && <p role={msg.ok ? "status" : "alert"} className={`px-4 pt-2 text-xs ${msg.ok ? "text-green-600" : "text-red-600"}`}>{msg.text}</p>}
      {q.isError && <p className="px-4 py-3 text-xs text-red-600" role="alert">Your tasks could not be loaded.</p>}
      {!q.isError && list.length === 0 && <p className="px-4 py-6 text-center text-xs text-muted-foreground">{q.isLoading ? "Loading…" : "You have no open tasks. Add one above."}</p>}
      <ul className="divide-y divide-border">
        {list.slice(0, 8).map((t: any) => (
          <li key={t.id} className="flex items-center justify-between gap-3 px-4 py-2.5 text-xs">
            <span className="min-w-0"><strong className="block truncate">{t.title}</strong><span className={`text-[11px] ${TONE[t.state] ?? "text-muted-foreground"}`}>{t.dueAt ? `Due ${new Date(t.dueAt).toLocaleString()}` : "No due time"}{t.state === "overdue" ? " · overdue" : ""} · {t.priority}</span></span>
            <button type="button" disabled={done.isPending} onClick={() => done.mutate(t.id)} className="shrink-0 rounded-md border border-border px-2 py-1 text-[11px] font-bold hover:bg-muted">Mark done</button>
          </li>
        ))}
      </ul>
    </section>
  );
}
