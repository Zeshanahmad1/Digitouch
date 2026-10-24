// @ts-nocheck -- loosely typed API payloads
import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { AlertTriangle, BookOpen, Check } from "lucide-react";
import { apiFetch } from "@/lib/api-fetch";

const tone: Record<string, string> = {
  P1: "bg-red-500/15 text-red-600 dark:text-red-300 border-red-500/40",
  P2: "bg-orange-500/15 text-orange-600 dark:text-orange-300 border-orange-500/40",
  P3: "bg-amber-500/15 text-amber-700 dark:text-amber-300 border-amber-500/40",
  P4: "bg-muted text-muted-foreground border-border",
};

/** Live NMS alarms. `compact` hides the panel when nothing is firing (used on the notice board). */
export default function AlarmsPanel({ compact = false }: { compact?: boolean }) {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ["noc-alarms"], queryFn: () => apiFetch<any>("/v1/alarms"), refetchInterval: 10000, retry: 1 });
  const [openRb, setOpenRb] = useState<number | null>(null);
  // Alarms hidden by planned work, and alarms grouped under another alarm, are not listed as separate problems.
  const firing = (q.data?.alarms ?? []).filter((a: any) => a.status === "firing" && !a.suppressed && !a.groupId);
  if (q.isError) return compact ? null : <p role="alert" className="text-xs text-destructive">Could not load alarms.</p>;
  if (compact && !firing.length) return null;
  const ack = async (id: number) => { try { await apiFetch(`/v1/alarms/${id}/ack`, { method: "POST", body: "{}" }); } finally { void qc.invalidateQueries({ queryKey: ["noc-alarms"] }); } };

  return (
    <section className="rounded-lg border border-border bg-card" aria-label="Live alarms">
      <div className="flex items-center justify-between border-b border-border px-4 py-3">
        <h3 className="flex items-center gap-2 text-sm font-extrabold"><AlertTriangle size={15} className="text-primary" /> Live alarms</h3>
        <span className="font-mono text-[10px] text-muted-foreground">{q.data ? `${q.data.counts.firing} firing · ${q.data.counts.p1} P1${q.data.counts.plannedWork ? ` · ${q.data.counts.plannedWork} in planned work` : ""}` : "…"}</span>
      </div>
      {!firing.length ? (
        <p className="px-4 py-5 text-center text-xs text-muted-foreground">{q.isLoading ? "Loading…" : "No active alarms. Connect Zabbix, Grafana, Prometheus, PRTG or SolarWinds to the alarm webhook."}</p>
      ) : (
        <ul className="divide-y divide-border">
          {firing.slice(0, 12).map((a: any) => (
            <li key={a.id} className="flex flex-wrap items-center gap-3 px-4 py-3 text-xs">
              <span className={`rounded-md border px-2 py-0.5 font-mono text-[10px] font-extrabold ${tone[a.severity] ?? tone.P4}`}>{a.severity}</span>
              <div className="min-w-0 flex-1">
                <p className="truncate font-bold">{a.host || "unknown host"}</p>
                <p className="truncate text-muted-foreground">{a.summary}</p>
                {a.relatedCount ? <p className="text-[10px] text-muted-foreground">+{a.relatedCount} related alarm{a.relatedCount === 1 ? "" : "s"} from the same site (one ticket)</p> : null}
                {a.runbook && openRb === a.id && (
                  <div className="mt-2 rounded-md border border-border bg-muted/40 p-2">
                    <p className="text-[11px] font-extrabold">{a.runbook.title}</p>
                    <ol className="ml-4 list-decimal space-y-1 pt-1 text-[11px]">{a.runbook.steps.map((st: string, i: number) => <li key={i}>{st}</li>)}</ol>
                  </div>
                )}
              </div>
              {a.runbook && <button type="button" onClick={() => setOpenRb(openRb === a.id ? null : a.id)} className="inline-flex items-center gap-1 rounded-md border border-border px-2 py-1 text-[10px] font-extrabold hover:bg-muted"><BookOpen size={11} /> Runbook</button>}
              <span className="font-mono text-[10px] text-muted-foreground">{a.source}</span>
              {a.ackBy ? <span className="text-[10px] text-muted-foreground">ack · {a.ackBy}</span> : (
                <button type="button" onClick={() => void ack(a.id)} className="inline-flex items-center gap-1 rounded-md border border-border px-2 py-1 text-[10px] font-extrabold hover:bg-muted"><Check size={11} /> Acknowledge</button>
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
