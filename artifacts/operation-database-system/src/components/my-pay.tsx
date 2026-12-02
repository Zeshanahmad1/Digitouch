import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Award,
  CalendarDays,
  CheckCircle2,
  Clock,
  Download,
  FileSpreadsheet,
  Loader2,
  LogIn,
  LogOut,
  Send,
  Wallet,
} from "lucide-react";
import { apiFetch, apiUrl, deviceId } from "@/lib/api-fetch";

type PayslipEntry = {
  runId: number;
  period: string;
  currency: string;
  status: string;
  paidOn: string;
  line: {
    memberId: number;
    name: string;
    baseMinor: number;
    payableDays: number;
    daysInMonth: number;
    proratedMinor: number;
    unpaidLeaveDays: number;
    unpaidLeaveMinor: number;
    allowances: Array<{ label: string; amountMinor: number }>;
    deductions: Array<{ label: string; amountMinor: number }>;
    netMinor: number;
  };
};

type AppraisalCycle = {
  id: number;
  name: string;
  periodFrom: string;
  periodTo: string;
  selfDue: string;
  mine: {
    rating: number;
    achievements: string;
    challenges: string;
    goals: string;
    at: string;
  } | null;
};

type MyLeaveData = {
  daysTaken: number;
  balances: Array<{ type: string; allowance: number; used: number; remaining: number }>;
  requests: Array<{
    id: number;
    type: string;
    from: string;
    to: string;
    days: number;
    status: string;
  }>;
};

type MyAttendanceData = {
  open: { id: number; inAt: string } | null;
  recent: Array<{
    id: number;
    date: string;
    inAt: string;
    outAt: string | null;
    minutes: number;
    status: string;
  }>;
};

function fmtMoney(minor: number, currency: string) {
  return `${currency} ${(minor / 100).toLocaleString(undefined, {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

export default function MyPayPage() {
  const qc = useQueryClient();
  const [tab, setTab] = useState<"payslips" | "appraisals" | "attendance">("payslips");
  const [errMsg, setErrMsg] = useState("");
  const [okMsg, setOkMsg] = useState("");
  const [drafts, setDrafts] = useState<
    Record<number, { rating: number; achievements: string; challenges: string; goals: string }>
  >({});

  const payslipsQ = useQuery({
    queryKey: ["my-payslips"],
    queryFn: () => apiFetch<{ payslips: PayslipEntry[]; note: string }>("/my/payslips"),
  });

  const appraisalsQ = useQuery({
    queryKey: ["hr-my-appraisals"],
    queryFn: () => apiFetch<{ cycles: AppraisalCycle[] }>("/hr/my/appraisals"),
  });

  const leaveQ = useQuery({
    queryKey: ["hr-my-leave-summary"],
    queryFn: () => apiFetch<MyLeaveData>("/hr/my/leave"),
  });

  const attQ = useQuery({
    queryKey: ["hr-my-attendance"],
    queryFn: () => apiFetch<MyAttendanceData>("/hr/my/attendance"),
  });

  const submitSelf = useMutation({
    mutationFn: async (cycleId: number) => {
      const d = drafts[cycleId] ?? { rating: 4, achievements: "", challenges: "", goals: "" };
      setErrMsg("");
      setOkMsg("");
      return apiFetch(`/hr/my/appraisals/${cycleId}/self`, {
        method: "POST",
        body: JSON.stringify(d),
      });
    },
    onSuccess: () => {
      setOkMsg("Self-assessment submitted.");
      void qc.invalidateQueries({ queryKey: ["hr-my-appraisals"] });
    },
    onError: (e: Error) => setErrMsg(e.message || "Failed to submit self-assessment."),
  });

  const clockMutation = useMutation({
    mutationFn: (mode: "in" | "out") =>
      apiFetch(`/hr/my/attendance/${mode === "in" ? "clock-in" : "clock-out"}`, {
        method: "POST",
        body: "{}",
      }),
    onSuccess: (_, mode) => {
      setErrMsg("");
      setOkMsg(mode === "in" ? "Clocked in via server clock." : "Clocked out via server clock.");
      void qc.invalidateQueries({ queryKey: ["hr-my-attendance"] });
    },
    onError: (e: Error) => setErrMsg(e.message || "Attendance action failed."),
  });

  const downloadPayslipPdf = async (runId: number, period: string) => {
    setErrMsg("");
    try {
      const res = await fetch(apiUrl(`/my/payslips/${runId}/pdf`), {
        credentials: "include",
        headers: { "X-Device-Id": deviceId() },
      });
      if (!res.ok) throw new Error(`Download failed (${res.status}).`);
      const url = URL.createObjectURL(await res.blob());
      const a = document.createElement("a");
      a.href = url;
      a.download = `payslip-${period}.pdf`;
      a.click();
      URL.revokeObjectURL(url);
    } catch (e: any) {
      setErrMsg(e?.message || "Could not download payslip PDF.");
    }
  };

  const getDraft = (id: number) =>
    drafts[id] ?? { rating: 4, achievements: "", challenges: "", goals: "" };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <p className="font-mono text-[10px] font-semibold uppercase tracking-[.2em] text-primary">
            Personal · Compensation &amp; Growth
          </p>
          <h1 className="mt-1 flex items-center gap-2 text-2xl font-extrabold tracking-tight">
            <Wallet size={22} className="text-primary" />
            My Pay &amp; Appraisals
          </h1>
          <p className="mt-1 text-xs text-muted-foreground">
            Download your approved monthly payslips, complete appraisal self-assessments, and check leave balances &amp; attendance.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {attQ.data?.open ? (
            <button
              type="button"
              disabled={clockMutation.isPending}
              onClick={() => clockMutation.mutate("out")}
              className="inline-flex items-center gap-1.5 rounded-lg bg-amber-600 px-3.5 py-2 text-xs font-extrabold text-white hover:bg-amber-700 disabled:opacity-50"
            >
              <LogOut size={13} /> Clock Out (since {new Date(attQ.data.open.inAt).toLocaleTimeString()})
            </button>
          ) : (
            <button
              type="button"
              disabled={clockMutation.isPending}
              onClick={() => clockMutation.mutate("in")}
              className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3.5 py-2 text-xs font-extrabold text-white hover:bg-emerald-700 disabled:opacity-50"
            >
              <LogIn size={13} /> Clock In Now
            </button>
          )}
        </div>
      </div>

      <div className="flex flex-wrap gap-1.5 border-b border-border pb-3">
        {([
          ["payslips", `Payslips (${payslipsQ.data?.payslips.length ?? 0})`],
          ["appraisals", `Appraisals (${appraisalsQ.data?.cycles.length ?? 0})`],
          ["attendance", "Leave & Attendance"],
        ] as const).map(([key, label]) => (
          <button
            key={key}
            type="button"
            onClick={() => setTab(key)}
            className={`rounded-lg px-3.5 py-2 text-xs font-extrabold ${
              tab === key
                ? "bg-primary text-primary-foreground"
                : "border border-border bg-card text-muted-foreground hover:text-foreground"
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {errMsg && (
        <div role="alert" className="rounded-lg border border-destructive/40 bg-destructive/10 px-4 py-2.5 text-xs font-bold text-destructive">
          {errMsg}
        </div>
      )}
      {okMsg && (
        <div className="flex items-center gap-2 rounded-lg border border-emerald-500/40 bg-emerald-500/10 px-4 py-2.5 text-xs font-bold text-emerald-700 dark:text-emerald-300">
          <CheckCircle2 size={14} /> {okMsg}
        </div>
      )}

      {tab === "payslips" && (
        <div className="space-y-3">
          {payslipsQ.isLoading ? (
            <div className="flex items-center gap-2 py-8 text-xs text-muted-foreground">
              <Loader2 size={14} className="animate-spin" /> Loading your payslips…
            </div>
          ) : !payslipsQ.data?.payslips.length ? (
            <div className="rounded-xl border border-dashed border-border bg-card px-6 py-12 text-center">
              <FileSpreadsheet size={28} className="mx-auto mb-2 text-muted-foreground/60" />
              <p className="text-sm font-extrabold">No approved payslips yet</p>
              <p className="mt-1 text-xs text-muted-foreground">
                {payslipsQ.data?.note || "Approved monthly payroll payslips will appear here automatically."}
              </p>
            </div>
          ) : (
            <div className="space-y-3">
              {payslipsQ.data.payslips.map((p) => (
                <div key={p.runId} className="rounded-xl border border-border bg-card p-4">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="text-sm font-extrabold">Period {p.period}</span>
                        <span
                          className={`rounded-full px-2 py-0.5 text-[10px] font-bold uppercase ${
                            p.status === "paid"
                              ? "bg-emerald-500/10 text-emerald-700 dark:text-emerald-300"
                              : "bg-amber-500/10 text-amber-700 dark:text-amber-300"
                          }`}
                        >
                          {p.status === "paid" ? `Paid ${p.paidOn || ""}` : p.status}
                        </span>
                      </div>
                      <p className="mt-1 font-mono text-xs text-muted-foreground">
                        Net Pay: <strong className="text-foreground">{fmtMoney(p.line.netMinor, p.currency)}</strong> · Base{" "}
                        {fmtMoney(p.line.baseMinor, p.currency)} ({p.line.payableDays}/{p.line.daysInMonth} days)
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => void downloadPayslipPdf(p.runId, p.period)}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-primary px-3.5 py-2 text-xs font-extrabold text-primary-foreground"
                    >
                      <Download size={13} /> Download PDF
                    </button>
                  </div>
                </div>
              ))}
              <p className="text-[11px] text-muted-foreground">{payslipsQ.data.note}</p>
            </div>
          )}
        </div>
      )}

      {tab === "appraisals" && (
        <div className="space-y-4">
          {appraisalsQ.isLoading ? (
            <div className="flex items-center gap-2 py-8 text-xs text-muted-foreground">
              <Loader2 size={14} className="animate-spin" /> Loading appraisal cycles…
            </div>
          ) : !appraisalsQ.data?.cycles.length ? (
            <div className="rounded-xl border border-dashed border-border bg-card px-6 py-12 text-center">
              <Award size={28} className="mx-auto mb-2 text-muted-foreground/60" />
              <p className="text-sm font-extrabold">No open appraisal cycles</p>
              <p className="mt-1 text-xs text-muted-foreground">
                When HR opens an appraisal cycle that includes you, you can submit your self-assessment here.
              </p>
            </div>
          ) : (
            appraisalsQ.data.cycles.map((c) => {
              const d = getDraft(c.id);
              return (
                <div key={c.id} className="rounded-xl border border-border bg-card p-4 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <h2 className="text-sm font-extrabold">{c.name}</h2>
                      <p className="text-xs text-muted-foreground">
                        Period {c.periodFrom} to {c.periodTo} · Self-assessment due {c.selfDue}
                      </p>
                    </div>
                    {c.mine && (
                      <span className="rounded-full bg-emerald-500/10 px-2.5 py-1 text-[11px] font-bold text-emerald-700 dark:text-emerald-300">
                        Submitted · Rating {c.mine.rating}/5
                      </span>
                    )}
                  </div>

                  {c.mine ? (
                    <div className="space-y-2 rounded-lg border border-border bg-background p-3 text-xs">
                      <p><strong>Achievements:</strong> {c.mine.achievements}</p>
                      {c.mine.challenges && <p><strong>Challenges:</strong> {c.mine.challenges}</p>}
                      {c.mine.goals && <p><strong>Next Goals:</strong> {c.mine.goals}</p>}
                    </div>
                  ) : (
                    <form
                      onSubmit={(e) => {
                        e.preventDefault();
                        submitSelf.mutate(c.id);
                      }}
                      className="space-y-3 border-t border-border pt-3"
                    >
                      <label className="block text-xs font-bold">
                        Self Rating (1 to 5)
                        <select
                          value={d.rating}
                          onChange={(e) =>
                            setDrafts((prev) => ({
                              ...prev,
                              [c.id]: { ...d, rating: Number(e.target.value) },
                            }))
                          }
                          className="mt-1 w-full max-w-xs rounded-lg border border-input bg-background px-3 py-2 text-xs outline-none focus:border-primary"
                        >
                          {[5, 4, 3, 2, 1].map((n) => (
                            <option key={n} value={n}>
                              {n} / 5
                            </option>
                          ))}
                        </select>
                      </label>
                      <label className="block text-xs font-bold">
                        Key Achievements (min 10 chars)
                        <textarea
                          required
                          minLength={10}
                          rows={3}
                          value={d.achievements}
                          onChange={(e) =>
                            setDrafts((prev) => ({
                              ...prev,
                              [c.id]: { ...d, achievements: e.target.value },
                            }))
                          }
                          className="mt-1 w-full rounded-lg border border-input bg-background p-2.5 text-xs font-normal outline-none focus:border-primary"
                        />
                      </label>
                      <div className="grid gap-3 md:grid-cols-2">
                        <label className="block text-xs font-bold">
                          Challenges Faced (optional)
                          <textarea
                            rows={2}
                            value={d.challenges}
                            onChange={(e) =>
                              setDrafts((prev) => ({
                                ...prev,
                                [c.id]: { ...d, challenges: e.target.value },
                              }))
                            }
                            className="mt-1 w-full rounded-lg border border-input bg-background p-2.5 text-xs font-normal outline-none focus:border-primary"
                          />
                        </label>
                        <label className="block text-xs font-bold">
                          Goals for Next Cycle (optional)
                          <textarea
                            rows={2}
                            value={d.goals}
                            onChange={(e) =>
                              setDrafts((prev) => ({
                                ...prev,
                                [c.id]: { ...d, goals: e.target.value },
                              }))
                            }
                            className="mt-1 w-full rounded-lg border border-input bg-background p-2.5 text-xs font-normal outline-none focus:border-primary"
                          />
                        </label>
                      </div>
                      <button
                        type="submit"
                        disabled={submitSelf.isPending || d.achievements.trim().length < 10}
                        className="inline-flex items-center gap-1.5 rounded-lg bg-primary px-4 py-2 text-xs font-extrabold text-primary-foreground disabled:opacity-50"
                      >
                        <Send size={13} /> Submit Self-Assessment
                      </button>
                    </form>
                  )}
                </div>
              );
            })
          )}
        </div>
      )}

      {tab === "attendance" && (
        <div className="grid gap-4 lg:grid-cols-2">
          <section className="rounded-xl border border-border bg-card p-4 space-y-3">
            <div className="flex items-center gap-2">
              <CalendarDays size={15} className="text-primary" />
              <h2 className="text-sm font-extrabold">Leave Balances &amp; Days Taken</h2>
            </div>
            <p className="text-xs text-muted-foreground">
              Approved days taken this year: <strong>{leaveQ.data?.daysTaken ?? 0}</strong>
            </p>
            {leaveQ.data?.balances?.length ? (
              <div className="grid gap-2 sm:grid-cols-2">
                {leaveQ.data.balances.map((b) => (
                  <div key={b.type} className="rounded-lg border border-border bg-background p-3 text-xs">
                    <p className="font-extrabold uppercase">{b.type}</p>
                    <p className="mt-1 text-muted-foreground">
                      {b.remaining} remaining of {b.allowance} ({b.used} used)
                    </p>
                  </div>
                ))}
              </div>
            ) : (
              <p className="text-xs text-muted-foreground">No leave entitlements configured by HR yet.</p>
            )}
          </section>

          <section className="rounded-xl border border-border bg-card p-4 space-y-3">
            <div className="flex items-center gap-2">
              <Clock size={15} className="text-primary" />
              <h2 className="text-sm font-extrabold">Recent Attendance Punches</h2>
            </div>
            {!attQ.data?.recent.length ? (
              <p className="text-xs text-muted-foreground">No attendance sessions recorded yet.</p>
            ) : (
              <div className="divide-y divide-border rounded-lg border border-border">
                {attQ.data.recent.slice(0, 10).map((s) => (
                  <div key={s.id} className="flex items-center justify-between px-3 py-2 text-xs">
                    <div>
                      <span className="font-mono font-bold">{s.date}</span>
                      <span className="ml-2 text-muted-foreground">
                        {new Date(s.inAt).toLocaleTimeString()} →{" "}
                        {s.outAt ? new Date(s.outAt).toLocaleTimeString() : "Open"}
                      </span>
                    </div>
                    <span className="font-mono font-bold">
                      {s.minutes} min
                    </span>
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>
      )}
    </div>
  );
}
