import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Activity,
  Check,
  Copy,
  KeyRound,
  Loader2,
  Megaphone,
  Plug,
  RefreshCw,
  ShieldAlert,
  Trash2,
  Webhook,
} from "lucide-react";
import { apiFetch } from "@/lib/api-fetch";
import { poll } from "@/lib/poll";

export function CommandCenter() {
  const health = useQuery({
    queryKey: ["monitoring-health"],
    queryFn: () =>
      apiFetch<{
        checkedAt: string;
        services: Array<{ service: string; state: string }>;
        metrics: { activeMembers: number; openTickets: number; uptimeSeconds: number };
      }>("/monitoring/health"),
    refetchInterval: poll(15000),
  });

  const ops = useQuery({
    queryKey: ["ops-overview"],
    queryFn: () =>
      apiFetch<{
        integrations: { total: number; byStatus: Record<string, number> };
        devices: { total: number; byStatus: Record<string, number>; stale: number };
        alarms: { firing: number; p1: number; p2: number };
        tickets: { open: number; slaBreached: number; openEscalations: number };
        recent: Array<{ at: string; action: string; category: string; detail: string }>;
      }>("/ops/overview"),
    refetchInterval: poll(15000),
    retry: false,
  });

  const cloud = useQuery({
    queryKey: ["cloud-overview"],
    queryFn: () =>
      apiFetch<{
        controls: Array<{ pageId: string; enabled: boolean; locked: boolean; readOnly: boolean }>;
        maintenance: { active: boolean; enabled: boolean; banner: string };
      }>("/cloud/overview"),
    refetchInterval: poll(15000),
  });

  const services = health.data?.services ?? [];
  const restrictedPages = (cloud.data?.controls ?? []).filter(
    (c) => !c.enabled || c.locked || c.readOnly,
  ).length;

  return (
    <div className="space-y-5">
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <div className="rounded-xl border border-border bg-card p-4">
          <p className="text-[10px] font-bold uppercase text-muted-foreground">Active members</p>
          <p className="mt-1 text-2xl font-extrabold">{health.data?.metrics?.activeMembers ?? "—"}</p>
        </div>
        <div className="rounded-xl border border-border bg-card p-4">
          <p className="text-[10px] font-bold uppercase text-muted-foreground">Open tickets</p>
          <p className="mt-1 text-2xl font-extrabold">{ops.data?.tickets?.open ?? health.data?.metrics?.openTickets ?? "—"}</p>
        </div>
        <div className="rounded-xl border border-border bg-card p-4">
          <p className="text-[10px] font-bold uppercase text-muted-foreground">Firing alarms</p>
          <p className="mt-1 text-2xl font-extrabold">{ops.data?.alarms?.firing ?? 0}</p>
        </div>
        <div className="rounded-xl border border-border bg-card p-4">
          <p className="text-[10px] font-bold uppercase text-muted-foreground">Maintenance mode</p>
          <p className="mt-1 text-2xl font-extrabold">
            {cloud.data?.maintenance?.active ? "ON" : "Normal"}
          </p>
          <p className="text-[11px] text-muted-foreground">{restrictedPages} page rule(s) active</p>
        </div>
      </div>

      <div className="grid gap-5 lg:grid-cols-2">
        <section className="rounded-xl border border-border bg-card">
          <header className="flex items-center justify-between border-b border-border px-4 py-3">
            <div className="flex items-center gap-2">
              <Activity size={15} className="text-primary" />
              <h3 className="text-sm font-extrabold">Platform services</h3>
            </div>
            <button
              type="button"
              onClick={() => void health.refetch()}
              className="inline-flex items-center gap-1 rounded-md border border-border px-2.5 py-1 text-[11px] font-bold hover:bg-muted"
            >
              <RefreshCw size={11} /> Refresh
            </button>
          </header>
          <div className="divide-y divide-border">
            {health.isLoading && (
              <p className="px-4 py-6 text-center text-xs text-muted-foreground">
                <Loader2 className="inline animate-spin" size={14} /> Checking services…
              </p>
            )}
            {services.map((s) => {
              const good = ["healthy", "verified", "ready", "running", "connected"].includes(s.state);
              return (
                <div key={s.service} className="flex items-center justify-between px-4 py-2.5 text-xs">
                  <span className="font-bold capitalize">{s.service.replace(/-/g, " ")}</span>
                  <span
                    className={`rounded-full px-2.5 py-0.5 text-[10px] font-extrabold uppercase ${
                      good
                        ? "bg-emerald-500/10 text-emerald-700 dark:text-emerald-300"
                        : "bg-amber-500/10 text-amber-700 dark:text-amber-300"
                    }`}
                  >
                    {s.state}
                  </span>
                </div>
              );
            })}
          </div>
        </section>

        <section className="rounded-xl border border-border bg-card">
          <header className="border-b border-border px-4 py-3">
            <h3 className="text-sm font-extrabold">Recent operations feed</h3>
          </header>
          <div className="max-h-[340px] divide-y divide-border overflow-y-auto">
            {!(ops.data?.recent ?? []).length ? (
              <p className="px-4 py-6 text-center text-xs text-muted-foreground">No recent activity.</p>
            ) : (
              ops.data!.recent.map((e, idx) => (
                <div key={`${e.at}-${idx}`} className="px-4 py-2.5 text-xs">
                  <p className="font-bold">{e.action}</p>
                  <p className="text-[11px] text-muted-foreground">
                    {e.category}
                    {e.detail ? ` · ${e.detail}` : ""} · {new Date(e.at).toLocaleString()}
                  </p>
                </div>
              ))
            )}
          </div>
        </section>
      </div>
    </div>
  );
}

export function SecurityAccess() {
  const qc = useQueryClient();
  const [confirmRevokeId, setConfirmRevokeId] = useState<number | null>(null);

  const devices = useQuery({
    queryKey: ["admin-devices"],
    queryFn: () => apiFetch<{ devices: any[]; blocks: any[] }>("/admin/devices"),
  });
  const conns = useQuery({
    queryKey: ["connections-admin"],
    queryFn: () =>
      apiFetch<Array<{ id: number; provider: string; accountEmail: string | null; memberName: string; status: string; connectedAt: string }>>("/connections/admin"),
  });
  const logs = useQuery({
    queryKey: ["admin-system-log"],
    queryFn: () =>
      apiFetch<Array<{ id: number; action: string; category: string; detail: string | null; createdAt: string }>>("/admin/system-log"),
  });

  const revoke = useMutation({
    mutationFn: (id: number) => apiFetch(`/connections/admin/${id}`, { method: "DELETE" }),
    onSuccess: () => {
      setConfirmRevokeId(null);
      void qc.invalidateQueries({ queryKey: ["connections-admin"] });
    },
  });

  const securityLogs = (logs.data ?? []).filter(
    (l) => l.category === "security" || l.category === "auth",
  );

  return (
    <div className="space-y-5">
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
        <div className="rounded-xl border border-border bg-card p-4">
          <p className="text-[10px] font-bold uppercase text-muted-foreground">Tracked devices</p>
          <p className="mt-1 text-2xl font-extrabold">{devices.data?.devices?.length ?? 0}</p>
        </div>
        <div className="rounded-xl border border-border bg-card p-4">
          <p className="text-[10px] font-bold uppercase text-muted-foreground">Active IP / device blocks</p>
          <p className="mt-1 text-2xl font-extrabold">{devices.data?.blocks?.length ?? 0}</p>
        </div>
        <div className="rounded-xl border border-border bg-card p-4">
          <p className="text-[10px] font-bold uppercase text-muted-foreground">User OAuth grants</p>
          <p className="mt-1 text-2xl font-extrabold">{conns.data?.length ?? 0}</p>
        </div>
      </div>

      <section className="rounded-xl border border-border bg-card">
        <header className="flex items-center gap-2 border-b border-border px-4 py-3">
          <KeyRound size={15} className="text-primary" />
          <h3 className="text-sm font-extrabold">Connected user OAuth accounts</h3>
        </header>
        <div className="divide-y divide-border">
          {!(conns.data ?? []).length ? (
            <p className="px-4 py-6 text-center text-xs text-muted-foreground">No OAuth accounts connected.</p>
          ) : (
            conns.data!.map((c) => (
              <div key={c.id} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 text-xs">
                <div>
                  <p className="font-extrabold">
                    {c.memberName} · <span className="capitalize">{c.provider}</span>
                  </p>
                  <p className="text-[11px] text-muted-foreground">
                    {c.accountEmail || "No email"} · {c.status} · connected {new Date(c.connectedAt).toLocaleDateString()}
                  </p>
                </div>
                {confirmRevokeId === c.id ? (
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      disabled={revoke.isPending}
                      onClick={() => revoke.mutate(c.id)}
                      className="rounded bg-red-600 px-2.5 py-1 text-[11px] font-bold text-white"
                    >
                      Confirm revoke
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmRevokeId(null)}
                      className="rounded border border-border px-2 py-1 text-[11px] font-bold"
                    >
                      Cancel
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => setConfirmRevokeId(c.id)}
                    className="rounded border border-border px-2.5 py-1 text-[11px] font-bold hover:bg-muted"
                  >
                    Revoke
                  </button>
                )}
              </div>
            ))
          )}
        </div>
      </section>

      <section className="rounded-xl border border-border bg-card">
        <header className="flex items-center gap-2 border-b border-border px-4 py-3">
          <ShieldAlert size={15} className="text-primary" />
          <h3 className="text-sm font-extrabold">Security & authentication audit events</h3>
        </header>
        <div className="max-h-[360px] divide-y divide-border overflow-y-auto">
          {!securityLogs.length ? (
            <p className="px-4 py-6 text-center text-xs text-muted-foreground">No security audit events recorded.</p>
          ) : (
            securityLogs.slice(0, 80).map((e) => (
              <div key={e.id} className="px-4 py-2.5 text-xs">
                <p className="font-bold">{e.action}</p>
                <p className="text-[11px] text-muted-foreground">
                  {e.detail || "—"} · {new Date(e.createdAt).toLocaleString()}
                </p>
              </div>
            ))
          )}
        </div>
      </section>
    </div>
  );
}

export function Integrations() {
  const qc = useQueryClient();
  const [copied, setCopied] = useState("");
  const [confirmRotate, setConfirmRotate] = useState(false);

  const status = useQuery({
    queryKey: ["v1-integrations-status"],
    queryFn: () =>
      apiFetch<{
        webhookConfigured: boolean;
        ownerEmail: string;
        ownerEmailFromSecret: boolean;
        agentsCanEditMailbox: boolean;
        bootstrapKeyPresent: boolean;
      }>("/v1/integrations/status"),
  });

  const webhook = useQuery({
    queryKey: ["webhook-setup"],
    queryFn: () =>
      apiFetch<{
        configured: boolean;
        automatic: boolean;
        token: string | null;
        header: string;
        urls: Array<{ source: string; url: string }>;
        note: string;
      }>("/integrations/webhook-setup"),
  });

  const connectors = useQuery({
    queryKey: ["ops-integrations"],
    queryFn: () =>
      apiFetch<Array<{ id: number; name: string; categoryLabel: string; status: string; environment: string }>>("/ops/integrations"),
  });

  const oauthSetup = useQuery({
    queryKey: ["connections-setup"],
    queryFn: () =>
      apiFetch<{
        encryptionReady: boolean;
        providers: Array<{ id: string; label: string; redirectUri: string; ready: boolean; missing: string[] }>;
      }>("/connections/setup"),
  });

  const rotate = useMutation({
    mutationFn: () =>
      apiFetch("/integrations/webhook-setup/rotate", { method: "POST", body: "{}" }),
    onSuccess: () => {
      setConfirmRotate(false);
      void qc.invalidateQueries({ queryKey: ["webhook-setup"] });
      void qc.invalidateQueries({ queryKey: ["v1-integrations-status"] });
    },
  });

  const secrets = useQuery({
    queryKey: ["runtime-secrets-status"],
    queryFn: () =>
      apiFetch<{
        webhookConfigured: boolean;
        secrets: Array<{
          name: string;
          purpose: string;
          configured: boolean;
          source: "env" | "stored" | "generated" | "unset";
          length: number;
          rotatable: boolean;
        }>;
      }>("/integrations/secrets-status"),
  });

  const rotateSecret = useMutation({
    mutationFn: (name: string) =>
      apiFetch(`/integrations/secrets-rotate/${encodeURIComponent(name)}`, {
        method: "POST",
        body: "{}",
      }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["runtime-secrets-status"] });
      void qc.invalidateQueries({ queryKey: ["connections-setup"] });
      void qc.invalidateQueries({ queryKey: ["v1-integrations-status"] });
    },
  });

  const copy = async (key: string, val: string) => {
    await navigator.clipboard?.writeText(val);
    setCopied(key);
    window.setTimeout(() => setCopied(""), 1500);
  };

  return (
    <div className="space-y-5">
      <section className="rounded-xl border border-border bg-card p-4 text-xs">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border pb-3">
          <div className="flex items-center gap-2">
            <Webhook size={15} className="text-primary" />
            <div>
              <h3 className="text-sm font-extrabold">Alarm webhook ingestion</h3>
              <p className="text-[11px] text-muted-foreground">{webhook.data?.note}</p>
            </div>
          </div>
          {webhook.data?.automatic &&
            (confirmRotate ? (
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={rotate.isPending}
                  onClick={() => rotate.mutate()}
                  className="rounded-lg bg-red-600 px-3 py-1.5 text-[11px] font-bold text-white"
                >
                  Confirm rotate token
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmRotate(false)}
                  className="rounded-lg border border-border px-2.5 py-1.5 text-[11px] font-bold"
                >
                  Cancel
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => setConfirmRotate(true)}
                className="rounded-lg border border-border px-3 py-1.5 text-[11px] font-bold hover:bg-muted"
              >
                Rotate secret
              </button>
            ))}
        </div>

        <div className="mt-3 space-y-2">
          {webhook.data?.token && (
            <div className="flex items-center gap-2">
              <span className="w-28 shrink-0 font-bold text-muted-foreground">Header token:</span>
              <code className="flex-1 truncate rounded bg-muted px-2.5 py-1.5 font-mono text-[11px]">
                {webhook.data.token}
              </code>
              <button
                type="button"
                onClick={() => void copy("token", webhook.data!.token!)}
                className="inline-flex items-center gap-1 rounded border border-border px-2.5 py-1 text-[11px] font-bold"
              >
                <Copy size={11} /> {copied === "token" ? "Copied" : "Copy"}
              </button>
            </div>
          )}
          {(webhook.data?.urls ?? []).map((u) => (
            <div key={u.source} className="flex items-center gap-2">
              <span className="w-28 shrink-0 font-bold uppercase text-muted-foreground">{u.source}:</span>
              <code className="flex-1 truncate rounded bg-muted px-2.5 py-1.5 font-mono text-[11px]">
                {u.url}
              </code>
              <button
                type="button"
                onClick={() => void copy(u.source, u.url)}
                className="inline-flex items-center gap-1 rounded border border-border px-2.5 py-1 text-[11px] font-bold"
              >
                <Copy size={11} /> {copied === u.source ? "Copied" : "Copy"}
              </button>
            </div>
          ))}
        </div>
      </section>

      <div className="grid gap-5 lg:grid-cols-2">
        <section className="rounded-xl border border-border bg-card p-4 text-xs">
          <div className="mb-3 flex items-center gap-2">
            <Plug size={15} className="text-primary" />
            <h3 className="text-sm font-extrabold">OAuth & server configuration</h3>
          </div>
          <div className="space-y-2">
            <p>
              <strong>Encryption key ready:</strong>{" "}
              {oauthSetup.data?.encryptionReady ? "Yes" : "Missing CONNECTIONS_ENCRYPTION_KEY"}
            </p>
            <p>
              <strong>Owner email:</strong> {status.data?.ownerEmail || "—"}
            </p>
            <p>
              <strong>Agents can edit mailbox:</strong>{" "}
              {status.data?.agentsCanEditMailbox ? "Enabled" : "Disabled"}
            </p>
            <div className="mt-3 divide-y divide-border rounded-lg border border-border">
              {(oauthSetup.data?.providers ?? []).map((p) => (
                <div key={p.id} className="p-2.5">
                  <div className="flex items-center justify-between">
                    <strong>{p.label}</strong>
                    <span
                      className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                        p.ready
                          ? "bg-emerald-500/10 text-emerald-700 dark:text-emerald-300"
                          : "bg-amber-500/10 text-amber-700 dark:text-amber-300"
                      }`}
                    >
                      {p.ready ? "Ready" : `Missing: ${p.missing.join(", ")}`}
                    </span>
                  </div>
                  <p className="mt-1 truncate font-mono text-[10px] text-muted-foreground">
                    {p.redirectUri}
                  </p>
                </div>
              ))}
            </div>
          </div>
        </section>

        <section className="rounded-xl border border-border bg-card p-4 text-xs">
          <h3 className="mb-3 text-sm font-extrabold">Registered Cloud Ops connectors</h3>
          {!(connectors.data ?? []).length ? (
            <p className="py-6 text-center text-muted-foreground">
              No external connectors configured yet. Manage connectors in Cloud Ops.
            </p>
          ) : (
            <div className="divide-y divide-border rounded-lg border border-border">
              {connectors.data!.map((c) => (
                <div key={c.id} className="flex items-center justify-between p-2.5">
                  <div>
                    <p className="font-bold">{c.name}</p>
                    <p className="text-[11px] text-muted-foreground">
                      {c.categoryLabel} · {c.environment}
                    </p>
                  </div>
                  <span className="rounded-full bg-muted px-2 py-0.5 text-[10px] font-bold uppercase">
                    {c.status}
                  </span>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>

      <section className="rounded-xl border border-border bg-card p-4 text-xs">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2 border-b border-border pb-3">
          <div className="flex items-center gap-2">
            <KeyRound size={15} className="text-primary" />
            <div>
              <h3 className="text-sm font-extrabold">Runtime server secrets</h3>
              <p className="text-[11px] text-muted-foreground">
                Cryptographic keys provisioned automatically at server boot (stored securely server-side; raw values are never sent to browsers).
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => void secrets.refetch()}
            className="inline-flex items-center gap-1 rounded-lg border border-border px-2.5 py-1.5 text-[11px] font-bold hover:bg-muted"
          >
            <RefreshCw size={11} /> Refresh
          </button>
        </div>

        {secrets.isLoading ? (
          <p className="flex items-center gap-2 py-4 text-muted-foreground">
            <Loader2 size={13} className="animate-spin" /> Checking server secrets…
          </p>
        ) : (
          <div className="grid gap-2.5 md:grid-cols-2">
            {(secrets.data?.secrets ?? []).map((sec) => (
              <div key={sec.name} className="flex items-start justify-between gap-3 rounded-lg border border-border bg-background p-3">
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <code className="font-mono text-[11px] font-extrabold">{sec.name}</code>
                    <span
                      className={`rounded-full px-2 py-0.5 text-[10px] font-bold uppercase ${
                        sec.configured
                          ? "bg-emerald-500/10 text-emerald-700 dark:text-emerald-300"
                          : "bg-red-500/10 text-red-700 dark:text-red-300"
                      }`}
                    >
                      {sec.configured ? `${sec.source} · ${sec.length * 4}-bit` : "missing"}
                    </span>
                  </div>
                  <p className="mt-1 text-[11px] text-muted-foreground">{sec.purpose}</p>
                </div>
                {sec.rotatable && sec.source !== "env" && (
                  <button
                    type="button"
                    disabled={rotateSecret.isPending}
                    onClick={() => rotateSecret.mutate(sec.name)}
                    className="shrink-0 rounded-md border border-border px-2.5 py-1 text-[10px] font-bold hover:bg-muted disabled:opacity-40"
                  >
                    Rotate
                  </button>
                )}
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}

export function Broadcast() {
  const qc = useQueryClient();
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [priority, setPriority] = useState("urgent");
  const [targetRole, setTargetRole] = useState("all");
  const [msg, setMsg] = useState("");

  const notices = useQuery({
    queryKey: ["notices"],
    queryFn: () =>
      apiFetch<
        Array<{
          id: number;
          title: string;
          body: string;
          priority?: string;
          targetRole?: string;
          broadcast?: boolean;
          authorName?: string;
          createdAt: string;
        }>
      >("/notices"),
    refetchInterval: poll(15000),
  });

  const publish = useMutation({
    mutationFn: () =>
      apiFetch("/notices", {
        method: "POST",
        body: JSON.stringify({ title, body, priority, targetRole, broadcast: true }),
      }),
    onSuccess: () => {
      setTitle("");
      setBody("");
      setMsg("Locked Cloud Administrator broadcast published.");
      void qc.invalidateQueries({ queryKey: ["notices"] });
    },
    onError: (e) => setMsg(e instanceof Error ? e.message : "Could not publish broadcast."),
  });

  const remove = useMutation({
    mutationFn: (id: number) => apiFetch(`/notices/${id}`, { method: "DELETE" }),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ["notices"] }),
  });

  const broadcasts = (notices.data ?? []).filter((n) => n.broadcast === true);

  return (
    <div className="grid gap-5 lg:grid-cols-[1fr_1fr]">
      <section className="rounded-xl border border-border bg-card p-5 text-xs">
        <div className="mb-4 flex items-center gap-2">
          <Megaphone size={16} className="text-primary" />
          <div>
            <h3 className="text-sm font-extrabold">Publish locked broadcast</h3>
            <p className="text-[11px] text-muted-foreground">
              Cloud Administrator broadcasts appear immediately in Notices and can only be deleted by the Cloud Administrator.
            </p>
          </div>
        </div>
        <div className="space-y-3">
          <label className="block space-y-1">
            <span className="text-[10px] font-bold uppercase text-muted-foreground">Headline</span>
            <input
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="e.g. Scheduled maintenance window tonight"
              className="w-full rounded-lg border border-input bg-background px-3 py-2 outline-none focus:border-primary"
            />
          </label>
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="space-y-1">
              <span className="text-[10px] font-bold uppercase text-muted-foreground">Priority</span>
              <select
                value={priority}
                onChange={(e) => setPriority(e.target.value)}
                className="w-full rounded-lg border border-input bg-background px-2.5 py-2 outline-none focus:border-primary"
              >
                <option value="normal">Normal</option>
                <option value="high">High</option>
                <option value="urgent">Urgent</option>
              </select>
            </label>
            <label className="space-y-1">
              <span className="text-[10px] font-bold uppercase text-muted-foreground">Audience</span>
              <select
                value={targetRole}
                onChange={(e) => setTargetRole(e.target.value)}
                className="w-full rounded-lg border border-input bg-background px-2.5 py-2 outline-none focus:border-primary"
              >
                <option value="all">Everyone</option>
                <option value="member">NOC Agents</option>
                <option value="admin">Admins</option>
                <option value="super_admin">Super Admins</option>
              </select>
            </label>
          </div>
          <label className="block space-y-1">
            <span className="text-[10px] font-bold uppercase text-muted-foreground">Message</span>
            <textarea
              rows={4}
              value={body}
              onChange={(e) => setBody(e.target.value)}
              placeholder="Write the announcement…"
              className="w-full rounded-lg border border-input bg-background px-3 py-2 outline-none focus:border-primary"
            />
          </label>
          {msg && <p className="font-bold text-primary">{msg}</p>}
          <div className="flex justify-end">
            <button
              type="button"
              disabled={!title.trim() || !body.trim() || publish.isPending}
              onClick={() => publish.mutate()}
              className="inline-flex items-center gap-1.5 rounded-lg bg-primary px-4 py-2 font-extrabold text-primary-foreground hover:opacity-90 disabled:opacity-40"
            >
              {publish.isPending ? <Loader2 size={13} className="animate-spin" /> : <Check size={13} />}
              Publish broadcast
            </button>
          </div>
        </div>
      </section>

      <section className="rounded-xl border border-border bg-card p-5 text-xs">
        <h3 className="mb-3 text-sm font-extrabold">Active broadcasts ({broadcasts.length})</h3>
        <div className="divide-y divide-border">
          {!broadcasts.length ? (
            <p className="py-6 text-center text-muted-foreground">No active Cloud Administrator broadcasts.</p>
          ) : (
            broadcasts.map((n) => (
              <div key={n.id} className="flex items-start justify-between gap-3 py-3">
                <div className="min-w-0 flex-1">
                  <p className="font-extrabold">
                    {n.title}{" "}
                    <span className="ml-1 rounded bg-muted px-1.5 py-0.5 text-[10px] uppercase">
                      {n.priority || "normal"}
                    </span>
                  </p>
                  <p className="mt-1 whitespace-pre-wrap text-[11px] text-muted-foreground">{n.body}</p>
                  <p className="mt-1 text-[10px] text-muted-foreground">
                    {n.authorName || "Cloud Administrator"} · {new Date(n.createdAt).toLocaleString()}
                  </p>
                </div>
                <button
                  type="button"
                  disabled={remove.isPending}
                  onClick={() => remove.mutate(n.id)}
                  aria-label={`Delete broadcast ${n.title}`}
                  className="rounded p-1.5 text-muted-foreground hover:bg-destructive/10 hover:text-destructive"
                >
                  <Trash2 size={14} />
                </button>
              </div>
            ))
          )}
        </div>
      </section>
    </div>
  );
}
