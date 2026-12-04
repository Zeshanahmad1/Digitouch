import { useMemo, useState } from "react";
import { useHidden } from "@/components/page-tools";
import { useQuery } from "@tanstack/react-query";
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  Inbox,
  Loader2,
  Mail,
  RefreshCw,
  Send,
  ShieldAlert,
  TimerReset,
  UserX,
} from "lucide-react";
import { apiFetch } from "@/lib/api-fetch";

type Live = {
  role: string;
  updatedAt: string;
  kpis: {
    open: number;
    newToday: number;
    resolvedToday: number;
    overdue: number;
    unassigned: number;
    awaitingReply: number;
    unacknowledged: number;
    highPriority: number;
    avgFirstResponseMin: number | null;
    medianFirstResponseMin: number | null;
    repliesToday: number;
    dtiToday: number;
    dtoToday: number;
  };
  status: Record<string, number>;
  trend: { day: string; created: number; resolved: number; replies: number }[];
  requesterMix: { type: string; count: number }[];
  topCompanies: { company: string; count: number }[];
  workload: {
    id: number;
    name: string;
    role: string;
    designation: string;
    assigned: number;
    overdue: number;
  }[];
  awaiting: {
    id: number;
    dtReference: string | null;
    subject: string;
    company: string;
    followUps: number;
    lastCustomerReplyAt: string;
  }[];
  failedReplies: {
    id: number;
    ticketId: number;
    dtoReference: string | null;
    message: string;
    sentAt: string;
  }[];
  mailbox: {
    configured: boolean;
    email: string | null;
    verified: boolean;
    autoSyncEnabled: boolean;
    lastSyncedAt: string | null;
    lastSyncCount: number;
    minutesSinceSync: number | null;
    lastTestMessage: string | null;
  };
  system: {
    databases: number;
    dataRows: number;
    duplicates: number;
    translations: number;
    chatMessages: number;
    notices: number;
    teamMembers: number;
    activeMembers: number;
    uptimeSeconds: number;
    errors24h: number;
  };
  alerts: { level: "critical" | "warning" | "info"; service?: string; message: string }[];
  recentActivity: {
    id: number;
    action: string;
    category: string;
    detail: string;
    createdAt: string;
  }[];
};

const base = import.meta.env.BASE_URL.replace(/\/$/, "");
const ticketHref = (id: number) => `${base}/tickets?ticket=${id}`;

const fmtMin = (m: number | null) =>
  m == null ? "—" : m < 60 ? `${m}m` : `${Math.floor(m / 60)}h ${m % 60}m`;

const ago = (iso: string | null) => {
  if (!iso) return "never";
  const m = Math.max(0, Math.round((Date.now() - Date.parse(iso)) / 60000));
  return m < 1
    ? "just now"
    : m < 60
      ? `${m}m ago`
      : m < 1440
        ? `${Math.floor(m / 60)}h ago`
        : `${Math.floor(m / 1440)}d ago`;
};

const nf = (n: number | undefined | null) => (Number(n) || 0).toLocaleString("en-US");

const TONE: Record<string, string> = {
  critical: "border-destructive/30 bg-destructive/10 text-destructive",
  warning: "border-warning/30 bg-warning/10 text-warning",
  info: "border-info/30 bg-info/10 text-info",
};

function Kpi(props: {
  label: string;
  value: string | number;
  hint?: string;
  icon: React.ElementType;
  tone?: "red" | "amber" | "green" | "blue";
}) {
  const ring =
    props.tone === "red"
      ? "bg-destructive/10 text-destructive"
      : props.tone === "amber"
        ? "bg-warning/10 text-warning"
        : props.tone === "green"
          ? "bg-success/10 text-success"
          : "bg-primary/10 text-primary";
  return (
    <div className="premium-panel p-4">
      <div className="flex items-start justify-between gap-2">
        <p className="text-[10px] font-black uppercase tracking-wider text-muted-foreground">
          {props.label}
        </p>
        <span className={`rounded-xl p-2 ${ring}`}>
          <props.icon size={14} />
        </span>
      </div>
      <p className="mt-2 text-2xl font-extrabold tracking-tight">
        {props.value}
      </p>
      {props.hint && (
        <p className="mt-0.5 text-[11px] text-muted-foreground">{props.hint}</p>
      )}
    </div>
  );
}

function Card(props: {
  title: string;
  detail?: string;
  children: React.ReactNode;
  className?: string;
}) {
  const { open: panelOpen, flip: flipPanel } = useHidden(`card:${props.title}`);
  return (
    <section
      className={`premium-panel overflow-hidden ${props.className ?? ""}`}
    >
      <div className="flex items-start justify-between gap-2 border-b border-border px-4 py-3">
        <div>
          <h3 className="text-sm font-extrabold">{props.title}</h3>
          {props.detail && (
            <p className="text-[11px] text-muted-foreground">{props.detail}</p>
          )}
        </div>
        <button type="button" className="shrink-0 rounded-lg border border-border px-2 py-1 text-[10px] font-extrabold hover:bg-muted" onClick={flipPanel} aria-expanded={panelOpen}>
          {panelOpen ? "Hide" : "Show"}
        </button>
      </div>
      {panelOpen && props.children}
    </section>
  );
}

function Bar({
  value,
  max,
  className,
}: {
  value: number;
  max: number;
  className: string;
}) {
  return (
    <div className="h-2 w-full overflow-hidden rounded-full bg-muted">
      <div
        className={`h-full rounded-full ${className}`}
        style={{ width: `${max ? Math.max(3, (value / max) * 100) : 0}%` }}
      />
    </div>
  );
}

/* The API can omit sections (older server, partial failure, role limits).
   Fill every array/object so the dashboard renders instead of crashing. */
function normalizeLive(raw: Partial<Live>): Live {
  const arr = <T,>(v: T[] | undefined | null): T[] => (Array.isArray(v) ? v : []);
  const kpis = { avgFirstResponseMin: null, medianFirstResponseMin: null, ...(raw.kpis ?? {}) } as Live["kpis"];
  for (const key of ["open", "newToday", "resolvedToday", "overdue", "unassigned", "awaitingReply", "unacknowledged", "highPriority", "repliesToday", "dtiToday", "dtoToday"] as const) {
    kpis[key] = Number(kpis[key] ?? 0);
  }
  return {
    role: raw.role ?? "",
    updatedAt: raw.updatedAt ?? new Date().toISOString(),
    kpis,
    status: raw.status && typeof raw.status === "object" ? raw.status : {},
    trend: arr(raw.trend),
    requesterMix: arr(raw.requesterMix),
    topCompanies: arr(raw.topCompanies),
    workload: arr(raw.workload),
    awaiting: arr(raw.awaiting),
    failedReplies: arr(raw.failedReplies),
    mailbox: {
      configured: false,
      email: null,
      verified: false,
      autoSyncEnabled: false,
      lastSyncedAt: null,
      lastSyncCount: 0,
      minutesSinceSync: null,
      lastTestMessage: null,
      ...(raw.mailbox ?? {}),
    },
    system: {
      databases: 0, dataRows: 0, duplicates: 0, translations: 0, chatMessages: 0,
      notices: 0, teamMembers: 0, activeMembers: 0, uptimeSeconds: 0, errors24h: 0,
      ...(raw.system ?? {}),
    },
    alerts: arr(raw.alerts),
    recentActivity: arr(raw.recentActivity),
  };
}

export default function LiveMonitor() {
  const [refreshMs, setRefreshMs] = useState(15000);
  const [severityFilter, setSeverityFilter] = useState("all");
  const [serviceFilter, setServiceFilter] = useState("all");
  const [showAcknowledged, setShowAcknowledged] = useState(false);
  const [ackError, setAckError] = useState("");
  const q = useQuery({
    queryKey: ["live-monitor"],
    queryFn: () => apiFetch<Live>("/support/management/live"),
    refetchInterval: refreshMs,
    refetchOnWindowFocus: true,
  });
  const d = q.data ? normalizeLive(q.data) : undefined;
  const healthQuery = useQuery({
    queryKey: ["monitoring-service-health"],
    queryFn: () => apiFetch<any>("/monitoring/health"),
    refetchInterval: refreshMs,
    refetchOnWindowFocus: true,
    retry: 1,
  });
  const ackQuery = useQuery({
    queryKey: ["monitoring-alert-acknowledgements"],
    queryFn: () => apiFetch<any[]>("/monitoring/alerts/acknowledgements"),
    refetchInterval: refreshMs,
    retry: 1,
  });
  const ackKeys = new Set((ackQuery.data ?? []).map((item: any) => String(item.key)));
  const visibleAlerts = useMemo(() => (d?.alerts ?? []).filter((a) => {
    const key = `${a.service ?? "Tickets"}|${a.level}|${a.message}`;
    const acknowledged = ackKeys.has(key);
    return (severityFilter === "all" || a.level === severityFilter) &&
      (serviceFilter === "all" || (a.service ?? "Tickets") === serviceFilter) &&
      (showAcknowledged || !acknowledged);
  }), [d?.alerts, severityFilter, serviceFilter, showAcknowledged, ackQuery.data]);
  const acknowledgeAlert = async (alert: any) => {
    const key = `${alert.service ?? "Tickets"}|${alert.level}|${alert.message}`;
    setAckError("");
    try {
      await apiFetch("/monitoring/alerts/acknowledgements", { method: "POST", body: JSON.stringify({ key }) });
      await ackQuery.refetch();
    } catch (error) {
      setAckError(error instanceof Error ? error.message : "Alert acknowledgement failed.");
    }
  };

  if (q.isLoading)
    return (
      <div className="premium-panel flex items-center gap-2 p-5 text-xs text-muted-foreground">
        <Loader2 size={14} className="animate-spin" /> Loading live monitoring…
      </div>
    );
  if (q.isError || !d)
    return (
      <div className="premium-panel flex items-center justify-between gap-3 p-5 text-xs">
        <span className="text-destructive">
          Live monitoring is available to admins / the Cloud Administrator only, or the server
          could not be reached.
        </span>
        <button
          onClick={() => void q.refetch()}
          className="rounded-lg border border-border px-3 py-1.5 font-bold hover:bg-muted"
        >
          Retry
        </button>
      </div>
    );

  const k = d.kpis;
  const maxTrend = Math.max(
    1,
    ...d.trend.flatMap((t) => [t.created, t.resolved, t.replies]),
  );
  const statusMax = Math.max(1, ...Object.values(d.status));
  const mb = d.mailbox;

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <span className="relative flex h-2.5 w-2.5">
            <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-400 opacity-60" />
            <span className="relative inline-flex h-2.5 w-2.5 rounded-full bg-emerald-500" />
          </span>
          <h2 className="text-base font-extrabold">Live monitoring</h2>
          <span className="text-[11px] text-muted-foreground">
            auto-refresh {refreshMs / 1000}s · updated {ago(d.updatedAt)}
          </span>
          <label className="sr-only" htmlFor="monitor-refresh-rate">Monitoring refresh rate</label>
          <select id="monitor-refresh-rate" value={refreshMs} onChange={(event) => setRefreshMs(Number(event.target.value))} className="rounded-lg border border-border bg-background px-2 py-1.5 text-[11px] font-bold">
            <option value={5000}>Every 5 sec</option>
            <option value={15000}>Every 15 sec</option>
            <option value={30000}>Every 30 sec</option>
            <option value={60000}>Every 60 sec</option>
          </select>
        </div>
        <button
          onClick={() => void q.refetch()}
          className="inline-flex items-center gap-1.5 rounded-xl border border-border px-3 py-1.5 text-[11px] font-extrabold hover:bg-muted"
        >
          <RefreshCw size={12} className={q.isFetching ? "animate-spin" : ""} />{" "}
          Refresh
        </button>
      </div>

      {/* Service probes report only backend-verified state. */}
      <Card title="Service health" detail={healthQuery.data?.checkedAt ? `API/database probe ${new Date(healthQuery.data.checkedAt).toLocaleString()} · mail probe ${healthQuery.data?.emailProbeCheckedAt ? new Date(healthQuery.data.emailProbeCheckedAt).toLocaleString() : "pending"}` : "Backend health probes"}>
        {healthQuery.isError ? <p className="p-4 text-xs text-destructive">Service health endpoint unavailable; no healthy state is assumed.</p> : healthQuery.isLoading ? <p className="p-4 text-xs text-muted-foreground">Checking database, API, routing and workers…</p> : <div className="grid gap-2 p-3 sm:grid-cols-2 xl:grid-cols-3">
          {(healthQuery.data?.services ?? []).map((item: any) => <div key={item.service} className="flex items-center justify-between gap-3 rounded-lg border border-border px-3 py-2 text-xs"><span className="font-semibold">{String(item.service).replaceAll("-", " ")}</span><span className={`rounded-full px-2 py-1 font-extrabold ${["healthy", "ready", "running", "verified"].includes(String(item.state)) ? "bg-success/10 text-success" : ["checking", "unconfigured", "idle", "not-running", "no-active-members", "unverified"].includes(String(item.state)) ? "bg-warning/10 text-warning" : "bg-destructive/10 text-destructive"}`}>{item.state}</span></div>)}
          <div className="rounded-lg border border-border px-3 py-2 text-xs">Active staff <strong>{healthQuery.data?.metrics?.activeMembers ?? "—"}</strong> · Open tickets <strong>{healthQuery.data?.metrics?.openTickets ?? "—"}</strong> · Uptime <strong>{healthQuery.data?.metrics?.uptimeSeconds == null ? "—" : `${Math.floor(healthQuery.data.metrics.uptimeSeconds / 3600)}h`}</strong></div>
        </div>}
      </Card>

      {/* Alerts */}
      <Card title="Operational alerts" detail={`${visibleAlerts.length} visible · ${ackQuery.data?.length ?? 0} acknowledged identities stored`}>
        <div className="flex flex-wrap items-center gap-2 border-b border-border p-3">
          <select aria-label="Filter alert severity" value={severityFilter} onChange={(event) => setSeverityFilter(event.target.value)} className="rounded-lg border border-border bg-background px-2 py-1.5 text-[11px]"><option value="all">All severities</option><option value="critical">Critical</option><option value="warning">Warning</option><option value="info">Info</option></select>
          <select aria-label="Filter alert service" value={serviceFilter} onChange={(event) => setServiceFilter(event.target.value)} className="rounded-lg border border-border bg-background px-2 py-1.5 text-[11px]"><option value="all">All services</option><option value="Email">Email</option><option value="Tickets">Tickets</option><option value="Routing">Routing</option></select>
          <label className="inline-flex items-center gap-2 text-[11px]"><input type="checkbox" checked={showAcknowledged} onChange={(event) => setShowAcknowledged(event.target.checked)} />Show acknowledged</label>
          {ackError && <span role="alert" className="text-[11px] text-destructive">{ackError}</span>}
        </div>
        {visibleAlerts.length ? <div className="grid gap-2 p-3 md:grid-cols-2">{visibleAlerts.map((a, i) => {
          const key = `${a.service ?? "Tickets"}|${a.level}|${a.message}`;
          const acknowledged = ackKeys.has(key);
          return <div key={key || i} className={`flex items-start gap-2 rounded-xl border px-3 py-2.5 text-xs ${TONE[a.level]}`}><AlertTriangle size={14} className="mt-0.5 shrink-0" /><div className="min-w-0 flex-1"><div className="mb-1 flex flex-wrap gap-2 text-[9px] font-black uppercase"><span>{a.level}</span><span>· {a.service ?? "Tickets"}</span></div><p className="font-bold">{a.message}</p>{acknowledged ? <p className="mt-2 text-[10px] font-bold">Acknowledged</p> : <button type="button" onClick={() => void acknowledgeAlert(a)} className="mt-2 rounded-md border border-current/25 px-2 py-1 text-[10px] font-extrabold hover:bg-background/50">Acknowledge</button>}</div></div>;
        })}</div> : <div className="flex items-center gap-2 p-4 text-xs font-bold text-success"><CheckCircle2 size={14} />No unacknowledged alerts match these filters.</div>}
      </Card>

      {/* KPIs */}
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <Kpi
          label="Open tickets"
          value={k.open}
          hint={`${k.highPriority} high priority · ${k.unacknowledged} not acknowledged`}
          icon={Inbox}
        />
        <Kpi
          label="New today"
          value={k.newToday}
          hint={`${k.dtiToday} DTI created automatically`}
          icon={Mail}
          tone="blue"
        />
        <Kpi
          label="Resolved today"
          value={k.resolvedToday}
          icon={CheckCircle2}
          tone="green"
        />
        <Kpi
          label="Past SLA"
          value={k.overdue}
          hint="open tickets over their SLA time"
          icon={ShieldAlert}
          tone={k.overdue ? "red" : "green"}
        />
        <Kpi
          label="Awaiting our reply"
          value={k.awaitingReply}
          hint="customer follow-ups not answered"
          icon={TimerReset}
          tone={k.awaitingReply ? "amber" : "green"}
        />
        <Kpi
          label="Avg first response"
          value={fmtMin(k.avgFirstResponseMin)}
          hint={`median ${fmtMin(k.medianFirstResponseMin)} · last 7 days`}
          icon={Clock}
        />
        <Kpi
          label="Replies sent today"
          value={k.repliesToday}
          hint={`${k.dtoToday} DTO numbers issued`}
          icon={Send}
          tone="blue"
        />
        <Kpi
          label="Unassigned"
          value={k.unassigned}
          hint="open tickets with no owner"
          icon={UserX}
          tone={k.unassigned ? "amber" : "green"}
        />
      </div>

      <div className="grid gap-5 xl:grid-cols-[1.4fr_.9fr]">
        <Card
          title="Last 7 days"
          detail="Tickets created · resolved · replies sent"
        >
          <div className="flex items-end gap-2 p-4" style={{ height: 190 }}>
            {d.trend.map((t) => (
              <div
                key={t.day}
                className="flex h-full flex-1 flex-col justify-end gap-1"
              >
                <div className="flex h-full items-end justify-center gap-1">
                  {[
                    [t.created, "bg-primary", "created"],
                    [t.resolved, "bg-emerald-500", "resolved"],
                    [t.replies, "bg-sky-300", "replies"],
                  ].map(([v, c, l]) => (
                    <div
                      key={String(l)}
                      title={`${l}: ${v}`}
                      className={`w-full max-w-[16px] rounded-t ${c}`}
                      style={{
                        height: `${(Number(v) / maxTrend) * 100}%`,
                        minHeight: Number(v) ? 4 : 1,
                      }}
                    />
                  ))}
                </div>
                <p className="text-center text-[9px] font-bold text-muted-foreground">
                  {t.day}
                </p>
              </div>
            ))}
          </div>
          <div className="flex gap-4 border-t border-border px-4 py-2 text-[10px] font-bold text-muted-foreground">
            <span>
              <i className="mr-1 inline-block h-2 w-2 rounded-sm bg-primary" />
              Created
            </span>
            <span>
              <i className="mr-1 inline-block h-2 w-2 rounded-sm bg-emerald-500" />
              Resolved
            </span>
            <span>
              <i className="mr-1 inline-block h-2 w-2 rounded-sm bg-sky-300" />
              Replies
            </span>
          </div>
        </Card>

        <Card title="Ticket status" detail="Incoming tickets by stage">
          <div className="space-y-3 p-4">
            {Object.entries(d.status).map(([s, n]) => (
              <div key={s}>
                <div className="mb-1 flex justify-between text-[11px] font-bold">
                  <span>{s}</span>
                  <span className="font-mono">{n}</span>
                </div>
                <Bar
                  value={n}
                  max={statusMax}
                  className={
                    s === "Resolved" || s === "Closed"
                      ? "bg-emerald-500"
                      : s === "New"
                        ? "bg-amber-500"
                        : "bg-primary"
                  }
                />
              </div>
            ))}
          </div>
        </Card>
      </div>

      <div className="grid gap-5 xl:grid-cols-3">
        <Card title="Mailbox health" detail="Where tickets come from">
          <div className="space-y-2 p-4 text-xs">
            <p className="font-bold">{mb.email ?? "No mailbox connected"}</p>
            <p className="flex justify-between">
              <span className="text-muted-foreground">Connection</span>
              <b
                className={
                  mb.verified ? "text-success" : "text-destructive"
                }
              >
                {mb.verified ? "Verified" : "Not verified"}
              </b>
            </p>
            <p className="flex justify-between">
              <span className="text-muted-foreground">Auto sync</span>
              <b
                className={
                  mb.autoSyncEnabled ? "text-success" : "text-warning"
                }
              >
                {mb.autoSyncEnabled ? "ON" : "OFF"}
              </b>
            </p>
            <p className="flex justify-between">
              <span className="text-muted-foreground">Last sync</span>
              <b>
                {ago(mb.lastSyncedAt)} · {mb.lastSyncCount} new
              </b>
            </p>
            {mb.lastTestMessage && (
              <p className="rounded-lg bg-muted/60 p-2 text-[11px] text-muted-foreground">
                {mb.lastTestMessage}
              </p>
            )}
          </div>
        </Card>

        <Card
          title="Customer follow-ups waiting"
          detail="Same ticket, customer wrote again"
        >
          {d.awaiting.length ? (
            <div className="divide-y divide-border">
              {d.awaiting.map((a) => (
                <a
                  key={a.id}
                  href={ticketHref(a.id)}
                  className="block px-4 py-2.5 hover:bg-muted/60"
                >
                  <p className="truncate text-xs font-bold">{a.subject}</p>
                  <p className="mt-0.5 flex justify-between text-[10px] text-muted-foreground">
                    <span className="font-mono text-primary">
                      {a.dtReference}
                    </span>
                    <span>
                      {a.followUps} follow-up{a.followUps === 1 ? "" : "s"} ·{" "}
                      {ago(a.lastCustomerReplyAt)}
                    </span>
                  </p>
                </a>
              ))}
            </div>
          ) : (
            <p className="p-4 text-xs text-muted-foreground">
              Nothing waiting — every follow-up has been answered.
            </p>
          )}
        </Card>

        <Card
          title="Failed replies (7 days)"
          detail="Emails that did not leave the system"
        >
          {d.failedReplies.length ? (
            <div className="divide-y divide-border">
              {d.failedReplies.map((f) => (
                <a
                  key={f.id}
                  href={ticketHref(f.ticketId)}
                  className="block px-4 py-2.5 hover:bg-muted/60"
                >
                  <p className="flex justify-between text-[11px] font-bold">
                    <span className="font-mono text-primary">
                      {f.dtoReference ?? "reply"}
                    </span>
                    <span className="text-muted-foreground">
                      {ago(f.sentAt)}
                    </span>
                  </p>
                  <p className="mt-0.5 line-clamp-2 text-[11px] text-destructive">
                    {f.message}
                  </p>
                </a>
              ))}
            </div>
          ) : (
            <p className="p-4 text-xs text-muted-foreground">
              No failed deliveries.
            </p>
          )}
        </Card>
      </div>

      <div className="grid gap-5 xl:grid-cols-[1.2fr_.8fr]">
        <Card title="Team workload" detail="Open tickets per operator">
          {d.workload.length ? (
            <div className="divide-y divide-border">
              {d.workload.map((m) => (
                <div key={m.id} className="flex items-center gap-3 px-4 py-2.5">
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-xs font-bold">{m.name}</p>
                    <p className="truncate text-[10px] text-muted-foreground">
                      {m.designation} · {m.role}
                    </p>
                  </div>
                  <div className="w-28">
                    <Bar
                      value={m.assigned}
                      max={Math.max(1, ...d.workload.map((w) => w.assigned))}
                      className="bg-primary"
                    />
                  </div>
                  <span className="w-8 text-right font-mono text-xs font-bold">
                    {m.assigned}
                  </span>
                  {m.overdue > 0 && (
                    <span className="rounded-full bg-destructive/10 px-2 py-0.5 text-[9px] font-extrabold text-destructive">
                      {m.overdue} late
                    </span>
                  )}
                </div>
              ))}
            </div>
          ) : (
            <p className="p-4 text-xs text-muted-foreground">
              No active NOC agents.
            </p>
          )}
        </Card>

        <div className="space-y-5">
          <Card
            title="Who is writing to us"
            detail="Open tickets by sender type · top companies"
          >
            <div className="space-y-2 p-4">
              {d.requesterMix.map((r) => (
                <div key={r.type} className="flex justify-between text-xs">
                  <span className="font-bold capitalize">{r.type}</span>
                  <span className="font-mono">{r.count}</span>
                </div>
              ))}
              {d.topCompanies.length > 0 && <hr className="border-border" />}
              {d.topCompanies.map((c) => (
                <div key={c.company} className="flex justify-between text-xs">
                  <span className="truncate pr-2">{c.company}</span>
                  <span className="font-mono">{c.count}</span>
                </div>
              ))}
              {!d.requesterMix.length && (
                <p className="text-xs text-muted-foreground">
                  No open tickets.
                </p>
              )}
            </div>
          </Card>
        </div>
      </div>

      <div className="grid gap-5 xl:grid-cols-[.9fr_1.1fr]">
        <Card title="System" detail="Current workspace data">
          <div className="grid grid-cols-2 gap-px bg-border">
            {[
              ["Datasets", d.system.databases],
              ["Rows managed", nf(d.system.dataRows)],
              ["Duplicate scans", d.system.duplicates],
              ["Translations", d.system.translations],
              ["Chat messages", d.system.chatMessages],
              ["Notices", d.system.notices],
              [
                "Team (active / total)",
                `${d.system.activeMembers} / ${d.system.teamMembers}`,
              ],
              ["Errors (24h)", d.system.errors24h],
              [
                "Server uptime",
                `${Math.floor(d.system.uptimeSeconds / 3600)}h ${Math.floor((d.system.uptimeSeconds % 3600) / 60)}m`,
              ],
            ].map(([l, v]) => (
              <div key={String(l)} className="bg-card p-3">
                <p className="text-[10px] text-muted-foreground">{l}</p>
                <p className="mt-0.5 font-mono text-base font-bold">{v}</p>
              </div>
            ))}
          </div>
        </Card>

        <Card
          title="Recent activity"
          detail="Latest events across the workspace"
        >
          <div className="divide-y divide-border">
            {d.recentActivity.map((a) => (
              <div
                key={a.id}
                className="flex items-start justify-between gap-3 px-4 py-2.5"
              >
                <div className="min-w-0">
                  <p className="truncate text-xs font-bold">{a.action}</p>
                  <p className="truncate text-[11px] text-muted-foreground">
                    {a.detail || a.category}
                  </p>
                </div>
                <span className="shrink-0 font-mono text-[10px] text-muted-foreground">
                  {ago(a.createdAt)}
                </span>
              </div>
            ))}
            {!d.recentActivity.length && (
              <p className="p-4 text-xs text-muted-foreground">
                No activity yet.
              </p>
            )}
          </div>
        </Card>
      </div>
    </div>
  );
}
