// @ts-nocheck -- loosely typed API payloads (see the note at the top of src/App.tsx)
import { downloadStyledRows } from "@/lib/styled-export";
import { BulkBar, SortTh, downloadCsv, useBulkSelect, useHidden, useSort } from "@/components/page-tools";
import { Fragment, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Check, ChevronDown, ChevronRight, Loader2, Plus, RefreshCw, X } from "lucide-react";
import { apiFetch } from "@/lib/api-fetch";
import { CopyButton, toolbarButtonClass } from "@/components/toolbar-bits";
import { useCurrentMember } from "@/hooks/use-current-member";
import { specsByCategory, useConnectorCatalog, CATALOG_KEY } from "@/lib/connector-catalog";
import { poll } from "@/lib/poll";

const when = (iso?: string | null) => (iso ? new Date(iso).toLocaleString([], { dateStyle: "medium", timeStyle: "short" }) : "—");
const TONE = {
  green: "border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300",
  amber: "border-amber-500/40 bg-amber-500/10 text-amber-700 dark:text-amber-300",
  red: "border-red-500/40 bg-red-500/10 text-red-700 dark:text-red-300",
  blue: "border-sky-500/40 bg-sky-500/10 text-sky-700 dark:text-sky-300",
  grey: "border-border bg-muted text-muted-foreground",
};
const STATUS_TONE = { connected: "green", degraded: "amber", failed: "red", simulated: "blue", unconfigured: "grey", testing: "blue", up: "green", down: "red", unknown: "grey" };
const STATUS_LABEL = { connected: "Connected", degraded: "Degraded", failed: "Failed", simulated: "Simulated", unconfigured: "Unconfigured", testing: "Testing", up: "Up", down: "Down", unknown: "Unknown" };
const Badge = ({ status, label }) => <span className={`inline-flex items-center rounded-full border px-2.5 py-1 text-[11px] font-extrabold ${TONE[STATUS_TONE[status] ?? "grey"]}`}>{label ?? STATUS_LABEL[status] ?? status}</span>;
const Source = ({ kind, children }) => <span className={`rounded-full border px-2 py-0.5 text-[9px] font-extrabold uppercase tracking-wide ${kind === "real" ? TONE.green : kind === "manual" ? TONE.amber : TONE.grey}`}>{children}</span>;
const field = "mt-1 w-full rounded-lg border border-input bg-background px-3 py-2 text-xs font-normal outline-none focus:border-primary";

const CATEGORY_OPTIONS = [
  ["alaris", "Alaris Labs / SMS & telecom platform"], ["palo_alto", "Palo Alto Networks firewall"], ["extreme", "Extreme Networks switch"],
  ["network_device", "Other switch / router"], ["snmp", "SNMP-compatible device"], ["rest", "REST API"], ["webhook", "Webhook (inbound)"],
  ["zabbix", "Zabbix"], ["grafana", "Grafana"], ["prometheus", "Prometheus"], ["prtg", "PRTG"], ["solarwinds", "SolarWinds"], ["other", "Other service"],
];

function Card({ title, source, sourceKind, children }) {
  const { open: cardOpen, flip: flipCard } = useHidden(`card:${title}`);
  return (
    <section className="rounded-xl border border-border bg-card p-4">
      <div className="mb-2 flex items-start justify-between gap-2"><h3 className="text-xs font-extrabold uppercase tracking-wide text-muted-foreground">{title}</h3><span className="flex items-center gap-2">{source && <Source kind={sourceKind}>{source}</Source>}<button type="button" className="rounded-lg border border-border px-2 py-0.5 text-[10px] font-extrabold hover:bg-muted" onClick={flipCard} aria-expanded={cardOpen}>{cardOpen ? "Hide" : "Show"}</button></span></div>
      {cardOpen && children}
    </section>
  );
}
const Big = ({ n, label, tone }) => <div><p className={`text-2xl font-extrabold ${tone ?? ""}`}>{n ?? "—"}</p><p className="text-[11px] text-muted-foreground">{label}</p></div>;

function Overview() {
  const q = useQuery({ queryKey: ["ops-overview"], queryFn: () => apiFetch<any>("/ops/overview"), refetchInterval: poll(15000) });
  const o = q.data;
  const exportCsv = () => {
    if (!o) return;
    const rows = [["Metric", "Value", "Source"],
      ...Object.entries(o.integrations.byStatus).map(([k, v]) => [`Integrations: ${k}`, v, "recorded integrations"]),
      ...Object.entries(o.devices.byStatus).map(([k, v]) => [`Devices: ${k}`, v, "manual entries"]),
      ["Alarms firing", o.alarms.firing, "real"], ["Alarms P1", o.alarms.p1, "real"], ["Open tickets", o.tickets.open, "real"], ["SLA breached", o.tickets.slaBreached, "real"], ["Open escalations", o.tickets.openEscalations, "real"]];
    downloadStyledRows(`operations-overview-${new Date().toISOString().slice(0, 10)}`, rows, "Operations overview");
  };
  if (q.isLoading) return <p className="text-xs text-muted-foreground"><Loader2 className="inline animate-spin" size={13} /> Loading…</p>;
  if (q.isError || !o) return <p role="alert" className="text-xs font-bold text-red-600">Could not load the overview. <button type="button" className="underline" onClick={() => void q.refetch()}>Retry</button></p>;
  const ib = o.integrations.byStatus, db = o.devices.byStatus;
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-[11px] text-muted-foreground">Updated {when(o.generatedAt)} · refreshes every 15 s · <Source kind="real">Real</Source> = from this application's own records, <Source kind="manual">Manual</Source> = entered by people, <Source>Not connected</Source> = no source yet. Nothing on this page is simulated.</p>
        <span className="flex gap-2"><button type="button" className={toolbarButtonClass} onClick={() => void q.refetch()} disabled={q.isFetching}><RefreshCw size={12} /> Refresh</button><button type="button" className={toolbarButtonClass} onClick={exportCsv}>Download Excel</button></span>
      </div>
      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
        <Card title="Integrations" source="Recorded" sourceKind="real">
          <div className="grid grid-cols-3 gap-2"><Big n={ib.connected} label="Connected" tone="text-emerald-600" /><Big n={ib.degraded} label="Degraded" tone="text-amber-600" /><Big n={ib.failed} label="Failed" tone="text-red-600" /><Big n={ib.simulated} label="Simulated" /><Big n={ib.unconfigured} label="Unconfigured" /><Big n={o.integrations.total} label="Total" /></div>
          <p className="mt-2 text-[10px] text-muted-foreground">{o.integrations.source}</p>
        </Card>
        <Card title="Network devices" source="Manual" sourceKind="manual">
          <div className="grid grid-cols-3 gap-2"><Big n={db.up} label="Up" tone="text-emerald-600" /><Big n={db.degraded} label="Degraded" tone="text-amber-600" /><Big n={db.down} label="Down" tone="text-red-600" /><Big n={db.unknown} label="Unknown" /><Big n={o.devices.stale} label="Not checked in 24 h" /><Big n={o.devices.total} label="Total" /></div>
          <p className="mt-2 text-[10px] text-muted-foreground">{o.devices.source}</p>
        </Card>
        <Card title="Alarms" source="Real" sourceKind="real">
          <div className="grid grid-cols-3 gap-2"><Big n={o.alarms.firing} label="Firing" tone="text-red-600" /><Big n={o.alarms.p1} label="P1" tone="text-red-600" /><Big n={o.alarms.p2} label="P2" tone="text-amber-600" /></div>
          <p className="mt-2 text-[10px] text-muted-foreground">{o.alarms.source}</p>
        </Card>
        <Card title="Tickets and escalations" source="Real" sourceKind="real">
          <div className="grid grid-cols-3 gap-2"><Big n={o.tickets.open} label="Open" /><Big n={o.tickets.slaBreached} label="SLA breached" tone="text-red-600" /><Big n={o.tickets.openEscalations} label="Escalations waiting" tone="text-amber-600" /></div>
          <p className="mt-2 text-[10px] text-muted-foreground">{o.tickets.source}</p>
        </Card>
      </div>
      <div className="grid gap-4 lg:grid-cols-2">
        <Card title="Telecom traffic, delivery and delay" source="Not connected">
          <p className="text-xs">{o.telecom.note}</p>
        </Card>
        <Card title="Recent changes and activity" source="Real" sourceKind="real">
          {!o.recent.length ? <p className="text-xs text-muted-foreground">No activity yet.</p> : (
            <ul className="divide-y divide-border">{o.recent.map((r, i) => <li key={i} className="py-1.5 text-xs"><strong>{r.action}</strong> <span className="text-muted-foreground">· {r.detail}</span><span className="block text-[10px] text-muted-foreground">{when(r.at)}</span></li>)}</ul>
          )}
        </Card>
      </div>
    </div>
  );
}

const emptyIntegration = { name: "", category: "rest", vendor: "", environment: "production", endpoint: "", healthPath: "/", authMethod: "bearer", secretRef: "", apiKeyHeader: "X-API-Key", channel: "", simulation: false, enabled: true, notes: "" };

export function IntegrationForm({ initial, onDone }) {
  const qc = useQueryClient();
  // The type list and provider rules come from the server catalog, so the form can never drift from the API.
  const catalog = useConnectorCatalog();
  const specs = specsByCategory(catalog.data);
  const typeOptions = catalog.data?.categories?.length ? catalog.data.categories : CATEGORY_OPTIONS;
  const [f, setF] = useState({ ...emptyIntegration, ...initial });
  const spec = specs[f.category];
  const set = (k) => (e) => setF((x) => ({ ...x, [k]: e.target.type === "checkbox" ? e.target.checked : e.target.value }));
  const setCategory = (e) => {
    const category = e.target.value;
    const sp = specs[category];
    setF((x) => ({ ...x, category, ...(sp ? { authMethod: sp.authMethod, apiKeyHeader: sp.apiKeyHeader ?? x.apiKeyHeader, endpoint: x.endpoint || sp.defaultEndpoint || "" } : {}) }));
  };
  const save = useMutation({
    mutationFn: () => apiFetch<any>(initial?.id ? `/ops/integrations/${initial.id}` : "/ops/integrations", { method: initial?.id ? "PATCH" : "POST", body: JSON.stringify(f) }),
    onSuccess: () => { void qc.invalidateQueries({ queryKey: ["ops-integrations"] }); void qc.invalidateQueries({ queryKey: ["ops-overview"] }); void qc.invalidateQueries({ queryKey: CATALOG_KEY }); onDone(); },
  });
  return (
    <div className="rounded-xl border border-primary/40 bg-card p-4">
      <h3 className="mb-3 text-sm font-extrabold">{initial?.id ? `Edit ${initial.name}` : "Register an integration"}</h3>
      <div className="grid gap-3 md:grid-cols-3">
        <label className="text-xs font-bold">Name<input className={field} value={f.name} maxLength={80} onChange={set("name")} /></label>
        <label className="text-xs font-bold">Type<select className={field} value={f.category} onChange={setCategory}>{typeOptions.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></label>
        <label className="text-xs font-bold">Environment<select className={field} value={f.environment} onChange={set("environment")}><option value="production">Production</option><option value="staging">Staging</option><option value="lab">Lab</option></select></label>
        <label className="text-xs font-bold">Vendor<input className={field} value={f.vendor} maxLength={80} onChange={set("vendor")} /></label>
        <label className="text-xs font-bold md:col-span-2">Endpoint (https only)<input className={field} value={f.endpoint} placeholder="https://api.example.com" onChange={set("endpoint")} /></label>
        <label className="text-xs font-bold">Health path<input className={field} value={f.healthPath} onChange={set("healthPath")} /></label>
        <label className="text-xs font-bold">Authentication<select className={field} value={f.authMethod} onChange={set("authMethod")} disabled={Boolean(spec)} title={spec ? "Fixed by the provider" : undefined}><option value="none">None</option><option value="bearer">Bearer token</option><option value="basic">Basic (user:password)</option><option value="api_key_header">API key header</option></select></label>
        {f.authMethod !== "none" && <label className="text-xs font-bold">Server secret NAME<input className={field} value={f.secretRef} placeholder="INTEGRATION_ALARIS_TOKEN" onChange={set("secretRef")} /></label>}
        {f.authMethod === "api_key_header" && <label className="text-xs font-bold">Header name<input className={field} value={f.apiKeyHeader} onChange={set("apiKeyHeader")} /></label>}
      </div>
      {spec?.channel && <label className="mt-3 block text-xs font-bold">Slack channel for incident notifications (ID like C0123ABCD, or #name)<input className={field} value={f.channel} maxLength={80} onChange={set("channel")} placeholder="C0123ABCD" /></label>}
      {spec?.secretFormat && <p className="mt-2 text-[11px] text-muted-foreground">The server secret's value must be: <strong>{spec.secretFormat}</strong></p>}
      {f.authMethod !== "none" && <p className="mt-2 text-[11px] text-muted-foreground">Type only the secret's <strong>name</strong> here. Add its value in the server secrets (Replit Secrets) under exactly this name. The secret itself is never stored or shown in this app.</p>}
      <label className="mt-3 block text-xs font-bold">Notes<textarea className={field} rows={2} maxLength={500} value={f.notes} onChange={set("notes")} /></label>
      <div className="mt-3 flex flex-wrap items-center gap-4 text-xs">
        <label className="inline-flex items-center gap-2 font-bold"><input type="checkbox" checked={f.enabled} onChange={set("enabled")} /> Enabled</label>
        <label className="inline-flex items-center gap-2 font-bold"><input type="checkbox" checked={f.simulation} onChange={set("simulation")} /> Simulation mode (no live system is contacted; never shown as Connected)</label>
      </div>
      {save.isError && <p role="alert" className="mt-3 text-xs font-bold text-red-600"><X size={12} className="mr-1 inline" />{save.error?.message || "Could not save."}</p>}
      <div className="mt-3 flex gap-2">
        <button type="button" disabled={save.isPending} onClick={() => save.mutate()} className="inline-flex items-center gap-2 rounded-lg bg-primary px-4 py-2 text-xs font-extrabold text-primary-foreground disabled:opacity-50">{save.isPending ? <Loader2 size={13} className="animate-spin" /> : <Check size={13} />} Save</button>
        <button type="button" className={toolbarButtonClass} onClick={onDone}>Cancel</button>
      </div>
    </div>
  );
}

function Events({ url }) {
  const q = useQuery({ queryKey: ["ops-events", url], queryFn: () => apiFetch<any[]>(url) });
  if (q.isLoading) return <p className="text-[11px] text-muted-foreground">Loading log…</p>;
  if (!q.data?.length) return <p className="text-[11px] text-muted-foreground">No log entries yet.</p>;
  return <ul className="space-y-1">{q.data.map((e) => <li key={e.id} className="text-[11px]"><span className="text-muted-foreground">{when(e.at)}</span> · {e.ok === false || e.status === "down" ? <strong className="text-red-600">{e.summary || e.status}</strong> : <span>{e.summary || `${e.status}${e.note ? ` — ${e.note}` : ""}`}</span>} {e.by && <span className="text-muted-foreground">· {e.by}</span>}</li>)}</ul>;
}

function Integrations({ canManage }) {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ["ops-integrations"], queryFn: () => apiFetch<any[]>("/ops/integrations"), refetchInterval: poll(20000) });
  const [editing, setEditing] = useState<any>(null);
  const [open, setOpen] = useState<number | null>(null);
  const [busy, setBusy] = useState<number | null>(null);
  const [err, setErr] = useState("");
  const refresh = () => { void qc.invalidateQueries({ queryKey: ["ops-integrations"] }); void qc.invalidateQueries({ queryKey: ["ops-overview"] }); void qc.invalidateQueries({ queryKey: ["ops-events"] }); void qc.invalidateQueries({ queryKey: CATALOG_KEY }); };
  const run = async (id, fn) => { setBusy(id); setErr(""); try { await fn(); refresh(); } catch (e) { setErr(e?.message || "That did not work."); refresh(); } setBusy(null); };
  const test = (r) => run(r.id, () => apiFetch(`/ops/integrations/${r.id}/test`, { method: "POST", body: "{}" }));
  const toggle = (r) => run(r.id, () => apiFetch(`/ops/integrations/${r.id}`, { method: "PATCH", body: JSON.stringify({ enabled: !r.enabled }) }));
  const del = (r) => { if (window.confirm(`Remove the integration “${r.name}” and its log?`)) void run(r.id, () => apiFetch(`/ops/integrations/${r.id}`, { method: "DELETE" })); };
  const markReal = (r) => { if (window.confirm(`Mark “${r.name}” as verified against a real environment? Only do this after checking it against the real system.`)) void run(r.id, () => apiFetch(`/ops/integrations/${r.id}`, { method: "PATCH", body: JSON.stringify({ verifiedReal: true }) })); };
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="max-w-3xl text-[11px] text-muted-foreground">A connector is shown as <strong>Connected</strong> only after a real, authenticated, read-only connection test succeeds. Nothing here changes a device, firewall, route or telecom setting.{!canManage && " Connection details are visible to the Cloud Administrator only."}</p>
        <span className="flex gap-2"><button type="button" className={toolbarButtonClass} onClick={() => void q.refetch()}><RefreshCw size={12} /> Refresh</button>{canManage && <button type="button" className="inline-flex items-center gap-1.5 rounded-lg bg-primary px-3 py-2 text-xs font-extrabold text-primary-foreground" onClick={() => setEditing({})}><Plus size={13} /> Register integration</button>}</span>
      </div>
      {editing && canManage && <IntegrationForm key={editing.id ?? "new"} initial={editing} onDone={() => setEditing(null)} />}
      {err && <p role="alert" className="text-xs font-bold text-red-600">{err}</p>}
      <div className="overflow-x-auto rounded-xl border border-border bg-card">
        <table className="w-full min-w-[900px] text-left text-xs">
          <thead className="bg-muted/50 text-[10px] font-bold uppercase tracking-wide text-muted-foreground"><tr><th className="w-8 px-2 py-2" /><th className="px-3 py-2">Integration</th><th className="px-3 py-2">Environment</th><th className="px-3 py-2">Status</th><th className="px-3 py-2">Maturity</th><th className="px-3 py-2">Last test</th>{canManage && <th className="px-3 py-2">Actions</th>}</tr></thead>
          <tbody className="divide-y divide-border">
            {q.isLoading && <tr><td colSpan={7} className="px-4 py-6 text-center text-muted-foreground"><Loader2 className="inline animate-spin" size={14} /> Loading…</td></tr>}
            {q.isError && <tr><td colSpan={7} className="px-4 py-6 text-center font-bold text-red-600">Could not load integrations.</td></tr>}
            {!q.isLoading && !q.isError && !q.data?.length && <tr><td colSpan={7} className="px-4 py-6 text-center text-muted-foreground">No integrations registered yet.{canManage ? " Use “Register integration”." : ""}</td></tr>}
            {(q.data ?? []).map((r) => (
              <Fragment key={r.id}>
                <tr>
                  <td className="px-2 py-3"><button type="button" aria-label="Details" aria-expanded={open === r.id} onClick={() => setOpen(open === r.id ? null : r.id)} className="rounded p-1 hover:bg-muted">{open === r.id ? <ChevronDown size={14} /> : <ChevronRight size={14} />}</button></td>
                  <td className="px-3 py-3"><strong>{r.name}</strong><span className="block text-[10px] text-muted-foreground">{r.categoryLabel}{r.vendor ? ` · ${r.vendor}` : ""}</span></td>
                  <td className="px-3 py-3 capitalize">{r.environment}</td>
                  <td className="px-3 py-3"><Badge status={r.status} />{!r.enabled && <span className="ml-1 text-[10px] font-bold text-muted-foreground">Disabled</span>}</td>
                  <td className="px-3 py-3 text-[11px]">{r.stageLabel}</td>
                  <td className="px-3 py-3 text-[11px]">{r.lastTest ? <>{r.lastTest.ok ? "Passed" : <strong className="text-red-600">Failed</strong>} · {when(r.lastTest.at)}{r.lastTest.latencyMs != null && ` · ${r.lastTest.latencyMs} ms`}</> : "Never"}</td>
                  {canManage && (
                    <td className="px-3 py-3"><div className="flex flex-wrap gap-1.5">
                      <button type="button" className={`${toolbarButtonClass} !px-2 !py-1 !text-[10px]`} disabled={busy === r.id} onClick={() => void test(r)}>{busy === r.id ? <Loader2 size={11} className="animate-spin" /> : null} Test connection</button>
                      <button type="button" className={`${toolbarButtonClass} !px-2 !py-1 !text-[10px]`} onClick={() => setEditing(r)}>Edit</button>
                      <button type="button" className={`${toolbarButtonClass} !px-2 !py-1 !text-[10px]`} disabled={busy === r.id} onClick={() => void toggle(r)}>{r.enabled ? "Disable" : "Enable"}</button>
                      <button type="button" className={`${toolbarButtonClass} !px-2 !py-1 !text-[10px]`} disabled={busy === r.id} onClick={() => del(r)}>Delete</button>
                    </div></td>
                  )}
                </tr>
                {open === r.id && (
                  <tr className="bg-muted/30"><td /><td colSpan={6} className="px-3 py-3">
                    <p className="text-xs"><strong>Why this status:</strong> {r.reason}</p>
                    {r.lastTest?.error && <p role="alert" className="mt-1 text-xs font-bold text-red-600">{r.lastTest.error}</p>}
                    {r.lastTest && <p className="mt-1 text-[11px] text-muted-foreground">HTTP {r.lastTest.statusCode ?? "—"} · authenticated: {r.lastTest.authenticated ? "yes" : "no"} · last success {when(r.lastSuccessAt)}</p>}
                    {canManage && <dl className="mt-2 grid gap-x-6 gap-y-1 text-[11px] sm:grid-cols-2">
                      <div><dt className="inline font-bold">Endpoint: </dt><dd className="inline">{r.endpoint || "—"}{r.endpoint && <> <CopyButton text={r.endpoint} className="ml-1 rounded border border-border px-1.5 py-0.5 text-[10px] font-bold hover:bg-muted" /></>}</dd></div>
                      <div><dt className="inline font-bold">Authentication: </dt><dd className="inline">{r.authMethod}</dd></div>
                      <div><dt className="inline font-bold">Server secret: </dt><dd className="inline">{r.secretRef ? <>{r.secretRef} — {r.secretConfigured ? <span className="font-bold text-emerald-600">set on the server ✓</span> : <span className="font-bold text-red-600">not set ✗</span>}</> : "—"}</dd></div>
                      {r.notes && <div><dt className="inline font-bold">Notes: </dt><dd className="inline">{r.notes}</dd></div>}
                    </dl>}
                    {canManage && r.status === "connected" && r.stage === "authenticated_tested" && <button type="button" className={`${toolbarButtonClass} mt-2 !text-[10px]`} onClick={() => markReal(r)}>Mark as verified against a real environment</button>}
                    <p className="mb-1 mt-3 text-[10px] font-bold uppercase tracking-wide text-muted-foreground">Activity log</p>
                    <Events url={`/ops/integrations/${r.id}/events`} />
                  </td></tr>
                )}
              </Fragment>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

const emptyDevice = { name: "", kind: "switch", vendor: "", model: "", endpoint: "", environment: "production", site: "", capabilities: "", notes: "" };

function Devices({ canManage, isStaff }) {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ["ops-devices"], queryFn: () => apiFetch<any[]>("/ops/devices"), refetchInterval: poll(30000) });
  // Starts in the server's name order; click a header to sort (Status: worst first when descending).
  const DEV_SEVERITY: Record<string, number> = { down: 3, degraded: 2, up: 1, unknown: 0 };
  const devSort = useSort(q.data ?? [], { name: (d) => d.name, site: (d) => d.site, environment: (d) => d.environment, status: (d) => DEV_SEVERITY[d.status] ?? 0, lastCheck: (d) => (d.lastCheckAt ? Date.parse(d.lastCheckAt) : 0) }, { key: "name", dir: "asc" });
  const [form, setForm] = useState<any>(null);
  const [formErr, setFormErr] = useState("");
  const [open, setOpen] = useState<number | null>(null);
  const [check, setCheck] = useState<any>({ id: null, status: "up", note: "" });
  const [err, setErr] = useState("");
  const refresh = () => { void qc.invalidateQueries({ queryKey: ["ops-devices"] }); void qc.invalidateQueries({ queryKey: ["ops-overview"] }); void qc.invalidateQueries({ queryKey: ["ops-events"] }); };
  const save = async () => {
    setFormErr("");
    try {
      await apiFetch(form.id ? `/ops/devices/${form.id}` : "/ops/devices", { method: form.id ? "PATCH" : "POST", body: JSON.stringify({ ...form, capabilities: Array.isArray(form.capabilities) ? form.capabilities.join(", ") : form.capabilities }) });
      setForm(null); refresh();
    } catch (e) { setFormErr(e?.message || "Could not save."); }
  };
  const submitCheck = async () => {
    setErr("");
    try { await apiFetch(`/ops/devices/${check.id}/check`, { method: "POST", body: JSON.stringify({ status: check.status, note: check.note }) }); setCheck({ id: null, status: "up", note: "" }); refresh(); }
    catch (e) { setErr(e?.message || "Could not record the check."); }
  };
  const sel = useBulkSelect((q.data ?? []).map((d) => d.id));
  const [bulkBusy, setBulkBusy] = useState(false);
  const deleteDevices = async (ids) => {
    setBulkBusy(true); setErr("");
    const res = await Promise.allSettled(ids.map((id) => apiFetch(`/ops/devices/${id}`, { method: "DELETE" })));
    const failed = res.filter((r) => r.status === "rejected").length;
    if (failed) setErr(`${failed} of ${ids.length} devices could not be removed.`);
    setBulkBusy(false); refresh();
  };
  const exportDevices = (ids) => downloadCsv("devices", (q.data ?? []).filter((d) => !ids.length || ids.includes(d.id)).map((d) => ({ name: d.name, kind: d.kind, vendor: d.vendor, model: d.model, site: d.site, environment: d.environment, status: d.status, lastCheck: d.lastCheckAt })));
  const del = async (d) => { if (!window.confirm(`Remove the device “${d.name}” and its history?`)) return; try { await apiFetch(`/ops/devices/${d.id}`, { method: "DELETE" }); refresh(); } catch (e) { setErr(e?.message || "Could not remove."); } };
  const set = (k) => (e) => setForm((x) => ({ ...x, [k]: e.target.value }));
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="max-w-3xl text-[11px] text-muted-foreground">Read-only inventory. Status comes from <strong>manual checks</strong> recorded by engineers; the app does not log in to devices or run commands. Command execution stays off until a secured device gateway, credential handling and audit trail exist.</p>
        <span className="flex gap-2"><button type="button" className={toolbarButtonClass} onClick={() => void q.refetch()}><RefreshCw size={12} /> Refresh</button>{canManage && <button type="button" className="inline-flex items-center gap-1.5 rounded-lg bg-primary px-3 py-2 text-xs font-extrabold text-primary-foreground" onClick={() => { setForm({ ...emptyDevice }); setFormErr(""); }}><Plus size={13} /> Add device</button>}</span>
      </div>
      {form && canManage && (
        <div className="rounded-xl border border-primary/40 bg-card p-4">
          <h3 className="mb-3 text-sm font-extrabold">{form.id ? `Edit ${form.name}` : "Add a device"}</h3>
          <div className="grid gap-3 md:grid-cols-3">
            <label className="text-xs font-bold">Name<input className={field} value={form.name} onChange={set("name")} maxLength={80} /></label>
            <label className="text-xs font-bold">Type<select className={field} value={form.kind} onChange={set("kind")}>{["switch", "firewall", "router", "nms", "other"].map((k) => <option key={k} value={k}>{k}</option>)}</select></label>
            <label className="text-xs font-bold">Environment<select className={field} value={form.environment} onChange={set("environment")}><option value="production">Production</option><option value="staging">Staging</option><option value="lab">Lab</option></select></label>
            <label className="text-xs font-bold">Vendor<input className={field} value={form.vendor} onChange={set("vendor")} /></label>
            <label className="text-xs font-bold">Model<input className={field} value={form.model} onChange={set("model")} /></label>
            <label className="text-xs font-bold">Site / location<input className={field} value={form.site} onChange={set("site")} /></label>
            <label className="text-xs font-bold">Management endpoint (host or IP, no credentials)<input className={field} value={form.endpoint} onChange={set("endpoint")} /></label>
            <label className="text-xs font-bold md:col-span-2">Capabilities (comma separated)<input className={field} value={Array.isArray(form.capabilities) ? form.capabilities.join(", ") : form.capabilities} onChange={set("capabilities")} placeholder="ping, snmp, syslog" /></label>
          </div>
          <label className="mt-3 block text-xs font-bold">Notes<textarea className={field} rows={2} maxLength={500} value={form.notes} onChange={set("notes")} /></label>
          {formErr && <p role="alert" className="mt-2 text-xs font-bold text-red-600">{formErr}</p>}
          <div className="mt-3 flex gap-2"><button type="button" className="rounded-lg bg-primary px-4 py-2 text-xs font-extrabold text-primary-foreground" onClick={() => void save()}>Save</button><button type="button" className={toolbarButtonClass} onClick={() => setForm(null)}>Cancel</button></div>
        </div>
      )}
      {err && <p role="alert" className="text-xs font-bold text-red-600">{err}</p>}
      <div className="overflow-x-auto rounded-xl border border-border bg-card">
        <BulkBar sel={sel} total={(q.data ?? []).length} noun="devices" busy={bulkBusy} canDelete={canManage} onDelete={deleteDevices} onExport={exportDevices} />
        <table className="w-full min-w-[900px] text-left text-xs">
          <thead className="bg-muted/50 text-[10px] font-bold uppercase tracking-wide text-muted-foreground"><tr><th className="w-14 px-2 py-2" /><SortTh api={devSort} k="name" className="px-3 py-2">Device</SortTh><SortTh api={devSort} k="site" className="px-3 py-2">Site</SortTh><SortTh api={devSort} k="environment" className="px-3 py-2">Environment</SortTh><SortTh api={devSort} k="status" className="px-3 py-2">Status (manual)</SortTh><SortTh api={devSort} k="lastCheck" className="px-3 py-2">Last check</SortTh><th className="px-3 py-2">Actions</th></tr></thead>
          <tbody className="divide-y divide-border">
            {q.isLoading && <tr><td colSpan={7} className="px-4 py-6 text-center text-muted-foreground"><Loader2 className="inline animate-spin" size={14} /> Loading…</td></tr>}
            {q.isError && <tr><td colSpan={7} className="px-4 py-6 text-center font-bold text-red-600">Could not load devices.</td></tr>}
            {!q.isLoading && !q.isError && !q.data?.length && <tr><td colSpan={7} className="px-4 py-6 text-center text-muted-foreground">No devices yet.{canManage ? " Use “Add device”." : ""}</td></tr>}
            {devSort.sorted.map((d) => (
              <Fragment key={d.id}>
                <tr>
                  <td className="px-2 py-3"><div className="flex items-center gap-1">{canManage && <input type="checkbox" checked={sel.has(d.id)} onChange={() => sel.toggle(d.id)} aria-label={`Select ${d.name}`} />}<button type="button" aria-label="History" aria-expanded={open === d.id} onClick={() => setOpen(open === d.id ? null : d.id)} className="rounded p-1 hover:bg-muted">{open === d.id ? <ChevronDown size={14} /> : <ChevronRight size={14} />}</button></div></td>
                  <td className="px-3 py-3"><strong>{d.name}</strong><span className="block text-[10px] text-muted-foreground">{d.kind}{d.vendor ? ` · ${d.vendor}` : ""}{d.model ? ` ${d.model}` : ""}{d.endpoint ? ` · ${d.endpoint}` : ""}</span></td>
                  <td className="px-3 py-3">{d.site || "—"}</td>
                  <td className="px-3 py-3 capitalize">{d.environment}</td>
                  <td className="px-3 py-3"><Badge status={d.status} />{d.stale && <span className="ml-1 text-[10px] font-bold text-amber-600">not checked in 24 h</span>}</td>
                  <td className="px-3 py-3 text-[11px]">{d.lastCheckAt ? <>{when(d.lastCheckAt)}<span className="block text-muted-foreground">{d.lastCheckBy}{d.lastCheckNote ? ` — ${d.lastCheckNote}` : ""}</span></> : "Never"}</td>
                  <td className="px-3 py-3"><div className="flex flex-wrap gap-1.5">
                    {isStaff && <button type="button" className={`${toolbarButtonClass} !px-2 !py-1 !text-[10px]`} onClick={() => setCheck({ id: d.id, status: d.status === "unknown" ? "up" : d.status, note: "" })}>Record check</button>}
                    {canManage && <button type="button" className={`${toolbarButtonClass} !px-2 !py-1 !text-[10px]`} onClick={() => { setForm({ ...d }); setFormErr(""); }}>Edit</button>}
                    {canManage && <button type="button" className={`${toolbarButtonClass} !px-2 !py-1 !text-[10px]`} onClick={() => void del(d)}>Delete</button>}
                  </div></td>
                </tr>
                {check.id === d.id && (
                  <tr className="bg-muted/30"><td /><td colSpan={6} className="px-3 py-3"><div className="flex flex-wrap items-end gap-3">
                    <label className="text-[11px] font-bold">Result you observed<select className={field} value={check.status} onChange={(e) => setCheck((c) => ({ ...c, status: e.target.value }))}><option value="up">Up</option><option value="degraded">Degraded</option><option value="down">Down</option><option value="unknown">Unknown</option></select></label>
                    <label className="min-w-[220px] flex-1 text-[11px] font-bold">Note (what you did or saw)<input className={field} value={check.note} maxLength={300} onChange={(e) => setCheck((c) => ({ ...c, note: e.target.value }))} /></label>
                    <button type="button" className="rounded-lg bg-primary px-3 py-2 text-xs font-extrabold text-primary-foreground" onClick={() => void submitCheck()}>Save check</button>
                    <button type="button" className={toolbarButtonClass} onClick={() => setCheck({ id: null, status: "up", note: "" })}>Cancel</button>
                  </div></td></tr>
                )}
                {open === d.id && (
                  <tr className="bg-muted/30"><td /><td colSpan={6} className="px-3 py-3">
                    {d.capabilities.length > 0 && <p className="mb-2 text-[11px]"><strong>Capabilities:</strong> {d.capabilities.join(", ")}</p>}
                    {d.notes && <p className="mb-2 text-[11px]"><strong>Notes:</strong> {d.notes}</p>}
                    <p className="mb-1 text-[10px] font-bold uppercase tracking-wide text-muted-foreground">Check history (manual entries)</p>
                    <Events url={`/ops/devices/${d.id}/events`} />
                  </td></tr>
                )}
              </Fragment>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

const TABS = [["overview", "Operations overview"], ["integrations", "Integration Center"], ["devices", "Network devices"]];

export default function CloudOpsCenter() {
  const me = useCurrentMember();
  const [tab, setTab] = useState("overview");
  const canManage = me?.role === "superadmin";
  const isStaff = Boolean(me?.isAdmin);
  return (
    <div className="space-y-5">
      <header>
        <p className="text-[10px] font-bold uppercase tracking-[.16em] text-muted-foreground">Cloud Operations</p>
        <h1 className="text-xl font-extrabold">Cloud Operations Center</h1>
        <p className="max-w-3xl text-xs text-muted-foreground">Operations overview, integration status and network device inventory in one place. Monitoring and diagnostics only: nothing here changes a device, a firewall, a route or telecom traffic.</p>
      </header>
      <div role="tablist" className="flex flex-wrap gap-1 rounded-xl border border-border bg-card p-1">
        {TABS.map(([value, label]) => <button key={value} role="tab" aria-selected={tab === value} type="button" onClick={() => setTab(value)} className={`rounded-lg px-4 py-2 text-xs font-extrabold ${tab === value ? "bg-primary text-primary-foreground" : "hover:bg-muted"}`}>{label}</button>)}
      </div>
      {tab === "overview" && <Overview />}
      {tab === "integrations" && <Integrations canManage={canManage} />}
      {tab === "devices" && <Devices canManage={canManage} isStaff={isStaff} />}
    </div>
  );
}
