// @ts-nocheck -- loosely typed API payloads (see the note at the top of src/App.tsx)
/**
 * HR workspace (HR Manager works it; CEO and Director Operations have read access).
 * Every figure comes from /hr/* (real roster and HR records). A leave balance appears only where HR has set an entitlement, and attendance only
 * where people have clocked in; nothing is inferred. Performance reviews are on the Performance page.
 */
import { lazy, Suspense, useState } from "react";
import { Link } from "wouter";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Loader2,
  Users,
  UserPlus,
  UserMinus,
  Search,
  Clock,
  Building,
  CheckCircle2,
  Calendar,
  AlertCircle,
} from "lucide-react";
import {
  ResponsiveContainer,
  AreaChart,
  Area,
  XAxis,
  YAxis,
  Tooltip as RechartsTooltip,
  PieChart,
  Pie,
  Cell,
} from "recharts";
import { TabCount, useTabCounts } from "@/components/nav-badge";
import { apiFetch } from "@/lib/api-fetch";
import { useCurrentMemberState } from "@/hooks/use-current-member";

const RecruitmentTab = lazy(() => import("@/components/recruitment-page"));
const LifecycleTab = lazy(() => import("@/components/hr-lifecycle"));
const AppraisalsTab = lazy(() => import("@/components/hr-plus").then((m) => ({ default: m.AppraisalsTab })));
const RosterTab = lazy(() => import("@/components/hr-plus").then((m) => ({ default: m.RosterTab })));
const Recruitment = (p: any) => <Suspense fallback={<Loader2 className="animate-spin" size={16} />}><RecruitmentTab {...p} /></Suspense>;
const when = (iso?: string) => (iso ? new Date(iso).toLocaleString() : "—");
const ROLE = { member: "NOC agent", admin: "Operations Manager", super_admin: "Senior Operations Manager", director: "Director Operations", ceo: "CEO", superadmin: "Cloud Administrator", finance_manager: "Finance Manager", hr_manager: "HR Manager" };
const LEAVE = { submitted: ["Waiting", "#d97706"], approved: ["Approved", "#16a34a"], rejected: ["Rejected", "#dc2626"], cancelled: ["Cancelled", "#6b7280"] };
const PSTATUS = { onboarding: "Onboarding", active: "Active", on_leave: "On leave", offboarding: "Offboarding", exited: "Exited", no_hr_profile: "No HR profile yet" };
const EMP_TYPES: Record<string, string> = { full_time: "Full time", part_time: "Part time", contract: "Contract", intern: "Intern", unassigned: "Profile pending" };
const DEPT_COLORS = ["#4f46e5", "#0891b2", "#16a34a", "#d97706", "#e11d48", "#7c3aed", "#64748b"];
const Pill = ({ map, s }: any) => <span className="hx-pill" style={{ background: (map[s] ?? ["", "#6b7280"])[1] }}>{(map[s] ?? [s])[0]}</span>;
const err = (m: any) => (m?.error ? <p className="tk-error" role="alert">{m.error?.message || "That did not work."}</p> : null);
const STANDARD = {
  onboarding: ["Employment details recorded", "Account and access set up", "Equipment issued", "Introduced to manager and team", "Training plan agreed"],
  offboarding: ["Access removed", "Equipment returned", "Work handed over", "Final items reviewed with Finance", "Exit conversation held"],
};

export default function HrPage() {
  const { member } = useCurrentMemberState();
  const role = member?.role;
  if (role !== "ceo" && role !== "superadmin" && role !== "hr_manager") return null;
  return <Inner write={role === "superadmin" || role === "hr_manager"} showReason={true} role={role} me={member?.id} />;
}

function Inner({ write, role, me }: any) {
  const TABCOUNT = useTabCounts("hr");
  const [tab, setTab] = useState("overview");
  const tabs = [["overview", "Overview"], ["employees", "Employees"], ["departments", "Departments"], ["checklists", "Onboarding & offboarding"], ["leave", "Leave"], ["policy", "Leave policy"], ["attendance", "Attendance"], ["training", "Training & development"], ["recruitment", "Recruitment"], ["lifecycle", "Lifecycle"], ["appraisals", "Appraisals"], ["roster", "Roster attendance"], ["audit", "Audit"]];
  return (
    <div className="tk-page" style={{ display: "grid", gap: 12 }}>
      <div style={{ display: "flex", flexWrap: "wrap", justifyContent: "space-between", gap: 8, alignItems: "center" }}>
        <div><h1 className="tk-title" style={{ margin: 0 }}>HR</h1>
          <div className="tk-muted" style={{ fontSize: 12 }}>Real roster and HR records only. Performance reviews are on the <Link href="/performance">Performance</Link> page.{write ? "" : " You have read access."}</div></div>
        <div className="ca-tabs" role="tablist" aria-label="Sections">{tabs.map(([k, l]) => <button key={k} type="button" role="tab" aria-selected={tab === k} className={tab === k ? "is-active" : ""} onClick={() => { setTab(k); }}>{l}<TabCount n={TABCOUNT[k]} /></button>)}</div>
      </div>
      {tab === "overview" && <Overview onNavigate={setTab} />}
      {tab === "employees" && <Employees write={write} />}
      {tab === "departments" && <Departments write={write} />}
      {tab === "checklists" && <Checklists write={write} />}
      {tab === "leave" && <LeaveDesk />}
      {tab === "policy" && <Policy write={write} />}
      {tab === "attendance" && <Attendance />}
      {tab === "training" && <Training write={write} />}
      {tab === "recruitment" && <Recruitment write={write} role={role} />}
      {tab === "lifecycle" && <Suspense fallback={null}><LifecycleTab write={write} role={role} me={me} /></Suspense>}
      {tab === "appraisals" && <Suspense fallback={null}><AppraisalsTab write={write} /></Suspense>}
      {tab === "roster" && <Suspense fallback={null}><RosterTab /></Suspense>}
      {tab === "audit" && <Audit />}
    </div>
  );
}

function useRefresh() { const qc = useQueryClient(); return () => ["hr-overview", "hr-employees", "hr-departments", "hr-checklists", "hr-leave", "hr-training", "hr-audit"].forEach((k) => qc.invalidateQueries({ queryKey: [k] })); }

function Overview({ onNavigate }: { onNavigate: (tab: string) => void }) {
  const { member } = useCurrentMemberState();
  const [monthPeriod, setMonthPeriod] = useState(() => new Date().toISOString().slice(0, 7));
  const [empSearch, setEmpSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("");

  const q = useQuery({ queryKey: ["hr-overview"], queryFn: () => apiFetch<any>("/hr/overview") });
  const empQ = useQuery({ queryKey: ["hr-employees"], queryFn: () => apiFetch<any[]>("/hr/employees") });
  const attQ = useQuery({ queryKey: ["hr-attendance", monthPeriod], queryFn: () => apiFetch<any>(`/hr/attendance?month=${monthPeriod}`) });

  if (q.isLoading || empQ.isLoading) {
    return (
      <div className="flex items-center gap-2 py-8 text-sm text-muted-foreground">
        <Loader2 className="animate-spin text-primary" size={18} /> Loading live HR metrics…
      </div>
    );
  }
  if (q.isError) return <p className="tk-error" role="alert">The HR overview could not be loaded.</p>;

  const d = q.data || {};
  const employeesRaw = empQ.data ?? [];
  const activeAccounts = Number(d.activeAccounts ?? 0);
  const onboardingCount = Number(d.byStatus?.onboarding ?? 0);
  const openOnboarding = Number(d.checklists?.openOnboarding ?? 0);
  const offboardingCount = Number(d.byStatus?.offboarding ?? 0) + Number(d.byStatus?.exited ?? 0);
  const openOffboarding = Number(d.checklists?.openOffboarding ?? 0);
  const clockedInNow = Number(d.attendance?.clockedInNow ?? 0);

  // Build real daily attendance chart series strictly from /hr/attendance recent sessions
  const recentSessions: any[] = attQ.data?.recent ?? [];
  const dayBuckets = new Map<string, { day: string; closed: number; open: number; hours: number }>();
  for (const s of [...recentSessions].reverse()) {
    const dayKey = String(s.date || s.inAt?.slice(0, 10) || "");
    if (!dayKey) continue;
    const label = dayKey.slice(5); // MM-DD
    const cur = dayBuckets.get(dayKey) ?? { day: label, closed: 0, open: 0, hours: 0 };
    if (s.status === "open") cur.open += 1;
    else cur.closed += 1;
    cur.hours = Math.round((cur.hours + (Number(s.minutes) || 0) / 60) * 10) / 10;
    dayBuckets.set(dayKey, cur);
  }
  const attendanceData = [...dayBuckets.values()];
  const attendanceSummaryRows: any[] = attQ.data?.summary ?? [];
  const totalTrackedHours = Math.round(attendanceSummaryRows.reduce((n, r) => n + (Number(r.hours) || 0), 0) * 10) / 10;
  const totalTrackedDays = attendanceSummaryRows.reduce((n, r) => n + (Number(r.daysWithRecord) || 0), 0);

  // Real Department distribution from /hr/overview byDepartment
  const deptEntries = Object.entries(d.byDepartment ?? {})
    .map(([name, count], idx) => ({
      name,
      value: Number(count) || 0,
      color: DEPT_COLORS[idx % DEPT_COLORS.length],
    }))
    .filter((x) => x.value > 0)
    .sort((a, b) => b.value - a.value);
  const deptTotal = deptEntries.reduce((n, x) => n + x.value, 0);

  // Real Employment Type distribution from /hr/employees
  const activeRoster = employeesRaw.filter((e: any) => e.active !== false);
  const empTypeCounts: Record<string, number> = {};
  for (const e of activeRoster) {
    const t = e.profile?.employmentType || "unassigned";
    empTypeCounts[t] = (empTypeCounts[t] ?? 0) + 1;
  }
  const empTypeRows = Object.entries(empTypeCounts)
    .map(([key, count], idx) => ({
      key,
      label: EMP_TYPES[key] ?? key.replace(/_/g, " "),
      count,
      pct: activeRoster.length > 0 ? Math.round((count / activeRoster.length) * 100) : 0,
      color: DEPT_COLORS[idx % DEPT_COLORS.length],
    }))
    .sort((a, b) => b.count - a.count);

  // Real Leave & Training counts from /hr/overview
  const waitingLeave = Number(d.leave?.waiting ?? 0);
  const onLeaveTodayList: any[] = d.leave?.onLeaveToday ?? [];
  const trainingInProgress = Number(d.training?.inProgress ?? 0);
  const trainingPlanned = Number(d.training?.planned ?? 0);
  const trainingOverdue = Number(d.training?.overdue ?? 0);
  const trainingCompleted = Number(d.training?.completed ?? 0);
  const trainingTotal = trainingInProgress + trainingPlanned + trainingCompleted;
  const trainingCompletionPct = trainingTotal > 0 ? Math.round((trainingCompleted / trainingTotal) * 100) : 0;

  // Real Employee directory rows
  const employeesList = employeesRaw.map((e: any) => ({
    id: e.id,
    name: e.name,
    active: e.active !== false,
    roleLabel: ROLE[e.role as keyof typeof ROLE] ?? e.role,
    jobTitle: e.profile?.jobTitle || e.designation || "—",
    department: e.profile?.departmentName || "Unassigned",
    startDate: e.profile?.startDate || "—",
    statusKey: e.profile?.status || "no_hr_profile",
    statusLabel: e.profile?.status ? (PSTATUS[e.profile.status as keyof typeof PSTATUS] ?? e.profile.status) : "No HR profile",
  }));

  const filteredEmployees = employeesList.filter((e: any) => {
    const matchesQuery =
      !empSearch ||
      e.name.toLowerCase().includes(empSearch.toLowerCase()) ||
      e.jobTitle.toLowerCase().includes(empSearch.toLowerCase()) ||
      e.department.toLowerCase().includes(empSearch.toLowerCase());
    const matchesStatus = !statusFilter || e.statusKey === statusFilter;
    return matchesQuery && matchesStatus;
  });

  const displayName = member?.name || "Team Member";
  const initials = displayName
    .split(" ")
    .map((s: string) => s[0])
    .filter(Boolean)
    .slice(0, 2)
    .join("")
    .toUpperCase() || "HR";

  return (
    <div className="space-y-6">
      {/* Top Identity & Real-time Roster Bar */}
      <div className="flex flex-col md:flex-row items-start md:items-center justify-between gap-4 p-5 rounded-2xl bg-card border border-border">
        <div className="flex items-center gap-4">
          <div className="w-12 h-12 rounded-xl bg-primary text-primary-foreground flex items-center justify-center font-bold text-base shrink-0">
            {initials}
          </div>
          <div>
            <h2 className="text-lg font-semibold tracking-tight text-foreground">
              {displayName}
            </h2>
            <p className="text-xs text-muted-foreground">
              {ROLE[member?.role as keyof typeof ROLE] ?? member?.role ?? "HR Workspace"}
              {member?.email ? ` · ${member.email}` : ""}
              {d.generatedAt ? ` · Updated ${new Date(d.generatedAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}` : ""}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-4 text-xs">
          <div className="flex items-center gap-2 text-muted-foreground">
            <Clock size={14} className="text-emerald-600 dark:text-emerald-400" />
            <span>Clocked in now:</span>
            <strong className="text-foreground tabular-nums">{clockedInNow} active</strong>
          </div>
          <button
            type="button"
            onClick={() => onNavigate("attendance")}
            className="px-3 py-1.5 rounded-lg border border-border bg-background hover:bg-muted text-xs font-medium text-foreground whitespace-nowrap shrink-0 transition-colors"
          >
            View attendance
          </button>
        </div>
      </div>

      {/* 3 Top Metric Cards derived from /hr/overview */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
        <div className="p-5 rounded-2xl bg-card border border-border flex items-center justify-between">
          <div className="space-y-1">
            <span className="text-xs font-medium text-muted-foreground">Active Employees</span>
            <div className="text-3xl font-bold tracking-tight text-foreground tabular-nums">
              {activeAccounts.toLocaleString()}
            </div>
            <p className="text-[11px] text-muted-foreground tabular-nums">
              {(d.byStatus?.active ?? 0)} verified profiles · {(d.byStatus?.no_hr_profile ?? 0)} pending setup
            </p>
          </div>
          <div className="w-11 h-11 rounded-xl bg-indigo-50 dark:bg-indigo-950/40 text-indigo-600 dark:text-indigo-400 flex items-center justify-center shrink-0">
            <Users size={22} />
          </div>
        </div>

        <div className="p-5 rounded-2xl bg-card border border-border flex items-center justify-between">
          <div className="space-y-1">
            <span className="text-xs font-medium text-muted-foreground">Onboarding &amp; New Hires</span>
            <div className="text-3xl font-bold tracking-tight text-foreground tabular-nums">
              {onboardingCount.toLocaleString()}
            </div>
            <p className="text-[11px] text-muted-foreground tabular-nums">
              {openOnboarding} open onboarding checklist{openOnboarding === 1 ? "" : "s"}
            </p>
          </div>
          <div className="w-11 h-11 rounded-xl bg-cyan-50 dark:bg-cyan-950/40 text-cyan-600 dark:text-cyan-400 flex items-center justify-center shrink-0">
            <UserPlus size={22} />
          </div>
        </div>

        <div className="p-5 rounded-2xl bg-card border border-border flex items-center justify-between">
          <div className="space-y-1">
            <span className="text-xs font-medium text-muted-foreground">Offboarding &amp; Exited</span>
            <div className="text-3xl font-bold tracking-tight text-foreground tabular-nums">
              {offboardingCount.toLocaleString()}
            </div>
            <p className="text-[11px] text-muted-foreground tabular-nums">
              {openOffboarding} open offboarding checklist{openOffboarding === 1 ? "" : "s"}
            </p>
          </div>
          <div className="w-11 h-11 rounded-xl bg-rose-50 dark:bg-rose-950/40 text-rose-600 dark:text-rose-400 flex items-center justify-center shrink-0">
            <UserMinus size={22} />
          </div>
        </div>
      </div>

      {/* Main Grid: Left 8 cols (Attendance + Directory) & Right 4 cols (Leave & Training + Departments + Employment Type) */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className="lg:col-span-8 space-y-6">
          {/* Real Attendance Chart */}
          <div className="p-6 rounded-2xl bg-card border border-border space-y-5">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div>
                <h3 className="text-base font-semibold text-foreground">Attendance Sessions</h3>
                <div className="flex flex-wrap items-center gap-4 mt-1.5 text-xs text-muted-foreground tabular-nums">
                  <span>Clocked in now: <strong className="text-foreground">{clockedInNow}</strong></span>
                  <span aria-hidden="true">·</span>
                  <span>Days logged ({monthPeriod}): <strong className="text-foreground">{totalTrackedDays}</strong></span>
                  <span aria-hidden="true">·</span>
                  <span>Closed hours: <strong className="text-foreground">{totalTrackedHours}h</strong></span>
                </div>
              </div>

              <div className="flex items-center gap-2">
                <input
                  type="month"
                  value={monthPeriod}
                  onChange={(e) => setMonthPeriod(e.target.value)}
                  aria-label="Attendance month"
                  className="text-xs bg-muted/60 border border-border rounded-lg px-3 py-1.5 font-medium outline-none text-foreground"
                />
              </div>
            </div>

            {attQ.isLoading ? (
              <div className="h-56 flex items-center justify-center text-xs text-muted-foreground gap-2">
                <Loader2 className="animate-spin" size={16} /> Loading attendance records…
              </div>
            ) : attendanceData.length === 0 ? (
              <div className="h-56 flex flex-col items-center justify-center text-center border border-dashed border-border rounded-xl p-6 gap-2">
                <Calendar size={20} className="text-muted-foreground" />
                <p className="text-xs font-medium text-foreground">No clock-in records for {monthPeriod}</p>
                <p className="text-[11px] text-muted-foreground max-w-md">
                  Sessions appear automatically as team members clock in and out. Days without a clock-in record are never estimated or marked absent.
                </p>
              </div>
            ) : (
              <div className="h-60 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <AreaChart data={attendanceData} margin={{ top: 10, right: 10, left: -20, bottom: 0 }}>
                    <defs>
                      <linearGradient id="colorClosed" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="5%" stopColor="#4f46e5" stopOpacity={0.35} />
                        <stop offset="95%" stopColor="#4f46e5" stopOpacity={0.0} />
                      </linearGradient>
                      <linearGradient id="colorHours" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="5%" stopColor="#0891b2" stopOpacity={0.28} />
                        <stop offset="95%" stopColor="#0891b2" stopOpacity={0.0} />
                      </linearGradient>
                    </defs>
                    <XAxis dataKey="day" stroke="currentColor" className="text-[11px] text-muted-foreground" tickLine={false} axisLine={false} />
                    <YAxis stroke="currentColor" className="text-[11px] text-muted-foreground" tickLine={false} axisLine={false} allowDecimals={false} />
                    <RechartsTooltip
                      content={({ active, payload, label }) => {
                        if (!active || !payload?.length) return null;
                        const row = payload[0]?.payload;
                        return (
                          <div className="bg-slate-900 text-white p-3 rounded-xl shadow-lg text-xs space-y-1 border border-slate-700">
                            <div className="font-semibold text-indigo-300">{monthPeriod.slice(0, 5)}{label}</div>
                            <div className="flex items-center justify-between gap-4">
                              <span className="text-slate-300">Closed sessions:</span>
                              <span className="font-mono font-semibold tabular-nums">{row?.closed ?? 0}</span>
                            </div>
                            <div className="flex items-center justify-between gap-4">
                              <span className="text-slate-300">Active / open:</span>
                              <span className="font-mono font-semibold tabular-nums">{row?.open ?? 0}</span>
                            </div>
                            <div className="flex items-center justify-between gap-4">
                              <span className="text-slate-300">Total hours:</span>
                              <span className="font-mono font-semibold tabular-nums">{row?.hours ?? 0}h</span>
                            </div>
                          </div>
                        );
                      }}
                    />
                    <Area type="monotone" dataKey="closed" name="Closed sessions" stroke="#4f46e5" strokeWidth={2} fillOpacity={1} fill="url(#colorClosed)" />
                    <Area type="monotone" dataKey="hours" name="Hours" stroke="#0891b2" strokeWidth={2} fillOpacity={1} fill="url(#colorHours)" />
                  </AreaChart>
                </ResponsiveContainer>
              </div>
            )}
          </div>

          {/* Real Employees Directory Table */}
          <div className="p-6 rounded-2xl bg-card border border-border space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <h3 className="text-base font-semibold text-foreground">Employees</h3>
                <p className="text-[11px] text-muted-foreground tabular-nums">
                  Showing {Math.min(filteredEmployees.length, 8)} of {filteredEmployees.length} roster account{filteredEmployees.length === 1 ? "" : "s"}
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <select
                  value={statusFilter}
                  onChange={(e) => setStatusFilter(e.target.value)}
                  aria-label="Filter by HR status"
                  className="text-xs bg-muted/60 border border-border rounded-lg px-2.5 py-1.5 font-medium outline-none text-foreground"
                >
                  <option value="">All statuses</option>
                  {Object.entries(PSTATUS).map(([k, v]) => (
                    <option key={k} value={k}>{v}</option>
                  ))}
                </select>
                <div className="relative">
                  <Search size={13} className="absolute left-3 top-2.5 text-muted-foreground" />
                  <input
                    value={empSearch}
                    onChange={(e) => setEmpSearch(e.target.value)}
                    placeholder="Search roster…"
                    className="w-48 text-xs bg-muted/60 border border-border rounded-lg pl-8 pr-3 py-1.5 font-medium outline-none focus:border-primary text-foreground"
                  />
                </div>
                <button
                  type="button"
                  onClick={() => onNavigate("employees")}
                  className="px-3 py-1.5 rounded-lg border border-border bg-background hover:bg-muted text-xs font-medium text-foreground whitespace-nowrap shrink-0"
                >
                  Manage roster
                </button>
              </div>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-border text-muted-foreground font-medium">
                    <th className="pb-2.5 font-medium">Employee</th>
                    <th className="pb-2.5 font-medium">Job Title</th>
                    <th className="pb-2.5 font-medium">Department</th>
                    <th className="pb-2.5 font-medium">Start Date</th>
                    <th className="pb-2.5 font-medium text-right">HR Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border/60">
                  {filteredEmployees.slice(0, 8).map((emp: any) => (
                    <tr key={emp.id} className="hover:bg-muted/30 transition-colors" style={{ opacity: emp.active ? 1 : 0.6 }}>
                      <td className="py-3 flex items-center gap-3">
                        <div className="w-8 h-8 rounded-full bg-indigo-600 text-white font-semibold flex items-center justify-center text-[11px] shrink-0">
                          {emp.name.split(" ").map((n: string) => n[0]).filter(Boolean).slice(0, 2).join("").toUpperCase()}
                        </div>
                        <div>
                          <div className="font-semibold text-foreground">{emp.name}{emp.active ? "" : " (inactive)"}</div>
                          <div className="text-[11px] text-muted-foreground">{emp.roleLabel}</div>
                        </div>
                      </td>
                      <td className="py-3 font-medium text-foreground">{emp.jobTitle}</td>
                      <td className="py-3 text-muted-foreground">{emp.department}</td>
                      <td className="py-3 text-muted-foreground tabular-nums">{emp.startDate}</td>
                      <td className="py-3 text-right font-medium">
                        <span
                          className={
                            emp.statusKey === "active"
                              ? "text-emerald-600 dark:text-emerald-400"
                              : emp.statusKey === "onboarding"
                              ? "text-indigo-600 dark:text-indigo-400"
                              : emp.statusKey === "offboarding" || emp.statusKey === "exited"
                              ? "text-rose-600 dark:text-rose-400"
                              : "text-muted-foreground"
                          }
                        >
                          {emp.statusLabel}
                        </span>
                      </td>
                    </tr>
                  ))}
                  {filteredEmployees.length === 0 && (
                    <tr>
                      <td colSpan={5} className="py-8 text-center text-muted-foreground">
                        {employeesList.length === 0
                          ? "No employees found in the roster yet."
                          : "No employees match your current filter."}
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>

        {/* Right Column: 4 cols */}
        <div className="lg:col-span-4 space-y-6">
          {/* Leave & Training Operations */}
          <div className="p-6 rounded-2xl bg-card border border-border space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold text-foreground">Leave &amp; Training</h3>
              <button
                type="button"
                onClick={() => onNavigate("leave")}
                className="text-xs font-medium text-primary hover:underline whitespace-nowrap shrink-0"
              >
                Review queue
              </button>
            </div>

            <div className="grid grid-cols-2 gap-3 text-center">
              <div className="p-3 rounded-xl bg-muted/40 border border-border">
                <div className="text-[11px] text-muted-foreground">Leave Pending</div>
                <div className="text-xl font-bold text-foreground tabular-nums">{waitingLeave}</div>
              </div>
              <div className="p-3 rounded-xl bg-muted/40 border border-border">
                <div className="text-[11px] text-muted-foreground">On Leave Today</div>
                <div className="text-xl font-bold text-foreground tabular-nums">{onLeaveTodayList.length}</div>
              </div>
            </div>

            {onLeaveTodayList.length > 0 && (
              <div className="text-xs text-muted-foreground space-y-1">
                <span className="font-medium text-foreground">Away today: </span>
                {onLeaveTodayList.map((l: any) => `${l.employeeName} (until ${l.to})`).join(", ")}
              </div>
            )}

            <div className="space-y-3 pt-1">
              <div>
                <div className="flex justify-between text-xs mb-1">
                  <span className="font-medium text-foreground">Training completion</span>
                  <span className="font-semibold text-foreground tabular-nums">{trainingCompletionPct}%</span>
                </div>
                <div className="h-2.5 w-full rounded-full bg-muted overflow-hidden">
                  <div className="h-full bg-indigo-600 rounded-full" style={{ width: `${trainingCompletionPct}%` }} />
                </div>
                <p className="text-[11px] text-muted-foreground mt-1 tabular-nums">
                  {trainingCompleted} completed · {trainingInProgress} in progress · {trainingPlanned} planned
                </p>
              </div>

              {trainingOverdue > 0 ? (
                <div className="flex items-center gap-2 text-xs text-rose-600 dark:text-rose-400 font-medium">
                  <AlertCircle size={14} className="shrink-0" />
                  <span className="tabular-nums">{trainingOverdue} overdue training item{trainingOverdue === 1 ? "" : "s"}</span>
                </div>
              ) : (
                <div className="flex items-center gap-2 text-xs text-emerald-600 dark:text-emerald-400 font-medium">
                  <CheckCircle2 size={14} className="shrink-0" />
                  <span>No overdue training records</span>
                </div>
              )}
            </div>
          </div>

          {/* Department Headcount Ring */}
          <div className="p-6 rounded-2xl bg-card border border-border space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold text-foreground">Department Breakdown</h3>
              <button
                type="button"
                onClick={() => onNavigate("departments")}
                className="text-xs font-medium text-primary hover:underline whitespace-nowrap shrink-0"
              >
                Departments
              </button>
            </div>

            {deptEntries.length === 0 ? (
              <div className="py-6 text-center text-xs text-muted-foreground space-y-2">
                <Building size={20} className="mx-auto text-muted-foreground" />
                <p>No active accounts or department assignments recorded yet.</p>
              </div>
            ) : (
              <div className="flex items-center justify-between gap-3">
                <div className="w-28 h-28 relative shrink-0">
                  <ResponsiveContainer width="100%" height="100%">
                    <PieChart>
                      <Pie
                        data={deptEntries}
                        dataKey="value"
                        cx="50%"
                        cy="50%"
                        innerRadius={32}
                        outerRadius={50}
                        paddingAngle={3}
                      >
                        {deptEntries.map((entry, index) => (
                          <Cell key={`dept-${index}`} fill={entry.color} />
                        ))}
                      </Pie>
                    </PieChart>
                  </ResponsiveContainer>
                  <div className="absolute inset-0 flex flex-col items-center justify-center text-center pointer-events-none">
                    <span className="text-xs font-bold text-foreground tabular-nums">{deptTotal}</span>
                    <span className="text-[9px] text-muted-foreground">Staff</span>
                  </div>
                </div>

                <div className="flex-1 space-y-1.5 text-xs min-w-0">
                  {deptEntries.slice(0, 5).map((dept) => {
                    const pct = deptTotal > 0 ? Math.round((dept.value / deptTotal) * 100) : 0;
                    return (
                      <div key={dept.name} className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-1.5 min-w-0">
                          <span className="w-2 h-2 rounded-full shrink-0" style={{ backgroundColor: dept.color }} />
                          <span className="text-foreground truncate">{dept.name}</span>
                        </div>
                        <span className="font-mono text-muted-foreground tabular-nums shrink-0">{dept.value} ({pct}%)</span>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
          </div>

          {/* Employment Type Segmented Bar */}
          <div className="p-6 rounded-2xl bg-card border border-border space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold text-foreground">Employment Type</h3>
              <span className="text-xs text-muted-foreground tabular-nums">Roster: {activeRoster.length}</span>
            </div>

            {empTypeRows.length === 0 ? (
              <p className="text-xs text-muted-foreground">No active staff records found.</p>
            ) : (
              <>
                <div className="h-2.5 w-full rounded-full bg-muted overflow-hidden flex gap-0.5">
                  {empTypeRows.map((row) => (
                    <div
                      key={row.key}
                      className="h-full"
                      style={{ width: `${row.pct}%`, backgroundColor: row.color }}
                      title={`${row.label}: ${row.count} (${row.pct}%)`}
                    />
                  ))}
                </div>

                <div className="space-y-2 text-xs pt-1 divide-y divide-border/50">
                  {empTypeRows.map((row) => (
                    <div key={row.key} className="flex items-center justify-between pt-1.5">
                      <div className="flex items-center gap-2">
                        <span className="w-2 h-2 rounded-full shrink-0" style={{ backgroundColor: row.color }} />
                        <span className="font-medium text-foreground">{row.label}</span>
                      </div>
                      <div className="flex items-center gap-3 tabular-nums">
                        <span className="font-mono text-muted-foreground">{row.count}</span>
                        <span className="font-semibold text-foreground w-9 text-right">{row.pct}%</span>
                      </div>
                    </div>
                  ))}
                </div>
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

function Employees({ write }: any) {
  const q = useQuery({ queryKey: ["hr-employees"], queryFn: () => apiFetch<any[]>("/hr/employees") });
  const deps = useQuery({ queryKey: ["hr-departments"], queryFn: () => apiFetch<any[]>("/hr/departments") });
  const refresh = useRefresh();
  const [edit, setEdit] = useState<any>(null);
  const save = useMutation({ mutationFn: () => apiFetch(`/hr/employees/${edit.id}`, { method: "POST", body: JSON.stringify(edit.f) }), onSuccess: () => { setEdit(null); refresh(); } });
  const open = (e: any) => setEdit({ id: e.id, name: e.name, f: { departmentId: e.profile?.departmentId ?? "", jobTitle: e.profile?.jobTitle ?? "", employmentType: e.profile?.employmentType || "full_time", startDate: e.profile?.startDate ?? "", endDate: e.profile?.endDate ?? "", status: e.profile?.status || "active", notes: e.profile?.notes ?? "" } });
  const set = (k: string) => (x: any) => setEdit({ ...edit, f: { ...edit.f, [k]: x.target.value } });
  if (q.isLoading) return <Loader2 className="animate-spin" size={16} />;
  if (q.isError) return <p className="tk-error" role="alert">The roster could not be loaded.</p>;
  return (
    <div style={{ display: "grid", gap: 10 }}>
      {edit && (
        <div className="tk-card tk-detail" style={{ display: "grid", gap: 6 }}>
          <strong>HR profile: {edit.name}</strong>
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
            <label>Department <select value={edit.f.departmentId} onChange={set("departmentId")}><option value="">None</option>{(deps.data ?? []).filter((d: any) => d.current && d.active).map((d: any) => <option key={d.key} value={d.key}>{d.name}</option>)}</select></label>
            <label>Job title <input value={edit.f.jobTitle} onChange={set("jobTitle")} maxLength={80} /></label>
            <label>Type <select value={edit.f.employmentType} onChange={set("employmentType")}>{["full_time", "part_time", "contract", "intern"].map((x) => <option key={x} value={x}>{x.replace("_", " ")}</option>)}</select></label>
            <label>Status <select value={edit.f.status} onChange={set("status")}>{["onboarding", "active", "on_leave", "offboarding", "exited"].map((x) => <option key={x} value={x}>{PSTATUS[x]}</option>)}</select></label>
            <label>Start <input type="date" value={edit.f.startDate} onChange={set("startDate")} /></label>
            <label>End <input type="date" value={edit.f.endDate} onChange={set("endDate")} /></label>
          </div>
          <label>Notes (no salary or bonus information)<input style={{ width: "100%" }} value={edit.f.notes} onChange={set("notes")} maxLength={500} /></label>
          {err(save)}
          <div style={{ display: "flex", gap: 8 }}><button type="button" className="tk-btn tk-btn-primary" disabled={save.isPending} onClick={() => save.mutate()}>Save (adds a new version)</button><button type="button" className="tk-btn" onClick={() => setEdit(null)}>Cancel</button></div>
        </div>)}
      <div className="tk-card tk-detail" style={{ overflowX: "auto" }}>
        <table className="tk-table"><thead><tr><th>Name</th><th>Account role</th><th>HR status</th><th>Department</th><th>Job title</th><th>Start</th><th>Leave taken this year</th><th>Leave balance</th><th></th></tr></thead><tbody>
          {(q.data ?? []).map((e: any) => (
            <tr key={e.id} style={{ opacity: e.active ? 1 : 0.6 }}><td>{e.name}{e.active ? "" : " (inactive)"}</td><td>{ROLE[e.role] ?? e.role}</td><td>{e.profile ? PSTATUS[e.profile.status] ?? e.profile.status : <span className="tk-muted">No HR profile yet</span>}</td>
              <td>{e.profile?.departmentName || "—"}</td><td>{e.profile?.jobTitle || e.designation || "—"}</td><td>{e.profile?.startDate || "—"}</td>
              <td>{Object.keys(e.leaveDaysTaken).length ? Object.entries(e.leaveDaysTaken).map(([k, v]) => `${k} ${v}d`).join(", ") : "—"}</td>
              <td>{e.leaveBalances.length ? e.leaveBalances.map((b: any) => `${b.type} ${b.remaining} of ${b.entitled}`).join(", ") : <span className="tk-muted">none set</span>}</td>
              <td>{write && <button type="button" className="tk-btn" onClick={() => open(e)}>{e.profile ? "Edit" : "Create profile"}</button>}</td></tr>))}
          {(q.data ?? []).length === 0 && <tr><td colSpan={9} className="tk-muted">No employees found.</td></tr>}
        </tbody></table>
      </div>
    </div>
  );
}

function Departments({ write }: any) {
  const q = useQuery({ queryKey: ["hr-departments"], queryFn: () => apiFetch<any[]>("/hr/departments") });
  const people = useQuery({ queryKey: ["hr-employees"], queryFn: () => apiFetch<any[]>("/hr/employees") });
  const refresh = useRefresh();
  const blank = { key: null, name: "", headMemberId: "", active: true };
  const [f, setF] = useState<any>(blank);
  const save = useMutation({ mutationFn: () => apiFetch("/hr/departments", { method: "POST", body: JSON.stringify(f) }), onSuccess: () => { setF(blank); refresh(); } });
  const list = (q.data ?? []).filter((d: any) => d.current);
  const nameOf = (id: any) => (people.data ?? []).find((p: any) => p.id === id)?.name ?? "";
  return (
    <div style={{ display: "grid", gap: 10 }}>
      {q.isLoading && <Loader2 className="animate-spin" size={16} />}
      {q.data && list.length === 0 && <p className="tk-muted" style={{ margin: 0 }}>No departments yet.</p>}
      {list.map((d: any) => <div key={d.id} className="tk-card tk-detail" style={{ display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap" }}><strong>{d.name}</strong><span className="tk-muted">{d.headMemberId ? `Head: ${nameOf(d.headMemberId)}` : "No head set"}</span>{!d.active && <span className="tk-muted">(archived)</span>}
        {write && <button type="button" className="tk-btn" onClick={() => setF({ key: d.key, name: d.name, headMemberId: d.headMemberId ?? "", active: d.active })}>Change</button>}</div>)}
      {write && (
        <div className="tk-card tk-detail" style={{ display: "grid", gap: 6 }}>
          <strong>{f.key ? "New version of the department" : "New department"}</strong>
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
            <label>Name <input value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} maxLength={60} /></label>
            <label>Head <select value={f.headMemberId} onChange={(e) => setF({ ...f, headMemberId: e.target.value })}><option value="">None</option>{(people.data ?? []).map((p: any) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></label>
            <label><input type="checkbox" checked={f.active} onChange={(e) => setF({ ...f, active: e.target.checked })} /> Active</label>
          </div>
          {err(save)}
          <div style={{ display: "flex", gap: 8 }}><button type="button" className="tk-btn tk-btn-primary" disabled={save.isPending} onClick={() => save.mutate()}>Save</button>{f.key && <button type="button" className="tk-btn" onClick={() => setF(blank)}>Cancel change</button>}</div>
        </div>)}
    </div>
  );
}

function Checklists({ write }: any) {
  const q = useQuery({ queryKey: ["hr-checklists"], queryFn: () => apiFetch<any[]>("/hr/checklists") });
  const people = useQuery({ queryKey: ["hr-employees"], queryFn: () => apiFetch<any[]>("/hr/employees") });
  const refresh = useRefresh();
  const [f, setF] = useState({ employeeId: "", kind: "onboarding", dueDate: "", items: "" });
  const create = useMutation({ mutationFn: () => apiFetch("/hr/checklists", { method: "POST", body: JSON.stringify({ ...f, employeeId: Number(f.employeeId), items: f.items.split("\n") }) }), onSuccess: () => { setF({ ...f, items: "" }); refresh(); } });
  const tick = useMutation({ mutationFn: ({ id, index, done }: any) => apiFetch(`/hr/checklists/${id}/items/${index}`, { method: "POST", body: JSON.stringify({ done }) }), onSuccess: refresh });
  return (
    <div style={{ display: "grid", gap: 10 }}>
      {write && (
        <div className="tk-card tk-detail" style={{ display: "grid", gap: 6 }}>
          <strong>New checklist</strong>
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
            <label>Employee <select value={f.employeeId} onChange={(e) => setF({ ...f, employeeId: e.target.value })}><option value="">Choose…</option>{(people.data ?? []).map((p: any) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></label>
            <label>Type <select value={f.kind} onChange={(e) => setF({ ...f, kind: e.target.value })}><option value="onboarding">Onboarding</option><option value="offboarding">Offboarding</option></select></label>
            <label>Due <input type="date" value={f.dueDate} onChange={(e) => setF({ ...f, dueDate: e.target.value })} /></label>
            <button type="button" className="tk-btn" onClick={() => setF({ ...f, items: STANDARD[f.kind].join("\n") })}>Fill with editable standard steps</button>
          </div>
          <label>Steps (one per line)<textarea rows={5} style={{ width: "100%" }} value={f.items} onChange={(e) => setF({ ...f, items: e.target.value })} /></label>
          {err(create)}
          <div><button type="button" className="tk-btn tk-btn-primary" disabled={create.isPending} onClick={() => create.mutate()}>Create checklist</button></div>
        </div>)}
      {err(tick)}
      {q.isLoading && <Loader2 className="animate-spin" size={16} />}
      {q.data && q.data.length === 0 && <p className="tk-muted" style={{ margin: 0 }}>No checklists yet.</p>}
      {(q.data ?? []).map((c: any) => (
        <div key={c.id} className="tk-card tk-detail" style={{ display: "grid", gap: 4 }}>
          <div><strong>{c.employeeName}</strong> · {c.kind} · {c.doneCount}/{c.items.length} done {c.complete ? <span style={{ color: "#16a34a", fontWeight: 700 }}>complete</span> : c.dueDate ? <span className="tk-muted">due {c.dueDate}</span> : null}</div>
          {c.items.map((it: any, i: number) => <label key={i} style={{ display: "flex", gap: 6, alignItems: "center" }}><input type="checkbox" checked={it.done} disabled={!write || tick.isPending} onChange={(e) => tick.mutate({ id: c.id, index: i, done: e.target.checked })} /> <span style={{ textDecoration: it.done ? "line-through" : "none" }}>{it.text}</span></label>)}
          <details style={{ fontSize: 12 }}><summary style={{ cursor: "pointer" }}>History ({c.events.length})</summary>{c.events.map((v: any) => <div key={v.id}>{when(v.at)} · {v.type === "item_done" ? "done" : "reopened"}: {v.step} · {v.by}</div>)}</details>
        </div>))}
    </div>
  );
}

function LeaveDesk() {
  const { member } = useCurrentMemberState();
  const q = useQuery({ queryKey: ["hr-leave"], queryFn: () => apiFetch<any[]>("/hr/leave") });
  const refresh = useRefresh();
  const [notes, setNotes] = useState({});
  const [status, setStatus] = useState("");
  const decide = useMutation({ mutationFn: ({ id, action }: any) => apiFetch(`/hr/leave/${id}/decision`, { method: "POST", body: JSON.stringify({ action, note: notes[id] ?? "" }) }), onSuccess: refresh });
  const list = (q.data ?? []).filter((l: any) => !status || l.status === status);
  return (
    <div style={{ display: "grid", gap: 8 }}>
      <div className="tk-muted" style={{ fontSize: 12 }}>Nobody can decide their own leave. {member?.role === "hr_manager" ? "Your own requests are decided by the CEO or Director Operations." : "Leave reasons are visible to the HR Manager only."} A balance exists only where HR has set an entitlement under Leave policy.</div>
      <label>Show <select value={status} onChange={(e) => setStatus(e.target.value)}><option value="">all</option>{Object.keys(LEAVE).map((s) => <option key={s} value={s}>{LEAVE[s][0]}</option>)}</select></label>
      {err(decide)}
      {q.isLoading && <Loader2 className="animate-spin" size={16} />}
      {q.data && list.length === 0 && <p className="tk-muted" style={{ margin: 0 }}>No leave requests.</p>}
      {list.map((l: any) => (
        <div key={l.id} className="tk-card tk-detail" style={{ display: "grid", gap: 3 }}>
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}><strong>{l.employeeName}</strong><span>{l.type}</span><span>{l.from} → {l.to} ({l.days} day{l.days === 1 ? "" : "s"})</span><Pill map={LEAVE} s={l.status} />{l.exceedsBalance && <strong style={{ color: "#d97706", fontSize: 12 }}>Over the yearly entitlement</strong>}</div>
          {l.reason && <div style={{ fontSize: 13 }}>Reason: {l.reason}</div>}
          <details style={{ fontSize: 12 }}><summary style={{ cursor: "pointer" }}>History ({l.events.length})</summary>{l.events.map((v: any) => <div key={v.id}>{when(v.at)} · {(LEAVE[v.type] ?? [v.type])[0]} · {v.by}{v.note ? ` · ${v.note}` : ""}</div>)}</details>
          {(l.status === "submitted" || l.status === "approved") && (
            <div style={{ display: "flex", gap: 6, flexWrap: "wrap", alignItems: "center" }}>
              <input placeholder="Note (required to reject)" style={{ minWidth: 220 }} value={notes[l.id] ?? ""} onChange={(e) => setNotes({ ...notes, [l.id]: e.target.value })} maxLength={300} />
              {l.status === "submitted" && <button type="button" className="tk-btn tk-btn-primary" disabled={decide.isPending} onClick={() => decide.mutate({ id: l.id, action: "approve" })}>Approve</button>}
              {l.status === "submitted" && <button type="button" className="tk-btn" disabled={decide.isPending} onClick={() => decide.mutate({ id: l.id, action: "reject" })}>Reject</button>}
              <button type="button" className="tk-btn" disabled={decide.isPending} onClick={() => decide.mutate({ id: l.id, action: "cancel" })}>Cancel</button>
            </div>)}
        </div>))}
    </div>
  );
}

function Training({ write }: any) {
  const q = useQuery({ queryKey: ["hr-training"], queryFn: () => apiFetch<any[]>("/hr/training") });
  const people = useQuery({ queryKey: ["hr-employees"], queryFn: () => apiFetch<any[]>("/hr/employees") });
  const refresh = useRefresh();
  const blank = { key: null, employeeId: "", title: "", kind: "course", provider: "", status: "planned", dueDate: "", completedDate: "", certificateRef: "", note: "" };
  const [f, setF] = useState<any>(blank);
  const save = useMutation({ mutationFn: () => apiFetch("/hr/training", { method: "POST", body: JSON.stringify({ ...f, employeeId: Number(f.employeeId) }) }), onSuccess: () => { setF(blank); refresh(); } });
  const set = (k: string) => (e: any) => setF({ ...f, [k]: e.target.value });
  const todayIso = new Date().toISOString().slice(0, 10);
  const list = (q.data ?? []).filter((t: any) => t.current);
  return (
    <div style={{ display: "grid", gap: 10 }}>
      {write && (
        <div className="tk-card tk-detail" style={{ display: "grid", gap: 6 }}>
          <strong>{f.key ? "Update this training record (a new version)" : "Record training, certification or development"}</strong>
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
            <label>Employee <select value={f.employeeId} onChange={set("employeeId")} disabled={!!f.key}><option value="">Choose…</option>{(people.data ?? []).map((p: any) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></label>
            <label>Title <input value={f.title} onChange={set("title")} maxLength={120} /></label>
            <label>Type <select value={f.kind} onChange={set("kind")}>{["course", "certification", "workshop", "mentoring"].map((x) => <option key={x} value={x}>{x}</option>)}</select></label>
            <label>Provider <input value={f.provider} onChange={set("provider")} maxLength={80} /></label>
            <label>Status <select value={f.status} onChange={set("status")}>{["planned", "in_progress", "completed", "cancelled"].map((x) => <option key={x} value={x}>{x.replace("_", " ")}</option>)}</select></label>
            <label>Due <input type="date" value={f.dueDate} onChange={set("dueDate")} /></label>
            {f.status === "completed" && <label>Completed <input type="date" value={f.completedDate} onChange={set("completedDate")} /></label>}
            <label>Certificate ref <input value={f.certificateRef} onChange={set("certificateRef")} maxLength={80} /></label>
          </div>
          {err(save)}
          <div style={{ display: "flex", gap: 8 }}><button type="button" className="tk-btn tk-btn-primary" disabled={save.isPending} onClick={() => save.mutate()}>Save</button>{f.key && <button type="button" className="tk-btn" onClick={() => setF(blank)}>Cancel change</button>}</div>
        </div>)}
      <div className="tk-muted" style={{ fontSize: 12 }}>These are real completion and certification records. Training Library files are managed in the <Link href="/training">Training Library</Link>.</div>
      {q.isLoading && <Loader2 className="animate-spin" size={16} />}
      {q.data && list.length === 0 && <p className="tk-muted" style={{ margin: 0 }}>No training records yet.</p>}
      {list.length > 0 && <div className="tk-card tk-detail" style={{ overflowX: "auto" }}><table className="tk-table"><thead><tr><th>Employee</th><th>Title</th><th>Type</th><th>Status</th><th>Due</th><th>Completed</th><th>Certificate</th><th></th></tr></thead><tbody>
        {list.map((t: any) => { const late = (t.status === "planned" || t.status === "in_progress") && t.dueDate && t.dueDate < todayIso; return (
          <tr key={t.id}><td>{t.employeeName}</td><td>{t.title}</td><td>{t.kind}</td><td>{t.status.replace("_", " ")}{late ? <strong style={{ color: "#dc2626" }}> · overdue</strong> : ""}</td><td>{t.dueDate || "—"}</td><td>{t.completedDate || "—"}</td><td>{t.certificateRef || "—"}</td>
            <td>{write && <button type="button" className="tk-btn" onClick={() => setF({ key: t.key, employeeId: t.employeeId, title: t.title, kind: t.kind, provider: t.provider, status: t.status, dueDate: t.dueDate, completedDate: t.completedDate, certificateRef: t.certificateRef, note: t.note })}>Update</button>}</td></tr>); })}
      </tbody></table></div>}
    </div>
  );
}

function Audit() {
  const q = useQuery({ queryKey: ["hr-audit"], queryFn: () => apiFetch<any[]>("/hr/audit") });
  return (
    <div>
      {q.isLoading && <Loader2 className="animate-spin" size={16} />}
      {q.data && q.data.length === 0 && <p className="tk-muted" style={{ margin: 0 }}>Nothing recorded yet.</p>}
      {q.data && q.data.length > 0 && <div style={{ overflowX: "auto" }}><table className="tk-table"><thead><tr><th>When</th><th>By</th><th>Action</th><th>Details</th><th>Outcome</th></tr></thead><tbody>
        {q.data.map((a: any) => <tr key={a.id}><td>{when(a.at)}</td><td>{a.actorName} ({a.actorRole})</td><td>{String(a.action).replace(/_/g, " ")}</td><td>{[a.name, a.title, a.step, a.from && a.to ? `${a.from} → ${a.to}` : "", a.reason].filter(Boolean).join(" · ")}</td><td>{a.outcome}</td></tr>)}</tbody></table></div>}
    </div>
  );
}

function Policy({ write }: any) {
  const q = useQuery({ queryKey: ["hr-policy"], queryFn: () => apiFetch<any[]>("/hr/entitlements") });
  const people = useQuery({ queryKey: ["hr-employees"], queryFn: () => apiFetch<any[]>("/hr/employees") });
  const refresh = useRefresh();
  const qc = useQueryClient();
  const [f, setF] = useState({ type: "annual", employeeId: "", daysPerYear: "", note: "" });
  const save = useMutation({ mutationFn: () => apiFetch("/hr/entitlements", { method: "POST", body: JSON.stringify({ ...f, employeeId: f.employeeId ? Number(f.employeeId) : null }) }), onSuccess: () => { setF({ ...f, daysPerYear: "", note: "" }); refresh(); qc.invalidateQueries({ queryKey: ["hr-policy"] }); } });
  const set = (k: string) => (e: any) => setF({ ...f, [k]: e.target.value });
  const nameOf = (id: any) => (people.data ?? []).find((p: any) => p.id === id)?.name ?? `#${id}`;
  return (
    <div style={{ display: "grid", gap: 10 }}>
      <div className="tk-muted" style={{ fontSize: 12 }}>Set how many days a year each leave type allows. A balance is shown only for types that have an entitlement; approved days are deducted, waiting requests are shown separately. A request over the entitlement is flagged for you, not blocked.</div>
      {write && (
        <div className="tk-card tk-detail" style={{ display: "grid", gap: 6 }}>
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
            <label>Leave type <select value={f.type} onChange={set("type")}>{["annual", "sick", "other"].map((x) => <option key={x} value={x}>{x}</option>)}</select></label>
            <label>Applies to <select value={f.employeeId} onChange={set("employeeId")}><option value="">Everyone</option>{(people.data ?? []).map((p: any) => <option key={p.id} value={p.id}>{p.name} only</option>)}</select></label>
            <label>Days per year <input value={f.daysPerYear} onChange={set("daysPerYear")} inputMode="decimal" style={{ width: 90 }} /></label>
            <label>Note <input value={f.note} onChange={set("note")} maxLength={200} /></label>
          </div>
          {err(save)}
          <div><button type="button" className="tk-btn tk-btn-primary" disabled={save.isPending} onClick={() => save.mutate()}>Save (adds a new version)</button></div>
        </div>)}
      {q.isLoading && <Loader2 className="animate-spin" size={16} />}
      {q.data && q.data.length === 0 && <p className="tk-muted" style={{ margin: 0 }}>No entitlements set, so no balances are shown.</p>}
      {q.data && q.data.length > 0 && <table className="tk-table"><thead><tr><th>Type</th><th>Applies to</th><th>Days per year</th><th>Set</th><th></th></tr></thead><tbody>
        {q.data.map((e: any) => <tr key={e.id} style={{ opacity: e.current ? 1 : 0.6 }}><td>{e.type}</td><td>{e.employeeId ? nameOf(e.employeeId) : "Everyone"}</td><td>{e.daysPerYear}</td><td>{when(e.createdAt)} · {e.setBy}</td><td>{e.current ? "current" : "earlier version"}</td></tr>)}</tbody></table>}
    </div>
  );
}

function Attendance() {
  const [month, setMonth] = useState(new Date().toISOString().slice(0, 7));
  const q = useQuery({ queryKey: ["hr-attendance", month], queryFn: () => apiFetch<any>(`/hr/attendance?month=${month}`), refetchInterval: 60000 });
  if (q.isLoading) return <Loader2 className="animate-spin" size={16} />;
  if (q.isError) return <p className="tk-error" role="alert">Attendance could not be loaded.</p>;
  const d = q.data;
  return (
    <div style={{ display: "grid", gap: 10 }}>
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}><label>Month <input type="month" value={month} onChange={(e) => setMonth(e.target.value)} /></label><span className="tk-muted" style={{ fontSize: 12 }}>{d.note}</span></div>
      <div className="tk-card tk-detail"><strong>Clocked in now ({d.clockedInNow.length})</strong>{d.clockedInNow.length === 0 ? <div className="tk-muted">Nobody.</div> : d.clockedInNow.map((c: any) => <div key={c.employeeId}>{c.employeeName} since {when(c.since)}</div>)}</div>
      <div className="tk-card tk-detail" style={{ overflowX: "auto" }}><strong>{month} by employee</strong>
        {d.summary.length === 0 ? <p className="tk-muted" style={{ margin: "4px 0 0" }}>No clock-in records for this month.</p> : (
          <table className="tk-table"><thead><tr><th>Employee</th><th>Days with a record</th><th>Hours (closed sessions)</th><th>Not clocked out</th></tr></thead><tbody>{d.summary.map((s: any) => <tr key={s.employeeId}><td>{s.employeeName}</td><td>{s.daysWithRecord}</td><td>{s.hours}</td><td>{s.unclosed || "—"}</td></tr>)}</tbody></table>)}
      </div>
    </div>
  );
}
