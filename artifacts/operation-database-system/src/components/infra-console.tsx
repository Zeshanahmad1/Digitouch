// @ts-nocheck -- loosely typed API payloads
import { useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Activity,
  AlertTriangle,
  Archive,
  CheckCircle2,
  Clock,
  Flame,
  KeyRound,
  Loader2,
  Moon,
  Play,
  Plus,
  Power,
  RefreshCw,
  RotateCcw,
  Server,
  Shield,
  ShieldAlert,
  ShieldCheck,
  Square,
  Sun,
  Terminal,
  Trash2,
  Upload,
} from "lucide-react";
import { apiFetch } from "@/lib/api-fetch";
import { poll } from "@/lib/poll";
import { CreateCompanyWizard, ModeBadge } from "@/components/create-company-wizard";

type TabId = "fleet" | "firewall" | "monitoring" | "agent";

function StatePill({ value }: { value?: string | null }) {
  const v = String(value ?? "unknown").toLowerCase();
  const cls =
    v === "active" || v === "running" || v === "healthy" || v === "completed"
      ? "border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300"
      : v === "sleeping" || v === "provisioning" || v === "rolled_back"
      ? "border-amber-500/40 bg-amber-500/10 text-amber-700 dark:text-amber-300"
      : v === "failed" || v === "destroyed" || v === "disabled" || v === "unhealthy"
      ? "border-destructive/40 bg-destructive/10 text-destructive"
      : "border-border bg-muted text-muted-foreground";
  return (
    <span className={`inline-flex items-center rounded border px-1.5 py-0.5 font-mono text-[10px] font-bold uppercase ${cls}`}>
      {v}
    </span>
  );
}

export default function InfraConsole() {
  const qc = useQueryClient();
  const [tab, setTab] = useState<TabId>("fleet");
  const [selectedTenantId, setSelectedTenantId] = useState<number | null>(null);
  const [notice, setNotice] = useState<{ kind: "ok" | "err"; text: string } | null>(null);

  const overviewQuery = useQuery({
    queryKey: ["infra-overview"],
    queryFn: () => apiFetch<any>("/infra/overview"),
    refetchInterval: poll(10_000),
  });

  const tenants = overviewQuery.data?.tenants ?? [];
  useEffect(() => {
    if (!selectedTenantId && tenants.length) {
      const firstManaged = tenants.find((x: any) => !x.tenant.isDefaultLive) ?? tenants[0];
      setSelectedTenantId(firstManaged.tenant.id);
    }
  }, [tenants, selectedTenantId]);

  const detailQuery = useQuery({
    queryKey: ["infra-tenant", selectedTenantId],
    enabled: Boolean(selectedTenantId),
    queryFn: () => apiFetch<any>(`/infra/tenants/${selectedTenantId}`),
    refetchInterval: poll(10_000),
  });

  const invalidateAll = async () => {
    await qc.invalidateQueries({ queryKey: ["infra-overview"] });
    if (selectedTenantId) await qc.invalidateQueries({ queryKey: ["infra-tenant", selectedTenantId] });
  };

  const detail = detailQuery.data;
  const tenant = detail?.tenant;
  const server = detail?.server;
  const firewall = detail?.firewall;
  const isProtectedDefault = Boolean(tenant?.isDefaultLive);

  /* ---- Lifecycle & Deploy Mutations ---- */
  const lifecycleMut = useMutation({
    mutationFn: ({ action, body }: { action: string; body?: any }) =>
      apiFetch<any>(`/infra/tenants/${selectedTenantId}/${action}`, {
        method: "POST",
        body: JSON.stringify(body ?? {}),
      }),
    onSuccess: async (_data, vars) => {
      setNotice({ kind: "ok", text: `Action "${vars.action}" completed cleanly.` });
      await invalidateAll();
    },
    onError: async (err: any) => {
      setNotice({ kind: "err", text: err?.message || "Action failed" });
      await invalidateAll();
    },
  });

  /* ---- Sleep Policy State ---- */
  const [idleMinutes, setIdleMinutes] = useState<number>(30);
  const [wakeOnReq, setWakeOnReq] = useState<boolean>(true);
  const [schedEnabled, setSchedEnabled] = useState<boolean>(false);
  const [sleepAt, setSleepAt] = useState<string>("23:00");
  const [wakeAt, setWakeAt] = useState<string>("07:00");

  useEffect(() => {
    if (!tenant) return;
    setIdleMinutes(Number(tenant.idleSleepMinutes ?? 30));
    setWakeOnReq(Boolean(tenant.wakeOnRequest));
    setSchedEnabled(Boolean(tenant.sleepSchedule?.enabled));
    setSleepAt(String(tenant.sleepSchedule?.sleepAt ?? "23:00"));
    setWakeAt(String(tenant.sleepSchedule?.wakeAt ?? "07:00"));
  }, [tenant?.id]);

  const sleepPolicyMut = useMutation({
    mutationFn: () =>
      apiFetch<any>(`/infra/tenants/${selectedTenantId}/sleep-policy`, {
        method: "PATCH",
        body: JSON.stringify({
          idleSleepMinutes: idleMinutes,
          wakeOnRequest: wakeOnReq,
          sleepSchedule: { enabled: schedEnabled, sleepAt, wakeAt },
        }),
      }),
    onSuccess: async () => {
      setNotice({ kind: "ok", text: "Sleep & wake policy saved." });
      await invalidateAll();
    },
    onError: (err: any) => setNotice({ kind: "err", text: err?.message || "Could not update sleep policy" }),
  });

  /* ---- Two-Admin Destroy State ---- */
  const [destroyConfirmText, setDestroyConfirmText] = useState("");
  const [approveConfirmText, setApproveConfirmText] = useState("");
  const destroyReqMut = useMutation({
    mutationFn: () =>
      apiFetch<any>(`/infra/tenants/${selectedTenantId}/destroy-request`, {
        method: "POST",
        body: JSON.stringify({ typedConfirm: destroyConfirmText }),
      }),
    onSuccess: async (d) => {
      setDestroyConfirmText("");
      setNotice({ kind: "ok", text: `Destroy request #${d.requestId} queued. Second admin approval required.` });
      await invalidateAll();
    },
    onError: (err: any) => setNotice({ kind: "err", text: err?.message || "Destroy request rejected" }),
  });

  const destroyApproveMut = useMutation({
    mutationFn: (requestId: number) =>
      apiFetch<any>(`/infra/tenants/${selectedTenantId}/destroy-approve`, {
        method: "POST",
        body: JSON.stringify({ requestId, typedConfirm: approveConfirmText }),
      }),
    onSuccess: async () => {
      setApproveConfirmText("");
      setNotice({ kind: "ok", text: "Tenant server & network destroyed after second admin approval." });
      await invalidateAll();
    },
    onError: (err: any) => setNotice({ kind: "err", text: err?.message || "Second admin approval rejected" }),
  });

  /* ---- Firewall State ---- */
  const [cfOnly, setCfOnly] = useState(true);
  const [customRules, setCustomRules] = useState<Array<{ id: string; action: "allow" | "deny"; cidr: string; port: number; proto: "tcp" | "udp"; comment: string }>>([]);
  const [probeIp, setProbeIp] = useState("104.16.1.10");
  const [probePort, setProbePort] = useState(443);
  const [probeResult, setProbeResult] = useState<any>(null);

  useEffect(() => {
    if (!firewall) return;
    setCfOnly(Boolean(firewall.cloudflareOnly443));
    const existing = (firewall.desiredRules ?? [])
      .filter((r: any) => r?.kind === "custom")
      .map((r: any, idx: number) => ({
        id: String(r.id || `rule-${idx + 1}`),
        action: r.action === "allow" ? "allow" : "deny",
        cidr: String(r.cidr || ""),
        port: Number(r.port || 443),
        proto: r.proto === "udp" ? "udp" : "tcp",
        comment: String(r.comment || ""),
      }));
    setCustomRules(existing);
  }, [firewall?.id, firewall?.desiredHash]);

  const fwSaveMut = useMutation({
    mutationFn: (syncNow: boolean) =>
      apiFetch<any>(`/infra/tenants/${selectedTenantId}/firewall`, {
        method: "PUT",
        body: JSON.stringify({ cloudflareOnly443: cfOnly, rules: customRules, syncNow }),
      }),
    onSuccess: async (_d, syncNow) => {
      setNotice({ kind: "ok", text: syncNow ? "Firewall synced & verified." : "Desired rules saved (drift pending sync)." });
      await invalidateAll();
    },
    onError: (err: any) => setNotice({ kind: "err", text: err?.message || "Firewall save failed" }),
  });

  const panicMut = useMutation({
    mutationFn: (panicMode: boolean) =>
      apiFetch<any>(`/infra/tenants/${selectedTenantId}/firewall/panic`, {
        method: "POST",
        body: JSON.stringify({ panicMode }),
      }),
    onSuccess: async (_d, panicMode) => {
      setNotice({ kind: panicMode ? "err" : "ok", text: panicMode ? "PANIC MODE LOCKDOWN ENABLED!" : "Panic mode lifted." });
      await invalidateAll();
    },
    onError: (err: any) => setNotice({ kind: "err", text: err?.message || "Panic toggle failed" }),
  });

  const probeMut = useMutation({
    mutationFn: () =>
      apiFetch<any>(`/infra/tenants/${selectedTenantId}/firewall/test-traffic`, {
        method: "POST",
        body: JSON.stringify({ sourceIp: probeIp, port: probePort, proto: "tcp" }),
      }),
    onSuccess: (d) => setProbeResult(d),
    onError: (err: any) => setNotice({ kind: "err", text: err?.message || "Probe failed" }),
  });

  /* ---- Host Agent Settings ---- */
  const agentCfg = overviewQuery.data?.agent;
  const [agentUrl, setAgentUrl] = useState("");
  const [agentKeyId, setAgentKeyId] = useState("primary-vps-01");
  const [agentSecret, setAgentSecret] = useState("");
  const [baseDomain, setBaseDomain] = useState("");
  const [defaultMode, setDefaultMode] = useState<"simulated" | "real">("simulated");
  const [agentTestResult, setAgentTestResult] = useState<any>(null);

  useEffect(() => {
    if (!agentCfg) return;
    setAgentUrl(agentCfg.agentUrl || "");
    setAgentKeyId(agentCfg.keyId || "primary-vps-01");
    setBaseDomain(agentCfg.baseDomain || "");
    setDefaultMode(agentCfg.defaultMode === "real" ? "real" : "simulated");
  }, [agentCfg?.agentUrl, agentCfg?.keyId, agentCfg?.baseDomain, agentCfg?.defaultMode]);

  const saveAgentMut = useMutation({
    mutationFn: () =>
      apiFetch<any>("/infra/agent", {
        method: "PUT",
        body: JSON.stringify({
          agentUrl,
          keyId: agentKeyId,
          baseDomain,
          defaultMode,
          ...(agentSecret.trim() ? { secret: agentSecret.trim() } : {}),
        }),
      }),
    onSuccess: async () => {
      setAgentSecret("");
      setNotice({ kind: "ok", text: "Host-Agent settings saved (HMAC secret encrypted at rest)." });
      await invalidateAll();
    },
    onError: (err: any) => setNotice({ kind: "err", text: err?.message || "Could not save Host-Agent settings" }),
  });

  const testAgentMut = useMutation({
    mutationFn: () => apiFetch<any>("/infra/agent/test", { method: "POST", body: JSON.stringify({}) }),
    onSuccess: async (d) => {
      setAgentTestResult(d);
      await invalidateAll();
    },
    onError: async (err: any) => {
      setAgentTestResult({ ok: false, mode: "real", message: err?.message || "Connection test failed" });
      await invalidateAll();
    },
  });

  if (overviewQuery.isLoading) {
    return (
      <div className="flex min-h-[360px] items-center justify-center text-sm text-muted-foreground">
        <Loader2 size={18} className="mr-2 animate-spin" /> Loading Cloud Infrastructure…
      </div>
    );
  }

  const summary = overviewQuery.data?.summary ?? {};

  return (
    <div className="space-y-5">
      {/* Header & Summary */}
      <div className="rounded-2xl border border-border bg-card p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <div className="flex items-center gap-2">
              <span className="font-mono text-[10px] font-bold uppercase tracking-[0.2em] text-primary">
                Cloud-Admin Only · Server-Enforced
              </span>
              <ModeBadge mode={agentCfg?.defaultMode} />
            </div>
            <h1 className="text-xl font-black tracking-tight mt-0.5">Multi-Tenant Infrastructure &amp; Firewall</h1>
            <p className="text-xs text-muted-foreground">
              Deploy, isolate, monitor, firewall, sleep/wake, and govern per-tenant virtual servers via Simulated dry-run or the signed VPS host-agent.
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            {(
              [
                { id: "fleet", label: "Fleet & Lifecycle", icon: Server },
                { id: "firewall", label: "Firewall & Drift", icon: Shield },
                { id: "monitoring", label: "Monitoring & Audit", icon: Activity },
                { id: "agent", label: "Host Agent & Provision", icon: Terminal },
              ] as const
            ).map((t) => {
              const Icon = t.icon;
              return (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setTab(t.id)}
                  className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-bold transition ${
                    tab === t.id
                      ? "border-primary bg-primary text-primary-foreground"
                      : "border-border bg-background text-muted-foreground hover:bg-muted"
                  }`}
                >
                  <Icon size={13} /> {t.label}
                </button>
              );
            })}
          </div>
        </div>

        <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
          {[
            { label: "Total Tenants", value: summary.totalTenants ?? 0 },
            { label: "Active", value: summary.activeTenants ?? 0 },
            { label: "Sleeping", value: summary.sleepingTenants ?? 0 },
            { label: "Drift Alerts", value: summary.driftAlerts ?? 0 },
            { label: "Panic Lockdowns", value: summary.panicActiveCount ?? 0 },
          ].map((k) => (
            <div key={k.label} className="rounded-xl border border-border/70 bg-background/60 px-3 py-2.5">
              <p className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">{k.label}</p>
              <p className="text-lg font-black mt-0.5">{k.value}</p>
            </div>
          ))}
        </div>

        {notice && (
          <div
            role="status"
            className={`rounded-xl border px-3 py-2 text-xs font-semibold ${
              notice.kind === "ok"
                ? "border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300"
                : "border-destructive/40 bg-destructive/10 text-destructive"
            }`}
          >
            {notice.text}
          </div>
        )}
      </div>

      {/* Main Split: Tenant Selector + Active Tab Workspace */}
      {tab !== "agent" && (
        <div className="grid gap-5 lg:grid-cols-[290px_1fr]">
          {/* Tenant Selector Sidebar */}
          <div className="rounded-2xl border border-border bg-card p-4 space-y-3 h-fit">
            <div className="flex items-center justify-between">
              <h2 className="text-xs font-extrabold uppercase tracking-wider text-muted-foreground">Tenants ({tenants.length})</h2>
              <button
                type="button"
                onClick={() => setTab("agent")}
                className="inline-flex items-center gap-1 rounded-lg border border-border px-2 py-1 text-[11px] font-bold hover:bg-muted"
              >
                <Plus size={12} /> New
              </button>
            </div>
            <div className="space-y-1.5">
              {tenants.map((row: any) => {
                const t = row.tenant;
                const active = t.id === selectedTenantId;
                return (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => setSelectedTenantId(t.id)}
                    className={`w-full rounded-xl border p-3 text-left transition ${
                      active ? "border-primary bg-primary/5" : "border-border/70 bg-background/60 hover:bg-muted/60"
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="truncate text-xs font-extrabold">{t.name}</span>
                      <ModeBadge mode={row.modeLabel} />
                    </div>
                    <div className="mt-1.5 flex items-center justify-between gap-2">
                      <span className="font-mono text-[10px] text-muted-foreground">/{t.slug}</span>
                      <StatePill value={t.status} />
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Right Panel */}
          <div className="space-y-5">
            {!tenant ? (
              <div className="rounded-2xl border border-border bg-card p-8 text-center text-xs text-muted-foreground">
                Select a tenant on the left or switch to Host Agent &amp; Provision to create a company.
              </div>
            ) : (
              <>
                {/* Selected Tenant Banner */}
                <div className="rounded-2xl border border-border bg-card p-4 flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <div className="flex items-center gap-2">
                      <h2 className="text-base font-black">{tenant.name}</h2>
                      <StatePill value={tenant.status} />
                      <ModeBadge mode={detail.modeLabel} />
                      {isProtectedDefault && (
                        <span className="rounded border border-primary/40 bg-primary/10 px-1.5 py-0.5 font-mono text-[10px] font-bold text-primary">
                          PROTECTED LIVE TENANT
                        </span>
                      )}
                    </div>
                    <p className="mt-1 font-mono text-[11px] text-muted-foreground">
                      Route: {tenant.routeUrl} · Plan: {tenant.plan} · Admin: {tenant.adminEmail}
                    </p>
                  </div>
                  {!isProtectedDefault && (
                    <div className="flex flex-wrap gap-1.5">
                      <button
                        type="button"
                        disabled={lifecycleMut.isPending}
                        onClick={() => lifecycleMut.mutate({ action: "deploy" })}
                        className="inline-flex items-center gap-1 rounded-lg bg-primary px-2.5 py-1.5 text-[11px] font-bold text-primary-foreground"
                      >
                        <RefreshCw size={12} /> Deploy / Redeploy
                      </button>
                      <button
                        type="button"
                        disabled={lifecycleMut.isPending}
                        onClick={() => lifecycleMut.mutate({ action: "deploy", body: { injectFailureAt: "health_check" } })}
                        title="Runs deploy state machine with simulated failure at health_check to test automatic rollback"
                        className="inline-flex items-center gap-1 rounded-lg border border-amber-500/40 bg-amber-500/10 px-2.5 py-1.5 text-[11px] font-bold text-amber-700 dark:text-amber-300"
                      >
                        <RotateCcw size={12} /> Test Rollback
                      </button>
                    </div>
                  )}
                </div>

                {/* TAB 1: FLEET & LIFECYCLE */}
                {tab === "fleet" && (
                  <div className="space-y-5">
                    {/* Server & Lifecycle Controls */}
                    <div className="rounded-2xl border border-border bg-card p-5 space-y-4">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div>
                          <h3 className="text-sm font-extrabold">Virtual Server Lifecycle Controls</h3>
                          <p className="text-xs text-muted-foreground">
                            Isolated network <code className="font-mono">{server?.networkName ?? "—"}</code> · Container{" "}
                            <code className="font-mono">{server?.containerName ?? "—"}</code>
                          </p>
                        </div>
                        <div className="flex items-center gap-2">
                          <StatePill value={server?.state ?? "unprovisioned"} />
                          <ModeBadge mode={server?.mode ?? tenant.executionMode} />
                        </div>
                      </div>

                      {!isProtectedDefault ? (
                        <div className="flex flex-wrap gap-2">
                          {[
                            { action: "start", label: "Start", icon: Play },
                            { action: "stop", label: "Stop", icon: Square },
                            { action: "sleep", label: "Sleep", icon: Moon },
                            { action: "wake", label: "Wake", icon: Sun },
                            { action: "restart", label: "Restart", icon: RefreshCw },
                            { action: "disable", label: "Disable", icon: Power },
                          ].map((b) => {
                            const Icon = b.icon;
                            return (
                              <button
                                key={b.action}
                                type="button"
                                disabled={lifecycleMut.isPending || server?.state === "destroyed"}
                                onClick={() => lifecycleMut.mutate({ action: b.action })}
                                className="inline-flex items-center gap-1.5 rounded-xl border border-border bg-background px-3 py-1.5 text-xs font-bold hover:bg-muted disabled:opacity-40"
                              >
                                <Icon size={13} /> {b.label}
                              </button>
                            );
                          })}
                        </div>
                      ) : (
                        <p className="text-xs text-muted-foreground">
                          Default live tenant lifecycle controls are locked to keep production operations uninterrupted.
                        </p>
                      )}

                      {/* Sleep / Wake Schedule */}
                      {!isProtectedDefault && (
                        <div className="rounded-xl border border-border/70 bg-background/60 p-4 space-y-3">
                          <div className="flex items-center justify-between">
                            <span className="text-xs font-bold flex items-center gap-1.5">
                              <Clock size={13} /> Auto-Idle Sleep, Wake-on-Request &amp; UTC Schedule
                            </span>
                            <button
                              type="button"
                              disabled={sleepPolicyMut.isPending}
                              onClick={() => sleepPolicyMut.mutate()}
                              className="rounded-lg border border-primary/40 bg-primary/10 px-2.5 py-1 text-[11px] font-bold text-primary"
                            >
                              Save Policy
                            </button>
                          </div>
                          <div className="grid gap-3 sm:grid-cols-4">
                            <div>
                              <label className="text-[10px] font-bold text-muted-foreground">Idle Sleep (min, 0=off)</label>
                              <input
                                type="number"
                                min={0}
                                max={1440}
                                value={idleMinutes}
                                onChange={(e) => setIdleMinutes(Number(e.target.value))}
                                className="mt-1 w-full rounded-lg border border-input bg-background px-2.5 py-1.5 text-xs font-bold"
                              />
                            </div>
                            <label className="flex items-center gap-2 text-xs font-bold pt-4 cursor-pointer">
                              <input type="checkbox" checked={wakeOnReq} onChange={(e) => setWakeOnReq(e.target.checked)} />
                              Wake on 1st Request
                            </label>
                            <div>
                              <label className="text-[10px] font-bold text-muted-foreground">UTC Sleep Window</label>
                              <div className="mt-1 flex items-center gap-1">
                                <input type="checkbox" checked={schedEnabled} onChange={(e) => setSchedEnabled(e.target.checked)} />
                                <input type="text" value={sleepAt} onChange={(e) => setSleepAt(e.target.value)} className="w-16 rounded border border-input bg-background px-1.5 py-1 font-mono text-[11px]" />
                                <span className="text-[10px]">→</span>
                                <input type="text" value={wakeAt} onChange={(e) => setWakeAt(e.target.value)} className="w-16 rounded border border-input bg-background px-1.5 py-1 font-mono text-[11px]" />
                              </div>
                            </div>
                            <div className="flex items-end">
                              <a
                                href={`/api/public/infra/wake/${tenant.slug}`}
                                target="_blank"
                                rel="noreferrer"
                                className="rounded-lg border border-border px-2.5 py-1.5 text-[11px] font-bold hover:bg-muted"
                              >
                                Test Edge Wake Hook
                              </a>
                            </div>
                          </div>
                        </div>
                      )}
                    </div>

                    {/* Snapshots & Restore */}
                    <div className="rounded-2xl border border-border bg-card p-5 space-y-3">
                      <div className="flex items-center justify-between">
                        <div>
                          <h3 className="text-sm font-extrabold flex items-center gap-1.5">
                            <Archive size={14} /> Encrypted Backup Snapshots &amp; Restore
                          </h3>
                          <p className="text-xs text-muted-foreground">AES-256-GCM encrypted tenant configuration &amp; firewall policy backups.</p>
                        </div>
                        <button
                          type="button"
                          disabled={lifecycleMut.isPending}
                          onClick={() => lifecycleMut.mutate({ action: "snapshots" })}
                          className="inline-flex items-center gap-1 rounded-xl border border-border bg-background px-3 py-1.5 text-xs font-bold hover:bg-muted"
                        >
                          <Upload size={12} /> Capture Snapshot
                        </button>
                      </div>
                      <div className="space-y-1.5">
                        {(detail.snapshots ?? []).map((snap: any) => (
                          <div key={snap.id} className="flex items-center justify-between rounded-xl border border-border/70 bg-background/60 px-3 py-2 text-xs">
                            <span>
                              Snapshot #{snap.id} · {new Date(snap.capturedAt).toLocaleString()} · by {snap.createdBy}
                            </span>
                            {!isProtectedDefault && (
                              <button
                                type="button"
                                disabled={lifecycleMut.isPending}
                                onClick={() => lifecycleMut.mutate({ action: "restore", body: { snapshotId: snap.id } })}
                                className="rounded-lg border border-primary/40 bg-primary/10 px-2.5 py-1 text-[11px] font-bold text-primary"
                              >
                                Restore
                              </button>
                            )}
                          </div>
                        ))}
                        {!(detail.snapshots ?? []).length && (
                          <p className="text-xs text-muted-foreground">No encrypted snapshots stored yet.</p>
                        )}
                      </div>
                    </div>

                    {/* Two-Admin Destroy Panel */}
                    {!isProtectedDefault && (
                      <div className="rounded-2xl border border-destructive/30 bg-destructive/[0.03] p-5 space-y-4">
                        <div className="flex items-center gap-2 text-destructive">
                          <Trash2 size={15} />
                          <h3 className="text-sm font-black">Destroy Server &amp; Tenant Isolation (Two-Admin Approval)</h3>
                        </div>
                        <p className="text-xs text-muted-foreground">
                          Requires typed confirmation (<code className="font-mono font-bold">DESTROY {tenant.slug}</code>) plus approval by a second distinct Cloud Administrator.
                        </p>

                        <div className="grid gap-4 sm:grid-cols-2">
                          <div className="rounded-xl border border-border bg-background p-3 space-y-2">
                            <p className="text-xs font-bold">Step 1: Request Destroy</p>
                            <input
                              type="text"
                              value={destroyConfirmText}
                              onChange={(e) => setDestroyConfirmText(e.target.value)}
                              placeholder={`Type DESTROY ${tenant.slug}`}
                              className="w-full rounded-lg border border-input bg-background px-2.5 py-1.5 font-mono text-xs"
                            />
                            <button
                              type="button"
                              disabled={destroyReqMut.isPending || destroyConfirmText !== `DESTROY ${tenant.slug}`}
                              onClick={() => destroyReqMut.mutate()}
                              className="rounded-lg bg-destructive px-3 py-1.5 text-xs font-bold text-destructive-foreground disabled:opacity-40"
                            >
                              Request Destroy
                            </button>
                          </div>

                          <div className="rounded-xl border border-border bg-background p-3 space-y-2">
                            <p className="text-xs font-bold">Step 2: Second Admin Approval</p>
                            {(detail.pendingDestroyRequests ?? []).length === 0 ? (
                              <p className="text-[11px] text-muted-foreground">No pending destroy requests.</p>
                            ) : (
                              (detail.pendingDestroyRequests ?? []).map((r: any) => (
                                <div key={r.requestId} className="space-y-2">
                                  <p className="text-[11px] text-muted-foreground">
                                    Req #{r.requestId} by <strong>{r.requesterEmail}</strong>
                                  </p>
                                  <input
                                    type="text"
                                    value={approveConfirmText}
                                    onChange={(e) => setApproveConfirmText(e.target.value)}
                                    placeholder={`Second admin: DESTROY ${tenant.slug}`}
                                    className="w-full rounded-lg border border-input bg-background px-2.5 py-1.5 font-mono text-xs"
                                  />
                                  <div className="flex gap-2">
                                    <button
                                      type="button"
                                      disabled={destroyApproveMut.isPending || approveConfirmText !== `DESTROY ${tenant.slug}`}
                                      onClick={() => destroyApproveMut.mutate(r.requestId)}
                                      className="rounded-lg bg-destructive px-3 py-1.5 text-xs font-bold text-destructive-foreground disabled:opacity-40"
                                    >
                                      Approve &amp; Destroy
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => lifecycleMut.mutate({ action: "destroy-cancel", body: { requestId: r.requestId } })}
                                      className="rounded-lg border border-border px-2.5 py-1.5 text-xs font-bold"
                                    >
                                      Cancel
                                    </button>
                                  </div>
                                </div>
                              ))
                            )}
                          </div>
                        </div>
                      </div>
                    )}
                  </div>
                )}

                {/* TAB 2: FIREWALL & DRIFT */}
                {tab === "firewall" && (
                  <div className="space-y-5">
                    <div className="rounded-2xl border border-border bg-card p-5 space-y-4">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div>
                          <h3 className="text-sm font-extrabold flex items-center gap-1.5">
                            <ShieldCheck size={15} /> Firewall Profile ({firewall?.name ?? "uninitialized"})
                          </h3>
                          <p className="text-xs text-muted-foreground">
                            Default policy: <strong>DENY</strong> · Drift status:{" "}
                            <strong className={firewall?.driftDetected ? "text-destructive" : "text-emerald-600"}>
                              {firewall?.driftDetected ? "DRIFT DETECTED" : "IN SYNC"}
                            </strong>
                          </p>
                        </div>
                        <div className="flex items-center gap-2">
                          <ModeBadge mode={firewall?.mode ?? tenant.executionMode} />
                          <StatePill value={firewall?.verifiedActive ? "verified" : "unverified"} />
                        </div>
                      </div>

                      {firewall && (
                        <>
                          {/* Panic Lockdown & Cloudflare 443 */}
                          <div className="grid gap-3 sm:grid-cols-2">
                            <div className={`rounded-xl border p-3.5 flex items-center justify-between gap-3 ${firewall.panicMode ? "border-destructive bg-destructive/10" : "border-border bg-background/60"}`}>
                              <div>
                                <p className="text-xs font-extrabold flex items-center gap-1.5">
                                  <Flame size={14} className={firewall.panicMode ? "text-destructive" : ""} /> Panic Mode Lockdown
                                </p>
                                <p className="text-[11px] text-muted-foreground">
                                  {firewall.panicMode ? "100% inbound traffic dropped immediately." : "Normal Cloudflare-filtered ingress active."}
                                </p>
                              </div>
                              {!isProtectedDefault && (
                                <button
                                  type="button"
                                  disabled={panicMut.isPending}
                                  onClick={() => panicMut.mutate(!firewall.panicMode)}
                                  className={`rounded-lg px-3 py-1.5 text-xs font-bold ${
                                    firewall.panicMode
                                      ? "border border-border bg-background text-foreground"
                                      : "bg-destructive text-destructive-foreground"
                                  }`}
                                >
                                  {firewall.panicMode ? "Disable Panic" : "Enable Panic"}
                                </button>
                              )}
                            </div>

                            <div className="rounded-xl border border-border bg-background/60 p-3.5 flex items-center justify-between gap-3">
                              <div>
                                <p className="text-xs font-extrabold">Cloudflare IPs Only on TCP 443</p>
                                <p className="text-[11px] text-muted-foreground">Blocks direct origin IP bypass; accepts verified Cloudflare edge CIDRs.</p>
                              </div>
                              <input
                                type="checkbox"
                                checked={cfOnly}
                                disabled={isProtectedDefault}
                                onChange={(e) => setCfOnly(e.target.checked)}
                              />
                            </div>
                          </div>

                          {/* Drift Detection Banner */}
                          <div className="rounded-xl border border-border bg-background/70 p-3 space-y-2">
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <span className="text-xs font-bold">
                                Drift Detection: desired <code className="font-mono">{String(firewall.desiredHash).slice(0, 12)}</code> vs applied{" "}
                                <code className="font-mono">{String(firewall.appliedHash || "none").slice(0, 12)}</code>
                              </span>
                              {!isProtectedDefault && (
                                <div className="flex gap-2">
                                  <button
                                    type="button"
                                    onClick={() => lifecycleMut.mutate({ action: "firewall/verify" })}
                                    className="rounded-lg border border-border px-2.5 py-1 text-[11px] font-bold hover:bg-muted"
                                  >
                                    Verify Drift
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => fwSaveMut.mutate(true)}
                                    className="rounded-lg bg-primary px-2.5 py-1 text-[11px] font-bold text-primary-foreground"
                                  >
                                    Sync Firewall
                                  </button>
                                </div>
                              )}
                            </div>
                            <p className="text-[11px] text-muted-foreground">{firewall.driftDetails?.reason || "No drift."}</p>
                          </div>

                          {/* Per-Tenant Custom Rules */}
                          {!isProtectedDefault && (
                            <div className="space-y-2">
                              <div className="flex items-center justify-between">
                                <span className="text-xs font-bold">Per-Tenant Custom Rules ({customRules.length})</span>
                                <button
                                  type="button"
                                  onClick={() =>
                                    setCustomRules((prev) => [
                                      ...prev,
                                      { id: `rule-${prev.length + 1}`, action: "allow", cidr: "198.51.100.0/24", port: 443, proto: "tcp", comment: "Office VPN" },
                                    ])
                                  }
                                  className="inline-flex items-center gap-1 rounded-lg border border-border px-2.5 py-1 text-[11px] font-bold hover:bg-muted"
                                >
                                  <Plus size={12} /> Add Rule
                                </button>
                              </div>
                              {customRules.map((r, i) => (
                                <div key={`${r.id}-${i}`} className="grid gap-2 sm:grid-cols-[90px_1fr_80px_70px_1fr_auto] items-center">
                                  <select
                                    value={r.action}
                                    onChange={(e) => setCustomRules((prev) => prev.map((x, idx) => (idx === i ? { ...x, action: e.target.value as any } : x)))}
                                    className="rounded-lg border border-input bg-background px-2 py-1.5 text-xs font-bold"
                                  >
                                    <option value="allow">ALLOW</option>
                                    <option value="deny">DENY</option>
                                  </select>
                                  <input
                                    type="text"
                                    value={r.cidr}
                                    onChange={(e) => setCustomRules((prev) => prev.map((x, idx) => (idx === i ? { ...x, cidr: e.target.value } : x)))}
                                    placeholder="CIDR e.g. 203.0.113.10/32"
                                    className="rounded-lg border border-input bg-background px-2.5 py-1.5 font-mono text-xs"
                                  />
                                  <input
                                    type="number"
                                    value={r.port}
                                    onChange={(e) => setCustomRules((prev) => prev.map((x, idx) => (idx === i ? { ...x, port: Number(e.target.value) } : x)))}
                                    className="rounded-lg border border-input bg-background px-2 py-1.5 font-mono text-xs"
                                  />
                                  <select
                                    value={r.proto}
                                    onChange={(e) => setCustomRules((prev) => prev.map((x, idx) => (idx === i ? { ...x, proto: e.target.value as any } : x)))}
                                    className="rounded-lg border border-input bg-background px-2 py-1.5 text-xs"
                                  >
                                    <option value="tcp">TCP</option>
                                    <option value="udp">UDP</option>
                                  </select>
                                  <input
                                    type="text"
                                    value={r.comment}
                                    onChange={(e) => setCustomRules((prev) => prev.map((x, idx) => (idx === i ? { ...x, comment: e.target.value } : x)))}
                                    placeholder="Comment"
                                    className="rounded-lg border border-input bg-background px-2.5 py-1.5 text-xs"
                                  />
                                  <button
                                    type="button"
                                    onClick={() => setCustomRules((prev) => prev.filter((_, idx) => idx !== i))}
                                    className="rounded-lg border border-border p-1.5 text-destructive hover:bg-destructive/10"
                                  >
                                    <Trash2 size={13} />
                                  </button>
                                </div>
                              ))}
                              <div className="flex gap-2 pt-1">
                                <button
                                  type="button"
                                  disabled={fwSaveMut.isPending}
                                  onClick={() => fwSaveMut.mutate(false)}
                                  className="rounded-lg border border-border px-3 py-1.5 text-xs font-bold hover:bg-muted"
                                >
                                  Stage Rules (Preview Drift)
                                </button>
                                <button
                                  type="button"
                                  disabled={fwSaveMut.isPending}
                                  onClick={() => fwSaveMut.mutate(true)}
                                  className="rounded-lg bg-primary px-3 py-1.5 text-xs font-bold text-primary-foreground"
                                >
                                  Save &amp; Apply Rules
                                </button>
                              </div>
                            </div>
                          )}

                          {/* Live Traffic Check */}
                          <div className="rounded-xl border border-border bg-muted/30 p-3.5 space-y-2">
                            <p className="text-xs font-bold">Verify Firewall Enforcement (Traffic Probe)</p>
                            <div className="flex flex-wrap items-center gap-2">
                              <input
                                type="text"
                                value={probeIp}
                                onChange={(e) => setProbeIp(e.target.value)}
                                placeholder="Source IP (e.g. 104.16.1.10 or 8.8.8.8)"
                                className="rounded-lg border border-input bg-background px-2.5 py-1.5 font-mono text-xs"
                              />
                              <input
                                type="number"
                                value={probePort}
                                onChange={(e) => setProbePort(Number(e.target.value))}
                                className="w-24 rounded-lg border border-input bg-background px-2.5 py-1.5 font-mono text-xs"
                              />
                              <button
                                type="button"
                                onClick={() => probeMut.mutate()}
                                className="rounded-lg border border-primary/40 bg-primary/10 px-3 py-1.5 text-xs font-bold text-primary"
                              >
                                Test Packet
                              </button>
                            </div>
                            {probeResult && (
                              <p className={`text-xs font-semibold ${probeResult.allowed ? "text-emerald-600" : "text-destructive"}`}>
                                [{probeResult.mode === "real" ? "Real" : "Simulated"}] {probeResult.allowed ? "ALLOWED" : "BLOCKED"} — {probeResult.reason}
                              </p>
                            )}
                          </div>
                        </>
                      )}
                    </div>
                  </div>
                )}

                {/* TAB 3: MONITORING & AUDIT */}
                {tab === "monitoring" && (
                  <div className="space-y-5">
                    <div className="grid gap-3 sm:grid-cols-4">
                      <div className="rounded-2xl border border-border bg-card p-4">
                        <div className="flex items-center justify-between">
                          <span className="text-[10px] font-bold uppercase text-muted-foreground">Status &amp; Health</span>
                          <ModeBadge mode={server?.mode ?? tenant.executionMode} />
                        </div>
                        <div className="mt-2 flex items-center gap-2">
                          <StatePill value={server?.state ?? tenant.status} />
                          <StatePill value={server?.healthStatus ?? "unknown"} />
                        </div>
                      </div>
                      <div className="rounded-2xl border border-border bg-card p-4">
                        <div className="flex items-center justify-between">
                          <span className="text-[10px] font-bold uppercase text-muted-foreground">CPU Load</span>
                          <ModeBadge mode={server?.mode ?? tenant.executionMode} />
                        </div>
                        <p className="mt-1 text-lg font-black">{Number(server?.cpuPercent ?? 0).toFixed(1)}%</p>
                        <p className="text-[10px] text-muted-foreground">Limit: {server?.cpuLimit ?? "—"} vCPU</p>
                      </div>
                      <div className="rounded-2xl border border-border bg-card p-4">
                        <div className="flex items-center justify-between">
                          <span className="text-[10px] font-bold uppercase text-muted-foreground">RAM Usage</span>
                          <ModeBadge mode={server?.mode ?? tenant.executionMode} />
                        </div>
                        <p className="mt-1 text-lg font-black">{server?.memoryUsedMb ?? 0} MB</p>
                        <p className="text-[10px] text-muted-foreground">Cap: {server?.memoryLimitMb ?? "—"} MB</p>
                      </div>
                      <div className="rounded-2xl border border-border bg-card p-4">
                        <div className="flex items-center justify-between">
                          <span className="text-[10px] font-bold uppercase text-muted-foreground">Drift &amp; Uptime</span>
                          <ModeBadge mode={firewall?.mode ?? tenant.executionMode} />
                        </div>
                        <p className="mt-1 text-lg font-black">{server?.uptimeSeconds ?? 0}s</p>
                        <p className="text-[10px] text-muted-foreground">Drift: {firewall?.driftDetected ? "Yes" : "None"}</p>
                      </div>
                    </div>

                    {/* Deploy History */}
                    <div className="rounded-2xl border border-border bg-card p-5 space-y-3">
                      <h3 className="text-sm font-extrabold">Deploy History</h3>
                      <div className="space-y-2">
                        {(detail.deployments ?? []).map((d: any) => (
                          <div key={d.id} className="rounded-xl border border-border/70 bg-background/60 p-3 space-y-1.5">
                            <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-bold">
                              <span>
                                #{d.id} · {d.action} · by {d.initiatedByEmail}
                              </span>
                              <div className="flex items-center gap-2">
                                <ModeBadge mode={d.mode} />
                                <StatePill value={d.state} />
                              </div>
                            </div>
                            {d.rollbackReason && (
                              <p className="text-[11px] font-semibold text-destructive">Rollback reason: {d.rollbackReason}</p>
                            )}
                            <p className="text-[10px] text-muted-foreground">
                              {new Date(d.startedAt).toLocaleString()} · {(d.steps ?? []).length} step(s)
                            </p>
                          </div>
                        ))}
                        {!(detail.deployments ?? []).length && (
                          <p className="text-xs text-muted-foreground">No deployments recorded for this tenant.</p>
                        )}
                      </div>
                    </div>

                    {/* Immutable Infra Audit Log */}
                    <div className="rounded-2xl border border-border bg-card p-5 space-y-3">
                      <h3 className="text-sm font-extrabold">Infrastructure Audit Log (infra_events)</h3>
                      <div className="max-h-80 overflow-y-auto space-y-1.5">
                        {(detail.events ?? []).map((ev: any) => (
                          <div key={ev.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border/60 bg-background/60 px-3 py-2 text-xs">
                            <div className="space-y-0.5">
                              <div className="flex items-center gap-2 font-bold">
                                <span className="font-mono text-[10px] text-primary">{ev.eventType}</span>
                                <span className="text-muted-foreground">· {ev.actorEmail}</span>
                              </div>
                              <p className="text-[11px]">{ev.message}</p>
                            </div>
                            <div className="flex items-center gap-2">
                              <ModeBadge mode={ev.mode} />
                              <span className="text-[10px] text-muted-foreground">{new Date(ev.createdAt).toLocaleString()}</span>
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>
                  </div>
                )}
              </>
            )}
          </div>
        </div>
      )}

      {/* TAB 4: HOST AGENT & CREATE NEW COMPANY */}
      {tab === "agent" && (
        <div className="space-y-5">
          <div className="rounded-2xl border border-border bg-card p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border/60 pb-3">
              <div>
                <h2 className="text-base font-black flex items-center gap-2">
                  <KeyRound size={15} className="text-primary" /> VPS Host-Agent Connection &amp; Mode
                </h2>
                <p className="text-xs text-muted-foreground">
                  Connect the standalone <code className="font-mono">host-agent/</code> service behind Cloudflare Tunnel. Secrets are encrypted with AES-256-GCM at rest and signed with HMAC + timestamp + nonce per call.
                </p>
              </div>
              <ModeBadge mode={defaultMode} />
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1">
                <label className="text-xs font-bold">Host Agent URL (Cloudflare Tunnel HTTPS)</label>
                <input
                  type="url"
                  value={agentUrl}
                  onChange={(e) => setAgentUrl(e.target.value)}
                  placeholder="https://agent.yourdomain.com"
                  className="w-full rounded-xl border border-input bg-background px-3 py-2 font-mono text-xs"
                />
              </div>

              <div className="space-y-1">
                <label className="text-xs font-bold">Agent Key ID</label>
                <input
                  type="text"
                  value={agentKeyId}
                  onChange={(e) => setAgentKeyId(e.target.value)}
                  placeholder="primary-vps-01"
                  className="w-full rounded-xl border border-input bg-background px-3 py-2 font-mono text-xs"
                />
              </div>

              <div className="space-y-1">
                <label className="text-xs font-bold">
                  HMAC Shared Secret {agentCfg?.hasSecret ? `(Saved: ${agentCfg.secretPreview})` : "(Required for Real mode)"}
                </label>
                <input
                  type="password"
                  value={agentSecret}
                  onChange={(e) => setAgentSecret(e.target.value)}
                  placeholder={agentCfg?.hasSecret ? "Leave blank to keep existing encrypted secret" : "Paste 64-hex secret from /etc/dt-host-agent/hmac.secret"}
                  className="w-full rounded-xl border border-input bg-background px-3 py-2 font-mono text-xs"
                />
              </div>

              <div className="space-y-1">
                <label className="text-xs font-bold">Tenant Route Base Domain</label>
                <input
                  type="text"
                  value={baseDomain}
                  onChange={(e) => setBaseDomain(e.target.value)}
                  placeholder="tenants.yourdomain.com"
                  className="w-full rounded-xl border border-input bg-background px-3 py-2 font-mono text-xs"
                />
              </div>

              <div className="space-y-1 sm:col-span-2">
                <label className="text-xs font-bold">Default Execution Mode</label>
                <div className="flex gap-2 max-w-md">
                  {(["simulated", "real"] as const).map((m) => (
                    <button
                      key={m}
                      type="button"
                      onClick={() => setDefaultMode(m)}
                      className={`flex-1 rounded-xl border px-3 py-2 text-xs font-bold ${
                        defaultMode === m ? "border-primary bg-primary/10 text-primary" : "border-input bg-background text-muted-foreground"
                      }`}
                    >
                      {m === "simulated" ? "Simulated (Dry-Run)" : "Real (VPS Host-Agent)"}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                disabled={saveAgentMut.isPending}
                onClick={() => saveAgentMut.mutate()}
                className="rounded-xl bg-primary px-4 py-2 text-xs font-bold text-primary-foreground disabled:opacity-50"
              >
                Save Host-Agent Config
              </button>
              <button
                type="button"
                disabled={testAgentMut.isPending}
                onClick={() => testAgentMut.mutate()}
                className="rounded-xl border border-border bg-background px-4 py-2 text-xs font-bold hover:bg-muted"
              >
                {testAgentMut.isPending ? "Testing..." : "Test Host-Agent Connection"}
              </button>
            </div>

            {agentTestResult && (
              <div
                className={`rounded-xl border px-3 py-2 text-xs font-semibold flex items-center justify-between ${
                  agentTestResult.ok
                    ? "border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300"
                    : "border-destructive/40 bg-destructive/10 text-destructive"
                }`}
              >
                <span>{agentTestResult.message}</span>
                <ModeBadge mode={agentTestResult.mode} />
              </div>
            )}
          </div>

          <CreateCompanyWizard
            defaultMode={defaultMode}
            onCreated={(id) => {
              setSelectedTenantId(id);
              setTab("fleet");
            }}
          />
        </div>
      )}
    </div>
  );
}
