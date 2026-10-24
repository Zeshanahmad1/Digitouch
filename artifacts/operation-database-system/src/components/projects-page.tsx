// @ts-nocheck -- loosely typed API payloads (see the note at the top of src/App.tsx)
import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useLocation } from "wouter";
import { ChevronDown, ChevronRight, Loader2, RefreshCw } from "lucide-react";
import { apiFetch } from "@/lib/api-fetch";
import { poll } from "@/lib/poll";

/** Asana-style projects: tasks grouped by their first tag (no tag = "General"), with progress per project. */
export default function ProjectsPage() {
  const [, setLocation] = useLocation();
  const [scope, setScope] = useState("mine");
  const [openKeys, setOpenKeys] = useState({});
  const q = useQuery({ queryKey: ["projects", scope], queryFn: () => apiFetch(`/tasks?scope=${scope}`), refetchInterval: poll(60000) });
  const projects = useMemo(() => {
    const map = new Map();
    for (const t of Array.isArray(q.data) ? q.data : []) {
      const name = (t.tags?.[0] || "General").trim() || "General";
      if (!map.has(name)) map.set(name, []);
      map.get(name).push(t);
    }
    return [...map.entries()].map(([name, tasks]) => {
      const done = tasks.filter((t) => t.status === "done").length;
      return { name, tasks, done, overdue: tasks.filter((t) => t.state === "overdue").length, pct: Math.round((done / tasks.length) * 100) };
    }).sort((a, b) => a.pct - b.pct || b.tasks.length - a.tasks.length);
  }, [q.data]);

  return (
    <div className="mx-auto max-w-4xl space-y-4 p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h1 className="text-2xl font-semibold">Projects</h1>
          <p className="text-sm text-muted-foreground">Tasks grouped by their first tag. Add a tag like “Network upgrade” to a task to put it in that project.</p>
        </div>
        <div className="flex items-center gap-2">
          <div className="inline-flex overflow-hidden rounded-md border text-sm">
            {[["mine", "Mine"], ["all", "Everyone"]].map(([k, l]) => (
              <button key={k} type="button" onClick={() => setScope(k)} className={`px-3 py-1.5 ${scope === k ? "bg-primary text-primary-foreground" : "hover:bg-accent"}`}>{l}</button>
            ))}
          </div>
          <button type="button" aria-label="Refresh" onClick={() => q.refetch()} className="rounded-md border p-2 hover:bg-accent"><RefreshCw className={`h-4 w-4 ${q.isFetching ? "animate-spin" : ""}`} /></button>
        </div>
      </div>
      {q.isLoading && <div className="flex items-center gap-2 text-sm text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" /> Loading…</div>}
      {q.isError && <div className="rounded-md border border-red-500/40 bg-red-500/10 p-3 text-sm">{scope === "all" ? "Only management can see everyone's tasks." : "Could not load projects."}</div>}
      {q.data && projects.length === 0 && <p className="text-sm text-muted-foreground">No tasks yet. Create one on the <button className="underline" onClick={() => setLocation("/tasks")}>Tasks page</button>.</p>}
      <div className="space-y-2">
        {projects.map((p) => {
          const open = openKeys[p.name] ?? false;
          return (
            <section key={p.name} className="rounded-lg border bg-card">
              <button type="button" onClick={() => setOpenKeys((o) => ({ ...o, [p.name]: !open }))} className="flex w-full items-center gap-3 p-3 text-left">
                {open ? <ChevronDown className="h-4 w-4" /> : <ChevronRight className="h-4 w-4" />}
                <span className="flex-1 truncate font-medium">{p.name}</span>
                {p.overdue > 0 && <span className="rounded bg-red-500/15 px-1.5 text-xs font-semibold text-red-700 dark:text-red-300">{p.overdue} overdue</span>}
                <span className="text-xs text-muted-foreground">{p.done}/{p.tasks.length}</span>
                <span className="hidden h-2 w-28 rounded bg-muted sm:block"><span className="block h-2 rounded bg-primary" style={{ width: `${p.pct}%` }} /></span>
                <span className="w-9 text-right text-xs tabular-nums">{p.pct}%</span>
              </button>
              {open && (
                <ul className="divide-y border-t">
                  {p.tasks.map((t) => (
                    <li key={t.id} className="flex items-center gap-2 px-4 py-2 text-sm">
                      <span className={`h-2 w-2 rounded-full ${t.status === "done" ? "bg-emerald-500" : t.status === "blocked" ? "bg-red-500" : t.status === "in_progress" ? "bg-blue-500" : "bg-slate-400"}`} />
                      <span className={`flex-1 truncate ${t.status === "done" ? "text-muted-foreground line-through" : ""}`}>{t.title}</span>
                      <span className="text-xs text-muted-foreground">{String(t.ownerName ?? "").split(" ")[0]}</span>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          );
        })}
      </div>
    </div>
  );
}
