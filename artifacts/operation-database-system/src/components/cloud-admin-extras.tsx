// @ts-nocheck -- loosely typed API payloads
import { downloadStyledRows } from "@/lib/styled-export";
import { useEffect, useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { AlertTriangle, CheckCircle2, Info, Loader2, RefreshCw } from "lucide-react";
import { apiFetch } from "@/lib/api-fetch";
import { slaState } from "@/lib/sla";
import { filterAudit, healthChecks, inactiveAccounts, summarizeUsers, toCsv } from "@/lib/admin-insights";
import { CopyButton, toolbarButtonClass } from "@/components/toolbar-bits";
import { poll } from "@/lib/poll";

const card = "rounded-lg border border-border bg-card";
const inputCls = "rounded-lg border border-input bg-background px-3 py-2 text-xs outline-none focus:border-primary";
const download = (name: string, text: string, type: string) => {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const a = document.createElement("a");
  a.href = url; a.download = name; a.click();
  URL.revokeObjectURL(url);
};

function useAdminData() {
  const members = useQuery({ queryKey: ["ca", "members"], queryFn: () => apiFetch<any[]>("/team/members"), refetchInterval: poll(30000) });
  const tickets = useQuery({ queryKey: ["ca", "tickets"], queryFn: () => apiFetch<any[]>("/support/tickets"), refetchInterval: poll(30000) });
  const alarms = useQuery({ queryKey: ["ca", "alarms"], queryFn: () => apiFetch<any>("/v1/alarms"), refetchInterval: 15000, retry: 1 });
  const inbox = useQuery({ queryKey: ["ca", "inbox"], queryFn: () => apiFetch<any>("/support/inbox/status"), refetchInterval: 30000, retry: 1 });
  const cloud = useQuery({ queryKey: ["ca", "cloud"], queryFn: () => apiFetch<any>("/cloud/overview"), refetchInterval: 30000, retry: 1 });
  const integ = useQuery({ queryKey: ["ca", "integrations"], queryFn: () => apiFetch<any>("/v1/integrations/status"), retry: 1 });
  const log = useQuery({ queryKey: ["ca", "log"], queryFn: () => apiFetch<any[]>("/admin/system-log"), refetchInterval: 30000 });
  return { members, tickets, alarms, inbox, cloud, integ, log };
}

const Stat = ({ label, value, tone = "" }: { label: string; value: any; tone?: string }) => (
  <div className={`${card} p-4`}>
    <p className="text-[10px] font-bold uppercase tracking-[.16em] text-muted-foreground">{label}</p>
    <p className={`mt-1 text-2xl font-extrabold ${tone}`}>{value}</p>
  </div>
);

const StatusIcon = ({ s }: { s: string }) => s === "ok" ? <CheckCircle2 size={15} className="text-emerald-500" /> : s === "warn" ? <AlertTriangle size={15} className="text-amber-500" /> : <Info size={15} className="text-muted-foreground" />;

/** One-screen picture of the whole system, from live data, with a health checklist. */
export function CommandCenter() {
  const d = useAdminData();
  const now = Date.now();
  const users = useMemo(() => summarizeUsers(d.members.data ?? [], now), [d.members.data]);
  const overdue = useMemo(() => (d.tickets.data ?? []).filter((t: any) => slaState(t.createdAt, t.priority, t.status)?.tone === "overdue").length, [d.tickets.data]);
  const openTickets = (d.tickets.data ?? []).filter((t: any) => t.status !== "resolved").length;
  const signIns24h = (d.log.data ?? []).filter((e: any) => e.action === "User signed in" && now - Date.parse(e.createdAt) < 86_400_000).length;
  const checks = healthChecks({
    inboxConnected: d.inbox.data ? Boolean(d.inbox.data.connected) : null,
    webhookConfigured: d.integ.data ? Boolean(d.integ.data.webhookConfigured) : null,
    overdueTickets: overdue,
    p1Alarms: d.alarms.data?.counts?.p1 ?? 0,
    maintenanceActive: Boolean(d.cloud.data?.maintenance?.active),
    cloudAdmins: users.byRole.superadmin ?? 0,
    bootstrapKeyPresent: d.integ.data ? Boolean(d.integ.data.bootstrapKeyPresent) : null,
  });
  const loading = d.members.isLoading || d.tickets.isLoading;
  const refetchAll = () => Object.values(d).forEach((q: any) => void q.refetch());
  const snapshot = () => download(`system-snapshot-${new Date().toISOString().slice(0, 10)}.json`, JSON.stringify({
    generatedAt: new Date().toISOString(), users, openTickets, overdueTickets: overdue, signIns24h, alarms: d.alarms.data?.counts ?? null,
    health: checks, roster: (d.members.data ?? []).map((m: any) => ({ name: m.name, email: m.email, role: m.role, status: m.status, lastSeenAt: m.lastSeenAt })),
  }, null, 2), "application/json");

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-sm font-extrabold">Command center</h2>
        <div className="flex gap-2">
          <button type="button" className={toolbarButtonClass} onClick={refetchAll}><RefreshCw size={12} /> Refresh</button>
          <button type="button" className={toolbarButtonClass} onClick={snapshot} disabled={loading}>Download snapshot (JSON)</button>
        </div>
      </div>
      {loading ? <p role="status" className="flex items-center gap-2 text-xs text-muted-foreground"><Loader2 size={14} className="animate-spin" /> Loading…</p> : (
        <>
          <div className="grid gap-3 sm:grid-cols-3 lg:grid-cols-6">
            <Stat label="Accounts" value={users.total} />
            <Stat label="Online now" value={users.online} tone="text-emerald-500" />
            <Stat label="Open tickets" value={openTickets} />
            <Stat label="Overdue" value={overdue} tone={overdue ? "text-destructive" : ""} />
            <Stat label="Alarms firing" value={d.alarms.data?.counts?.firing ?? "-"} tone={d.alarms.data?.counts?.p1 ? "text-destructive" : ""} />
            <Stat label="Sign-ins (24h)" value={signIns24h} />
          </div>
          <div className="grid gap-5 lg:grid-cols-[1.2fr_.8fr]">
            <section className={card} aria-label="Health checklist">
              <h3 className="border-b border-border px-4 py-3 text-sm font-extrabold">Health checklist</h3>
              <ul className="divide-y divide-border">
                {checks.map((c) => (
                  <li key={c.id} className="flex items-start gap-3 px-4 py-3 text-xs">
                    <StatusIcon s={c.status} />
                    <div><p className="font-bold">{c.label}</p><p className="text-muted-foreground">{c.detail}</p></div>
                  </li>
                ))}
              </ul>
            </section>
            <section className={card} aria-label="People by role">
              <h3 className="border-b border-border px-4 py-3 text-sm font-extrabold">People by role</h3>
              <ul className="divide-y divide-border text-xs">
                {Object.entries(users.byRole).map(([role, n]) => (
                  <li key={role} className="flex justify-between px-4 py-2.5"><span className="font-bold capitalize">{role.replace("_", " ")}</span><span className="font-mono">{n as number}</span></li>
                ))}
                <li className="flex justify-between px-4 py-2.5 text-muted-foreground"><span>Suspended</span><span className="font-mono">{users.suspended}</span></li>
                <li className="flex justify-between px-4 py-2.5 text-muted-foreground"><span>Never signed in</span><span className="font-mono">{users.neverSeen}</span></li>
              </ul>
            </section>
          </div>
        </>
      )}
    </div>
  );
}

/** Privileged accounts, inactive accounts (bulk remove) and an audit explorer with CSV export. */
export function SecurityAccess() {
  const qc = useQueryClient();
  const d = useAdminData();
  const members = d.members.data ?? [];
  const privileged = members.filter((m: any) => ["superadmin", "super_admin", "admin"].includes(m.role));
  const stale = useMemo(() => inactiveAccounts(members, 30), [d.members.data]);
  const [sel, setSel] = useState<number[]>([]);
  const [confirm, setConfirm] = useState(false);
  const [typed, setTyped] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  useEffect(() => { setSel((prev) => prev.filter((id) => stale.some((m: any) => m.id === id))); }, [stale.map((m: any) => m.id).join(",")]);
  const allSel = stale.length > 0 && sel.length === stale.length;
  const removeSel = async () => {
    setBusy(true); setErr("");
    const res = await Promise.allSettled(sel.map((id) => apiFetch(`/team/members/${id}`, { method: "DELETE" })));
    const failed = res.filter((r) => r.status === "rejected").length;
    if (failed) setErr(`${failed} of ${sel.length} could not be removed.`);
    setSel([]); setConfirm(false); setTyped(""); setBusy(false);
    await qc.invalidateQueries({ queryKey: ["ca"] });
  };

  const [cat, setCat] = useState("all");
  const [q, setQ] = useState("");
  const [days, setDays] = useState<number | null>(7);
  const entries = d.log.data ?? [];
  const cats = Array.from(new Set(entries.map((e: any) => e.category).filter(Boolean)));
  const shown = filterAudit(entries, { category: cat, q, sinceDays: days });

  return (
    <div className="space-y-5">
      <section className={card} aria-label="Privileged accounts">
        <h3 className="border-b border-border px-4 py-3 text-sm font-extrabold">Privileged accounts ({privileged.length})</h3>
        <div className="overflow-x-auto"><table className="w-full text-xs"><thead><tr className="text-left text-muted-foreground"><th className="px-4 py-2">Name</th><th>Role</th><th>Status</th><th>Last seen</th></tr></thead>
          <tbody>{privileged.map((m: any) => (<tr key={m.id} className="border-t border-border"><td className="px-4 py-2"><strong>{m.name}</strong><div className="text-muted-foreground">{m.email}</div></td><td className="capitalize">{String(m.role).replace("_", " ")}</td><td>{m.status ?? "active"}</td><td>{m.lastSeenAt ? new Date(m.lastSeenAt).toLocaleString() : "never"}</td></tr>))}</tbody></table></div>
      </section>

      <section className={card} aria-label="Inactive accounts">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border px-4 py-3">
          <h3 className="text-sm font-extrabold">Inactive for 30+ days ({stale.length})</h3>
          <label className="inline-flex items-center gap-2 text-xs font-bold"><input type="checkbox" aria-label="Select all inactive accounts" checked={allSel} disabled={!stale.length} onChange={() => { setConfirm(false); setSel(allSel ? [] : stale.map((m: any) => m.id)); }} /> Select all</label>
        </div>
        {sel.length > 0 && (
          <div role="status" className="flex flex-wrap items-center gap-2 border-b border-border px-4 py-2 text-xs">
            <strong>{sel.length} selected</strong>
            {!confirm ? <button type="button" className={toolbarButtonClass} onClick={() => setConfirm(true)}>Remove selected</button> : (
              <>
                <input aria-label="Type DELETE to confirm" className={`${inputCls} w-28`} placeholder="Type DELETE" value={typed} onChange={(e) => setTyped(e.target.value)} />
                <button type="button" className={toolbarButtonClass} disabled={busy || typed.trim() !== "DELETE"} onClick={() => void removeSel()}>Yes, remove</button>
                <button type="button" className={toolbarButtonClass} disabled={busy} onClick={() => { setConfirm(false); setTyped(""); }}>Cancel</button>
              </>
            )}
            {err && <span role="alert" className="font-bold text-destructive">{err}</span>}
          </div>
        )}
        {!stale.length ? <p className="px-4 py-5 text-center text-xs text-muted-foreground">No inactive accounts.</p> : (
          <ul className="divide-y divide-border">{stale.map((m: any) => (
            <li key={m.id} className="flex items-center gap-3 px-4 py-2.5 text-xs">
              <input type="checkbox" aria-label={`Select ${m.name}`} checked={sel.includes(m.id)} onChange={() => { setConfirm(false); setSel((p) => (p.includes(m.id) ? p.filter((x) => x !== m.id) : [...p, m.id])); }} />
              <span className="min-w-0 flex-1 truncate"><strong>{m.name}</strong> <span className="text-muted-foreground">{m.email}</span></span>
              <span className="text-muted-foreground">{m.lastSeenAt ? `seen ${new Date(m.lastSeenAt).toLocaleDateString()}` : "never signed in"}</span>
            </li>))}</ul>
        )}
        <p className="px-4 py-2 text-[11px] text-muted-foreground">Removing an account deletes its roster entry only; the person can sign up again as a NOC Agent. Cloud Administrator seats are never listed here.</p>
      </section>

      <section className={card} aria-label="Audit explorer">
        <div className="flex flex-wrap items-center gap-2 border-b border-border px-4 py-3">
          <h3 className="mr-2 text-sm font-extrabold">Audit explorer</h3>
          <select aria-label="Category" className={inputCls} value={cat} onChange={(e) => setCat(e.target.value)}><option value="all">All categories</option>{cats.map((c: any) => <option key={c} value={c}>{c}</option>)}</select>
          <select aria-label="Period" className={inputCls} value={days ?? ""} onChange={(e) => setDays(e.target.value ? Number(e.target.value) : null)}><option value="1">Last 24 hours</option><option value="7">Last 7 days</option><option value="30">Last 30 days</option><option value="">All time</option></select>
          <input aria-label="Search the log" className={`${inputCls} min-w-40 flex-1`} placeholder="Search…" value={q} onChange={(e) => setQ(e.target.value)} />
          <button type="button" className={toolbarButtonClass} onClick={() => void d.log.refetch()}><RefreshCw size={12} /> Refresh</button>
          <button type="button" className={toolbarButtonClass} disabled={cat === "all" && !q && days === 7} onClick={() => { setCat("all"); setQ(""); setDays(7); }}>Clear filters</button>
          <button type="button" className={toolbarButtonClass} disabled={!shown.length} onClick={() => downloadStyledRows(`audit-${new Date().toISOString().slice(0, 10)}`, [["Time", "Category", "Action", "Detail"], ...shown.map((e: any) => [e.createdAt, e.category, e.action, e.detail])], "Audit log")}>Download Excel</button>
        </div>
        <p className="px-4 py-2 text-[11px] text-muted-foreground">{shown.length} of {entries.length} entries</p>
        <ul className="max-h-96 divide-y divide-border overflow-auto">
          {shown.slice(0, 200).map((e: any) => (
            <li key={e.id} className="flex flex-wrap items-baseline gap-x-3 px-4 py-2 text-xs"><span className="font-mono text-[10px] text-muted-foreground">{new Date(e.createdAt).toLocaleString()}</span><span className="rounded bg-muted px-1.5 py-0.5 text-[10px] font-bold">{e.category}</span><strong>{e.action}</strong><span className="text-muted-foreground">{e.detail}</span></li>
          ))}
          {!shown.length && <li className="px-4 py-6 text-center text-xs text-muted-foreground">{d.log.isLoading ? "Loading…" : "No entries match."}</li>}
        </ul>
      </section>
    </div>
  );
}

/** The automatically created webhook token (Cloud Administrator only). */
function WebhookToken() {
  const qc = useQueryClient();
  const [show, setShow] = useState(false);
  const q = useQuery({ queryKey: ["webhook-setup"], queryFn: () => apiFetch<any>("/integrations/webhook-setup") });
  const rotate = useMutation({ mutationFn: () => apiFetch<any>("/integrations/webhook-setup/rotate", { method: "POST" }), onSuccess: (d) => qc.setQueryData(["webhook-setup"], d) });
  if (!q.data) return null;
  return (
    <div className="space-y-2 border-t border-border px-4 py-3 text-xs">
      <p><strong>Token:</strong> {q.data.automatic ? "created automatically, already switched on" : "set in the server secrets (not shown)"}</p>
      {q.data.automatic && (
        <div className="flex flex-wrap items-center gap-2">
          <code className="min-w-0 flex-1 truncate font-mono text-[11px]">{show ? q.data.token : "•".repeat(24)}</code>
          <button type="button" className={toolbarButtonClass} onClick={() => setShow(!show)}>{show ? "Hide" : "Show"}</button>
          <CopyButton text={q.data.token} />
          <button type="button" className={toolbarButtonClass} disabled={rotate.isPending} onClick={() => { if (window.confirm("Create a new token? The old one stops working immediately, so update your monitoring tools.")) rotate.mutate(); }}>New token</button>
        </div>
      )}
      <p className="text-muted-foreground">Send it in the header <code>x-webhook-token</code>. Example: <code>curl -X POST -H "x-webhook-token: TOKEN" -H "content-type: application/json" -d @alarm.json URL</code></p>
    </div>
  );
}

/** Which integrations and secrets are configured (never their values), plus ready-to-copy webhook URLs. */
export function Integrations() {
  const d = useAdminData();
  const base = `${window.location.origin}/api/v1/alarms/webhook`;
  const rows = [
    ["Alarm webhook (NMS)", d.integ.data ? (d.integ.data.webhookConfigured ? "Configured" : "Starting up (automatic): restart the server once") : "…", d.integ.data?.webhookConfigured],
    ["Support inbox (IMAP/SMTP)", d.inbox.data ? (d.inbox.data.connected ? `${d.inbox.data.provider ?? "Mailbox"} connected` : "Not connected") : "…", d.inbox.data?.connected],
    ["Cloud Administrator email", d.integ.data ? `${d.integ.data.ownerEmail}${d.integ.data.ownerEmailFromSecret ? " (from SUPERADMIN_EMAIL)" : " (built-in default)"}` : "…", true],
    ["NOC agents may edit the shared mailbox", d.integ.data ? "Yes (setup allowed; only admins can disconnect)" : "…", true],
    ["Recovery key (SUPERADMIN_BOOTSTRAP_KEY)", d.integ.data ? (d.integ.data.bootstrapKeyPresent ? "Present: remove it after recovery" : "Not set (good)") : "…", d.integ.data ? !d.integ.data.bootstrapKeyPresent : undefined],
  ];
  return (
    <div className="space-y-5">
      <section className={card} aria-label="Integration status">
        <div className="flex items-center justify-between border-b border-border px-4 py-3"><h3 className="text-sm font-extrabold">Integration status</h3>
          <button type="button" className={toolbarButtonClass} onClick={() => { void d.integ.refetch(); void d.inbox.refetch(); }}><RefreshCw size={12} /> Refresh</button></div>
        <ul className="divide-y divide-border">{rows.map(([label, value, ok]: any) => (
          <li key={label} className="flex items-start gap-3 px-4 py-3 text-xs"><StatusIcon s={ok === undefined ? "info" : ok ? "ok" : "warn"} /><div><p className="font-bold">{label}</p><p className="text-muted-foreground">{value}</p></div></li>))}</ul>
        <p className="px-4 py-2 text-[11px] text-muted-foreground">Secrets are changed in your hosting environment (Replit Secrets). Their values are never shown here.</p>
      </section>
      <section className={card} aria-label="Webhook addresses">
        <h3 className="border-b border-border px-4 py-3 text-sm font-extrabold">Webhook addresses</h3>
        <ul className="divide-y divide-border">{["zabbix", "grafana", "alertmanager", "prtg", "solarwinds", "generic"].map((s) => (
          <li key={s} className="flex flex-wrap items-center gap-3 px-4 py-2.5 text-xs"><span className="w-28 font-bold capitalize">{s}</span><code className="min-w-0 flex-1 truncate font-mono text-[11px]">{`${base}/${s}`}</code><CopyButton text={`${base}/${s}`} /></li>))}</ul>
        <WebhookToken />
        <p className="px-4 py-2 text-[11px] text-muted-foreground">Send the header <code>x-webhook-token: &lt;your secret&gt;</code> with each request. Full steps: docs/NOC-PLATFORM-BLUEPRINT.md, section 3.</p>
      </section>
    </div>
  );
}

const TEMPLATES = [
  ["Planned maintenance", "Planned maintenance", "A planned maintenance window is scheduled. Some services may be unavailable. Please finish urgent work beforehand and follow updates here.", "high"],
  ["Service restored", "Service restored", "The earlier disruption has been resolved and services are back to normal. Thank you for your patience.", "normal"],
  ["Security advisory", "Security advisory", "Please do not share passwords or click unexpected links. Report anything suspicious to the Cloud Administrator immediately.", "critical"],
];

/** Emergency broadcast to everyone, using the real Notice board (so it appears there, in alerts and in history). */
export function Broadcast() {
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [priority, setPriority] = useState("high");
  const [ok, setOk] = useState(false);
  const [sure, setSure] = useState(false);
  const send = useMutation({
    mutationFn: () => apiFetch("/notices", { method: "POST", body: JSON.stringify({ title: title.trim(), body: body.trim(), priority, targetRole: "all", broadcast: true }) }),
    onSuccess: () => { setOk(true); setTitle(""); setBody(""); setSure(false); },
  });
  const valid = title.trim().length >= 3 && body.trim().length >= 3;
  return (
    <section className={`${card} p-5`} aria-label="Broadcast">
      <h3 className="mb-1 text-sm font-extrabold">Broadcast to everyone</h3>
      <p className="mb-4 text-xs text-muted-foreground">Publishes a notice that every team member sees on the Notice board and in their alerts. Only you (the Cloud Administrator) can delete it later; others cannot. It stays in the notice history.</p>
      <div className="mb-3 flex flex-wrap gap-2">{TEMPLATES.map(([label, t, b, p]) => (<button key={label} type="button" className={toolbarButtonClass} onClick={() => { setTitle(t); setBody(b); setPriority(p); setOk(false); setSure(false); }}>{label}</button>))}</div>
      <div className="grid gap-3 sm:max-w-xl">
        <input aria-label="Title" className={`${inputCls} w-full`} placeholder="Title" maxLength={120} value={title} onChange={(e) => { setTitle(e.target.value); setOk(false); }} />
        <textarea aria-label="Message" className={`${inputCls} min-h-28 w-full`} placeholder="Message" maxLength={4000} value={body} onChange={(e) => { setBody(e.target.value); setOk(false); }} />
        <label className="text-xs font-bold">Priority <select className={`${inputCls} ml-2`} value={priority} onChange={(e) => setPriority(e.target.value)}><option value="normal">Normal</option><option value="high">High</option><option value="critical">Critical</option></select></label>
        <label className="flex items-center gap-2 text-xs"><input type="checkbox" checked={sure} onChange={(e) => setSure(e.target.checked)} /> I understand this notifies the whole team</label>
        <div className="flex items-center gap-3">
          <button type="button" disabled={!valid || !sure || send.isPending} onClick={() => send.mutate()} className="rounded-md bg-primary px-4 py-2 text-xs font-extrabold text-primary-foreground disabled:opacity-50">{send.isPending ? "Sending…" : "Send broadcast"}</button>
          {send.isError && <span role="alert" className="text-xs font-bold text-destructive">{send.error.message}</span>}
          {ok && <span role="status" className="text-xs font-bold text-emerald-600">Sent. It is now on the Notice board.</span>}
        </div>
      </div>
    </section>
  );
}
