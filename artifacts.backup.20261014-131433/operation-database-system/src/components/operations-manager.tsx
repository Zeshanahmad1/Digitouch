// @ts-nocheck
import { useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  BarChart3,
  Download,
  Mail,
  RefreshCw,
  ShieldCheck,
  Timer,
  Users,
  Activity,
} from "lucide-react";
import { Redirect } from "wouter";
import { apiFetch } from "@/lib/api-fetch";
import { useCurrentMember } from "@/hooks/use-current-member";

type Report = any;

function tone(value: string) {
  if (value === "breached") return "border-destructive/30 bg-destructive/10 text-destructive";
  if (value === "at-risk") return "border-warning/30 bg-warning/10 text-warning";
  if (value === "met" || value === "on-track")
    return "border-success/30 bg-success/10 text-success";
  return "border-border bg-muted/50 text-muted-foreground";
}

function fmtMinutes(v: number | null) {
  if (v == null || !Number.isFinite(v)) return "—";
  if (v < 60) return `${Math.round(v)}m`;
  if (v < 1440) return `${Math.round((v / 60) * 10) / 10}h`;
  return `${Math.round((v / 1440) * 10) / 10}d`;
}

export default function OperationsManager() {
  const me = useCurrentMember();
  const [period, setPeriod] = useState("daily");
  const [report, setReport] = useState<Report | null>(null);
  const [health, setHealth] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [email, setEmail] = useState("");
  const [emailBusy, setEmailBusy] = useState(false);
  const [emailMessage, setEmailMessage] = useState("");

  if (me && !me.isAdmin) return <Redirect to="/tickets" />;

  const load = async () => {
    setLoading(true);
    setError("");
    try {
      const [reportData, healthData] = await Promise.all([
        apiFetch(`/reports/operations?period=${period}`),
        apiFetch(`/monitoring`),
      ]);
      setReport(reportData);
      setHealth(healthData);
    } catch (e) {
      setError(
        e instanceof Error ? e.message : "Could not load operations health.",
      );
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load();
  }, [period]);

  const exportExcel = () => {
    const xlsx = window.XLSX;
    if (!xlsx || !report) return;
    const book = xlsx.utils.book_new();
    xlsx.utils.book_append_sheet(
      book,
      xlsx.utils.json_to_sheet([report.summary]),
      "Executive Summary",
    );
    xlsx.utils.book_append_sheet(
      book,
      xlsx.utils.json_to_sheet(report.workload ?? []),
      "Workload",
    );
    xlsx.utils.book_append_sheet(
      book,
      xlsx.utils.json_to_sheet(report.tickets ?? []),
      "Tickets SLA",
    );
    xlsx.utils.book_append_sheet(
      book,
      xlsx.utils.json_to_sheet(report.incidents ?? []),
      "Incidents",
    );
    xlsx.utils.book_append_sheet(
      book,
      xlsx.utils.json_to_sheet(report.alerts ?? []),
      "Escalations",
    );
    xlsx.writeFile(
      book,
      `Digi-Touch-Operations-${period}-${new Date().toISOString().slice(0, 10)}.xlsx`,
    );
  };

  const emailReport = async () => {
    if (!report || !email.trim()) return;
    setEmailBusy(true);
    setEmailMessage("");
    try {
      const s = report.summary;
      const html = `<div style="font-family:Arial;background:#f8fafc;padding:24px;color:#0f172a"><div style="max-width:950px;margin:auto;background:#fff;border:1px solid #e2e8f0;border-radius:18px;padding:24px"><div style="font-size:11px;font-weight:800;letter-spacing:2px;color:#4f46e5">DIGI-TOUCH · OPERATIONS CONTROL</div><h1>Operations Health — ${period}</h1><p style="color:#64748b">Generated ${new Date().toLocaleString()}</p><div style="display:grid;grid-template-columns:repeat(4,1fr);gap:10px">${[
        ["Open", s.open],
        ["SLA risk", s.slaAtRisk],
        ["Breached", s.slaBreaches],
        ["Critical incidents", s.criticalIncidents],
      ]
        .map(
          ([k, v]) =>
            `<div style="border:1px solid #e2e8f0;border-radius:12px;padding:14px"><div style="font-size:11px;color:#64748b">${k}</div><strong style="font-size:24px">${v}</strong></div>`,
        )
        .join("")}</div><h3>Escalation queue</h3><ul>${(report.alerts || [])
        .slice(0, 20)
        .map((a) => `<li>${a.title} — ${a.status}</li>`)
        .join(
          "",
        )}</ul><h3>Workload</h3><table style="width:100%;border-collapse:collapse"><tr><th align="left">Owner</th><th>Open</th><th>Incidents</th><th>Total</th></tr>${(report.workload || []).map((w) => `<tr><td>${w.owner}</td><td>${w.open}</td><td>${w.incidents}</td><td>${w.total}</td></tr>`).join("")}</table></div></div>`;
      const text = `Digi-Touch Operations Health ${period}\nOpen: ${s.open}\nSLA risk: ${s.slaAtRisk}\nBreached: ${s.slaBreaches}\nCritical incidents: ${s.criticalIncidents}`;
      const r = await apiFetch(`/reports/operations/email`, {
        method: "POST",
        body: JSON.stringify({
          to: email.trim(),
          subject: `Digi-Touch Operations Health — ${period}`,
          html,
          text,
        }),
      });
      setEmailMessage(r.message || "Report sent.");
    } catch (e) {
      setEmailMessage(e instanceof Error ? e.message : "Email failed.");
    } finally {
      setEmailBusy(false);
    }
  };

  const escalation = useMemo(
    () =>
      (report?.alerts ?? []).filter(
        (a) => !["resolved", "dismissed"].includes(String(a.status)),
      ),
    [report],
  );

  return (
    <div className="space-y-5">
      <div className="rounded-3xl border border-border bg-gradient-to-br from-indigo-50 via-white to-cyan-50 p-5 shadow-sm sm:p-7">
        <div className="flex flex-col justify-between gap-5 lg:flex-row lg:items-end">
          <div>
            <div className="text-[10px] font-extrabold uppercase tracking-[.22em] text-primary">
              Senior Operations Manager
            </div>
            <h1 className="mt-2 text-3xl font-black tracking-tight text-foreground">
              Operation Health
            </h1>
            <p className="mt-2 max-w-3xl text-sm text-muted-foreground">
              A management view of operational health, SLA exposure, workload,
              incidents and escalation.
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            {["daily", "weekly", "monthly"].map((p) => (
              <button
                key={p}
                onClick={() => setPeriod(p)}
                className={`rounded-xl px-3 py-2 text-xs font-extrabold ${period === p ? "bg-slate-900 text-white" : "border border-border bg-card text-muted-foreground"}`}
              >
                {p[0].toUpperCase() + p.slice(1)}
              </button>
            ))}
            <button
              onClick={() => void load()}
              className="inline-flex items-center gap-2 rounded-xl border border-border bg-card px-3 py-2 text-xs font-extrabold"
            >
              <RefreshCw size={13} />
              Refresh
            </button>
            <button
              onClick={exportExcel}
              disabled={!report}
              className="inline-flex items-center gap-2 rounded-xl bg-indigo-600 px-3 py-2 text-xs font-extrabold text-white disabled:opacity-50"
            >
              <Download size={13} />
              Excel
            </button>
          </div>
        </div>
      </div>
      {error && (
        <div className="rounded-2xl border border-destructive/30 bg-destructive/10 p-4 text-sm text-destructive">
          {error}
        </div>
      )}
      {loading && (
        <div className="rounded-2xl border border-border bg-card p-6 text-sm text-muted-foreground">
          Building operation health…
        </div>
      )}
      {report && (
        <>
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-5">
            {[
              ["Open tickets", report.summary.open, "text-foreground"],
              ["SLA at risk", report.summary.slaAtRisk, "text-warning"],
              ["SLA breached", report.summary.slaBreaches, "text-destructive"],
              [
                "Critical incidents",
                report.summary.criticalIncidents,
                "text-destructive",
              ],
              ["Unassigned", report.summary.unassigned, "text-primary"],
            ].map(([label, value, cls]) => (
              <div
                key={label}
                className="rounded-2xl border border-border bg-card p-5 shadow-sm"
              >
                <div className="text-[10px] font-extrabold uppercase tracking-[.16em] text-muted-foreground">
                  {label}
                </div>
                <div className={`mt-2 text-3xl font-black ${cls}`}>{value}</div>
              </div>
            ))}
          </div>
          <div className="grid gap-5 lg:grid-cols-[1.3fr_.7fr]">
            <section className="rounded-2xl border border-border bg-card shadow-sm">
              <div className="flex items-center gap-2 border-b border-border p-5">
                <Users size={17} className="text-primary" />
                <div>
                  <h2 className="font-extrabold">Team workload</h2>
                  <p className="text-xs text-muted-foreground">
                    Tickets + active incidents by owner.
                  </p>
                </div>
              </div>
              <div className="divide-y divide-border">
                {(report.workload || []).slice(0, 20).map((w) => (
                  <div key={w.owner} className="flex items-center gap-4 p-4">
                    <div className="min-w-0 flex-1">
                      <div className="text-xs font-extrabold">{w.owner}</div>
                      <div className="mt-1 text-[11px] text-muted-foreground">
                        {w.open} open · {w.inProgress} in progress ·{" "}
                        {w.incidents} incidents
                      </div>
                    </div>
                    <div className="text-right">
                      <div className="text-lg font-black">{w.total}</div>
                      <div className="text-[10px] text-muted-foreground">total</div>
                    </div>
                  </div>
                ))}
              </div>
            </section>
            <section className="rounded-2xl border border-destructive/30 bg-card shadow-sm">
              <div className="flex items-center gap-2 border-b border-destructive/30 bg-destructive/10 p-5">
                <AlertTriangle size={17} className="text-destructive" />
                <div>
                  <h2 className="font-extrabold">Escalation queue</h2>
                  <p className="text-xs text-destructive/70">
                    Items requiring management attention.
                  </p>
                </div>
              </div>
              <div className="max-h-[420px] overflow-auto">
                {escalation.length === 0 ? (
                  <div className="p-5 text-sm text-success">
                    No active escalations.
                  </div>
                ) : (
                  escalation.slice(0, 30).map((a) => (
                    <div key={a.id} className="border-b border-border p-4">
                      <div className="text-xs font-extrabold">{a.title}</div>
                      <div className="mt-1 flex items-center justify-between text-[10px] text-muted-foreground">
                        <span>
                          {a.kind} · {a.severity}
                        </span>
                        <span
                          className={`rounded-full border px-2 py-0.5 ${tone(a.status)}`}
                        >
                          {a.status}
                        </span>
                      </div>
                    </div>
                  ))
                )}
              </div>
            </section>
          </div>
          <div className="grid gap-5 md:grid-cols-4">
            {[
              [
                "Response SLA",
                `${report.summary.responseCompliancePct}%`,
                ShieldCheck,
              ],
              [
                "Resolution SLA",
                `${report.summary.resolutionCompliancePct}%`,
                BarChart3,
              ],
              ["Overdue work", report.summary.overdue, Timer],
              ["Active incidents", report.summary.activeIncidents, Activity],
              ["System errors", health?.errors ?? 0, AlertTriangle],
            ].map(([k, v, I]) => (
              <div
                key={k}
                className="rounded-2xl border border-border bg-card p-5"
              >
                <I size={18} className="text-primary" />
                <div className="mt-3 text-[11px] font-bold text-muted-foreground">
                  {k}
                </div>
                <div className="mt-1 text-2xl font-black">{v}</div>
              </div>
            ))}
          </div>
          <section className="rounded-2xl border border-border bg-card shadow-sm">
            <div className="flex flex-col justify-between gap-3 border-b border-border p-5 sm:flex-row sm:items-center">
              <div>
                <h2 className="font-extrabold">Management delivery</h2>
                <p className="text-xs text-muted-foreground">
                  Download or send the current executive report.
                </p>
              </div>
              <div className="flex flex-wrap gap-2">
                <input
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="manager@company.com"
                  className="rounded-xl border border-border px-3 py-2 text-xs"
                />
                <button
                  onClick={() => void emailReport()}
                  disabled={emailBusy || !email.trim()}
                  className="inline-flex items-center gap-2 rounded-xl bg-emerald-600 px-3 py-2 text-xs font-extrabold text-white disabled:opacity-50"
                >
                  <Mail size={13} />
                  {emailBusy ? "Sending…" : "Email report"}
                </button>
              </div>
            </div>
            {emailMessage && (
              <div className="border-t border-border px-5 py-3 text-xs text-muted-foreground">
                {emailMessage}
              </div>
            )}
          </section>
        </>
      )}
    </div>
  );
}
