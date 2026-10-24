// @ts-nocheck -- loosely typed API payloads (see the note at the top of src/App.tsx)
import { Panel } from "@/components/page-tools";
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useLocation } from "wouter";
import { Loader2, RefreshCw } from "lucide-react";
import { apiFetch } from "@/lib/api-fetch";
import { poll } from "@/lib/poll";

const RANGES = [7, 14, 30, 90];

function Change({ pct, goodWhenDown = true }: { pct: number | null; goodWhenDown?: boolean }) {
  if (pct === null) return <span className="text-xs text-muted-foreground">no earlier data</span>;
  if (pct === 0) return <span className="text-xs text-muted-foreground">no change</span>;
  const good = goodWhenDown ? pct < 0 : pct > 0;
  return <span className={`text-xs font-medium ${good ? "text-emerald-600" : "text-red-600"}`}>{pct > 0 ? "▲" : "▼"} {Math.abs(pct)}% vs previous period</span>;
}

function Stat({ label, value, children }) {
  return (
    <div className="rounded-lg border bg-card p-4">
      <div className="text-xs uppercase tracking-wide text-muted-foreground">{label}</div>
      <div className="mt-1 text-3xl font-semibold">{value}</div>
      <div className="mt-1">{children}</div>
    </div>
  );
}

export default function InsightsPage() {
  const [days, setDays] = useState(7);
  const [, setLocation] = useLocation();
  const q = useQuery({ queryKey: ["insights", days], queryFn: () => apiFetch(`/insights?days=${days}`), refetchInterval: poll(120_000) });
  const d = q.data;
  const max = Math.max(1, ...(d?.daily ?? []).map((x) => x.count));

  return (
    <div className="mx-auto max-w-5xl space-y-5 p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h1 className="text-2xl font-semibold">Insights</h1>
          <p className="text-sm text-muted-foreground">{d?.scope === "mine" ? "Your assigned tickets" : "All tickets and complaints"}, compared with the period before.</p>
        </div>
        <div className="flex items-center gap-2">
          <div className="inline-flex overflow-hidden rounded-md border">
            {RANGES.map((r) => (
              <button key={r} type="button" onClick={() => setDays(r)} className={`px-3 py-1.5 text-sm ${days === r ? "bg-primary text-primary-foreground" : "hover:bg-accent"}`}>{r}d</button>
            ))}
          </div>
          <button type="button" onClick={() => q.refetch()} aria-label="Refresh" className="rounded-md border p-2 hover:bg-accent"><RefreshCw className={`h-4 w-4 ${q.isFetching ? "animate-spin" : ""}`} /></button>
        </div>
      </div>

      {q.isLoading && <div className="flex items-center gap-2 text-sm text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" /> Loading…</div>}
      {q.isError && <div className="rounded-md border border-red-500/40 bg-red-500/10 p-3 text-sm">Could not load insights. <button className="underline" onClick={() => q.refetch()}>Retry</button></div>}

      {d && (
        <>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <Stat label="New tickets" value={d.current.created}><Change pct={d.change.created} goodWhenDown /></Stat>
            <Stat label="Urgent / high" value={d.current.urgent}><Change pct={d.change.urgent} goodWhenDown /></Stat>
            <Stat label="Still open" value={d.current.stillOpen}><span className="text-xs text-muted-foreground">of the new ones</span></Stat>
            <Stat label="Overdue now" value={d.current.overdue}>
              <button type="button" onClick={() => setLocation("/tickets")} className="text-xs text-primary underline">Open tickets</button>
            </Stat>
          </div>

          <Panel id="daily" className="rounded-lg border bg-card p-4" title="New tickets per day">
            <div className="flex h-32 items-end gap-1" role="img" aria-label="Tickets per day">
              {d.daily.map((x) => (
                <div key={x.day} className="flex flex-1 flex-col items-center justify-end" title={`${x.day}: ${x.count}`}>
                  <div className="w-full rounded-t bg-primary/70" style={{ height: `${(x.count / max) * 100}%`, minHeight: x.count ? 3 : 0 }} />
                </div>
              ))}
            </div>
            <div className="mt-1 flex justify-between text-[10px] text-muted-foreground"><span>{d.daily[0]?.day}</span><span>{d.daily[d.daily.length - 1]?.day}</span></div>
          </Panel>

          <div className="grid gap-4 md:grid-cols-2">
            <Panel id="categories" className="rounded-lg border bg-card p-4" title="Top categories">
              {d.topCategories.length === 0 ? <p className="text-sm text-muted-foreground">No tickets in this period.</p> : (
                <ul className="space-y-1.5">
                  {d.topCategories.map((c) => (
                    <li key={c.name} className="flex items-center gap-2 text-sm">
                      <span className="w-32 truncate">{c.name}</span>
                      <div className="h-2 flex-1 rounded bg-muted"><div className="h-2 rounded bg-primary" style={{ width: `${(c.count / d.topCategories[0].count) * 100}%` }} /></div>
                      <span className="w-6 text-right tabular-nums">{c.count}</span>
                    </li>
                  ))}
                </ul>
              )}
            </Panel>
            <Panel id="repeat" className="rounded-lg border bg-card p-4" title="Repeat customers (3+ tickets)">
              {d.repeatRequesters.length === 0 ? <p className="text-sm text-muted-foreground">Nobody has raised three or more in this period.</p> : (
                <ul className="space-y-1.5">
                  {d.repeatRequesters.map((c) => (
                    <li key={c.name} className="flex justify-between text-sm"><span className="truncate">{c.name}</span><span className="tabular-nums font-medium">{c.count}</span></li>
                  ))}
                </ul>
              )}
            </Panel>
          </div>
        </>
      )}
    </div>
  );
}
