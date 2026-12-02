import { useState } from "react";
import { Link } from "wouter";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Check,
  Clock,
  Crown,
  Download,
  ExternalLink,
  FileText,
  Loader2,
  RefreshCw,
  Users,
  Wallet,
  X,
} from "lucide-react";
import { apiFetch, apiUrl, deviceId } from "@/lib/api-fetch";

type CockpitData = {
  at: string;
  month: string;
  finance: {
    currencies: Array<{
      currency: string;
      month: {
        month: string;
        revenueMinor: number;
        expensesMinor: number;
        billsMinor: number;
        payrollMinor: number;
        resultMinor: number;
        receiptsMinor: number;
        paidOutMinor: number;
        netCashMinor: number;
      };
    }>;
    overdueInvoices: number;
    expensesWaiting: number;
    billsWaiting: number;
    payroll: Array<{ currency: string; status: string; people: number; netMinor: number }>;
  };
  hr: {
    headcount: number;
    openOnboarding: number;
    openOffboarding: number;
    leaveWaiting: number;
    onLeaveToday: number;
    clockedInNow: number;
    appraisals: Array<{ name: string; total: number; selfDone: number; complete: number; overdue: number }>;
  };
  decisions: { waiting: number; oldestDays: number };
  note: string;
};

type InboxItem = {
  key: string;
  kind: string;
  title: string;
  detail: string;
  by: string;
  at: string;
  ageDays: number;
  amount: { minor: number; currency: string } | null;
  link: string;
  decide: { url: string; field: "action" | "decision"; approve: string; reject: string } | null;
};

type ApprovalsData = {
  at: string;
  count: number;
  byKind: Record<string, number>;
  items: InboxItem[];
  note: string;
};

type BoardReportData = {
  month: string;
  generatedAt: string;
  org: string;
  operations: {
    opened: number;
    resolved: number;
    openNow: number;
    breachedNow: number;
    firingAlarms: number;
  };
  decisions: { waiting: number; oldestDays: number; byKind: Record<string, number> };
};

function fmtMoney(minor: number, currency: string) {
  return `${currency} ${(minor / 100).toLocaleString(undefined, {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

export default function DirectionCenterPage() {
  const qc = useQueryClient();
  const [month, setMonth] = useState(() => new Date().toISOString().slice(0, 7));
  const [tab, setTab] = useState<"cockpit" | "approvals" | "board">("cockpit");
  const [kindFilter, setKindFilter] = useState("all");
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [feedback, setFeedback] = useState("");
  const [errMsg, setErrMsg] = useState("");

  const cockpit = useQuery({
    queryKey: ["direction-cockpit", month],
    queryFn: () => apiFetch<CockpitData>(`/direction/cockpit?month=${encodeURIComponent(month)}`),
  });

  const approvals = useQuery({
    queryKey: ["direction-approvals"],
    queryFn: () => apiFetch<ApprovalsData>("/direction/approvals"),
  });

  const board = useQuery({
    queryKey: ["direction-board-report", month],
    enabled: tab === "board",
    queryFn: () => apiFetch<BoardReportData>(`/direction/board-report?month=${encodeURIComponent(month)}`),
  });

  const decideMutation = useMutation({
    mutationFn: async ({
      item,
      mode,
    }: {
      item: InboxItem;
      mode: "approve" | "reject";
    }) => {
      if (!item.decide) throw new Error("This item is decided on its own page.");
      const note = (notes[item.key] ?? "").trim();
      if (mode === "reject" && note.length < 2) {
        throw new Error("Enter a short reason before rejecting.");
      }
      setErrMsg("");
      setFeedback("");
      return apiFetch(item.decide.url, {
        method: "POST",
        body: JSON.stringify({
          [item.decide.field]: mode === "approve" ? item.decide.approve : item.decide.reject,
          note,
          reason: note,
        }),
      });
    },
    onSuccess: (_, vars) => {
      setFeedback(`${vars.mode === "approve" ? "Approved" : "Rejected"}: ${vars.item.title}`);
      void qc.invalidateQueries({ queryKey: ["direction-approvals"] });
      void qc.invalidateQueries({ queryKey: ["direction-cockpit"] });
    },
    onError: (e: Error) => setErrMsg(e.message || "Could not record decision."),
  });

  const downloadPdf = async () => {
    setErrMsg("");
    try {
      const res = await fetch(
        apiUrl(`/direction/board-report.pdf?month=${encodeURIComponent(month)}`),
        { credentials: "include", headers: { "X-Device-Id": deviceId() } },
      );
      if (!res.ok) throw new Error(`PDF download failed (${res.status}).`);
      const url = URL.createObjectURL(await res.blob());
      const a = document.createElement("a");
      a.href = url;
      a.download = `board-report-${month}.pdf`;
      a.click();
      URL.revokeObjectURL(url);
    } catch (e: any) {
      setErrMsg(e?.message || "PDF download failed.");
    }
  };

  const inboxItems = (approvals.data?.items ?? []).filter(
    (item) => kindFilter === "all" || item.kind === kindFilter,
  );

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <p className="font-mono text-[10px] font-semibold uppercase tracking-[.2em] text-primary">
            Executive · CEO &amp; Director Operations
          </p>
          <h1 className="mt-1 flex items-center gap-2 text-2xl font-extrabold tracking-tight">
            <Crown size={22} className="text-primary" />
            Direction Center
          </h1>
          <p className="mt-1 text-xs text-muted-foreground">
            Cross-company cockpit for Finance, People, Oldest-First Approvals, and Monthly Board Reports.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <input
            type="month"
            aria-label="Reporting month"
            value={month}
            onChange={(e) => setMonth(e.target.value)}
            className="rounded-lg border border-input bg-background px-3 py-2 text-xs font-bold outline-none focus:border-primary"
          />
          <button
            type="button"
            onClick={() => {
              void cockpit.refetch();
              void approvals.refetch();
              if (tab === "board") void board.refetch();
            }}
            className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-card px-3 py-2 text-xs font-bold hover:bg-muted"
          >
            <RefreshCw size={13} /> Refresh
          </button>
        </div>
      </div>

      <div className="flex flex-wrap gap-1.5 border-b border-border pb-3">
        {([
          ["cockpit", "Executive Cockpit"],
          ["approvals", `Approvals Inbox (${approvals.data?.count ?? 0})`],
          ["board", "Monthly Board Report"],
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
      {feedback && (
        <div className="rounded-lg border border-emerald-500/40 bg-emerald-500/10 px-4 py-2.5 text-xs font-bold text-emerald-700 dark:text-emerald-300">
          {feedback}
        </div>
      )}

      {tab === "cockpit" && (
        <div className="space-y-4">
          {cockpit.isLoading ? (
            <div className="flex items-center gap-2 py-8 text-xs text-muted-foreground">
              <Loader2 size={14} className="animate-spin" /> Loading cockpit metrics…
            </div>
          ) : cockpit.isError ? (
            <p role="alert" className="text-xs font-bold text-destructive">
              Unable to load Direction Cockpit.
            </p>
          ) : cockpit.data ? (
            <>
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                <div className="rounded-xl border border-border bg-card p-4">
                  <div className="flex items-center justify-between text-[11px] font-bold uppercase text-muted-foreground">
                    <span>Decisions Waiting</span>
                    <Clock size={14} className="text-primary" />
                  </div>
                  <p className="mt-1.5 text-2xl font-extrabold">{cockpit.data.decisions.waiting}</p>
                  <p className="mt-1 text-[11px] text-muted-foreground">
                    Oldest item: {cockpit.data.decisions.oldestDays} day(s)
                  </p>
                </div>
                <div className="rounded-xl border border-border bg-card p-4">
                  <div className="flex items-center justify-between text-[11px] font-bold uppercase text-muted-foreground">
                    <span>Active Employees</span>
                    <Users size={14} className="text-primary" />
                  </div>
                  <p className="mt-1.5 text-2xl font-extrabold">{cockpit.data.hr.headcount}</p>
                  <p className="mt-1 text-[11px] text-muted-foreground">
                    {cockpit.data.hr.clockedInNow} clocked in · {cockpit.data.hr.onLeaveToday} on leave today
                  </p>
                </div>
                <div className="rounded-xl border border-border bg-card p-4">
                  <div className="flex items-center justify-between text-[11px] font-bold uppercase text-muted-foreground">
                    <span>Finance Queue</span>
                    <Wallet size={14} className="text-primary" />
                  </div>
                  <p className="mt-1.5 text-2xl font-extrabold">
                    {cockpit.data.finance.expensesWaiting + cockpit.data.finance.billsWaiting}
                  </p>
                  <p className="mt-1 text-[11px] text-muted-foreground">
                    {cockpit.data.finance.expensesWaiting} expenses · {cockpit.data.finance.billsWaiting} bills · {cockpit.data.finance.overdueInvoices} overdue inv
                  </p>
                </div>
                <div className="rounded-xl border border-border bg-card p-4">
                  <div className="flex items-center justify-between text-[11px] font-bold uppercase text-muted-foreground">
                    <span>HR Checklists &amp; Leave</span>
                    <FileText size={14} className="text-primary" />
                  </div>
                  <p className="mt-1.5 text-2xl font-extrabold">{cockpit.data.hr.leaveWaiting}</p>
                  <p className="mt-1 text-[11px] text-muted-foreground">
                    Leave waiting · {cockpit.data.hr.openOnboarding} onboarding · {cockpit.data.hr.openOffboarding} offboarding
                  </p>
                </div>
              </div>

              <div className="grid gap-4 lg:grid-cols-2">
                <section className="rounded-xl border border-border bg-card p-4">
                  <h2 className="mb-3 text-sm font-extrabold">Finance by Currency ({cockpit.data.month})</h2>
                  {!cockpit.data.finance.currencies.length ? (
                    <p className="text-xs text-muted-foreground">
                      No invoices, bills, expenses, or payroll posted for {cockpit.data.month}.
                    </p>
                  ) : (
                    <div className="space-y-2.5">
                      {cockpit.data.finance.currencies.map((c) => (
                        <div key={c.currency} className="rounded-lg border border-border bg-background p-3 text-xs">
                          <div className="flex items-center justify-between font-extrabold">
                            <span>{c.currency}</span>
                            <span className={c.month.resultMinor >= 0 ? "text-emerald-600 dark:text-emerald-400" : "text-destructive"}>
                              Net P&amp;L: {fmtMoney(c.month.resultMinor, c.currency)}
                            </span>
                          </div>
                          <div className="mt-2 grid grid-cols-3 gap-2 text-[11px] text-muted-foreground">
                            <span>Rev: {fmtMoney(c.month.revenueMinor, c.currency)}</span>
                            <span>Exp: {fmtMoney(c.month.expensesMinor + c.month.billsMinor, c.currency)}</span>
                            <span>Cash Net: {fmtMoney(c.month.netCashMinor, c.currency)}</span>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </section>

                <section className="rounded-xl border border-border bg-card p-4">
                  <h2 className="mb-3 text-sm font-extrabold">Open Appraisal Cycles</h2>
                  {!cockpit.data.hr.appraisals.length ? (
                    <p className="text-xs text-muted-foreground">No active appraisal cycles right now.</p>
                  ) : (
                    <div className="space-y-2.5">
                      {cockpit.data.hr.appraisals.map((a) => (
                        <div key={a.name} className="rounded-lg border border-border bg-background p-3 text-xs">
                          <div className="flex items-center justify-between font-extrabold">
                            <span>{a.name}</span>
                            <span>
                              {a.complete}/{a.total} complete
                            </span>
                          </div>
                          <p className="mt-1 text-[11px] text-muted-foreground">
                            Self-assessments: {a.selfDone}/{a.total} · Overdue: {a.overdue}
                          </p>
                        </div>
                      ))}
                    </div>
                  )}
                </section>
              </div>
              <p className="text-[11px] text-muted-foreground">{cockpit.data.note}</p>
            </>
          ) : null}
        </div>
      )}

      {tab === "approvals" && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap gap-1.5">
              <button
                type="button"
                onClick={() => setKindFilter("all")}
                className={`rounded-md px-2.5 py-1 text-xs font-bold ${
                  kindFilter === "all" ? "bg-primary text-primary-foreground" : "border border-border bg-card"
                }`}
              >
                All ({approvals.data?.count ?? 0})
              </button>
              {Object.entries(approvals.data?.byKind ?? {}).map(([kind, count]) => (
                <button
                  key={kind}
                  type="button"
                  onClick={() => setKindFilter(kind)}
                  className={`rounded-md px-2.5 py-1 text-xs font-bold uppercase ${
                    kindFilter === kind ? "bg-primary text-primary-foreground" : "border border-border bg-card"
                  }`}
                >
                  {kind} ({count})
                </button>
              ))}
            </div>
          </div>

          {approvals.isLoading ? (
            <div className="flex items-center gap-2 py-8 text-xs text-muted-foreground">
              <Loader2 size={14} className="animate-spin" /> Loading pending approvals…
            </div>
          ) : !inboxItems.length ? (
            <div className="rounded-xl border border-dashed border-border bg-card py-12 text-center text-xs text-muted-foreground">
              Nothing waiting for your decision right now.
            </div>
          ) : (
            <div className="space-y-3">
              {inboxItems.map((item) => (
                <div key={item.key} className="rounded-xl border border-border bg-card p-4">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="rounded bg-primary/10 px-2 py-0.5 font-mono text-[10px] font-bold uppercase text-primary">
                          {item.kind}
                        </span>
                        <span className="font-mono text-[11px] text-amber-600 dark:text-amber-400">
                          {item.ageDays}d waiting
                        </span>
                        {item.amount && (
                          <span className="rounded bg-muted px-2 py-0.5 font-mono text-xs font-extrabold">
                            {fmtMoney(item.amount.minor, item.amount.currency)}
                          </span>
                        )}
                      </div>
                      <p className="text-sm font-extrabold">{item.title}</p>
                      <p className="text-xs text-muted-foreground">
                        By {item.by || "System"} · {item.detail ? `${item.detail} · ` : ""}
                        {new Date(item.at).toLocaleString()}
                      </p>
                    </div>

                    <Link
                      href={item.link}
                      className="inline-flex items-center gap-1 rounded-lg border border-border px-3 py-1.5 text-xs font-bold hover:bg-muted"
                    >
                      Open module <ExternalLink size={12} />
                    </Link>
                  </div>

                  {item.decide && (
                    <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-border pt-3">
                      <input
                        value={notes[item.key] ?? ""}
                        onChange={(e) => setNotes((n) => ({ ...n, [item.key]: e.target.value }))}
                        placeholder="Decision note (required to reject)"
                        className="min-w-[220px] flex-1 rounded-lg border border-input bg-background px-3 py-1.5 text-xs outline-none focus:border-primary"
                      />
                      <button
                        type="button"
                        disabled={decideMutation.isPending}
                        onClick={() => decideMutation.mutate({ item, mode: "approve" })}
                        className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-3.5 py-1.5 text-xs font-extrabold text-white hover:bg-emerald-700 disabled:opacity-50"
                      >
                        <Check size={13} /> Approve
                      </button>
                      <button
                        type="button"
                        disabled={decideMutation.isPending}
                        onClick={() => decideMutation.mutate({ item, mode: "reject" })}
                        className="inline-flex items-center gap-1 rounded-lg bg-destructive px-3.5 py-1.5 text-xs font-extrabold text-destructive-foreground disabled:opacity-50"
                      >
                        <X size={13} /> Reject
                      </button>
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
          {approvals.data?.note && (
            <p className="text-[11px] text-muted-foreground">{approvals.data.note}</p>
          )}
        </div>
      )}

      {tab === "board" && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-card p-4">
            <div>
              <h2 className="text-sm font-extrabold">Monthly Board Pack ({month})</h2>
              <p className="text-xs text-muted-foreground">
                Verified operational, finance, HR, and governance totals compiled directly from system records.
              </p>
            </div>
            <button
              type="button"
              onClick={() => void downloadPdf()}
              className="inline-flex items-center gap-1.5 rounded-lg bg-primary px-4 py-2 text-xs font-extrabold text-primary-foreground"
            >
              <Download size={13} /> Download Board PDF
            </button>
          </div>

          {board.isLoading ? (
            <div className="flex items-center gap-2 py-8 text-xs text-muted-foreground">
              <Loader2 size={14} className="animate-spin" /> Compiling board report…
            </div>
          ) : board.data ? (
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
              <div className="rounded-xl border border-border bg-card p-4">
                <span className="text-[10px] font-bold uppercase text-muted-foreground">Opened ({board.data.month})</span>
                <p className="mt-1 text-2xl font-extrabold">{board.data.operations.opened}</p>
              </div>
              <div className="rounded-xl border border-border bg-card p-4">
                <span className="text-[10px] font-bold uppercase text-muted-foreground">Resolved</span>
                <p className="mt-1 text-2xl font-extrabold text-emerald-600 dark:text-emerald-400">
                  {board.data.operations.resolved}
                </p>
              </div>
              <div className="rounded-xl border border-border bg-card p-4">
                <span className="text-[10px] font-bold uppercase text-muted-foreground">Open Now</span>
                <p className="mt-1 text-2xl font-extrabold">{board.data.operations.openNow}</p>
              </div>
              <div className="rounded-xl border border-border bg-card p-4">
                <span className="text-[10px] font-bold uppercase text-muted-foreground">SLA Breached</span>
                <p className="mt-1 text-2xl font-extrabold text-destructive">{board.data.operations.breachedNow}</p>
              </div>
              <div className="rounded-xl border border-border bg-card p-4">
                <span className="text-[10px] font-bold uppercase text-muted-foreground">Firing Alarms</span>
                <p className="mt-1 text-2xl font-extrabold text-amber-600 dark:text-amber-400">
                  {board.data.operations.firingAlarms}
                </p>
              </div>
            </div>
          ) : null}
        </div>
      )}
    </div>
  );
}
