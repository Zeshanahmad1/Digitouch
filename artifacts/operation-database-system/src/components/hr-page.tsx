// @ts-nocheck -- loosely typed API payloads (see the note at the top of src/App.tsx)
/**
 * HR workspace (HR Manager works it; CEO and Director Operations have read access).
 * Every figure comes from /hr/* (real roster and HR records). A leave balance appears only where HR has set an entitlement, and attendance only
 * where people have clocked in; nothing is inferred. Performance reviews are on the Performance page.
 */
import { lazy, Suspense, useState } from "react";
import { Link } from "wouter";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Loader2 } from "lucide-react";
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
  return <Inner write={role === "superadmin" || role === "hr_manager"} showReason={role === "superadmin" || role === "hr_manager"} role={role} me={member?.id} />;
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
      {tab === "overview" && <Overview />}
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

function Overview() {
  const q = useQuery({ queryKey: ["hr-overview"], queryFn: () => apiFetch<any>("/hr/overview") });
  if (q.isLoading) return <Loader2 className="animate-spin" size={16} />;
  if (q.isError) return <p className="tk-error" role="alert">The HR overview could not be loaded.</p>;
  const d = q.data;
  const Box = ({ l, v }: any) => <div className="hx-stat"><span>{l}</span><strong>{v}</strong></div>;
  return (
    <div style={{ display: "grid", gap: 12 }}>
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
        <Box l="Active accounts" v={d.activeAccounts} /><Box l="Open onboarding" v={d.checklists.openOnboarding} /><Box l="Open offboarding" v={d.checklists.openOffboarding} />
        <Box l="Clocked in now" v={d.attendance.clockedInNow} /><Box l="Leave waiting" v={d.leave.waiting} /><Box l="On leave today" v={d.leave.onLeaveToday.length} /><Box l="Training in progress" v={d.training.inProgress} /><Box l="Training overdue" v={d.training.overdue} /><Box l="Training completed" v={d.training.completed} />
      </div>
      <div style={{ display: "grid", gap: 10, gridTemplateColumns: "repeat(auto-fit, minmax(260px, 1fr))" }}>
        <div className="tk-card tk-detail"><strong>By employment status</strong>{Object.entries(d.byStatus).map(([k, v]) => <div key={k}>{PSTATUS[k] ?? k}: <strong>{v}</strong></div>)}{Object.keys(d.byStatus).length === 0 && <div className="tk-muted">No active accounts.</div>}</div>
        <div className="tk-card tk-detail"><strong>By department</strong>{Object.entries(d.byDepartment).map(([k, v]) => <div key={k}>{k}: <strong>{v}</strong></div>)}{Object.keys(d.byDepartment).length === 0 && <div className="tk-muted">No active accounts.</div>}</div>
        <div className="tk-card tk-detail"><strong>On leave today</strong>{d.leave.onLeaveToday.length === 0 ? <div className="tk-muted">Nobody.</div> : d.leave.onLeaveToday.map((l: any) => <div key={l.employeeId}>{l.employeeName} (until {l.to})</div>)}</div>
      </div>
      <div className="tk-muted" style={{ fontSize: 12 }}>Attendance starts from the day people begin to clock in; a day without a record is not treated as an absence. A leave balance appears only where an entitlement is set under Leave policy.</div>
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
