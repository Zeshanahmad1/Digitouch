// @ts-nocheck -- loosely typed API payloads
import { useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { apiFetch } from "@/lib/api-fetch";
import { useCurrentMember } from "@/hooks/use-current-member";
import { toolbarButtonClass } from "@/components/toolbar-bits";

const STATE: Record<string, { label: string; cls: string }> = {
  healthy: { label: "Healthy", cls: "border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300" },
  degraded: { label: "Degraded", cls: "border-amber-500/40 bg-amber-500/10 text-amber-700 dark:text-amber-300" },
  down: { label: "Down", cls: "border-red-500/40 bg-red-500/10 text-red-700 dark:text-red-300" },
  unknown: { label: "Unknown", cls: "border-border bg-muted text-muted-foreground" },
  "not-configured": { label: "Not configured", cls: "border-border bg-muted text-muted-foreground" },
};
const Pill = ({ s }: { s: string }) => <span className={`rounded-md border px-2 py-0.5 text-[10px] font-extrabold uppercase tracking-wide ${(STATE[s] ?? STATE.unknown).cls}`}>{(STATE[s] ?? STATE.unknown).label}</span>;

/** Minimal accessible SVG line/bar charts (no chart library, no invented data). */
function Chart({ points, lines, bars, unit, label }: { points: any[]; lines?: Array<{ key: string; color: string; name: string }>; bars?: { key: string; color: string; name: string }; unit: string; label: string }) {
  const W = 640, H = 120, P = 24;
  const vals = points.flatMap((p) => [...(lines ?? []).map((l) => p[l.key]), ...(bars ? [p[bars.key]] : [])]);
  const max = Math.max(1, ...vals);
  const x = (i: number) => P + (points.length <= 1 ? 0 : (i * (W - P * 2)) / (points.length - 1));
  const y = (v: number) => H - P - (v / max) * (H - P * 2);
  const has = points.some((p) => p.count > 0);
  return (
    <figure className="m-0">
      <figcaption className="mb-1 flex items-center justify-between text-[11px] font-bold"><span>{label}</span><span className="font-mono text-muted-foreground">max {Math.round(max * 10) / 10}{unit}</span></figcaption>
      {!has ? <p className="rounded-md bg-muted/40 px-3 py-6 text-center text-xs text-muted-foreground">No requests in this window yet.</p> : (
        <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={label} className="h-32 w-full">
          <line x1={P} y1={H - P} x2={W - P} y2={H - P} stroke="currentColor" opacity="0.2" />
          {bars && points.map((p, i) => <rect key={i} x={x(i) - 2} y={y(p[bars.key])} width={Math.max(2, (W - P * 2) / Math.max(points.length, 1) - 2)} height={H - P - y(p[bars.key])} fill={bars.color} opacity="0.8" />)}
          {(lines ?? []).map((l) => <polyline key={l.key} fill="none" stroke={l.color} strokeWidth="2" points={points.map((p, i) => `${x(i)},${y(p[l.key])}`).join(" ")} />)}
        </svg>
      )}
      <div className="mt-1 flex gap-3 text-[10px] text-muted-foreground">{(lines ?? []).map((l) => <span key={l.key}><span style={{ color: l.color }}>●</span> {l.name}</span>)}{bars && <span><span style={{ color: bars.color }}>●</span> {bars.name}</span>}</div>
    </figure>
  );
}

/** Live API + database health from real request telemetry, with configurable thresholds. */
export default function TelemetryPanel() {
  const me = useCurrentMember();
  const qc = useQueryClient();
  const [minutes, setMinutes] = useState(60);
  const q = useQuery({ queryKey: ["telemetry", minutes], queryFn: () => apiFetch<any>(`/v1/telemetry?minutes=${minutes}`), refetchInterval: 15000, retry: 1 });
  const inbox = useQuery({ queryKey: ["telemetry-inbox"], queryFn: () => apiFetch<any>("/support/inbox/status"), refetchInterval: 30000, retry: 1 });
  const canEdit = me?.role === "superadmin";
  const [form, setForm] = useState<any>(null);
  useEffect(() => { if (q.data?.thresholds && !form) setForm(q.data.thresholds); }, [q.data]);
  const save = useMutation({
    mutationFn: () => apiFetch<any>("/v1/telemetry/thresholds", { method: "PUT", body: JSON.stringify(form) }),
    onSuccess: (t) => { setForm(t); void qc.invalidateQueries({ queryKey: ["telemetry"] }); },
  });
  const d = q.data;
  const field = (key: string, label: string, unit: string) => (
    <label key={key} className="text-[11px] font-bold">{label}
      <span className="mt-1 flex items-center gap-1"><input type="number" min="0" step="any" disabled={!canEdit} value={form?.[key] ?? ""} onChange={(e) => setForm((f: any) => ({ ...f, [key]: e.target.value === "" ? "" : Number(e.target.value) }))} className="w-24 rounded-md border border-input bg-background px-2 py-1 text-xs" /><span className="font-normal text-muted-foreground">{unit}</span></span>
    </label>
  );

  return (
    <section className="rounded-lg border border-border bg-card" aria-label="Live service health">
      <div className="flex flex-wrap items-center gap-2 border-b border-border px-4 py-3">
        <h3 className="mr-auto text-sm font-extrabold">Live service health</h3>
        <select aria-label="Time range" className="rounded-md border border-input bg-background px-2 py-1.5 text-xs" value={minutes} onChange={(e) => setMinutes(Number(e.target.value))}><option value="15">Last 15 minutes</option><option value="60">Last hour</option><option value="360">Last 6 hours</option></select>
        <button type="button" className={toolbarButtonClass} onClick={() => void q.refetch()}>Refresh</button>
      </div>
      {q.isError ? <p role="alert" className="px-4 py-5 text-xs text-destructive">Could not load telemetry. <button type="button" className="underline" onClick={() => void q.refetch()}>Retry</button></p>
        : !d ? <p role="status" className="px-4 py-5 text-xs text-muted-foreground">Loading…</p> : (
        <div className="space-y-5 p-4">
          <div className="grid gap-3 md:grid-cols-3">
            <div className="rounded-lg border border-border p-3"><div className="flex items-center justify-between"><strong className="text-xs">Application API</strong><Pill s={d.api.state} /></div>
              <p className="mt-2 text-[11px] text-muted-foreground">{d.api.summary.requests} requests · p95 {d.api.summary.p95} ms · errors {d.api.summary.errorRatePct}%</p>
              {d.api.reasons.map((r: string) => <p key={r} className="mt-1 text-[11px]">{r}</p>)}</div>
            <div className="rounded-lg border border-border p-3"><div className="flex items-center justify-between"><strong className="text-xs">Database</strong><Pill s={d.database.state} /></div>
              <p className="mt-2 text-[11px] text-muted-foreground">{d.database.last ? `Last check ${d.database.last.ms} ms at ${new Date(d.database.last.t).toLocaleTimeString()}` : "First check runs within a minute."}</p>
              {d.database.reasons.map((r: string) => <p key={r} className="mt-1 text-[11px]">{r}</p>)}</div>
            <div className="rounded-lg border border-border p-3"><div className="flex items-center justify-between"><strong className="text-xs">Support inbox (email)</strong><Pill s={inbox.data ? (inbox.data.connected ? "healthy" : "not-configured") : "unknown"} /></div>
              <p className="mt-2 text-[11px] text-muted-foreground">{inbox.data ? (inbox.data.connected ? `${inbox.data.provider ?? "Mailbox"} connected` : "Not configured: connect it in Support > Email settings.") : "Status unavailable."}</p></div>
          </div>
          <Chart points={d.api.series} lines={[{ key: "p50", color: "#3b82f6", name: "p50 latency" }, { key: "p95", color: "#f59e0b", name: "p95 latency" }]} unit=" ms" label="API latency per minute" />
          <Chart points={d.api.series} bars={{ key: "errorRatePct", color: "#ef4444", name: "5xx error rate" }} unit="%" label="Error rate per minute" />
          <p className="text-[11px] text-muted-foreground">Measured from this app's own requests since {new Date(d.startedAt).toLocaleString()}. Kept in memory for {d.retentionMinutes / 60} hours and cleared when the app restarts. Only server errors (5xx) count as errors. A sustained Degraded or Down state raises an alarm automatically.</p>
          <div>
            <h4 className="mb-2 text-xs font-extrabold">Thresholds {canEdit ? "" : "(view only; the Cloud Administrator can change them)"}</h4>
            {form && (<>
              <div className="flex flex-wrap gap-4">{field("latencyDegradedMs", "Latency warning (p95)", "ms")}{field("latencyDownMs", "Latency down (p95)", "ms")}{field("errorRateDegradedPct", "Error warning", "%")}{field("errorRateDownPct", "Error down", "%")}{field("dbDegradedMs", "DB warning", "ms")}{field("minSamples", "Min requests", "")}</div>
              {canEdit && <div className="mt-3 flex items-center gap-3"><button type="button" disabled={save.isPending || JSON.stringify(form) === JSON.stringify(d.thresholds)} onClick={() => save.mutate()} className="rounded-md bg-primary px-3 py-2 text-xs font-extrabold text-primary-foreground disabled:opacity-50">{save.isPending ? "Saving…" : "Save thresholds"}</button>{save.isError && <span role="alert" className="text-xs font-bold text-destructive">{save.error.message}</span>}</div>}
            </>)}
          </div>
        </div>
      )}
    </section>
  );
}
