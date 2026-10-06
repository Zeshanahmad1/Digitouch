// @ts-nocheck
import { useEffect, useState } from "react";
import {
  AlertTriangle,
  Check,
  Clock3,
  Plus,
  RefreshCw,
  Send,
  ShieldAlert,
  Timer,
  UserCheck,
  Users,
} from "lucide-react";
import { Redirect } from "wouter";
import { apiFetch } from "@/lib/api-fetch";
import { useCurrentMember } from "@/hooks/use-current-member";

const priorities = ["critical", "high", "medium", "low"];
const statuses = [
  "open",
  "acknowledged",
  "investigating",
  "mitigated",
  "resolved",
];

function badge(value: string) {
  if (value === "critical" || value === "breached")
    return "border-destructive/30 bg-destructive/10 text-destructive";
  if (value === "high" || value === "at-risk")
    return "border-warning/30 bg-warning/10 text-warning";
  if (value === "resolved" || value === "met")
    return "border-success/30 bg-success/10 text-success";
  return "border-border bg-muted/50 text-muted-foreground";
}

export default function NocControlCenter() {
  const me = useCurrentMember();
  const [data, setData] = useState<any>(null);
  const [health, setHealth] = useState<any>(null);
  const [alerts, setAlerts] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [incidentBusy, setIncidentBusy] = useState(false);
  const [handoverBusy, setHandoverBusy] = useState(false);
  const [incidentFeedback, setIncidentFeedback] = useState<{
    ok: boolean;
    message: string;
  } | null>(null);
  const [handoverFeedback, setHandoverFeedback] = useState<{
    ok: boolean;
    message: string;
  } | null>(null);
  const [form, setForm] = useState({
    title: "",
    description: "",
    priority: "high",
    severity: "high",
    ownerName: "",
    source: "manual",
  });
  const [handover, setHandover] = useState("");

  if (me && !me.isAdmin) return <Redirect to="/tickets" />;

  const load = async () => {
    try {
      const [report, alertRows, healthData] = await Promise.all([
        apiFetch(`/reports/operations?period=daily`),
        apiFetch(`/operations/alerts`),
        apiFetch(`/monitoring`),
      ]);
      setData(report);
      setAlerts(alertRows || []);
      setHealth(healthData);
      setError("");
    } catch (e) {
      setError(
        e instanceof Error ? e.message : "Could not load NOC control center.",
      );
    } finally {
      setLoading(false);
    }
  };
  useEffect(() => {
    void load();
    const id = window.setInterval(() => void load(), 10000);
    return () => window.clearInterval(id);
  }, []);

  const createIncident = async () => {
    if (!form.title.trim()) return;
    setIncidentBusy(true);
    setIncidentFeedback(null);
    try {
      await apiFetch(`/operations/incidents`, {
        method: "POST",
        body: JSON.stringify(form),
      });
      setForm({
        title: "",
        description: "",
        priority: "high",
        severity: "high",
        ownerName: "",
        source: "manual",
      });
      setIncidentFeedback({ ok: true, message: "Incident created." });
      await load();
    } catch (e) {
      setIncidentFeedback({
        ok: false,
        message: e instanceof Error ? e.message : "Could not create incident.",
      });
    } finally {
      setIncidentBusy(false);
    }
  };

  const changeIncident = async (id: number, status: string) => {
    await apiFetch(`/operations/incidents/${id}`, {
      method: "PATCH",
      body: JSON.stringify({ status }),
    });
    await load();
  };

  const changeAlert = async (id: number, status: string) => {
    await apiFetch(`/operations/alerts/${id}`, {
      method: "PATCH",
      body: JSON.stringify({ status }),
    });
    await load();
  };

  const createHandover = async () => {
    if (!handover.trim()) return;
    setHandoverBusy(true);
    setHandoverFeedback(null);
    try {
      await apiFetch(`/operations/handovers`, {
        method: "POST",
        body: JSON.stringify({
          shift: "Current shift",
          summary: handover,
          openIncidents: data?.summary?.activeIncidents ?? 0,
          slaRisks: data?.summary?.slaAtRisk ?? 0,
          breaches: data?.summary?.slaBreaches ?? 0,
        }),
      });
      setHandover("");
      setHandoverFeedback({ ok: true, message: "Handover saved." });
      await load();
    } catch (e) {
      setHandoverFeedback({
        ok: false,
        message: e instanceof Error ? e.message : "Could not save handover.",
      });
    } finally {
      setHandoverBusy(false);
    }
  };

  const incidents = data?.incidents ?? [];
  const activeIncidents = incidents.filter(
    (i) => !["resolved", "closed", "cancelled"].includes(i.status),
  );
  const activeAlerts = alerts.filter(
    (a) => !["resolved", "dismissed"].includes(a.status),
  );

  return (
    <div className="space-y-5">
      <div className="rounded-3xl border border-border bg-gradient-to-br from-slate-950 via-slate-900 to-indigo-950 p-5 text-white shadow-sm sm:p-7">
        <div className="flex flex-col justify-between gap-5 lg:flex-row lg:items-end">
          <div>
            <div className="text-[10px] font-extrabold uppercase tracking-[.22em] text-cyan-300">
              Network Operations Center
            </div>
            <h1 className="mt-2 text-3xl font-black">Live Operations</h1>
            <p className="mt-2 max-w-3xl text-sm text-slate-300">
              What is happening right now: incidents, alerts, SLA countdowns,
              ownership and shift continuity.
            </p>
          </div>
          <button
            onClick={() => void load()}
            className="inline-flex items-center gap-2 self-start rounded-xl border border-white/15 bg-white/10 px-3 py-2 text-xs font-extrabold hover:bg-white/15"
          >
            <RefreshCw size={13} />
            Refresh
          </button>
        </div>
      </div>
      {error && (
        <div className="rounded-2xl border border-destructive/30 bg-destructive/10 p-4 text-sm text-destructive">
          {error}
        </div>
      )}
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {[
          ["CRITICAL", data?.summary?.criticalIncidents ?? 0, "text-destructive"],
          ["SLA RISK", data?.summary?.slaAtRisk ?? 0, "text-warning"],
          ["BREACHED", data?.summary?.slaBreaches ?? 0, "text-destructive"],
          ["SYSTEM ERRORS", health?.errors ?? 0, "text-foreground"],
        ].map(([k, v, c]) => (
          <div
            key={k}
            className="rounded-2xl border border-border bg-card p-5 shadow-sm"
          >
            <div className="text-[10px] font-black tracking-[.18em] text-muted-foreground">
              {k}
            </div>
            <div className={`mt-2 text-3xl font-black ${c}`}>{v}</div>
          </div>
        ))}
      </div>
      <div className="grid gap-5 lg:grid-cols-[1.25fr_.75fr]">
        <section className="rounded-2xl border border-border bg-card shadow-sm">
          <div className="flex items-center justify-between border-b border-border p-5">
            <div className="flex items-center gap-2">
              <ShieldAlert size={17} className="text-destructive" />
              <div>
                <h2 className="font-extrabold">Active incidents</h2>
                <p className="text-xs text-muted-foreground">
                  Acknowledge → investigate → mitigate → resolve.
                </p>
              </div>
            </div>
            <span className="rounded-full bg-muted px-2 py-1 text-[10px] font-black">
              {activeIncidents.length}
            </span>
          </div>
          <div className="divide-y divide-border">
            {activeIncidents.length === 0 ? (
              <div className="p-5 text-sm text-success">
                No active incidents.
              </div>
            ) : (
              activeIncidents.map((i) => (
                <div key={i.id} className="p-4">
                  <div className="flex flex-col justify-between gap-3 sm:flex-row">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-xs font-black">
                          #{i.id} · {i.title}
                        </span>
                        <span
                          className={`rounded-full border px-2 py-0.5 text-[10px] font-extrabold ${badge(i.priority)}`}
                        >
                          {i.priority}
                        </span>
                        <span
                          className={`rounded-full border px-2 py-0.5 text-[10px] font-extrabold ${badge(i.slaState)}`}
                        >
                          {i.slaState}
                        </span>
                      </div>
                      <div className="mt-2 text-[11px] text-muted-foreground">
                        Owner: {i.ownerName} · Age:{" "}
                        {Math.round(i.elapsedMinutes || 0)}m ·{" "}
                        {i.remainingMinutes > 0
                          ? `${Math.round(i.remainingMinutes)}m SLA remaining`
                          : "SLA breached"}{" "}
                        · Source: {i.source}
                      </div>
                    </div>
                    <div className="flex flex-wrap gap-2">
                      {statuses
                        .filter((s) => s !== i.status)
                        .slice(0, 3)
                        .map((s) => (
                          <button
                            key={s}
                            onClick={() => void changeIncident(i.id, s)}
                            className="rounded-lg border border-border px-2 py-1 text-[10px] font-bold hover:bg-muted/50"
                          >
                            {s}
                          </button>
                        ))}
                    </div>
                  </div>
                </div>
              ))
            )}
          </div>
        </section>
        <section className="rounded-2xl border border-warning/30 bg-card shadow-sm">
          <div className="flex items-center gap-2 border-b border-warning/30 bg-warning/10 p-5">
            <AlertTriangle size={17} className="text-warning" />
            <div>
              <h2 className="font-extrabold">Alert queue</h2>
              <p className="text-xs text-warning/70">
                Every escalation has an acknowledgement state.
              </p>
            </div>
          </div>
          <div className="max-h-[500px] overflow-auto">
            {activeAlerts.length === 0 ? (
              <div className="p-5 text-sm text-success">
                No active alerts.
              </div>
            ) : (
              activeAlerts.slice(0, 40).map((a) => (
                <div key={a.id} className="border-b border-border p-4">
                  <div className="text-xs font-extrabold">{a.title}</div>
                  <div className="mt-2 flex items-center justify-between gap-2">
                    <span
                      className={`rounded-full border px-2 py-0.5 text-[10px] font-extrabold ${badge(a.severity)}`}
                    >
                      {a.severity}
                    </span>
                    <span className="text-[10px] text-muted-foreground">
                      {a.status}
                    </span>
                  </div>
                  <div className="mt-3 flex gap-2">
                    {a.status === "new" && (
                      <button
                        onClick={() => void changeAlert(a.id, "acknowledged")}
                        className="inline-flex items-center gap-1 rounded-lg bg-indigo-600 px-2.5 py-1.5 text-[10px] font-extrabold text-white"
                      >
                        <UserCheck size={11} />
                        Acknowledge
                      </button>
                    )}
                    {a.status !== "resolved" && (
                      <button
                        onClick={() => void changeAlert(a.id, "resolved")}
                        className="inline-flex items-center gap-1 rounded-lg border border-border px-2.5 py-1.5 text-[10px] font-extrabold"
                      >
                        <Check size={11} />
                        Resolve
                      </button>
                    )}
                  </div>
                </div>
              ))
            )}
          </div>
        </section>
      </div>
      <section className="rounded-2xl border border-border bg-card shadow-sm">
        <div className="flex items-center gap-2 border-b border-border p-5">
          <Plus size={17} className="text-primary" />
          <div>
            <h2 className="font-extrabold">Create incident</h2>
            <p className="text-xs text-muted-foreground">
              Use this for service/API/email/customer-impacting incidents.
            </p>
          </div>
        </div>
        <div className="grid gap-3 p-5 md:grid-cols-2 lg:grid-cols-5">
          <input
            aria-label="Incident title"
            value={form.title}
            onChange={(e) => setForm({ ...form, title: e.target.value })}
            placeholder="Incident title"
            className="rounded-xl border border-border px-3 py-2 text-xs lg:col-span-2"
          />
          <select
            aria-label="Incident priority"
            value={form.priority}
            onChange={(e) =>
              setForm({
                ...form,
                priority: e.target.value,
                severity: e.target.value,
              })
            }
            className="rounded-xl border border-border px-3 py-2 text-xs"
          >
            {priorities.map((p) => (
              <option key={p}>{p}</option>
            ))}
          </select>
          <input
            aria-label="Incident owner"
            value={form.ownerName}
            onChange={(e) => setForm({ ...form, ownerName: e.target.value })}
            placeholder="Owner"
            className="rounded-xl border border-border px-3 py-2 text-xs"
          />
          <button
            type="button"
            disabled={!form.title.trim() || incidentBusy}
            onClick={() => void createIncident()}
            className="inline-flex items-center justify-center gap-2 rounded-xl bg-slate-900 px-3 py-2 text-xs font-extrabold text-white"
          >
            <Plus size={13} />
            {incidentBusy ? "Creating…" : "Create"}
          </button>
          <textarea
            aria-label="Incident description"
            value={form.description}
            onChange={(e) => setForm({ ...form, description: e.target.value })}
            placeholder="What is happening?"
            className="min-h-20 rounded-xl border border-border px-3 py-2 text-xs md:col-span-2 lg:col-span-5"
          />
        </div>
        {incidentFeedback && (
          <p
            role={incidentFeedback.ok ? "status" : "alert"}
            className={`px-5 pb-4 text-xs font-bold ${incidentFeedback.ok ? "text-success" : "text-destructive"}`}
          >
            {incidentFeedback.message}
          </p>
        )}
      </section>
      <section className="rounded-2xl border border-border bg-card shadow-sm">
        <div className="flex items-center gap-2 border-b border-border p-5">
          <Send size={17} className="text-primary" />
          <div>
            <h2 className="font-extrabold">Shift handover</h2>
            <p className="text-xs text-muted-foreground">
              Capture what the next NOC shift needs to know.
            </p>
          </div>
        </div>
        <div className="flex flex-col gap-3 p-5 sm:flex-row">
          <textarea
            aria-label="Shift handover summary"
            value={handover}
            onChange={(e) => setHandover(e.target.value)}
            placeholder="Open incidents, customers waiting, monitoring notes, next action…"
            className="min-h-20 flex-1 rounded-xl border border-border px-3 py-2 text-xs"
          />
          <button
            type="button"
            onClick={() => void createHandover()}
            disabled={!handover.trim() || handoverBusy}
            className="inline-flex h-fit items-center justify-center gap-2 rounded-xl bg-indigo-600 px-4 py-2 text-xs font-extrabold text-white disabled:opacity-50"
          >
            <Send size={13} />
            {handoverBusy ? "Saving…" : "Save handover"}
          </button>
        </div>
        {handoverFeedback && (
          <p
            role={handoverFeedback.ok ? "status" : "alert"}
            className={`px-5 pb-4 text-xs font-bold ${handoverFeedback.ok ? "text-success" : "text-destructive"}`}
          >
            {handoverFeedback.message}
          </p>
        )}
      </section>
    </div>
  );
}
