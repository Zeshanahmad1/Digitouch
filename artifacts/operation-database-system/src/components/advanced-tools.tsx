import { useMemo, useState } from "react";
import { Link, useLocation } from "wouter";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Loader2, Plug, RefreshCw, Search } from "lucide-react";
import { apiFetch } from "@/lib/api-fetch";
import { toolbarButtonClass } from "@/components/toolbar-bits";
import { IntegrationForm } from "@/components/cloud-ops-center";
import { CATALOG_KEY, ROOT, STATE_TEXT, STATE_TONE, entryHref, useConnectorCatalog, type CatalogEntry, type CatalogGroup, type ConnectorState } from "@/lib/connector-catalog";

const when = (iso?: string | null) => (iso ? new Date(iso).toLocaleString([], { dateStyle: "medium", timeStyle: "short" }) : "Never");

const TONE: Record<string, string> = {
  green: "border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300",
  amber: "border-amber-500/40 bg-amber-500/10 text-amber-700 dark:text-amber-300",
  red: "border-red-500/40 bg-red-500/10 text-red-700 dark:text-red-300",
  blue: "border-sky-500/40 bg-sky-500/10 text-sky-700 dark:text-sky-300",
  grey: "border-border bg-muted text-muted-foreground",
};

function StateBadge({ state }: { state: ConnectorState }) {
  return <span className={`inline-flex items-center rounded-full border px-2.5 py-1 text-[11px] font-extrabold ${TONE[STATE_TONE[state]]}`}>{STATE_TEXT[state]}</span>;
}
const field = "mt-1 w-full rounded-lg border border-input bg-background px-3 py-2 text-xs font-normal outline-none focus:border-primary";

/* ------------------------------- shared bits ------------------------------- */
function Shell({ title, intro, children, actions }: { title: string; intro?: string; children: React.ReactNode; actions?: React.ReactNode }) {
  return (
    <div className="space-y-5">
      <header className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <p className="text-[10px] font-bold uppercase tracking-[.16em] text-muted-foreground">Advanced Tools</p>
          <h1 className="text-xl font-extrabold">{title}</h1>
          {intro && <p className="max-w-3xl text-xs text-muted-foreground">{intro}</p>}
        </div>
        {actions}
      </header>
      {children}
    </div>
  );
}
function Loading() {
  return <div className="space-y-2" aria-busy="true" aria-live="polite">{[0, 1, 2].map((i) => <div key={i} className="h-16 animate-pulse rounded-xl border border-border bg-muted/40" />)}<span className="sr-only">Loading…</span></div>;
}
function LoadError({ what, onRetry }: { what: string; onRetry: () => void }) {
  return <p role="alert" className="text-xs font-bold text-red-600">Could not load {what}. <button type="button" className="underline" onClick={onRetry}>Retry</button></p>;
}
const allEntries = (groups: CatalogGroup[]) => groups.flatMap((g) => g.entries.map((e) => ({ ...e, groupId: g.id, groupLabel: g.label })));

/* ------------------------------- catalog ------------------------------- */
function Browse() {
  const q = useConnectorCatalog();
  const [text, setText] = useState("");
  const [group, setGroup] = useState("all");
  const [state, setState] = useState("all");
  const [capability, setCapability] = useState("all");
  const entries = useMemo(() => allEntries(q.data?.groups ?? []).filter((e) => e.groupId !== "catalog"), [q.data]);
  const capabilities = useMemo(() => [...new Set(entries.flatMap((e) => e.capabilities))].sort(), [entries]);
  const shown = entries.filter((e) =>
    (group === "all" || e.groupId === group) && (state === "all" || e.state === state) && (capability === "all" || e.capabilities.includes(capability)) &&
    (!text.trim() || `${e.name} ${e.provider} ${e.capabilities.join(" ")}`.toLowerCase().includes(text.trim().toLowerCase())));
  return (
    <Shell title="Browse Integrations" intro="Every tool in the catalog with its real state. An entry is Connected only after an authenticated connection test passed; “Not available yet” means nothing is built for it." actions={<button type="button" className={toolbarButtonClass} onClick={() => void q.refetch()} disabled={q.isFetching}><RefreshCw size={12} /> Refresh</button>}>
      <div className="grid gap-3 md:grid-cols-4">
        <label className="relative text-xs font-bold md:col-span-1"><span className="sr-only">Search integrations</span>
          <Search size={13} className="pointer-events-none absolute left-3 top-[13px] text-muted-foreground" aria-hidden="true" />
          <input className={`${field} !mt-0 pl-8`} type="search" placeholder="Search integrations" value={text} onChange={(e) => setText(e.target.value)} />
        </label>
        <label className="text-xs font-bold">Category<select className={field} value={group} onChange={(e) => setGroup(e.target.value)}><option value="all">All categories</option>{(q.data?.groups ?? []).filter((g) => g.id !== "catalog").map((g) => <option key={g.id} value={g.id}>{g.label}</option>)}</select></label>
        <label className="text-xs font-bold">State<select className={field} value={state} onChange={(e) => setState(e.target.value)}><option value="all">All states</option>{(Object.keys(STATE_TEXT) as ConnectorState[]).map((s) => <option key={s} value={s}>{STATE_TEXT[s]}</option>)}</select></label>
        <label className="text-xs font-bold">Capability<select className={field} value={capability} onChange={(e) => setCapability(e.target.value)}><option value="all">Any capability</option>{capabilities.map((c) => <option key={c} value={c}>{c}</option>)}</select></label>
      </div>
      {q.isLoading && <Loading />}
      {q.isError && <LoadError what="the catalog" onRetry={() => void q.refetch()} />}
      {q.data && !shown.length && <p className="rounded-xl border border-dashed border-border p-6 text-center text-xs text-muted-foreground">No integration matches these filters.</p>}
      <ul className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
        {shown.map((e) => (
          <li key={e.id} className="rounded-xl border border-border bg-card p-4">
            <div className="flex items-start justify-between gap-2"><div><Link href={entryHref(e)} className="text-sm font-extrabold hover:underline">{e.name}</Link><p className="text-[11px] text-muted-foreground">{e.groupLabel} · {e.provider}</p></div><StateBadge state={e.state} /></div>
            <p className="mt-2 text-[11px] text-muted-foreground">{e.implementation === "planned" ? e.needs : e.implementation === "page" ? "Available on an existing page of this application." : e.capabilities.join(" · ")}</p>
            <div className="mt-3"><Link href={entryHref(e)} className={`${toolbarButtonClass} !text-[11px]`}>{e.state === "not_configured" ? "Configure" : e.implementation === "planned" ? "See what is needed" : "Open"}</Link></div>
          </li>
        ))}
      </ul>
    </Shell>
  );
}

function Connected() {
  const q = useConnectorCatalog();
  const rows = allEntries(q.data?.groups ?? []).filter((e) => e.implementation === "live_test").flatMap((e) => e.instances.map((i) => ({ e, i }))).filter(({ i }) => i.status === "connected" && i.enabled);
  return (
    <Shell title="Connected Tools" intro="Only integrations whose last authenticated test succeeded appear here.">
      {q.isLoading && <Loading />}
      {q.isError && <LoadError what="connected tools" onRetry={() => void q.refetch()} />}
      {q.data && !rows.length && <p className="rounded-xl border border-dashed border-border p-6 text-center text-xs text-muted-foreground">Nothing is connected yet. Open <Link href={`${ROOT}/catalog`} className="font-bold underline">Browse Integrations</Link> to set one up and run its connection test.</p>}
      <ul className="space-y-2">{rows.map(({ e, i }) => <li key={i.id} className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border bg-card px-4 py-3 text-xs"><span><Link href={entryHref(e)} className="font-extrabold hover:underline">{e.name}</Link> · {i.name} <span className="text-muted-foreground">({i.environment})</span></span><span className="text-muted-foreground">last success {when(i.lastSuccessAt)}</span></li>)}</ul>
    </Shell>
  );
}

function Health() {
  const q = useConnectorCatalog();
  const rows = allEntries(q.data?.groups ?? []).filter((e) => e.implementation === "live_test").flatMap((e) => e.instances.map((i) => ({ e, i })));
  return (
    <Shell title="Connection Health" intro="State, last success and the reason behind it for every configured integration. Health comes from the last real test; it is not polled in the background." actions={<button type="button" className={toolbarButtonClass} onClick={() => void q.refetch()} disabled={q.isFetching}><RefreshCw size={12} /> Refresh</button>}>
      {q.isLoading && <Loading />}
      {q.isError && <LoadError what="connection health" onRetry={() => void q.refetch()} />}
      {q.data && !rows.length && <p className="rounded-xl border border-dashed border-border p-6 text-center text-xs text-muted-foreground">No integration is configured, so there is no health to report.</p>}
      {!!rows.length && (
        <div className="overflow-x-auto rounded-xl border border-border bg-card">
          <table className="w-full min-w-[720px] text-left text-xs">
            <thead className="bg-muted/50 text-[10px] font-bold uppercase tracking-wide text-muted-foreground"><tr><th className="px-3 py-2">Integration</th><th className="px-3 py-2">State</th><th className="px-3 py-2">Last success</th><th className="px-3 py-2">Why</th></tr></thead>
            <tbody className="divide-y divide-border">{rows.map(({ e, i }) => (
              <tr key={i.id}><td className="px-3 py-3"><Link href={entryHref(e)} className="font-extrabold hover:underline">{e.name}</Link><span className="block text-[10px] text-muted-foreground">{i.name} · {i.environment}{i.enabled ? "" : " · disabled"}</span></td>
                <td className="px-3 py-3"><StateBadge state={(i.status === "unconfigured" ? "requires_setup" : i.status) as ConnectorState} /></td><td className="px-3 py-3">{when(i.lastSuccessAt)}</td><td className="px-3 py-3 text-[11px]">{i.reason}</td></tr>
            ))}</tbody>
          </table>
        </div>
      )}
    </Shell>
  );
}

/* ------------------------------- detail ------------------------------- */
function Detail({ id }: { id: string }) {
  const qc = useQueryClient();
  const q = useConnectorCatalog();
  const entry = allEntries(q.data?.groups ?? []).find((e) => e.id === id);
  const canManage = q.data?.role === "superadmin";
  const [editing, setEditing] = useState<Record<string, unknown> | null>(null);
  const [err, setErr] = useState("");
  const refresh = () => { void qc.invalidateQueries({ queryKey: CATALOG_KEY }); void qc.invalidateQueries({ queryKey: ["ops-integrations"] }); void qc.invalidateQueries({ queryKey: ["ops-events"] }); };
  const act = useMutation({
    mutationFn: (fn: () => Promise<unknown>) => fn(),
    onSuccess: () => { setErr(""); refresh(); },
    onError: (e: Error) => { setErr(e.message || "That did not work."); refresh(); },
  });
  const test = (iid: number) => act.mutate(() => apiFetch(`/ops/integrations/${iid}/test`, { method: "POST", body: "{}" }));
  const toggle = (iid: number, enabled: boolean) => act.mutate(() => apiFetch(`/ops/integrations/${iid}`, { method: "PATCH", body: JSON.stringify({ enabled: !enabled }) }));
  const disconnect = (iid: number, name: string) => {
    if (window.confirm(`Disconnect “${name}”? This deletes the saved configuration and its log. The server secret is not touched; remove or revoke it with the provider yourself.`)) act.mutate(() => apiFetch(`/ops/integrations/${iid}`, { method: "DELETE" }));
  };

  if (q.isLoading) return <Shell title="Integration"><Loading /></Shell>;
  if (q.isError) return <Shell title="Integration"><LoadError what="this integration" onRetry={() => void q.refetch()} /></Shell>;
  if (!entry) return <Shell title="Integration not found"><p className="text-xs text-muted-foreground">This integration does not exist or is not available to your role. <Link href={`${ROOT}/catalog`} className="font-bold underline">Back to the catalog</Link></p></Shell>;
  if (entry.implementation === "page" && entry.href && !entry.href.startsWith(ROOT)) return <Shell title={entry.name}><p className="text-xs">This lives on an existing page: <Link href={entry.href} className="font-bold underline">open it</Link>.</p></Shell>;

  return (
    <Shell title={entry.name} intro={`${entry.provider} · connection scope: organization-wide (per-user connections are not supported).`} actions={<StateBadge state={entry.state} />}>
      {entry.note && <p className="rounded-xl border border-border bg-muted/40 p-3 text-xs">{entry.note}</p>}
      {entry.implementation === "planned" && <section className="rounded-xl border border-border bg-card p-4"><h2 className="text-xs font-extrabold uppercase tracking-wide text-muted-foreground">Not available yet</h2><p className="mt-1 text-xs">{entry.needs}</p><p className="mt-2 text-[11px] text-muted-foreground">Nothing is simulated here and no connection is faked.</p></section>}
      {entry.implementation === "live_test" && (
        <>
          <section className="grid gap-4 md:grid-cols-3">
            <div className="rounded-xl border border-border bg-card p-4"><h2 className="text-xs font-extrabold uppercase tracking-wide text-muted-foreground">Needs</h2><ul className="mt-1 list-disc pl-4 text-xs"><li>Permissions: {entry.requiredPermissions.join(", ") || "read access"}</li>{entry.secretFormat && <li>Server secret value: {entry.secretFormat}</li>}{entry.defaultEndpoint && <li>Endpoint like <code>{entry.defaultEndpoint}</code> (https only)</li>}</ul></div>
            <div className="rounded-xl border border-border bg-card p-4"><h2 className="text-xs font-extrabold uppercase tracking-wide text-muted-foreground">Events</h2><p className="mt-1 text-xs">In: {entry.events.inbound.join("; ") || "none"}</p><p className="text-xs">Out: {entry.events.outbound.join("; ") || "none"}</p></div>
            <div className="rounded-xl border border-border bg-card p-4"><h2 className="text-xs font-extrabold uppercase tracking-wide text-muted-foreground">Capabilities</h2><p className="mt-1 text-xs">{entry.capabilities.join(", ")}</p></div>
          </section>
          <section className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2"><h2 className="text-sm font-extrabold">Configured instances</h2>{canManage && <button type="button" className="inline-flex items-center gap-1.5 rounded-lg bg-primary px-3 py-2 text-xs font-extrabold text-primary-foreground" onClick={() => setEditing({ category: entry.category, name: entry.name, vendor: entry.provider })}><Plug size={13} /> Configure</button>}</div>
            {!canManage && <p className="text-[11px] text-muted-foreground">Only the Cloud Administrator can configure, test or disconnect integrations.</p>}
            {editing && canManage && <IntegrationForm key="new" initial={editing} onDone={() => { setEditing(null); refresh(); }} />}
            {err && <p role="alert" className="text-xs font-bold text-red-600">{err}</p>}
            {!entry.instances.length && <p className="rounded-xl border border-dashed border-border p-6 text-center text-xs text-muted-foreground">Not configured. {canManage ? "Use Configure to add the endpoint and the name of the server secret, then run Test connection." : "Ask a Cloud Administrator to set it up."}</p>}
            <ul className="space-y-2">{entry.instances.map((i) => (
              <li key={i.id} className="rounded-xl border border-border bg-card p-4 text-xs">
                <div className="flex flex-wrap items-center justify-between gap-2"><strong>{i.name} <span className="font-normal text-muted-foreground">· {i.environment}{i.enabled ? "" : " · disabled"}</span></strong><StateBadge state={(i.status === "unconfigured" ? "requires_setup" : i.status) as ConnectorState} /></div>
                <p className="mt-1 text-[11px] text-muted-foreground">{i.reason} Last success: {when(i.lastSuccessAt)}.</p>
                {canManage && (
                  <div className="mt-2 flex flex-wrap gap-1.5">
                    <button type="button" className={`${toolbarButtonClass} !px-2 !py-1 !text-[10px]`} disabled={act.isPending} onClick={() => test(i.id)}>{act.isPending ? <Loader2 size={11} className="animate-spin" /> : null} {i.status === "failed" || i.status === "degraded" ? "Retry test" : "Test connection"}</button>
                    <button type="button" className={`${toolbarButtonClass} !px-2 !py-1 !text-[10px]`} disabled={act.isPending} onClick={() => toggle(i.id, i.enabled)}>{i.enabled ? "Disable" : "Enable"}</button>
                    <button type="button" className={`${toolbarButtonClass} !px-2 !py-1 !text-[10px]`} disabled={act.isPending} onClick={() => disconnect(i.id, i.name)}>Disconnect</button>
                  </div>
                )}
              </li>
            ))}</ul>
            {canManage && !!entry.instances.length && <p className="text-[11px] text-muted-foreground">Edit endpoint, secret name or notes in the <Link href="/operations-center" className="font-bold underline">Integration Center</Link>. Changing connection settings clears the earlier test, so the state goes back to “Requires setup” until you test again.</p>}
          </section>
        </>
      )}
    </Shell>
  );
}

/* ------------------------------- webhooks, audit, secrets ------------------------------- */
function Webhooks() {
  const q = useQuery({ queryKey: ["connector-webhooks"], queryFn: () => apiFetch<{ configured: boolean; path: string; sources: string[]; signature: string; note: string }>("/connectors/webhooks") });
  return (
    <Shell title="Webhooks" intro="Inbound alarms from your monitoring tools use one authenticated endpoint.">
      {q.isLoading && <Loading />}
      {q.isError && <LoadError what="webhook status" onRetry={() => void q.refetch()} />}
      {q.data && (
        <section className="space-y-2 rounded-xl border border-border bg-card p-4 text-xs">
          <p><strong>Status:</strong> {q.data.configured ? <span className="font-bold text-emerald-600">Switched on (secret set on the server)</span> : <span className="font-bold text-amber-600">Off: set NMS_WEBHOOK_SECRET (16+ characters) in the server secrets</span>}</p>
          <p><strong>Endpoint:</strong> <code>POST {q.data.path}</code> with source one of {q.data.sources.join(", ")}</p>
          <p><strong>Authentication:</strong> {q.data.signature}</p>
          <p className="text-muted-foreground">{q.data.note}</p>
        </section>
      )}
    </Shell>
  );
}

type AuditItem = { at: string; source: string; subject: string; type: string; ok: boolean; summary: string; by: string };
function Audit() {
  const q = useQuery({ queryKey: ["connector-audit"], queryFn: () => apiFetch<AuditItem[]>("/connectors/audit") });
  return (
    <Shell title="Audit Explorer" intro="Integration events (tests, notifications) and security/NOC activity, newest first. Read-only." actions={<button type="button" className={toolbarButtonClass} onClick={() => void q.refetch()} disabled={q.isFetching}><RefreshCw size={12} /> Refresh</button>}>
      {q.isLoading && <Loading />}
      {q.isError && <LoadError what="the audit trail" onRetry={() => void q.refetch()} />}
      {q.data && !q.data.length && <p className="rounded-xl border border-dashed border-border p-6 text-center text-xs text-muted-foreground">No audit entries yet.</p>}
      {!!q.data?.length && (
        <div className="overflow-x-auto rounded-xl border border-border bg-card">
          <table className="w-full min-w-[720px] text-left text-xs"><thead className="bg-muted/50 text-[10px] font-bold uppercase tracking-wide text-muted-foreground"><tr><th className="px-3 py-2">When</th><th className="px-3 py-2">Source</th><th className="px-3 py-2">Subject</th><th className="px-3 py-2">Detail</th><th className="px-3 py-2">By</th></tr></thead>
            <tbody className="divide-y divide-border">{q.data.map((a, i) => <tr key={i}><td className="whitespace-nowrap px-3 py-2">{when(a.at)}</td><td className="px-3 py-2">{a.source}</td><td className="px-3 py-2 font-bold">{a.subject}</td><td className={`px-3 py-2 ${a.ok ? "" : "font-bold text-red-600"}`}>{a.summary}</td><td className="px-3 py-2">{a.by || "—"}</td></tr>)}</tbody>
          </table>
        </div>
      )}
    </Shell>
  );
}

type IntegrationRow = { id: number; name: string; category: string; secretRef?: string; secretConfigured?: boolean | null; environment: string };
function Secrets() {
  const q = useQuery({ queryKey: ["ops-integrations"], queryFn: () => apiFetch<IntegrationRow[]>("/ops/integrations") });
  const rows = (q.data ?? []).filter((r) => r.secretRef);
  return (
    <Shell title="Secret References" intro="Integrations never store a secret. They name a server secret, and the server reads it when needed. This page shows the names and whether each is set; values are never shown.">
      {q.isLoading && <Loading />}
      {q.isError && <LoadError what="secret references" onRetry={() => void q.refetch()} />}
      {q.data && !rows.length && <p className="rounded-xl border border-dashed border-border p-6 text-center text-xs text-muted-foreground">No integration references a server secret yet.</p>}
      {!!rows.length && (
        <div className="overflow-x-auto rounded-xl border border-border bg-card">
          <table className="w-full min-w-[560px] text-left text-xs"><thead className="bg-muted/50 text-[10px] font-bold uppercase tracking-wide text-muted-foreground"><tr><th className="px-3 py-2">Integration</th><th className="px-3 py-2">Secret name</th><th className="px-3 py-2">On the server</th></tr></thead>
            <tbody className="divide-y divide-border">{rows.map((r) => <tr key={r.id}><td className="px-3 py-2 font-bold">{r.name}<span className="block text-[10px] font-normal text-muted-foreground">{r.environment}</span></td><td className="px-3 py-2"><code>{r.secretRef}</code></td><td className="px-3 py-2">{r.secretConfigured ? <span className="font-bold text-emerald-600">Set ✓</span> : <span className="font-bold text-red-600">Not set ✗</span>}</td></tr>)}</tbody>
          </table>
        </div>
      )}
    </Shell>
  );
}

/* ------------------------------- router ------------------------------- */
const STAFF_ROLES = ["superadmin", "super_admin", "admin"];
function NotForRole() {
  return <Shell title="Not available"><p className="text-xs text-muted-foreground">This page is not available to your role. <Link href={`${ROOT}/catalog`} className="font-bold underline">Back to the catalog</Link></p></Shell>;
}

export default function AdvancedToolsPage() {
  const [location] = useLocation();
  const catalog = useConnectorCatalog();
  const role = catalog.data?.role;
  const path = location.replace(/\/+$/, "");
  const detail = /^\/advanced-tools\/c\/([a-z0-9_]+)$/.exec(path);
  if (detail) return <Detail id={detail[1]} />;
  if (path === `${ROOT}/connected`) return <Connected />;
  if (path === `${ROOT}/health`) return <Health />;
  if (path === `${ROOT}/webhooks`) return <Webhooks />;
  // The server refuses these for other roles too; this only avoids showing a misleading empty page.
  if (path === `${ROOT}/audit`) return catalog.isLoading ? <Loading /> : role && STAFF_ROLES.includes(role) ? <Audit /> : <NotForRole />;
  if (path === `${ROOT}/secrets`) return catalog.isLoading ? <Loading /> : role === "superadmin" ? <Secrets /> : <NotForRole />;
  return <Browse />;
}
