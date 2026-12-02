// @ts-nocheck -- loosely typed API payloads (see the note at the top of src/App.tsx)
/**
 * Recruitment tab of the HR workspace. HR Manager works it; CEO and Director Operations read it and decide hiring approvals.
 * Every figure comes from /recruitment/*. Empty states say so; nothing is mocked.
 */
import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  ExternalLink,
  Loader2,
  Search,
  Plus,
  MoreVertical,
  X,
  FileText,
  Users,
  Briefcase,
  Check,
  Send,
  Calendar,
  Activity,
} from "lucide-react";
import { apiFetch, apiUrl } from "@/lib/api-fetch";
import { TabCount, useTabCounts } from "@/components/nav-badge";
import { lazy, Suspense } from "react";
import Applicants, { AssessPill } from "@/components/recruitment-applicants";
const AssessmentsTab = lazy(() => import("@/components/recruitment-assessments"));

const when = (iso?: string) => (iso ? new Date(iso).toLocaleString() : "—");
const JSTATUS = { draft: ["Draft", "#6b7280"], pending_approval: ["Waiting for approval", "#d97706"], approved: ["Approved", "#2563eb"], open: ["Open", "#16a34a"], closed: ["Closed", "#6b7280"], rejected: ["Rejected", "#dc2626"] };
const SRC = { careers_page: "Careers page", linkedin: "LinkedIn", indeed: "Indeed", glassdoor: "Glassdoor", referral: "Referral", agency: "Agency", walk_in: "Walk-in", manual_import: "Manual import", other: "Other" };
const TYPE = { full_time: "Full time", part_time: "Part time", contract: "Contract", internship: "Internship", temporary: "Temporary" };
const Pill = ({ s }: any) => <span className="hx-pill" style={{ background: (JSTATUS[s] ?? ["", "#6b7280"])[1] }}>{(JSTATUS[s] ?? [s])[0]}</span>;
const Err = ({ m }: any) => (m?.error ? <p className="tk-error" role="alert">{m.error?.message || "That did not work."}</p> : null);
const post = (path: string, body: any, method = "POST") => apiFetch<any>(path, { method, body: JSON.stringify(body ?? {}) });
const readFile = (file: File): Promise<any> => new Promise((ok, no) => { const r = new FileReader(); r.onload = () => ok({ fileName: file.name, dataBase64: String(r.result).split(",")[1] ?? "" }); r.onerror = () => no(new Error("The file could not be read.")); r.readAsDataURL(file); });
async function download(path: string, name: string) {
  const res = await fetch(apiUrl(path), { credentials: "include" });
  if (!res.ok) throw new Error("The download failed.");
  const url = URL.createObjectURL(await res.blob());
  const a = document.createElement("a"); a.href = url; a.download = name; a.click(); URL.revokeObjectURL(url);
}
const careersBase = () => `${window.location.origin}${(import.meta.env.BASE_URL || "/").replace(/\/$/, "")}/careers`;
function CopyLink({ url, label = "Copy link" }: any) {
  const [done, setDone] = useState(false);
  return <button type="button" className="tk-btn" onClick={async () => { try { await navigator.clipboard.writeText(url); setDone(true); window.setTimeout(() => setDone(false), 2000); } catch { window.prompt("Copy this link", url); } }}>{done ? "Copied" : label}</button>;
}
function useRefresh() { const qc = useQueryClient(); return () => qc.invalidateQueries({ predicate: (q) => String(q.queryKey[0]).startsWith("rc-") }); }

export default function RecruitmentTab({ write, role }: any) {
  const TABCOUNT = useTabCounts("recruitment");
  const [tab, setTab] = useState("pipeline");
  const [open, setOpen] = useState<number | null>(null);
  const [attempt, setAttempt] = useState<number | null>(null);
  const tabs = [["overview", "Overview"], ["jobs", "Vacancies"], ["pipeline", "Pipeline"], ["interviews", "Interviews"], ["selection", "Selection"], ["offers", "Offers"], ["applicants", "Applicants"], ["assessments", "Assessments"], ["candidates", "Profiles"], ["import", "Import"], ["settings", "Settings"]];
  return (
    <div style={{ display: "grid", gap: 10 }}>
      <div className="ca-tabs" role="tablist" aria-label="Sections">{tabs.map(([k, l]) => <button key={k} type="button" role="tab" aria-selected={tab === k} className={tab === k ? "is-active" : ""} onClick={() => { setTab(k); setOpen(null); setAttempt(null); }}>{l}<TabCount n={TABCOUNT[k]} /></button>)}</div>
      {open ? <CandidateDetail id={open} write={write} onClose={() => setOpen(null)} onOpenAttempt={(id: number) => { setOpen(null); setAttempt(id); setTab("assessments"); }} /> : (
        <>
          {tab === "overview" && <Overview />}
          {tab === "jobs" && <Jobs write={write} role={role} />}
          {tab === "pipeline" && <Pipeline write={write} onOpen={setOpen} onGoJobs={() => setTab("jobs")} onGoCandidates={() => setTab("candidates")} />}
          {tab === "interviews" && <Interviews write={write} />}
          {tab === "selection" && <Selection write={write} role={role} />}
          {tab === "offers" && <Offers write={write} />}
          {tab === "applicants" && <Applicants write={write} onOpen={setOpen} onOpenAttempt={(id: number) => { setAttempt(id); setTab("assessments"); }} />}
          {tab === "assessments" && <Suspense fallback={<Loader2 className="animate-spin" size={16} />}><AssessmentsTab key={attempt ?? "list"} write={write} openId={attempt} onOpenCandidate={setOpen} /></Suspense>}
          {tab === "candidates" && <Candidates write={write} onOpen={setOpen} />}
          {tab === "import" && <Import write={write} />}
          {tab === "settings" && <Settings write={write} />}
        </>
      )}
    </div>
  );
}

function Overview() {
  const q = useQuery({ queryKey: ["rc-overview"], queryFn: () => apiFetch<any>("/recruitment/overview") });
  const o = q.data;
  if (q.isLoading) return <Loader2 className="animate-spin" size={16} />;
  if (!o) return <p className="tk-error">The overview could not be loaded.</p>;
  const Stat = ({ l, v }: any) => <div className="hx-stat"><span>{l}</span><strong>{v}</strong></div>;
  const careers = careersBase();
  return (
    <div style={{ display: "grid", gap: 10 }}>
      <div style={{ display: "grid", gap: 8, gridTemplateColumns: "repeat(auto-fit,minmax(150px,1fr))" }}>
        <Stat l="Open vacancies" v={o.vacancies.open} /><Stat l="Positions to fill" v={o.vacancies.positionsOpen} /><Stat l="Waiting for approval" v={o.vacancies.pendingApproval} />
        <Stat l="Candidates" v={o.candidates.total} /><Stat l="Talent pool" v={o.candidates.talentPool} /><Stat l="Active applications" v={o.applications.active} />
        <Stat l="Hired" v={o.applications.hired} /><Stat l="Average time to hire" v={o.timeToHireDays == null ? "—" : `${o.timeToHireDays} days`} />
      </div>
      {o.timeToHireDays == null && <p className="tk-muted" style={{ margin: 0, fontSize: 12 }}>Time to hire appears after the first candidate is hired through the pipeline.</p>}
      <div className="tk-card tk-detail"><strong>Applications by stage</strong>
        {o.stages.map((s: any) => <div key={s.key} style={{ display: "flex", justifyContent: "space-between" }}><span>{s.label}</span><strong>{s.count}</strong></div>)}</div>
      {Object.keys(o.sources).length > 0 && <div className="tk-card tk-detail"><strong>Candidates by source</strong>{Object.entries(o.sources).map(([k, v]: any) => <div key={k} style={{ display: "flex", justifyContent: "space-between" }}><span>{SRC[k] ?? k}</span><strong>{v}</strong></div>)}</div>}
      <div className="tk-card tk-detail"><strong>Careers page</strong><div className="tk-muted" style={{ fontSize: 12 }}>Public link for open vacancies and online applications:</div>
        <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}><a href={careers} target="_blank" rel="noopener noreferrer">{careers} <ExternalLink size={12} style={{ verticalAlign: "-2px" }} /></a><CopyLink url={careers} label="Copy careers link" /></div>
        <div className="tk-muted" style={{ fontSize: 12 }}>Share this link in LinkedIn / Indeed posts, emails, WhatsApp or on your website. Candidates open it on any phone or computer, with no account. Each open vacancy also has its own link (Vacancies tab). Applications are rate-limited, need a signed form token and are checked for bots.</div>
        <div className="tk-muted" style={{ fontSize: 12, marginTop: 6 }}>Publishing to LinkedIn or Indeed needs each platform's authorised connection and is not connected yet. Import candidates from those sites on the Import tab.</div></div>
    </div>
  );
}

const blankJob = { id: null, title: "", department: "", location: "", employmentType: "full_time", headcount: 1, salaryMin: "", salaryMax: "", currency: "PKR", showSalary: false, closingDate: "", description: "", requirements: "", assessmentKey: "" };
function Jobs({ write, role }: any) {
  const q = useQuery({ queryKey: ["rc-jobs"], queryFn: () => apiFetch<any[]>("/recruitment/jobs") });
  const refresh = useRefresh();
  const [f, setF] = useState<any>(blankJob);
  const [msg, setMsg] = useState("");
  const save = useMutation({ mutationFn: () => (f.id ? post(`/recruitment/jobs/${f.id}`, f, "PATCH") : post("/recruitment/jobs", f)), onSuccess: () => { setF(blankJob); setMsg(""); refresh(); } });
  const act = useMutation({ mutationFn: ({ id, action, note }: any) => post(`/recruitment/jobs/${id}/${action}`, { note }), onSuccess: refresh });
  const lib = useQuery({ queryKey: ["rc-assessments"], queryFn: () => apiFetch<any[]>("/recruitment/assessments") });
  const approver = role === "ceo" || role === "director";
  const set = (k: string) => (e: any) => setF({ ...f, [k]: e.target.type === "checkbox" ? e.target.checked : e.target.value });
  const decide = (j: any, action: string) => { const note = window.prompt(action === "reject" ? "Reason for rejecting (required)" : "Note (optional)") ?? null; if (note === null) return; act.mutate({ id: j.id, action, note }); };
  return (
    <div style={{ display: "grid", gap: 10 }}>
      {q.isLoading && <Loader2 className="animate-spin" size={16} />}
      {q.data && q.data.length === 0 && <p className="tk-muted" style={{ margin: 0 }}>No vacancies yet.</p>}
      <Err m={act} />
      {(q.data ?? []).map((j: any) => (
        <div key={j.id} className="tk-card tk-detail" style={{ display: "grid", gap: 4 }}>
          <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}><strong>{j.title}</strong><Pill s={j.status} />
            <span className="tk-muted" style={{ fontSize: 12 }}>{[j.department, TYPE[j.employmentType], j.location, `${j.headcount} position${j.headcount > 1 ? "s" : ""}`].filter(Boolean).join(" · ")} · {j.applications} application{j.applications === 1 ? "" : "s"}</span></div>
          {j.salaryMin != null && <div className="tk-muted" style={{ fontSize: 12 }}>Salary range {j.currency} {Number(j.salaryMin).toLocaleString()} – {Number(j.salaryMax).toLocaleString()} ({j.showSalary ? "shown on the careers page" : "internal only"})</div>}
          {j.approvedByName && <div className="tk-muted" style={{ fontSize: 12 }}>{j.status === "rejected" ? "Rejected" : "Decided"} by {j.approvedByName} on {when(j.decidedAt)}{j.approvalNote ? `: ${j.approvalNote}` : ""}</div>}
          <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
            {write && j.status !== "pending_approval" && <button type="button" className="tk-btn" onClick={() => { setF({ ...blankJob, ...j, salaryMin: j.salaryMin ?? "", salaryMax: j.salaryMax ?? "", closingDate: j.closingDate ?? "" }); window.scrollTo({ top: document.body.scrollHeight, behavior: "smooth" }); }}>Edit</button>}
            {write && (j.status === "draft" || j.status === "rejected") && <button type="button" className="tk-btn tk-btn-primary" disabled={act.isPending} onClick={() => act.mutate({ id: j.id, action: "submit" })}>Send for approval</button>}
            {approver && j.status === "pending_approval" && <><button type="button" className="tk-btn tk-btn-primary" disabled={act.isPending} onClick={() => decide(j, "approve")}>Approve</button><button type="button" className="tk-btn tk-btn-danger" disabled={act.isPending} onClick={() => decide(j, "reject")}>Reject</button></>}
            {write && (j.status === "approved" || j.status === "closed") && <button type="button" className="tk-btn tk-btn-primary" disabled={act.isPending} onClick={() => act.mutate({ id: j.id, action: "publish" })}>Publish on careers page</button>}
            {j.status === "open" && <CopyLink url={`${careersBase()}/${j.slug}`} label="Copy apply link" />}
            {write && (j.status === "open" || j.status === "approved") && <button type="button" className="tk-btn" disabled={act.isPending} onClick={() => window.confirm("Close this vacancy?") && act.mutate({ id: j.id, action: "close" })}>Close</button>}
          </div>
        </div>
      ))}
      {write && (
        <form className="tk-card tk-detail" style={{ display: "grid", gap: 6 }} onSubmit={(e) => { e.preventDefault(); save.mutate(); }}>
          <strong>{f.id ? "Edit vacancy" : "New vacancy"}</strong>
          {f.id && <span className="tk-muted" style={{ fontSize: 12 }}>Changing the title, department, type, positions or salary of an approved or open vacancy sends it for approval again and takes it off the careers page.</span>}
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
            <label>Title <input required value={f.title} onChange={set("title")} maxLength={120} /></label>
            <label>Department <input value={f.department} onChange={set("department")} maxLength={60} /></label>
            <label>Location <input value={f.location} onChange={set("location")} maxLength={80} /></label>
            <label>Type <select value={f.employmentType} onChange={set("employmentType")}>{Object.entries(TYPE).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>
            <label>Positions <input type="number" min={1} max={500} value={f.headcount} onChange={set("headcount")} style={{ width: 80 }} /></label>
            <label>Closing date <input type="date" value={f.closingDate} onChange={set("closingDate")} /></label>
          </div>
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "end" }}>
            <label>Salary from <input type="number" min={0} value={f.salaryMin} onChange={set("salaryMin")} style={{ width: 120 }} /></label>
            <label>to <input type="number" min={0} value={f.salaryMax} onChange={set("salaryMax")} style={{ width: 120 }} /></label>
            <label>Currency <input value={f.currency} onChange={set("currency")} maxLength={3} style={{ width: 60 }} /></label>
            <label><input type="checkbox" checked={f.showSalary} onChange={set("showSalary")} /> Show the range on the careers page</label>
          </div>
          <label>Assessment for this vacancy <select value={f.assessmentKey ?? ""} onChange={set("assessmentKey")}><option value="">Automatic (matched from the title and department)</option>{(lib.data ?? []).map((a: any) => <option key={a.key} value={a.key}>{a.title} · {a.durationMin} min</option>)}</select></label>
          <label>Job description <textarea required rows={5} value={f.description} onChange={set("description")} maxLength={8000} style={{ width: "100%" }} /></label>
          <label>Requirements <textarea rows={3} value={f.requirements} onChange={set("requirements")} maxLength={4000} style={{ width: "100%" }} /></label>
          <div style={{ display: "flex", gap: 8 }}><button type="submit" className="tk-btn tk-btn-primary" disabled={save.isPending}>{f.id ? "Save changes" : "Create vacancy"}</button>{f.id && <button type="button" className="tk-btn" onClick={() => setF(blankJob)}>Cancel</button>}</div>
          {msg && <span>{msg}</span>}<Err m={save} />
        </form>
      )}
    </div>
  );
}

const STAGE_DOT: Record<string, string> = {
  new_application: "#64748b",
  cv_screening: "#06b6d4",
  shortlisted: "#3b82f6",
  hr_interview: "#f59e0b",
  technical_interview: "#8b5cf6",
  management_interview: "#a855f7",
  final_selection: "#6366f1",
  offer_letter: "#0ea5e9",
  offer_accepted: "#10b981",
  background_verification: "#14b8a6",
  hired: "#16a34a",
  offer_declined: "#f97316",
  rejected: "#dc2626",
  talent_pool: "#6b7280",
};

const EXTERNAL_MILESTONES = new Set(["new_application", "shortlisted", "hr_interview", "technical_interview", "offer_letter", "offer_accepted", "hired"]);

function relativeAge(iso?: string): string {
  if (!iso) return "—";
  const mins = Math.max(0, Math.round((Date.now() - Date.parse(iso)) / 60000));
  if (mins < 60) return `${mins}m`;
  const hrs = Math.round(mins / 60);
  if (hrs < 24) return `${hrs}h`;
  return `${Math.round(hrs / 24)}d`;
}

function Pipeline({ write, onOpen, onGoJobs, onGoCandidates }: any) {
  const [selectedJobId, setSelectedJobId] = useState<string>("");
  const [vacSearch, setVacSearch] = useState("");
  const [subTab, setSubTab] = useState<"profile" | "candidates" | "recruitment" | "activities" | "careersite" | "documents">("recruitment");
  const [stageMode, setStageMode] = useState<"internal" | "external">("internal");
  const [activeMenuId, setActiveMenuId] = useState<number | null>(null);
  const [showActivityDrawer, setShowActivityDrawer] = useState(false);
  const [movePrompt, setMovePrompt] = useState<{ appId: number; name: string; toKey: string; toLabel: string } | null>(null);
  const [moveReason, setMoveReason] = useState("");
  const [applyModal, setApplyModal] = useState(false);
  const [applyCandId, setApplyCandId] = useState("");
  const [applyJobId, setApplyJobId] = useState("");
  const [activityCandidateId, setActivityCandidateId] = useState("");
  const [activityModal, setActivityModal] = useState<string | null>(null);
  const [activityNote, setActivityNote] = useState("");
  const [notice, setNotice] = useState<{ tone: "ok" | "err"; text: string } | null>(null);

  const jobsQ = useQuery({ queryKey: ["rc-jobs"], queryFn: () => apiFetch<any[]>("/recruitment/jobs") });
  const pipeQ = useQuery({ queryKey: ["rc-pipeline", selectedJobId], queryFn: () => apiFetch<any[]>(`/recruitment/pipeline${selectedJobId ? `?jobId=${selectedJobId}` : ""}`) });
  const candsQ = useQuery({ queryKey: ["rc-candidates", selectedJobId], queryFn: () => apiFetch<any[]>(`/recruitment/candidates${selectedJobId ? `?jobId=${selectedJobId}` : ""}`) });
  const allCandsQ = useQuery({ queryKey: ["rc-candidates", "all"], queryFn: () => apiFetch<any[]>("/recruitment/candidates"), enabled: applyModal || showActivityDrawer });
  const auditQ = useQuery({ queryKey: ["rc-audit"], queryFn: () => apiFetch<any[]>("/recruitment/audit"), enabled: subTab === "activities" });
  const docsQ = useQuery({ queryKey: ["rc-docs"], queryFn: () => apiFetch<any[]>("/recruitment/documents"), enabled: subTab === "documents" });
  const refresh = useRefresh();

  const moveMut = useMutation({
    mutationFn: ({ appId, stage, reason }: { appId: number; stage: string; reason: string }) =>
      post(`/recruitment/applications/${appId}/move`, { stage, reason }),
    onSuccess: () => {
      setNotice({ tone: "ok", text: "Stage updated." });
      setMovePrompt(null);
      setMoveReason("");
      setActiveMenuId(null);
      refresh();
    },
    onError: (e: any) => setNotice({ tone: "err", text: e?.message || "Could not move candidate." }),
  });

  const inviteMut = useMutation({
    mutationFn: ({ appId }: { appId: number }) =>
      post("/recruitment/assessments/invite", { applicationIds: [appId], deliver: "manual" }),
    onSuccess: (r: any) => {
      const first = r?.results?.[0];
      if (first?.ok) {
        setNotice({ tone: "ok", text: first.link ? `Assessment link created: ${first.link}` : first.message || "Assessment link created." });
      } else {
        setNotice({ tone: "err", text: first?.message || "Could not create assessment invite." });
      }
      setActiveMenuId(null);
      refresh();
    },
    onError: (e: any) => setNotice({ tone: "err", text: e?.message || "Assessment invite failed." }),
  });

  const applyMut = useMutation({
    mutationFn: () => post("/recruitment/applications", { candidateId: Number(applyCandId), jobId: Number(applyJobId) }),
    onSuccess: () => {
      setNotice({ tone: "ok", text: "Candidate added to vacancy pipeline." });
      setApplyModal(false);
      setApplyCandId("");
      setApplyJobId("");
      refresh();
    },
    onError: (e: any) => setNotice({ tone: "err", text: e?.message || "Could not create application." }),
  });

  const noteMut = useMutation({
    mutationFn: () => post(`/recruitment/candidates/${Number(activityCandidateId)}/notes`, { text: `[${activityModal || "Note"}] ${activityNote.trim()}` }),
    onSuccess: () => {
      setNotice({ tone: "ok", text: `${activityModal || "Activity"} recorded on candidate profile.` });
      setActivityModal(null);
      setActivityNote("");
      refresh();
    },
    onError: (e: any) => setNotice({ tone: "err", text: e?.message || "Could not save activity note." }),
  });

  const serverJobs = jobsQ.data ?? [];
  const filteredVacancies = serverJobs.filter((j: any) =>
    !vacSearch ||
    String(j.title ?? "").toLowerCase().includes(vacSearch.toLowerCase()) ||
    String(j.department ?? "").toLowerCase().includes(vacSearch.toLowerCase()) ||
    String(j.location ?? "").toLowerCase().includes(vacSearch.toLowerCase())
  );
  const activeVacancy = selectedJobId ? serverJobs.find((j: any) => String(j.id) === selectedJobId) : null;

  const allColumns = pipeQ.data ?? [];
  const visibleColumns = stageMode === "external"
    ? allColumns.filter((c: any) => EXTERNAL_MILESTONES.has(c.key))
    : allColumns;

  const totalAppsInBoard = allColumns.reduce((n: number, c: any) => n + (c.items?.length ?? 0), 0);

  const ACTIVITIES = [
    { key: "note", label: "General Note", color: "#3b82f6" },
    { key: "cv_screening", label: "CV Screening Note", color: "#06b6d4" },
    { key: "hr_interview", label: "HR Screen Feedback", color: "#f59e0b" },
    { key: "technical_interview", label: "Technical Feedback", color: "#8b5cf6" },
    { key: "reference_check", label: "Reference Follow-up", color: "#10b981" },
  ];

  const handleStageSelect = (app: any, stage: any) => {
    setActiveMenuId(null);
    const needsPrompt =
      ["rejected", "offer_declined", "talent_pool", "offer_accepted"].includes(stage.key) ||
      stage.terminal ||
      stage.key === "hired";
    if (needsPrompt) {
      setMovePrompt({ appId: app.id, name: app.name, toKey: stage.key, toLabel: stage.label });
      setMoveReason("");
      return;
    }
    moveMut.mutate({ appId: app.id, stage: stage.key, reason: "Updated from pipeline board" });
  };

  return (
    <div className="flex flex-col lg:flex-row gap-4 min-h-[640px] rounded-2xl bg-card border border-border overflow-hidden">
      {/* 1. Left Vacancy Sidebar */}
      <div className="w-full lg:w-72 flex-shrink-0 border-b lg:border-b-0 lg:border-r border-border bg-muted/20 flex flex-col p-4 space-y-3">
        <div className="flex items-center justify-between">
          <span className="text-xs font-semibold text-foreground flex items-center gap-1.5">
            <Briefcase size={14} className="text-primary" /> Vacancies
          </span>
          <span className="text-[11px] text-muted-foreground tabular-nums">{serverJobs.length} total</span>
        </div>

        <div className="relative">
          <Search size={13} className="absolute left-3 top-2.5 text-muted-foreground" />
          <input
            value={vacSearch}
            onChange={(e) => setVacSearch(e.target.value)}
            placeholder="Filter vacancies…"
            className="w-full text-xs bg-background border border-border rounded-lg pl-8 pr-3 py-1.5 font-medium outline-none focus:border-primary"
          />
        </div>

        <div className="flex-1 space-y-2 overflow-y-auto max-h-[520px] pr-1">
          <button
            type="button"
            onClick={() => setSelectedJobId("")}
            className={`w-full text-left p-3 rounded-xl border transition-colors ${
              selectedJobId === ""
                ? "bg-background border-primary ring-1 ring-primary/30"
                : "bg-background/60 border-border hover:bg-background"
            }`}
          >
            <div className="flex items-center justify-between">
              <span className="font-semibold text-xs text-foreground">All vacancies</span>
              <span className="text-[11px] font-mono text-muted-foreground tabular-nums">{totalAppsInBoard}</span>
            </div>
            <div className="text-[11px] text-muted-foreground mt-0.5">Combined recruitment pipeline</div>
          </button>

          {jobsQ.isLoading && <div className="text-xs text-muted-foreground py-2">Loading vacancies…</div>}
          {!jobsQ.isLoading && filteredVacancies.length === 0 && (
            <div className="p-3 rounded-xl border border-dashed border-border text-xs text-muted-foreground">
              No vacancies found. Create and open one on the Vacancies tab.
            </div>
          )}

          {filteredVacancies.map((v: any) => {
            const isSelected = String(v.id) === selectedJobId;
            return (
              <button
                key={v.id}
                type="button"
                onClick={() => setSelectedJobId(String(v.id))}
                className={`w-full text-left p-3 rounded-xl border transition-colors ${
                  isSelected
                    ? "bg-background border-primary ring-1 ring-primary/30"
                    : "bg-background/60 border-border hover:bg-background"
                }`}
              >
                <div className="font-semibold text-xs text-foreground leading-snug">{v.title}</div>
                <div className="text-[11px] text-muted-foreground mt-0.5">
                  {[v.department || "No department", v.location || "Unspecified"].join(" · ")}
                </div>
                <div className="flex items-center justify-between gap-2 mt-2 text-[11px] text-muted-foreground tabular-nums">
                  <span>{JSTATUS[v.status as keyof typeof JSTATUS]?.[0] ?? v.status} · {TYPE[v.employmentType as keyof typeof TYPE] ?? v.employmentType}</span>
                  <span className="flex items-center gap-1 font-semibold text-foreground">
                    <Users size={11} /> {v.applications ?? 0}
                  </span>
                </div>
              </button>
            );
          })}
        </div>

        {write && (
          <button
            type="button"
            onClick={() => onGoJobs?.()}
            className="w-full py-2 px-3 rounded-xl border border-dashed border-border hover:border-primary bg-background/60 text-xs font-semibold text-primary flex items-center justify-center gap-1.5 whitespace-nowrap shrink-0"
          >
            <Plus size={14} /> Manage vacancies
          </button>
        )}
      </div>

      {/* 2. Main Center Workspace */}
      <div className="flex-1 flex flex-col min-w-0 bg-background/40">
        {/* Top Active Header */}
        <div className="p-4 border-b border-border flex flex-col md:flex-row md:items-center justify-between gap-3 bg-card">
          <div>
            <div className="flex items-center gap-2">
              <h2 className="text-base font-semibold text-foreground">
                {activeVacancy ? activeVacancy.title : "All Open & Historical Vacancies"}
              </h2>
              {activeVacancy && <Pill s={activeVacancy.status} />}
            </div>
            <p className="text-xs text-muted-foreground">
              {activeVacancy
                ? `${activeVacancy.department || "General"} · ${activeVacancy.location || "Any location"} · ${activeVacancy.headcount} position${activeVacancy.headcount > 1 ? "s" : ""}`
                : `${serverJobs.filter((j: any) => j.status === "open").length} open vacancies · ${totalAppsInBoard} active/archived application${totalAppsInBoard === 1 ? "" : "s"}`}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {write && (
              <button
                type="button"
                onClick={() => setShowActivityDrawer(!showActivityDrawer)}
                className="px-3 py-1.5 rounded-lg border border-border bg-background hover:bg-muted text-xs font-medium text-foreground flex items-center gap-1.5 whitespace-nowrap shrink-0"
              >
                <Activity size={13} className="text-primary" />
                {showActivityDrawer ? "Hide notes" : "Log note"}
              </button>
            )}
            {write && (
              <button
                type="button"
                onClick={() => {
                  setApplyJobId(selectedJobId || "");
                  setApplyModal(true);
                }}
                className="px-3 py-1.5 rounded-lg bg-primary text-primary-foreground text-xs font-medium hover:brightness-95 whitespace-nowrap shrink-0"
              >
                + Add to pipeline
              </button>
            )}
          </div>
        </div>

        {/* Inline Notice Banner */}
        {notice && (
          <div
            role={notice.tone === "err" ? "alert" : "status"}
            className={`mx-4 mt-3 px-3 py-2 rounded-lg text-xs flex items-center justify-between gap-2 border ${
              notice.tone === "err"
                ? "bg-rose-50 dark:bg-rose-950/30 border-rose-200 dark:border-rose-800 text-rose-700 dark:text-rose-300"
                : "bg-emerald-50 dark:bg-emerald-950/30 border-emerald-200 dark:border-emerald-800 text-emerald-700 dark:text-emerald-300"
            }`}
          >
            <span className="break-all">{notice.text}</span>
            <button type="button" onClick={() => setNotice(null)} className="p-0.5 hover:opacity-75 shrink-0">
              <X size={13} />
            </button>
          </div>
        )}

        {/* Sub-navigation tabs & Stage Filter Switcher */}
        <div className="px-4 py-2 border-b border-border flex flex-wrap items-center justify-between gap-3 bg-muted/10 text-xs">
          <div className="flex items-center gap-1 overflow-x-auto py-1">
            {[
              ["profile", "Profile"],
              ["candidates", "Candidates"],
              ["recruitment", "Pipeline board"],
              ["activities", "Activities"],
              ["careersite", "Career site"],
              ["documents", "Documents"],
            ].map(([k, label]) => (
              <button
                key={k}
                type="button"
                onClick={() => setSubTab(k as any)}
                className={`px-3 py-1.5 rounded-lg font-medium whitespace-nowrap shrink-0 transition-colors ${
                  subTab === k
                    ? "bg-card border border-border text-foreground"
                    : "text-muted-foreground hover:text-foreground"
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          {subTab === "recruitment" && (
            <div className="flex items-center p-0.5 rounded-lg bg-muted/60 border border-border text-xs">
              <button
                type="button"
                onClick={() => setStageMode("internal")}
                className={`px-3 py-1 rounded-md font-medium whitespace-nowrap shrink-0 ${
                  stageMode === "internal" ? "bg-card text-foreground shadow-2xs" : "text-muted-foreground hover:text-foreground"
                }`}
              >
                Internal stages
              </button>
              <button
                type="button"
                onClick={() => setStageMode("external")}
                className={`px-3 py-1 rounded-md font-medium whitespace-nowrap shrink-0 ${
                  stageMode === "external" ? "bg-card text-foreground shadow-2xs" : "text-muted-foreground hover:text-foreground"
                }`}
              >
                Core milestones
              </button>
            </div>
          )}
        </div>

        {/* Tab Bodies */}
        {subTab === "recruitment" && (
          pipeQ.isLoading ? (
            <div className="p-8 flex items-center gap-2 text-xs text-muted-foreground">
              <Loader2 className="animate-spin" size={16} /> Loading pipeline stages…
            </div>
          ) : (
            <div className="flex-1 p-4 overflow-x-auto flex gap-4 min-h-[480px]">
              {visibleColumns.map((st: any) => {
                const stageCards = st.items ?? [];
                const dotColor = STAGE_DOT[st.key] ?? "#64748b";
                return (
                  <div
                    key={st.key}
                    className="w-72 flex-shrink-0 flex flex-col rounded-2xl bg-muted/30 border border-border p-3 space-y-3"
                  >
                    <div className="flex items-center justify-between pb-1">
                      <div className="flex items-center gap-2">
                        <span className="w-2.5 h-2.5 rounded-full shrink-0" style={{ backgroundColor: dotColor }} />
                        <span className="font-semibold text-xs text-foreground">{st.label}</span>
                      </div>
                      <span className="text-[11px] font-mono font-semibold text-muted-foreground tabular-nums">
                        {stageCards.length}
                      </span>
                    </div>

                    <div className="flex-1 space-y-2.5 overflow-y-auto max-h-[460px] pr-0.5">
                      {stageCards.map((c: any) => {
                        const menuOpen = activeMenuId === c.id;
                        return (
                          <div
                            key={c.id}
                            className="p-3 rounded-xl bg-card border border-border hover:border-primary/40 transition-colors relative"
                          >
                            <div className="flex items-start justify-between gap-2">
                              <button
                                type="button"
                                onClick={() => onOpen?.(c.candidateId)}
                                className="text-left flex-1 min-w-0"
                              >
                                <div className="font-semibold text-xs text-foreground hover:text-primary truncate">
                                  {c.name}
                                </div>
                                <div className="text-[11px] text-muted-foreground truncate mt-0.5">
                                  {c.job || "Vacancy"} · {c.reference}
                                </div>
                              </button>

                              {write && (
                                <div className="relative">
                                  <button
                                    type="button"
                                    aria-label={`Actions for ${c.name}`}
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      setActiveMenuId(menuOpen ? null : c.id);
                                    }}
                                    className="p-1 rounded-md hover:bg-muted text-muted-foreground hover:text-foreground"
                                  >
                                    <MoreVertical size={13} />
                                  </button>

                                  {menuOpen && (
                                    <div className="absolute right-0 top-6 z-30 w-56 rounded-xl bg-popover border border-border shadow-xl p-1.5 text-xs space-y-0.5 max-h-80 overflow-y-auto">
                                      <div className="px-2.5 py-1 text-[11px] font-semibold text-muted-foreground">
                                        Move Stage
                                      </div>
                                      {allColumns.map((target: any) => (
                                        <button
                                          key={target.key}
                                          type="button"
                                          disabled={target.key === st.key || moveMut.isPending}
                                          onClick={() => handleStageSelect(c, target)}
                                          className="w-full text-left px-2.5 py-1.5 rounded-lg hover:bg-muted flex items-center justify-between text-foreground disabled:opacity-50"
                                        >
                                          <span className="flex items-center gap-1.5 truncate">
                                            <span className="w-2 h-2 rounded-full shrink-0" style={{ backgroundColor: STAGE_DOT[target.key] ?? "#64748b" }} />
                                            <span className="truncate">{target.label}</span>
                                          </span>
                                          {target.key === st.key && <Check size={12} className="text-primary shrink-0" />}
                                        </button>
                                      ))}
                                      <div className="border-t border-border my-1" />
                                      <button
                                        type="button"
                                        disabled={inviteMut.isPending}
                                        onClick={() => inviteMut.mutate({ appId: c.id })}
                                        className="w-full text-left px-2.5 py-1.5 rounded-lg hover:bg-muted text-foreground flex items-center gap-1.5"
                                      >
                                        <Send size={12} /> Create assessment link
                                      </button>
                                    </div>
                                  )}
                                </div>
                              )}
                            </div>

                            <div className="flex items-center justify-between mt-2.5 pt-2 border-t border-border/50 text-[10px] text-muted-foreground tabular-nums">
                              <span>Applied {new Date(c.appliedAt).toLocaleDateString()}</span>
                              <span className="font-mono">{relativeAge(c.stageUpdatedAt)} in stage</span>
                            </div>
                          </div>
                        );
                      })}

                      {stageCards.length === 0 && (
                        <div className="p-6 text-center border border-dashed border-border rounded-xl text-[11px] text-muted-foreground">
                          No candidates in {st.label}
                        </div>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )
        )}

        {subTab === "profile" && (
          <div className="p-5 space-y-4 text-xs">
            {!activeVacancy ? (
              <div className="p-6 rounded-xl border border-dashed border-border text-center text-muted-foreground space-y-2">
                <p>Select a specific vacancy from the left panel to inspect its description, requirements, and compensation metadata.</p>
              </div>
            ) : (
              <div className="p-5 rounded-xl bg-card border border-border space-y-3">
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <h3 className="text-base font-semibold text-foreground">{activeVacancy.title}</h3>
                  <Pill s={activeVacancy.status} />
                </div>
                <div className="text-muted-foreground">
                  {[activeVacancy.department, TYPE[activeVacancy.employmentType as keyof typeof TYPE], activeVacancy.location, `${activeVacancy.headcount} position${activeVacancy.headcount > 1 ? "s" : ""}`].filter(Boolean).join(" · ")}
                </div>
                {activeVacancy.salaryMin != null && (
                  <div className="tabular-nums">
                    <strong>Salary range:</strong> {activeVacancy.currency} {Number(activeVacancy.salaryMin).toLocaleString()} – {Number(activeVacancy.salaryMax).toLocaleString()} ({activeVacancy.showSalary ? "Public" : "Internal only"})
                  </div>
                )}
                {activeVacancy.closingDate && (
                  <div><strong>Closing date:</strong> {activeVacancy.closingDate}</div>
                )}
                <div>
                  <strong>Description</strong>
                  <p className="mt-1 whitespace-pre-wrap text-muted-foreground">{activeVacancy.description}</p>
                </div>
                {activeVacancy.requirements && (
                  <div>
                    <strong>Requirements</strong>
                    <p className="mt-1 whitespace-pre-wrap text-muted-foreground">{activeVacancy.requirements}</p>
                  </div>
                )}
              </div>
            )}
          </div>
        )}

        {subTab === "candidates" && (
          <div className="p-5 space-y-3 text-xs">
            <div className="flex items-center justify-between">
              <span className="font-semibold text-foreground">
                {activeVacancy ? `Candidates for ${activeVacancy.title}` : "All candidates"} ({(candsQ.data ?? []).length})
              </span>
              {write && (
                <button type="button" onClick={() => onGoCandidates?.()} className="tk-btn">
                  Open full Profiles directory
                </button>
              )}
            </div>
            {candsQ.isLoading ? (
              <Loader2 className="animate-spin" size={16} />
            ) : (candsQ.data ?? []).length === 0 ? (
              <p className="text-muted-foreground">No candidates linked to this view yet.</p>
            ) : (
              <div className="space-y-2">
                {(candsQ.data ?? []).map((c: any) => (
                  <button
                    key={c.id}
                    type="button"
                    onClick={() => onOpen?.(c.id)}
                    className="w-full text-left p-3 rounded-xl bg-card border border-border hover:border-primary/40 flex items-center justify-between gap-3"
                  >
                    <div>
                      <div className="font-semibold text-foreground">{c.name}</div>
                      <div className="text-muted-foreground">{[c.email, c.phone, c.location].filter(Boolean).join(" · ")}</div>
                    </div>
                    <span className="text-muted-foreground whitespace-nowrap shrink-0">
                      {c.latestStage ? c.latestStage.replace(/_/g, " ") : "No application"}
                    </span>
                  </button>
                ))}
              </div>
            )}
          </div>
        )}

        {subTab === "activities" && (
          <div className="p-5 space-y-2 text-xs">
            <h3 className="font-semibold text-foreground">Recent Recruitment Activity</h3>
            {auditQ.isLoading ? (
              <Loader2 className="animate-spin" size={16} />
            ) : (auditQ.data ?? []).length === 0 ? (
              <p className="text-muted-foreground">No recruitment actions recorded yet.</p>
            ) : (
              <div className="divide-y divide-border rounded-xl border border-border bg-card">
                {(auditQ.data ?? []).slice(0, 40).map((a: any) => (
                  <div key={a.id} className="px-3 py-2 flex items-center justify-between gap-2">
                    <span><strong>{a.by}</strong> ({a.role}) · {String(a.action).replace(/-/g, " ")}</span>
                    <span className="text-muted-foreground tabular-nums whitespace-nowrap shrink-0">{when(a.at)}</span>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {subTab === "careersite" && (
          <div className="p-5 space-y-3 text-xs">
            <div className="p-4 rounded-xl bg-card border border-border space-y-2">
              <strong>Public Careers Portal</strong>
              <div className="flex items-center gap-2 flex-wrap">
                <a href={careersBase()} target="_blank" rel="noopener noreferrer" className="text-primary hover:underline flex items-center gap-1">
                  {careersBase()} <ExternalLink size={12} />
                </a>
                <CopyLink url={careersBase()} label="Copy careers link" />
              </div>
              {activeVacancy && activeVacancy.status === "open" && (
                <div className="pt-2 border-t border-border space-y-1">
                  <div className="font-medium">Direct Apply Link for {activeVacancy.title}:</div>
                  <div className="flex items-center gap-2 flex-wrap">
                    <a href={`${careersBase()}/${activeVacancy.slug}`} target="_blank" rel="noopener noreferrer" className="text-primary hover:underline flex items-center gap-1">
                      {`${careersBase()}/${activeVacancy.slug}`} <ExternalLink size={12} />
                    </a>
                    <CopyLink url={`${careersBase()}/${activeVacancy.slug}`} label="Copy apply link" />
                  </div>
                </div>
              )}
            </div>
          </div>
        )}

        {subTab === "documents" && (
          <div className="p-5 space-y-2 text-xs">
            <h3 className="font-semibold text-foreground">Offer Letters &amp; Agreements</h3>
            {docsQ.isLoading ? (
              <Loader2 className="animate-spin" size={16} />
            ) : (docsQ.data ?? []).filter((d: any) => !selectedJobId || String(d.jobId) === selectedJobId).length === 0 ? (
              <p className="text-muted-foreground">No offer letters or agreements drafted for this selection yet.</p>
            ) : (
              <div className="space-y-2">
                {(docsQ.data ?? [])
                  .filter((d: any) => !selectedJobId || String(d.jobId) === selectedJobId)
                  .map((d: any) => (
                    <div key={d.id} className="p-3 rounded-xl bg-card border border-border flex items-center justify-between gap-2">
                      <div>
                        <div className="font-semibold text-foreground flex items-center gap-1.5">
                          <FileText size={13} /> {d.kindLabel}: {d.candidate}
                        </div>
                        <div className="text-muted-foreground">{d.job} · {d.reference} · v{d.version}</div>
                      </div>
                      <span className="font-medium text-foreground">{d.status}</span>
                    </div>
                  ))}
              </div>
            )}
          </div>
        )}
      </div>

      {/* 3. Optional Candidate Note Drawer */}
      {showActivityDrawer && write && (
        <div className="w-full lg:w-64 flex-shrink-0 border-t lg:border-t-0 lg:border-l border-border bg-card p-4 flex flex-col space-y-3">
          <div className="flex items-center justify-between pb-2 border-b border-border">
            <h3 className="text-xs font-semibold text-foreground">Record Note</h3>
            <button type="button" onClick={() => setShowActivityDrawer(false)} className="p-1 rounded-md text-muted-foreground hover:text-foreground hover:bg-muted">
              <X size={14} />
            </button>
          </div>
          <div className="space-y-1.5">
            {ACTIVITIES.map((act) => (
              <button
                key={act.key}
                type="button"
                onClick={() => setActivityModal(act.label)}
                className="w-full px-3 py-2 rounded-lg border border-border hover:border-primary/40 bg-muted/20 hover:bg-muted/50 text-xs font-medium text-foreground flex items-center gap-2 text-left"
              >
                <span className="w-2 h-2 rounded-full shrink-0" style={{ backgroundColor: act.color }} />
                <span>{act.label}</span>
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Stage Move Reason Modal */}
      {movePrompt && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
          <div className="w-full max-w-md rounded-2xl bg-card border border-border p-5 shadow-xl space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold text-foreground">Move {movePrompt.name} to {movePrompt.toLabel}</h3>
              <button type="button" onClick={() => setMovePrompt(null)} className="p-1 text-muted-foreground hover:text-foreground">
                <X size={15} />
              </button>
            </div>
            <p className="text-xs text-muted-foreground">
              Enter the confirmation details or reason required for this stage transition (minimum 3 characters).
            </p>
            <textarea
              rows={3}
              value={moveReason}
              onChange={(e) => setMoveReason(e.target.value)}
              placeholder="Write confirmation or reason…"
              className="w-full text-xs p-2.5 rounded-lg bg-muted/40 border border-border outline-none focus:border-primary text-foreground"
            />
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setMovePrompt(null)} className="px-3 py-1.5 rounded-lg text-xs font-medium text-muted-foreground hover:bg-muted">
                Cancel
              </button>
              <button
                type="button"
                disabled={moveReason.trim().length < 3 || moveMut.isPending}
                onClick={() => moveMut.mutate({ appId: movePrompt.appId, stage: movePrompt.toKey, reason: moveReason.trim() })}
                className="px-3 py-1.5 rounded-lg text-xs font-medium bg-primary text-primary-foreground disabled:opacity-50"
              >
                Confirm move
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Add Candidate to Pipeline Modal */}
      {applyModal && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
          <div className="w-full max-w-md rounded-2xl bg-card border border-border p-5 shadow-xl space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold text-foreground">Add Candidate to Vacancy Pipeline</h3>
              <button type="button" onClick={() => setApplyModal(false)} className="p-1 text-muted-foreground hover:text-foreground">
                <X size={15} />
              </button>
            </div>
            <div className="space-y-2 text-xs">
              <label className="block space-y-1">
                <span className="font-medium text-foreground">Candidate</span>
                <select value={applyCandId} onChange={(e) => setApplyCandId(e.target.value)} className="w-full p-2 rounded-lg border border-border bg-background text-foreground">
                  <option value="">Choose candidate…</option>
                  {(allCandsQ.data ?? []).map((c: any) => (
                    <option key={c.id} value={c.id}>{c.name} {c.email ? `(${c.email})` : ""}</option>
                  ))}
                </select>
              </label>
              <label className="block space-y-1">
                <span className="font-medium text-foreground">Approved / Open Vacancy</span>
                <select value={applyJobId} onChange={(e) => setApplyJobId(e.target.value)} className="w-full p-2 rounded-lg border border-border bg-background text-foreground">
                  <option value="">Choose vacancy…</option>
                  {serverJobs.filter((j: any) => j.status === "open" || j.status === "approved").map((j: any) => (
                    <option key={j.id} value={j.id}>{j.title}</option>
                  ))}
                </select>
              </label>
            </div>
            <div className="flex justify-between items-center pt-1">
              <button type="button" onClick={() => { setApplyModal(false); onGoCandidates?.(); }} className="text-xs text-primary hover:underline">
                Create new candidate profile
              </button>
              <div className="flex gap-2">
                <button type="button" onClick={() => setApplyModal(false)} className="px-3 py-1.5 rounded-lg text-xs font-medium text-muted-foreground hover:bg-muted">
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={!applyCandId || !applyJobId || applyMut.isPending}
                  onClick={() => applyMut.mutate()}
                  className="px-3 py-1.5 rounded-lg text-xs font-medium bg-primary text-primary-foreground disabled:opacity-50"
                >
                  Add to pipeline
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Candidate Activity Note Dialog */}
      {activityModal && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
          <div className="w-full max-w-md rounded-2xl bg-card border border-border p-5 shadow-xl space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold text-foreground">Record {activityModal}</h3>
              <button type="button" onClick={() => setActivityModal(null)} className="p-1 text-muted-foreground hover:text-foreground">
                <X size={15} />
              </button>
            </div>
            <label className="block space-y-1 text-xs">
              <span className="font-medium text-foreground">Candidate</span>
              <select
                value={activityCandidateId}
                onChange={(e) => setActivityCandidateId(e.target.value)}
                className="w-full p-2 rounded-lg border border-border bg-background text-foreground"
              >
                <option value="">Choose candidate…</option>
                {(allCandsQ.data ?? []).map((c: any) => (
                  <option key={c.id} value={c.id}>{c.name}</option>
                ))}
              </select>
            </label>
            <textarea
              rows={4}
              value={activityNote}
              onChange={(e) => setActivityNote(e.target.value)}
              placeholder="Enter activity description, feedback, or interview outcome…"
              className="w-full text-xs p-2.5 rounded-lg bg-muted/40 border border-border outline-none focus:border-primary text-foreground"
            />
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setActivityModal(null)} className="px-3 py-1.5 rounded-lg text-xs font-medium text-muted-foreground hover:bg-muted">
                Cancel
              </button>
              <button
                type="button"
                disabled={!activityCandidateId || activityNote.trim().length < 2 || noteMut.isPending}
                onClick={() => noteMut.mutate()}
                className="px-3 py-1.5 rounded-lg text-xs font-medium bg-primary text-primary-foreground disabled:opacity-50"
              >
                Save note
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

const blankC = { name: "", email: "", phone: "", location: "", headline: "", currentCompany: "", experienceYears: "", skills: "", qualifications: "", summary: "", source: "manual_import", tags: "", linkedin: "", jobId: "" };
function Candidates({ write, onOpen }: any) {
  const [flt, setFlt] = useState({ q: "", source: "", stage: "", pool: "" });
  const qs = new URLSearchParams(Object.entries(flt).filter(([, v]) => v)).toString();
  const q = useQuery({ queryKey: ["rc-candidates", qs], queryFn: () => apiFetch<any[]>(`/recruitment/candidates${qs ? `?${qs}` : ""}`) });
  const cfg = useQuery({ queryKey: ["rc-config"], queryFn: () => apiFetch<any>("/recruitment/config") });
  const jobs = useQuery({ queryKey: ["rc-jobs"], queryFn: () => apiFetch<any[]>("/recruitment/jobs") });
  const refresh = useRefresh();
  const [f, setF] = useState<any>(blankC);
  const [cv, setCv] = useState<any>(null);
  const [paste, setPaste] = useState("");
  const [dups, setDups] = useState<any[] | null>(null);
  const [info, setInfo] = useState("");
  const [showForm, setShowForm] = useState(false);
  const set = (k: string) => (e: any) => setF({ ...f, [k]: e.target.value });
  const body = (confirmNew: boolean) => ({ ...f, tags: f.tags, links: f.linkedin ? [{ platform: "linkedin", url: f.linkedin }] : [], cv, confirmNew });
  const saveIt = async (confirmNew: boolean) => {
    const r = await post("/recruitment/candidates", body(confirmNew));
    if (f.jobId) await post("/recruitment/applications", { candidateId: r.id, jobId: Number(f.jobId) }).catch((e) => setInfo(`Saved, but the application was not created: ${e.message}`));
    return r;
  };
  const check = useMutation({ mutationFn: async () => { const d = await post("/recruitment/duplicates", f); if (d.length) { setDups(d); return null; } return saveIt(false); }, onSuccess: (r) => { if (r) { setF(blankC); setCv(null); setPaste(""); setDups(null); setShowForm(false); refresh(); } } });
  const force = useMutation({ mutationFn: () => saveIt(true), onSuccess: () => { setF(blankC); setCv(null); setPaste(""); setDups(null); setShowForm(false); refresh(); } });
  const parse = useMutation({ mutationFn: () => post("/recruitment/parse", { text: paste }), onSuccess: (r) => { const s = r.suggestions; setF((x: any) => ({ ...x, name: x.name || s.name, email: x.email || s.email, phone: x.phone || s.phone, skills: x.skills || s.skills.join(", "), experienceYears: x.experienceYears || (s.experienceYears ?? ""), linkedin: x.linkedin || (s.links.find((l: any) => l.platform === "linkedin")?.url ?? "") })); setInfo(r.note); } });
  const list = q.data ?? [];
  return (
    <div style={{ display: "grid", gap: 10 }}>
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "end" }}>
        <label>Search <input value={flt.q} onChange={(e) => setFlt({ ...flt, q: e.target.value })} placeholder="Name, skill, tag, company…" /></label>
        <label>Source <select value={flt.source} onChange={(e) => setFlt({ ...flt, source: e.target.value })}><option value="">All</option>{Object.entries(SRC).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>
        <label>Stage <select value={flt.stage} onChange={(e) => setFlt({ ...flt, stage: e.target.value })}><option value="">All</option>{(cfg.data?.stages ?? []).filter((s: any) => s.enabled).map((s: any) => <option key={s.key} value={s.key}>{s.label}</option>)}</select></label>
        <label><input type="checkbox" checked={!!flt.pool} onChange={(e) => setFlt({ ...flt, pool: e.target.checked ? "1" : "" })} /> Talent pool only</label>
        {write && <button type="button" className="tk-btn tk-btn-primary" onClick={() => setShowForm(!showForm)}>{showForm ? "Close form" : "Add candidate"}</button>}
        {write && <button type="button" className="tk-btn" onClick={() => download("/recruitment/candidates.csv", "candidates.csv").catch((e) => setInfo(e.message))}>Export CSV</button>}
      </div>
      {info && <p className="tk-muted" style={{ margin: 0 }}>{info}</p>}
      {showForm && write && (
        <form className="tk-card tk-detail" style={{ display: "grid", gap: 6 }} onSubmit={(e) => { e.preventDefault(); setInfo(""); check.mutate(); }}>
          <strong>Add a candidate</strong>
          <label>Paste CV text to fill the form (optional) <textarea rows={3} value={paste} onChange={(e) => setPaste(e.target.value)} style={{ width: "100%" }} /></label>
          <div><button type="button" className="tk-btn" disabled={parse.isPending || paste.length < 20} onClick={() => parse.mutate()}>Read CV text</button> <span className="tk-muted" style={{ fontSize: 12 }}>Suggestions only: check every field.</span></div><Err m={parse} />
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
            <label>Name * <input required value={f.name} onChange={set("name")} maxLength={100} /></label>
            <label>Email <input type="email" value={f.email} onChange={set("email")} maxLength={160} /></label>
            <label>Phone <input value={f.phone} onChange={set("phone")} maxLength={30} /></label>
            <label>Location <input value={f.location} onChange={set("location")} maxLength={80} /></label>
            <label>Current company <input value={f.currentCompany} onChange={set("currentCompany")} maxLength={100} /></label>
            <label>Headline <input value={f.headline} onChange={set("headline")} maxLength={120} /></label>
            <label>Years of experience <input type="number" min={0} max={60} value={f.experienceYears} onChange={set("experienceYears")} style={{ width: 90 }} /></label>
            <label>Source <select value={f.source} onChange={set("source")}>{Object.entries(SRC).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>
          </div>
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
            <label>Skills (comma separated) <input value={f.skills} onChange={set("skills")} /></label>
            <label>Tags (comma separated) <input value={f.tags} onChange={set("tags")} /></label>
            <label>LinkedIn profile <input value={f.linkedin} onChange={set("linkedin")} placeholder="linkedin.com/in/…" /></label>
            <label>Apply to vacancy <select value={f.jobId} onChange={set("jobId")}><option value="">None</option>{(jobs.data ?? []).filter((j: any) => j.status === "open" || j.status === "approved").map((j: any) => <option key={j.id} value={j.id}>{j.title}</option>)}</select></label>
          </div>
          <label>Qualifications <textarea rows={2} value={f.qualifications} onChange={set("qualifications")} style={{ width: "100%" }} /></label>
          <label>Notes / summary <textarea rows={2} value={f.summary} onChange={set("summary")} style={{ width: "100%" }} /></label>
          <label>CV file (PDF, Word, text; up to 4 MB) <input type="file" accept=".pdf,.doc,.docx,.txt" onChange={async (e) => { const file = e.target.files?.[0]; setCv(file ? await readFile(file).catch(() => null) : null); }} /></label>
          {dups && (
            <div className="tk-card tk-detail" style={{ borderColor: "#d97706" }}>
              <strong>Already on file?</strong>
              {dups.map((d) => <div key={d.id}>{d.name || `#${d.id}`} — {d.reason}{d.exact ? "" : " (possible match)"} <button type="button" className="tk-btn" onClick={() => onOpen(d.id)}>Open</button></div>)}
              <button type="button" className="tk-btn tk-btn-danger" disabled={force.isPending} onClick={() => force.mutate()}>Save as a new candidate anyway</button>
            </div>
          )}
          <Err m={check} /><Err m={force} />
          <div><button type="submit" className="tk-btn tk-btn-primary" disabled={check.isPending}>Save candidate</button></div>
        </form>
      )}
      {q.isLoading && <Loader2 className="animate-spin" size={16} />}
      {q.data && list.length === 0 && <p className="tk-muted" style={{ margin: 0 }}>No candidates match. Candidates appear here when people apply on the careers page or when you add or import them.</p>}
      {list.map((c: any) => (
        <button key={c.id} type="button" className="tk-card tk-detail" style={{ textAlign: "left", display: "grid", gap: 2 }} onClick={() => onOpen(c.id)}>
          <span><strong>{c.name}</strong> {c.talentPool && <span className="tk-chip">Talent pool</span>} <span className="tk-muted" style={{ fontSize: 12 }}>{[c.headline || c.currentCompany, c.location].filter(Boolean).join(" · ")}</span></span>
          <span className="tk-muted" style={{ fontSize: 12 }}>{[c.email, c.phone].filter(Boolean).join(" · ")} · {SRC[c.source] ?? c.source}{c.latestStage ? ` · ${c.latestJob}: ${c.latestStage.replace(/_/g, " ")}` : " · no application yet"}</span>
          {c.skills.length > 0 && <span style={{ fontSize: 12 }}>{c.skills.slice(0, 8).join(", ")}</span>}
        </button>
      ))}
    </div>
  );
}

/** The full background a candidate gave on the careers page, for one application. */
function Background({ a }: any) {
  const b = a.background;
  const money = (v: any) => (v != null && v !== "" ? `${b.salaryCurrency} ${Number(v).toLocaleString()}` : "—");
  return (
    <div className="tk-card tk-detail" style={{ display: "grid", gap: 6 }}>
      <strong>Background given for {a.job}</strong>
      <div style={{ fontSize: 13 }}>{[b.address?.line, b.address?.city, b.address?.country].filter(Boolean).join(", ")}{b.nationality ? ` · ${b.nationality}` : ""}</div>
      <div><strong>Education</strong>{b.education.map((e: any, i: number) => <div key={i} style={{ fontSize: 13 }}>{e.degree} · {e.institute} · {[e.from, e.to].filter(Boolean).join(" – ")}{e.grade ? ` · ${e.grade}` : ""}</div>)}</div>
      <div><strong>Experience</strong>{b.fresher ? <div className="tk-muted" style={{ fontSize: 13 }}>Fresh graduate</div> : b.experience.map((e: any, i: number) => <div key={i} style={{ fontSize: 13 }}><b>{e.title}</b> at {e.employer} · {e.from} – {e.current ? "now" : e.to}{e.leaving ? ` · left: ${e.leaving}` : ""}{e.duties && <div className="tk-muted" style={{ whiteSpace: "pre-wrap" }}>{e.duties}</div>}</div>)}{b.calcYears != null && <div className="tk-muted" style={{ fontSize: 12 }}>About {b.calcYears} years from the dates entered (overlaps counted once)</div>}{b.gapNote && <div style={{ fontSize: 13 }}>Gap note: {b.gapNote}</div>}</div>
      {(b.skills?.length > 0 || b.certifications?.length > 0 || b.languages?.length > 0) && <div style={{ fontSize: 13 }}>{b.skills?.length > 0 && <div><b>Skills:</b> {b.skills.join(", ")}</div>}{b.certifications?.length > 0 && <div><b>Certifications:</b> {b.certifications.join(", ")}</div>}{b.languages?.length > 0 && <div><b>Languages:</b> {b.languages.join(", ")}</div>}</div>}
      <div style={{ fontSize: 13 }}>Current pay {money(b.currentSalary)} · expects {money(b.expectedSalary)} · notice {b.noticeDays ?? "—"} days · available {b.availableFrom || "—"} · {b.currentlyEmployed ? "employed now" : "not employed now"} · shifts {b.willingShifts ? "yes" : "no"} · relocate {b.willingRelocate ? "yes" : "no"}{b.heardFrom ? ` · heard via ${b.heardFrom}` : ""}{b.relativesNote ? ` · relatives: ${b.relativesNote}` : ""}</div>
      {b.references?.length > 0 && <div><strong>References</strong>{b.references.map((r: any, i: number) => <div key={i} style={{ fontSize: 13 }}>{r.name}{r.relation ? ` (${r.relation})` : ""}{r.company ? `, ${r.company}` : ""} · {r.contact} · {r.mayContact ? "agreed to be contacted" : "not yet agreed to be contacted"}</div>)}</div>}
    </div>
  );
}

function CandidateDetail({ id, write, onClose, onOpenAttempt }: any) {
  const q = useQuery({ queryKey: ["rc-candidate", id], queryFn: () => apiFetch<any>(`/recruitment/candidates/${id}`) });
  const tests = useQuery({ queryKey: ["rc-attempts-of", id], queryFn: () => apiFetch<any[]>(`/recruitment/attempts?candidateId=${id}`) });
  const cfg = useQuery({ queryKey: ["rc-config"], queryFn: () => apiFetch<any>("/recruitment/config") });
  const jobs = useQuery({ queryKey: ["rc-jobs"], queryFn: () => apiFetch<any[]>("/recruitment/jobs") });
  const people = useQuery({ queryKey: ["hr-employees"], queryFn: () => apiFetch<any[]>("/hr/employees"), enabled: write });
  const refresh = useRefresh();
  const [note, setNote] = useState(""); const [tags, setTags] = useState<string | null>(null);
  const [mv, setMv] = useState<any>({}); const [applyJob, setApplyJob] = useState("");
  const [err, setErr] = useState("");
  const run = async (fn: () => Promise<any>) => { setErr(""); try { await fn(); refresh(); } catch (e: any) { setErr(e?.message || "That did not work."); } };
  const c = q.data;
  if (q.isLoading) return <Loader2 className="animate-spin" size={16} />;
  if (!c) return <p className="tk-error">This candidate could not be loaded.</p>;
  const stages = (cfg.data?.stages ?? []).filter((s: any) => s.enabled);
  return (
    <div style={{ display: "grid", gap: 10 }}>
      <div><button type="button" className="tk-btn" onClick={onClose}>← Back</button></div>
      <div className="tk-card tk-detail" style={{ display: "grid", gap: 4 }}>
        <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}><h2 style={{ margin: 0 }}>{c.name}</h2>{c.talentPool && <span className="tk-chip">Talent pool</span>}</div>
        <div className="tk-muted">{[c.headline, c.currentCompany, c.location].filter(Boolean).join(" · ")}</div>
        <div>{[c.email, c.phone].filter(Boolean).join(" · ")} <span className="tk-muted">· Source: {SRC[c.source] ?? c.source}{c.experienceYears != null ? ` · ${c.experienceYears} yrs experience` : ""}</span></div>
        {c.links.length > 0 && <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>{c.links.map((l: any) => <a key={l.url} className="tk-btn" href={l.url} target="_blank" rel="noopener noreferrer">Open {l.platform} <ExternalLink size={12} style={{ verticalAlign: "-2px" }} /></a>)}</div>}
        {c.skills.length > 0 && <div><strong>Skills:</strong> {c.skills.join(", ")}</div>}
        {c.qualifications && <div style={{ whiteSpace: "pre-wrap" }}><strong>Qualifications:</strong> {c.qualifications}</div>}
        {c.summary && <div style={{ whiteSpace: "pre-wrap" }}><strong>Notes:</strong> {c.summary}</div>}
        <div style={{ display: "flex", gap: 6, flexWrap: "wrap", alignItems: "center" }}><strong>Tags:</strong> {c.tags.length ? c.tags.map((t: string) => <span key={t} className="tk-chip">{t}</span>) : <span className="tk-muted">none</span>}</div>
        {write && <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
          <input placeholder="Edit tags (comma separated)" value={tags ?? c.tags.join(", ")} onChange={(e) => setTags(e.target.value)} />
          <button type="button" className="tk-btn" onClick={() => run(() => post(`/recruitment/candidates/${id}`, { tags: tags ?? c.tags.join(", ") }, "PATCH"))}>Save tags</button>
          <button type="button" className="tk-btn" onClick={() => run(() => post(`/recruitment/candidates/${id}`, { talentPool: !c.talentPool }, "PATCH"))}>{c.talentPool ? "Remove from talent pool" : "Add to talent pool"}</button></div>}
      </div>
      {c.duplicates.length > 0 && <div className="tk-card tk-detail" style={{ borderColor: "#d97706" }}><strong>Possible duplicates on file</strong>{c.duplicates.map((d: any) => <div key={d.id}>Candidate #{d.id}: {d.reason}{d.exact ? "" : " (possible)"}</div>)}</div>}
      {(tests.data ?? []).length > 0 && (
        <div className="tk-card tk-detail" style={{ display: "grid", gap: 6 }}><strong>Assessments</strong>
          {tests.data.map((t: any) => <div key={t.id} style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}><button type="button" className="tk-btn" onClick={() => onOpenAttempt?.(t.id)}>{t.title}</button><AssessPill a={{ status: t.state === "submitted" || t.state === "timed_out" ? (t.waitingForMarking ? "pending_marking" : t.marks?.passed ? "passed" : "failed") : t.state, label: t.label, pct: t.marks?.pct ?? null, focusLost: t.focusLost }} /><span className="tk-muted" style={{ fontSize: 12 }}>invited {when(t.invitedAt)}</span></div>)}
        </div>
      )}
      {c.applications.filter((a: any) => a.background).map((a: any) => <Background key={a.id} a={a} />)}
      {err && <p className="tk-error" role="alert">{err}</p>}
      <div className="tk-card tk-detail" style={{ display: "grid", gap: 8 }}><strong>Applications</strong>
        {c.applications.length === 0 && <span className="tk-muted">No applications yet.</span>}
        {c.applications.map((a: any) => {
          const m = mv[a.id] ?? { stage: "", reason: "", interviewers: a.interviewerIds };
          const setM = (p: any) => setMv({ ...mv, [a.id]: { ...m, ...p } });
          return (
            <div key={a.id} style={{ borderTop: "2px solid var(--border,#e5e7eb)", paddingTop: 6, display: "grid", gap: 4 }}>
              <div><strong>{a.job}</strong> <span className="tk-chip">{a.stageLabel}</span> <span className="tk-muted" style={{ fontSize: 12 }}>{a.reference} · applied {when(a.appliedAt)}</span></div>
              {a.interviewers.length > 0 && <div className="tk-muted" style={{ fontSize: 12 }}>Interviewers: {a.interviewers.join(", ")}</div>}
              {a.coverNote && <div style={{ whiteSpace: "pre-wrap", fontSize: 13 }}>{a.coverNote}</div>}
              {write && a.stage !== "hired" && (
                <div style={{ display: "flex", gap: 6, flexWrap: "wrap", alignItems: "end" }}>
                  <label>Move to <select value={m.stage} onChange={(e) => setM({ stage: e.target.value })}><option value="">Choose stage</option>{stages.filter((s: any) => s.key !== a.stage).map((s: any) => <option key={s.key} value={s.key}>{s.label}</option>)}</select></label>
                  <label>Reason / note <input value={m.reason} onChange={(e) => setM({ reason: e.target.value })} maxLength={500} placeholder="Required for rejection, going back, accepted…" style={{ minWidth: 220 }} /></label>
                  <label>Interviewers <select multiple value={m.interviewers.map(String)} onChange={(e) => setM({ interviewers: [...e.target.selectedOptions].map((o) => Number(o.value)) })} style={{ minWidth: 160 }}>{(people.data ?? []).map((p: any) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></label>
                  <button type="button" className="tk-btn" onClick={() => window.confirm(`Email ${c.name} that they are shortlisted?`) && run(() => post(`/recruitment/applications/${a.id}/email`, { kind: "shortlisted" }))}>Email: shortlisted</button>
                  <button type="button" className="tk-btn" onClick={() => window.confirm(`Email ${c.name} a rejection?`) && run(() => post(`/recruitment/applications/${a.id}/email`, { kind: "rejection" }))}>Email: rejection</button>
                  <button type="button" className="tk-btn tk-btn-primary" disabled={!m.stage} onClick={() => run(async () => { await post(`/recruitment/applications/${a.id}/move`, { stage: m.stage, reason: m.reason, interviewerIds: m.interviewers }); setMv({ ...mv, [a.id]: undefined }); })}>Move</button>
                </div>
              )}
            </div>
          );
        })}
        {write && <div style={{ display: "flex", gap: 6, alignItems: "end", flexWrap: "wrap" }}>
          <label>Add to vacancy <select value={applyJob} onChange={(e) => setApplyJob(e.target.value)}><option value="">Choose…</option>{(jobs.data ?? []).filter((j: any) => j.status === "open" || j.status === "approved").map((j: any) => <option key={j.id} value={j.id}>{j.title}</option>)}</select></label>
          <button type="button" className="tk-btn" disabled={!applyJob} onClick={() => run(async () => { await post("/recruitment/applications", { candidateId: id, jobId: Number(applyJob) }); setApplyJob(""); })}>Add application</button></div>}
      </div>
      <div className="tk-card tk-detail" style={{ display: "grid", gap: 4 }}><strong>CV files</strong>
        {c.cvs.length === 0 && <span className="tk-muted">No CV on file.</span>}
        {c.cvs.map((f: any) => <div key={f.id}><button type="button" className="tk-btn" onClick={() => download(`/recruitment/cv/${f.id}`, f.fileName).catch((e) => setErr(e.message))}>Download {f.fileName}</button> <span className="tk-muted" style={{ fontSize: 12 }}>{Math.round(f.size / 1024)} KB · {when(f.uploadedAt)} · {f.uploadedBy}</span></div>)}
        {write && <label>Add a CV <input type="file" accept=".pdf,.doc,.docx,.txt" onChange={async (e) => { const file = e.target.files?.[0]; if (file) await run(async () => post(`/recruitment/candidates/${id}/cv`, await readFile(file))); e.target.value = ""; }} /></label>}
      </div>
      <div className="tk-card tk-detail" style={{ display: "grid", gap: 4 }}><strong>History and notes</strong>
        {write && <div style={{ display: "flex", gap: 6 }}><input value={note} onChange={(e) => setNote(e.target.value)} placeholder="Add a note" maxLength={2000} style={{ flex: 1 }} /><button type="button" className="tk-btn" disabled={note.trim().length < 2} onClick={() => run(async () => { await post(`/recruitment/candidates/${id}/notes`, { text: note }); setNote(""); })}>Add note</button></div>}
        {c.history.length === 0 && <span className="tk-muted">Nothing yet.</span>}
        {c.history.map((h: any) => <div key={h.id} style={{ fontSize: 13 }}><span className="tk-muted">{when(h.at)} · {h.by}</span> {h.type === "stage" ? <>moved {h.from ? `${h.from.replace(/_/g, " ")} → ` : "to "}<strong>{h.to.replace(/_/g, " ")}</strong>{h.reason ? ` (${h.reason})` : ""}{h.interviewers.length ? ` · interviewers: ${h.interviewers.join(", ")}` : ""}</> : h.type === "note" ? <>note: {h.text}</> : <>{h.action}</>}</div>)}
      </div>
    </div>
  );
}

/** Small CSV reader: quoted cells, commas, new lines. */
function parseCsv(text: string): string[][] {
  const rows: string[][] = []; let row: string[] = [], cell = "", q = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (q) { if (ch === '"') { if (text[i + 1] === '"') { cell += '"'; i++; } else q = false; } else cell += ch; }
    else if (ch === '"') q = true; else if (ch === ",") { row.push(cell); cell = ""; }
    else if (ch === "\n" || ch === "\r") { if (ch === "\r" && text[i + 1] === "\n") i++; row.push(cell); cell = ""; if (row.some((x) => x.trim())) rows.push(row); row = []; }
    else cell += ch;
  }
  row.push(cell); if (row.some((x) => x.trim())) rows.push(row);
  return rows;
}
function Import({ write }: any) {
  const [text, setText] = useState(""); const [source, setSource] = useState("linkedin"); const [result, setResult] = useState<any>(null);
  const refresh = useRefresh();
  const rows = (() => { const r = parseCsv(text); if (r.length < 2) return []; const h = r[0].map((x) => x.trim().toLowerCase()); return r.slice(1).map((c) => Object.fromEntries(h.map((k, i) => [k, (c[i] ?? "").trim()]))); })();
  const go = useMutation({ mutationFn: () => post("/recruitment/import", { rows, source }), onSuccess: (r) => { setResult(r); setText(""); refresh(); } });
  if (!write) return <p className="tk-muted">Only the HR Manager can import candidates.</p>;
  return (
    <div className="tk-card tk-detail" style={{ display: "grid", gap: 6 }}>
      <strong>Import candidates from another source</strong>
      <span className="tk-muted" style={{ fontSize: 12 }}>For candidates you exported or collected from LinkedIn, Indeed or an agency. First line = column names: name, email, phone, location, skills, linkedin, notes (and optionally source). Up to 300 rows. People already on file (same email or phone) are skipped.</span>
      <label>Source for these rows <select value={source} onChange={(e) => setSource(e.target.value)}>{Object.entries(SRC).filter(([k]) => k !== "careers_page").map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>
      <label>CSV file <input type="file" accept=".csv,text/csv,.txt" onChange={async (e) => { const f = e.target.files?.[0]; if (f) setText(await f.text()); }} /></label>
      <textarea rows={6} value={text} onChange={(e) => setText(e.target.value)} placeholder={"name,email,phone,skills\nAli Khan,ali@example.com,03001234567,\"BGP, OSPF\""} style={{ width: "100%" }} />
      <div><button type="button" className="tk-btn tk-btn-primary" disabled={!rows.length || go.isPending} onClick={() => go.mutate()}>{go.isPending ? "Importing…" : `Import ${rows.length} row${rows.length === 1 ? "" : "s"}`}</button></div>
      <Err m={go} />
      {result && <div><strong>{result.created} imported.</strong>{result.skipped.length > 0 && <> {result.skipped.length} skipped:{result.skipped.map((s: any) => <div key={s.row} className="tk-muted" style={{ fontSize: 12 }}>Row {s.row} {s.name}: {s.reason}</div>)}</>}</div>}
    </div>
  );
}

function Settings({ write }: any) {
  const q = useQuery({ queryKey: ["rc-config"], queryFn: () => apiFetch<any>("/recruitment/config") });
  const audit = useQuery({ queryKey: ["rc-audit"], queryFn: () => apiFetch<any[]>("/recruitment/audit") });
  const refresh = useRefresh();
  const save = useMutation({ mutationFn: (disabledStages: string[]) => post("/recruitment/config", { disabledStages }), onSuccess: refresh });
  const stages = q.data?.stages ?? [];
  const off = stages.filter((s: any) => !s.enabled).map((s: any) => s.key);
  return (
    <div style={{ display: "grid", gap: 10 }}>
      <div className="tk-card tk-detail" style={{ display: "grid", gap: 4 }}><strong>Hiring pipeline stages</strong>
        <span className="tk-muted" style={{ fontSize: 12 }}>Optional stages can be switched off if your hiring does not use them.</span>
        {stages.map((s: any) => <label key={s.key}><input type="checkbox" checked={s.enabled} disabled={!write || !s.optional || save.isPending} onChange={(e) => save.mutate(e.target.checked ? off.filter((k: string) => k !== s.key) : [...off, s.key])} /> {s.label}{s.optional ? " (optional)" : ""}</label>)}
        <Err m={save} /></div>
      <Criteria write={write} />
      <Templates write={write} />
      <div className="tk-card tk-detail" style={{ display: "grid", gap: 2 }}><strong>Recent recruitment activity</strong>
        {(audit.data ?? []).length === 0 && <span className="tk-muted">Nothing yet.</span>}
        {(audit.data ?? []).slice(0, 40).map((a: any) => <div key={a.id} style={{ fontSize: 12 }}><span className="tk-muted">{when(a.at)}</span> {a.by}: {a.action.replace(/-/g, " ")}</div>)}</div>
    </div>
  );
}

function Criteria({ write }: any) {
  const q = useQuery({ queryKey: ["rc-criteria"], queryFn: () => apiFetch<any[]>("/recruitment/criteria") });
  const refresh = useRefresh();
  const [text, setText] = useState<string | null>(null);
  const value = text ?? (q.data ?? []).map((c: any) => c.label).join("\n");
  const save = useMutation({ mutationFn: () => post("/recruitment/criteria", { criteria: value.split("\n").map((l: string) => l.trim()).filter(Boolean).map((label: string) => ({ label })) }), onSuccess: () => { setText(null); refresh(); } });
  return (
    <div className="tk-card tk-detail" style={{ display: "grid", gap: 4 }}><strong>Interview scorecard criteria</strong>
      <span className="tk-muted" style={{ fontSize: 12 }}>One criterion per line. Interviewers rate each from 1 to 5 and give a hiring recommendation. Interviewers see only their own scorecard; HR, CEO and Director Operations see all of them.</span>
      <textarea rows={6} value={value} disabled={!write} onChange={(e) => setText(e.target.value)} style={{ width: "100%" }} />
      {write && <div><button type="button" className="tk-btn tk-btn-primary" disabled={save.isPending} onClick={() => save.mutate()}>Save criteria</button></div>}<Err m={save} />
    </div>
  );
}

const ROUNDS = { hr_interview: "HR interview", technical_interview: "Technical interview", management_interview: "Management interview", other: "Other" };
const MODES = { online: "Online", in_person: "In person", phone: "Telephone" };
const PROVIDERS = { internal: "Digi-Touch meeting (private video room)", zoom: "Zoom (paste link)", teams: "Microsoft Teams (paste link)", other_link: "Other link" };
const IVS = { scheduled: ["Scheduled", "#2563eb"], completed: ["Completed", "#16a34a"], cancelled: ["Cancelled", "#6b7280"], no_show: ["No-show", "#dc2626"] };
const ZONES = (() => { try { const z = Intl.supportedValuesOf("timeZone"); return z.includes("UTC") ? z : ["UTC", ...z]; } catch { return ["UTC", "Asia/Karachi", "Asia/Dubai", "Europe/London", "America/New_York"]; } })();
const myZone = Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
const blankIv = { applicationId: "", round: "hr_interview", mode: "online", provider: "internal", meetingUrl: "", location: "", phoneNote: "", date: "", time: "", timeZone: myZone, durationMin: 45, interviewerIds: [] as number[], notes: "" };

function Interviews({ write }: any) {
  const [status, setStatus] = useState("");
  const q = useQuery({ queryKey: ["rc-interviews", status], queryFn: () => apiFetch<any[]>(`/recruitment/interviews${status ? `?status=${status}` : ""}`) });
  const pipe = useQuery({ queryKey: ["rc-pipeline", ""], queryFn: () => apiFetch<any[]>("/recruitment/pipeline"), enabled: write });
  const people = useQuery({ queryKey: ["hr-employees"], queryFn: () => apiFetch<any[]>("/hr/employees"), enabled: write });
  const refresh = useRefresh();
  const [f, setF] = useState<any>(blankIv);
  const [show, setShow] = useState(false);
  const [rs, setRs] = useState<any>(null);
  const [cards, setCards] = useState<any>({});
  const [err, setErr] = useState("");
  const set = (k: string) => (e: any) => setF({ ...f, [k]: e.target.value });
  const create_ = useMutation({ mutationFn: () => post("/recruitment/interviews", { ...f, applicationId: Number(f.applicationId) }), onSuccess: () => { setF(blankIv); setShow(false); refresh(); } });
  const run = async (fn: () => Promise<any>) => { setErr(""); try { await fn(); refresh(); } catch (e: any) { setErr(e?.message || "That did not work."); } };
  const active = (pipe.data ?? []).filter((c: any) => !c.terminal).flatMap((c: any) => c.items.map((a: any) => ({ ...a, stage: c.label })));
  const list = q.data ?? [];
  return (
    <div style={{ display: "grid", gap: 10 }}>
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "end" }}>
        <label>Show <select value={status} onChange={(e) => setStatus(e.target.value)}><option value="">All</option>{Object.entries(IVS).map(([k, v]: any) => <option key={k} value={k}>{v[0]}</option>)}</select></label>
        {write && <button type="button" className="tk-btn tk-btn-primary" onClick={() => setShow(!show)}>{show ? "Close form" : "Schedule interview"}</button>}
      </div>
      <p className="tk-muted" style={{ margin: 0, fontSize: 12 }}>Interviewers get an in-app alert when scheduled and a reminder 60 minutes before. Download the calendar invitation (.ics) to send to the candidate. Invitation emails and automatic Zoom / Teams meeting creation need the email and integration setup (later blocks): for now paste the Zoom / Teams link.</p>
      {err && <p className="tk-error" role="alert">{err}</p>}
      {show && write && (
        <form className="tk-card tk-detail" style={{ display: "grid", gap: 6 }} onSubmit={(e) => { e.preventDefault(); create_.mutate(); }}>
          <strong>Schedule an interview</strong>
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
            <label>Candidate application * <select required value={f.applicationId} onChange={set("applicationId")}><option value="">Choose…</option>{active.map((a: any) => <option key={a.id} value={a.id}>{a.name} — {a.job} ({a.stage})</option>)}</select></label>
            <label>Round <select value={f.round} onChange={set("round")}>{Object.entries(ROUNDS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>
            <label>Type <select value={f.mode} onChange={set("mode")}>{Object.entries(MODES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>
            {f.mode === "online" && <label>Meeting <select value={f.provider} onChange={set("provider")}>{Object.entries(PROVIDERS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>}
          </div>
          {f.mode === "online" && f.provider !== "internal" && <label>Meeting link <input value={f.meetingUrl} onChange={set("meetingUrl")} placeholder="https://…" maxLength={500} style={{ width: "100%" }} /></label>}
          {f.mode === "in_person" && <label>Place <input value={f.location} onChange={set("location")} maxLength={160} style={{ width: "100%" }} /></label>}
          {f.mode === "phone" && <label>Phone note (optional) <input value={f.phoneNote} onChange={set("phoneNote")} maxLength={160} placeholder="Who calls whom" style={{ width: "100%" }} /></label>}
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
            <label>Date * <input required type="date" value={f.date} onChange={set("date")} /></label>
            <label>Time * <input required type="time" value={f.time} onChange={set("time")} /></label>
            <label>Time zone <select value={f.timeZone} onChange={set("timeZone")}>{ZONES.map((z: string) => <option key={z} value={z}>{z}</option>)}</select></label>
            <label>Minutes <input type="number" min={15} max={480} step={5} value={f.durationMin} onChange={set("durationMin")} style={{ width: 80 }} /></label>
          </div>
          <label>Interviewers * <select multiple required value={f.interviewerIds.map(String)} onChange={(e) => setF({ ...f, interviewerIds: [...e.target.selectedOptions].map((o) => Number(o.value)) })} style={{ minWidth: 220, minHeight: 90 }}>{(people.data ?? []).map((p: any) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></label>
          <label>Notes for interviewers <textarea rows={2} value={f.notes} onChange={set("notes")} maxLength={1000} style={{ width: "100%" }} /></label>
          <Err m={create_} />
          <div><button type="submit" className="tk-btn tk-btn-primary" disabled={create_.isPending}>Schedule</button></div>
        </form>
      )}
      {q.isLoading && <Loader2 className="animate-spin" size={16} />}
      {q.data && list.length === 0 && <p className="tk-muted" style={{ margin: 0 }}>No interviews yet.</p>}
      {list.map((i: any) => (
        <div key={i.id} className="tk-card tk-detail" style={{ display: "grid", gap: 4 }}>
          <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
            <strong>{i.roundLabel}: {i.candidate}</strong>
            <span style={{ padding: "1px 9px", borderRadius: 99, fontSize: 12, fontWeight: 700, color: "#fff", background: IVS[i.status]?.[1] }}>{IVS[i.status]?.[0]}</span>
            <span className="tk-muted" style={{ fontSize: 12 }}>{i.job} · {i.reference}</span>
          </div>
          <div>{new Date(i.startsAt).toLocaleString([], { dateStyle: "medium", timeStyle: "short" })} <span className="tk-muted">your time · {new Date(i.startsAt).toLocaleString([], { dateStyle: "medium", timeStyle: "short", timeZone: i.timeZone })} {i.timeZone} · {i.durationMin} min</span></div>
          <div className="tk-muted" style={{ fontSize: 13 }}>{MODES[i.mode]}{i.mode === "in_person" ? `: ${i.location}` : ""}{i.join ? <> · <a href={i.join} target="_blank" rel="noopener noreferrer">meeting link</a></> : ""}{i.cancelReason ? ` · Cancelled: ${i.cancelReason}` : ""}</div>
          <div style={{ fontSize: 13 }}>Interviewers: {i.interviewers.map((p: any) => `${p.name}${p.submitted ? " ✓" : ""}`).join(", ")} <span className="tk-muted">(✓ = scorecard submitted)</span>
            {i.scores.count > 0 && <> · <strong>Average {i.scores.average}/5</strong> from {i.scores.count}</>}</div>
          <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
            {write && i.status === "scheduled" && <button type="button" className="tk-btn" onClick={() => run(() => post(`/recruitment/interviews/${i.id}/email`, {}))}>Email invitation to candidate</button>}
            <button type="button" className="tk-btn" onClick={() => download(`/recruitment/interviews/${i.id}/ics`, `interview-${i.id}.ics`).catch((e) => setErr(e.message))}>Calendar invitation (.ics)</button>
            {i.scores.count > 0 && <button type="button" className="tk-btn" onClick={() => run(async () => setCards({ ...cards, [i.id]: cards[i.id] ? null : await apiFetch(`/recruitment/interviews/${i.id}/scorecards`) }))}>{cards[i.id] ? "Hide scorecards" : "View scorecards"}</button>}
            {write && i.status === "scheduled" && <>
              <button type="button" className="tk-btn" onClick={() => setRs(rs?.id === i.id ? null : { id: i.id, date: "", time: "", timeZone: i.timeZone, reason: "" })}>Reschedule</button>
              <button type="button" className="tk-btn" onClick={() => { const reason = window.prompt("Reason for cancelling (required)"); if (reason) run(() => post(`/recruitment/interviews/${i.id}/cancel`, { reason })); }}>Cancel</button>
              {Date.parse(i.startsAt) <= Date.now() + 15 * 60_000 && <><button type="button" className="tk-btn tk-btn-primary" onClick={() => run(() => post(`/recruitment/interviews/${i.id}/complete`, { outcome: "completed" }))}>Mark completed</button><button type="button" className="tk-btn" onClick={() => run(() => post(`/recruitment/interviews/${i.id}/complete`, { outcome: "no_show" }))}>No-show</button></>}</>}
          </div>
          {rs?.id === i.id && (
            <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "end" }}>
              <label>New date <input type="date" value={rs.date} onChange={(e) => setRs({ ...rs, date: e.target.value })} /></label>
              <label>Time <input type="time" value={rs.time} onChange={(e) => setRs({ ...rs, time: e.target.value })} /></label>
              <label>Zone <select value={rs.timeZone} onChange={(e) => setRs({ ...rs, timeZone: e.target.value })}>{ZONES.map((z: string) => <option key={z} value={z}>{z}</option>)}</select></label>
              <label>Reason <input value={rs.reason} onChange={(e) => setRs({ ...rs, reason: e.target.value })} maxLength={300} /></label>
              <button type="button" className="tk-btn tk-btn-primary" disabled={!rs.date || !rs.time || rs.reason.trim().length < 3} onClick={() => run(async () => { await post(`/recruitment/interviews/${i.id}/reschedule`, rs); setRs(null); })}>Save new time</button>
            </div>
          )}
          {cards[i.id] && (
            <div className="tk-card tk-detail" style={{ display: "grid", gap: 6 }}>
              {cards[i.id].cards.map((c: any) => (
                <div key={c.interviewerId}><strong>{c.interviewer}</strong> — {String(c.recommendation).replace("_", " ")} <span className="tk-muted" style={{ fontSize: 12 }}>{when(c.submittedAt)}</span>
                  <div style={{ fontSize: 13 }}>{cards[i.id].criteria.map((k: any) => `${k.label}: ${c.scores[k.key] ?? "—"}`).join(" · ")}</div>
                  {c.strengths && <div style={{ fontSize: 13 }}><strong>Strengths:</strong> {c.strengths}</div>}{c.concerns && <div style={{ fontSize: 13 }}><strong>Concerns:</strong> {c.concerns}</div>}</div>
              ))}
            </div>
          )}
        </div>
      ))}
    </div>
  );
}

/* ------------------------- final selection (interview based) ------------------------- */
const SELST = { pending: ["Waiting for approval", "#d97706"], approved: ["Approved", "#16a34a"], rejected: ["Rejected", "#dc2626"], withdrawn: ["Withdrawn", "#6b7280"] };
const blankSel = { applicationId: 0, title: "", salaryAmount: "", currency: "PKR", payPeriod: "monthly", startDate: "", benefits: "", notes: "", overrideReason: "" };
function Selection({ write, role }: any) {
  const board = useQuery({ queryKey: ["rc-selection"], queryFn: () => apiFetch<any>("/recruitment/selection") });
  const sels = useQuery({ queryKey: ["rc-selections"], queryFn: () => apiFetch<any[]>("/recruitment/selections") });
  const refresh = useRefresh();
  const [f, setF] = useState<any>(null);
  const [rule, setRule] = useState<any>(null);
  const [msg, setMsg] = useState("");
  const propose = useMutation({ mutationFn: () => post("/recruitment/selections", f), onSuccess: (r) => { setMsg(`Sent for approval. ${r.notified} people were notified at the same time.`); setF(null); refresh(); } });
  const decide = useMutation({ mutationFn: ({ id, decision, note }: any) => post(`/recruitment/selections/${id}/decide`, { decision, note }), onSuccess: (r) => { setMsg(r.status === "pending" ? "Your decision was saved." : `Result: ${r.status}. ${r.notified} people were notified at the same time.`); refresh(); } });
  const withdraw = useMutation({ mutationFn: (id: number) => post(`/recruitment/selections/${id}/withdraw`, {}), onSuccess: refresh });
  const saveRule = useMutation({ mutationFn: () => post("/recruitment/selection-rule", rule), onSuccess: () => { setRule(null); refresh(); } });
  const approver = role === "ceo" || role === "director";
  const r = rule ?? board.data?.rule;
  const rows = board.data?.rows ?? [];
  const set = (k: string) => (e: any) => setF({ ...f, [k]: e.target.value });
  return (
    <div style={{ display: "grid", gap: 10 }}>
      <p className="tk-muted" style={{ margin: 0, fontSize: 12 }}>Candidates are ranked by their interview scorecards. HR proposes the final selection; the CEO or Director Operations approves or rejects it. HR, CEO, Director, the interviewers (and the Finance Manager once approved) are told the result together. Pay is never put in a notification.</p>
      {msg && <p role="status" style={{ margin: 0, color: "#16a34a", fontWeight: 700 }}>{msg}</p>}
      <Err m={decide} /><Err m={withdraw} />
      {r && (
        <div className="tk-card tk-detail" style={{ display: "flex", gap: 10, flexWrap: "wrap", alignItems: "end" }}>
          <strong>Interview bar</strong>
          <label>Minimum average (1-5) <input type="number" step="0.1" min={1} max={5} value={r.minAverage} disabled={!write} onChange={(e) => setRule({ ...r, minAverage: e.target.value })} style={{ width: 80 }} /></label>
          <label>Scorecards needed <input type="number" min={0} max={20} value={r.minScorecards} disabled={!write} onChange={(e) => setRule({ ...r, minScorecards: e.target.value })} style={{ width: 70 }} /></label>
          <label><input type="checkbox" checked={r.blockOnStrongNo} disabled={!write} onChange={(e) => setRule({ ...r, blockOnStrongNo: e.target.checked })} /> A "strong no" blocks</label>
          {write && rule && <button type="button" className="tk-btn tk-btn-primary" disabled={saveRule.isPending} onClick={() => saveRule.mutate()}>Save bar</button>}<Err m={saveRule} />
        </div>
      )}
      <strong>Interview-based ranking</strong>
      {board.isLoading && <Loader2 className="animate-spin" size={16} />}
      {board.data && rows.length === 0 && <p className="tk-muted" style={{ margin: 0 }}>No candidates have been interviewed yet.</p>}
      {rows.map((x: any) => (
        <div key={x.applicationId} className="tk-card tk-detail" style={{ display: "grid", gap: 3 }}>
          <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}><strong>{x.candidate}</strong><span className="tk-chip">{x.stageLabel}</span>
            <span style={{ padding: "1px 9px", borderRadius: 99, fontSize: 12, fontWeight: 700, color: "#fff", background: x.rule.meets ? "#16a34a" : "#dc2626" }}>{x.rule.meets ? "Meets the bar" : "Below the bar"}</span>
            {x.selectionStatus && <span style={{ padding: "1px 9px", borderRadius: 99, fontSize: 12, fontWeight: 700, color: "#fff", background: SELST[x.selectionStatus]?.[1] }}>Selection: {SELST[x.selectionStatus]?.[0]}</span>}</div>
          <div className="tk-muted" style={{ fontSize: 12 }}>{x.job} · {x.reference} · {x.interviews} interview{x.interviews === 1 ? "" : "s"} · average <strong>{x.scores.average ?? "—"}</strong>/5 from {x.scores.count} scorecard{x.scores.count === 1 ? "" : "s"}{Object.keys(x.scores.recommendations).length ? ` · ${Object.entries(x.scores.recommendations).map(([k, v]) => `${v} ${k.replace("_", " ")}`).join(", ")}` : ""}</div>
          {!x.rule.meets && <div style={{ fontSize: 12, color: "#dc2626" }}>{x.rule.reasons.join(" ")}</div>}
          {write && x.stage === "final_selection" && !x.selectionStatus?.match(/pending|approved/) && <div><button type="button" className="tk-btn tk-btn-primary" onClick={() => setF({ ...blankSel, applicationId: x.applicationId, title: x.job, candidate: x.candidate, meets: x.rule.meets, reasons: x.rule.reasons })}>Propose final selection</button></div>}
        </div>
      ))}
      {f && write && (
        <form className="tk-card tk-detail" style={{ display: "grid", gap: 6 }} onSubmit={(e) => { e.preventDefault(); setMsg(""); propose.mutate(); }}>
          <strong>Final selection: {f.candidate}</strong>
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
            <label>Job title on the offer * <input required value={f.title} onChange={set("title")} maxLength={120} /></label>
            <label>Salary * <input required type="number" min={1} value={f.salaryAmount} onChange={set("salaryAmount")} style={{ width: 130 }} /></label>
            <label>Currency <input value={f.currency} onChange={set("currency")} maxLength={3} style={{ width: 60 }} /></label>
            <label>Per <select value={f.payPeriod} onChange={set("payPeriod")}><option value="monthly">Month</option><option value="annual">Year</option></select></label>
            <label>Start date * <input required type="date" value={f.startDate} onChange={set("startDate")} /></label>
          </div>
          <label>Benefits <textarea rows={2} value={f.benefits} onChange={set("benefits")} maxLength={1000} style={{ width: "100%" }} /></label>
          <label>Note for the approver <textarea rows={2} value={f.notes} onChange={set("notes")} maxLength={1000} style={{ width: "100%" }} /></label>
          {!f.meets && <label style={{ color: "#dc2626" }}>This candidate is below the interview bar ({f.reasons.join(" ")}). To go ahead, write why: <textarea required rows={2} value={f.overrideReason} onChange={set("overrideReason")} maxLength={500} style={{ width: "100%" }} /></label>}
          <Err m={propose} />
          <div style={{ display: "flex", gap: 8 }}><button type="submit" className="tk-btn tk-btn-primary" disabled={propose.isPending}>Send for approval</button><button type="button" className="tk-btn" onClick={() => setF(null)}>Cancel</button></div>
        </form>
      )}
      <strong>Final selection approvals</strong>
      {sels.data && sels.data.length === 0 && <p className="tk-muted" style={{ margin: 0 }}>No final selections yet.</p>}
      {(sels.data ?? []).map((x: any) => (
        <div key={x.id} className="tk-card tk-detail" style={{ display: "grid", gap: 3 }}>
          <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}><strong>{x.candidate}</strong><span style={{ padding: "1px 9px", borderRadius: 99, fontSize: 12, fontWeight: 700, color: "#fff", background: SELST[x.status]?.[1] }}>{SELST[x.status]?.[0]}</span><span className="tk-muted" style={{ fontSize: 12 }}>{x.job} · {x.reference} · proposed by {x.requestedByName} on {when(x.requestedAt)}</span></div>
          <div>{x.title} · {x.currency} {Number(x.salaryAmount).toLocaleString()} per {x.payPeriod === "annual" ? "year" : "month"} · starts {x.startDate}</div>
          <div className="tk-muted" style={{ fontSize: 12 }}>Interview result: {x.snapshot.average ?? "—"}/5 from {x.snapshot.count} scorecard{x.snapshot.count === 1 ? "" : "s"}{x.overrideReason ? ` · Below the bar, HR note: ${x.overrideReason}` : ""}</div>
          {x.notes && <div style={{ fontSize: 13 }}>{x.notes}</div>}
          {x.approvals.map((a: any, i: number) => <div key={i} style={{ fontSize: 13 }}>{a.decision === "approve" ? "✓ Approved" : "✗ Rejected"} by {a.byName} ({a.role}) · {when(a.at)}{a.note ? `: ${a.note}` : ""}</div>)}
          <div style={{ display: "flex", gap: 6 }}>
            {approver && x.status === "pending" && <><button type="button" className="tk-btn tk-btn-primary" disabled={decide.isPending} onClick={() => { const note = window.prompt("Note (optional)"); if (note !== null) decide.mutate({ id: x.id, decision: "approve", note }); }}>Approve</button><button type="button" className="tk-btn tk-btn-danger" disabled={decide.isPending} onClick={() => { const note = window.prompt("Reason for rejecting (required)"); if (note) decide.mutate({ id: x.id, decision: "reject", note }); }}>Reject</button></>}
            {write && x.status === "pending" && <button type="button" className="tk-btn" onClick={() => window.confirm("Withdraw this proposal?") && withdraw.mutate(x.id)}>Withdraw</button>}
            {x.status === "approved" && write && <span className="tk-muted" style={{ fontSize: 12 }}>Next: open the Offers tab and draft the offer letter.</span>}
          </div>
        </div>
      ))}
    </div>
  );
}

/* ------------------------------- offers and agreements ------------------------------- */
const DOCST = { draft: ["Draft", "#6b7280"], ready: ["Ready to send", "#2563eb"], sent: ["Sent", "#d97706"], viewed: ["Opened by candidate", "#d97706"], accepted: ["Accepted online", "#16a34a"], declined: ["Declined", "#dc2626"], expired: ["Expired", "#6b7280"], withdrawn: ["Withdrawn", "#6b7280"] };
const KINDS = { offer_letter: "Offer letter", contract: "Employment contract", nda: "NDA", other: "Other document" };
function Offers({ write }: any) {
  const docs = useQuery({ queryKey: ["rc-docs"], queryFn: () => apiFetch<any[]>("/recruitment/documents") });
  const approved = useQuery({ queryKey: ["rc-selections", "approved"], queryFn: () => apiFetch<any[]>("/recruitment/selections?status=approved"), enabled: write });
  const tpls = useQuery({ queryKey: ["rc-templates"], queryFn: () => apiFetch<any[]>("/recruitment/templates") });
  const comms = useQuery({ queryKey: ["rc-comms"], queryFn: () => apiFetch<any[]>("/recruitment/comms") });
  const refresh = useRefresh();
  const [nf, setNf] = useState<any>({ applicationId: "", kind: "offer_letter", templateId: "" });
  const [openId, setOpenId] = useState<number | null>(null);
  const [msg, setMsg] = useState("");
  const [link, setLink] = useState("");
  const make = useMutation({ mutationFn: () => post("/recruitment/documents", { ...nf, applicationId: Number(nf.applicationId) }), onSuccess: (r) => { setOpenId(r.id); setMsg(r.missing.length ? `Drafted. Fill in: ${r.missing.join(", ")}` : "Drafted."); refresh(); } });
  const retry = useMutation({ mutationFn: (id: number) => post(`/recruitment/comms/${id}/retry`, {}), onSuccess: refresh });
  const kindTpls = (tpls.data ?? []).filter((t: any) => t.kind === nf.kind);
  return (
    <div style={{ display: "grid", gap: 10 }}>
      <p className="tk-muted" style={{ margin: 0, fontSize: 12 }}>Offer letters and contracts are drafted from a template and the approved selection, edited here (every edit is a new version), sent to the candidate as a secure personal link (the email never contains pay or terms) and answered by the candidate on that link. "Accepted online" is recorded with the typed name, the time and the document version. It is not a legal e-signature and nothing is marked "signed", because no e-signature service is connected.</p>
      {msg && <p role="status" style={{ margin: 0, fontWeight: 700 }}>{msg}</p>}
      {write && (
        <form className="tk-card tk-detail" style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "end" }} onSubmit={(e) => { e.preventDefault(); setMsg(""); make.mutate(); }}>
          <label>Approved candidate <select required value={nf.applicationId} onChange={(e) => setNf({ ...nf, applicationId: e.target.value })}><option value="">Choose…</option>{(approved.data ?? []).map((a: any) => <option key={a.id} value={a.applicationId}>{a.candidate} - {a.job}</option>)}</select></label>
          <label>Type <select value={nf.kind} onChange={(e) => setNf({ ...nf, kind: e.target.value, templateId: "" })}>{Object.entries(KINDS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>
          <label>Template <select required value={nf.templateId} onChange={(e) => setNf({ ...nf, templateId: e.target.value })}><option value="">Choose…</option>{kindTpls.map((t: any) => <option key={t.id} value={t.id}>{t.name}{t.builtIn ? " (built in)" : ""}</option>)}</select></label>
          <button type="submit" className="tk-btn tk-btn-primary" disabled={make.isPending}>Draft document</button><Err m={make} />
        </form>
      )}
      {docs.isLoading && <Loader2 className="animate-spin" size={16} />}
      {docs.data && docs.data.length === 0 && <p className="tk-muted" style={{ margin: 0 }}>No documents yet. Documents are drafted for candidates whose final selection was approved.</p>}
      {(docs.data ?? []).map((d: any) => (
        <div key={d.id}>
          <button type="button" className="tk-card tk-detail" style={{ width: "100%", textAlign: "left", display: "grid", gap: 2 }} onClick={() => { setOpenId(openId === d.id ? null : d.id); setLink(""); }}>
            <span><strong>{d.kindLabel}: {d.candidate}</strong> <span style={{ padding: "1px 9px", borderRadius: 99, fontSize: 12, fontWeight: 700, color: "#fff", background: DOCST[d.status]?.[1] }}>{DOCST[d.status]?.[0]}</span> <span className="tk-muted" style={{ fontSize: 12 }}>{d.job} · {d.reference} · version {d.version}{d.expiresAt && (d.status === "sent" || d.status === "viewed") ? ` · link valid until ${when(d.expiresAt)}` : ""}{d.respondedAt ? ` · answered ${when(d.respondedAt)}` : ""}</span></span>
          </button>
          {openId === d.id && <DocEditor id={d.id} write={write} onChanged={refresh} link={link} setLink={setLink} />}
        </div>
      ))}
      <div className="tk-card tk-detail" style={{ display: "grid", gap: 4 }}><strong>Email history</strong>
        <span className="tk-muted" style={{ fontSize: 12 }}>Every email to a candidate with its delivery result. Emails use the company mailbox from Email settings: if it is not set up they fail here (and nothing is claimed as sent).</span>
        <Err m={retry} />
        {(comms.data ?? []).length === 0 && <span className="tk-muted">No emails yet.</span>}
        {(comms.data ?? []).slice(0, 60).map((c: any) => (
          <div key={c.id} style={{ fontSize: 13 }}><span className="tk-muted">{when(c.at)}</span> <strong style={{ color: c.status === "sent" ? "#16a34a" : "#dc2626" }}>{c.status === "sent" ? "Sent" : "Failed"}</strong> · {c.candidate} · {c.subject}{c.error ? <span className="tk-muted"> · {c.error}</span> : ""} {c.canRetry && write && <button type="button" className="tk-btn" disabled={retry.isPending} onClick={() => retry.mutate(c.id)}>Retry</button>}</div>
        ))}
      </div>
    </div>
  );
}

function DocEditor({ id, write, onChanged, link, setLink }: any) {
  const q = useQuery({ queryKey: ["rc-doc", id], queryFn: () => apiFetch<any>(`/recruitment/documents/${id}`) });
  const [body, setBody] = useState<string | null>(null);
  const [days, setDays] = useState(7);
  const [err, setErr] = useState("");
  const [info, setInfo] = useState("");
  const d = q.data;
  const reload = () => { onChanged(); q.refetch(); };
  const run = async (fn: () => Promise<any>, ok = "") => { setErr(""); setInfo(""); try { const r = await fn(); if (ok) setInfo(ok); reload(); return r; } catch (e: any) { setErr(e?.message || "That did not work."); } };
  if (q.isLoading) return <Loader2 className="animate-spin" size={16} />;
  if (!d) return <p className="tk-error">The document could not be loaded.</p>;
  const editable = write && (d.status === "draft" || d.status === "ready");
  const text = body ?? d.body;
  return (
    <div className="tk-card tk-detail" style={{ display: "grid", gap: 6, marginTop: 4 }}>
      {d.unresolved.length > 0 && editable && <p style={{ margin: 0, color: "#d97706" }}>Still to fill in: {d.unresolved.map((k: string) => `{{${k}}}`).join(", ")}. Type the value or remove the line.</p>}
      <textarea rows={16} value={text} readOnly={!editable} onChange={(e) => setBody(e.target.value)} style={{ width: "100%", fontFamily: "inherit" }} />
      <div style={{ display: "flex", gap: 6, flexWrap: "wrap", alignItems: "center" }}>
        {editable && <button type="button" className="tk-btn" disabled={body === null} onClick={() => run(async () => { await post(`/recruitment/documents/${id}`, { body: text }, "PATCH"); setBody(null); }, "Saved as a new version.")}>Save changes</button>}
        {editable && d.status === "draft" && <button type="button" className="tk-btn" disabled={body !== null} onClick={() => run(() => post(`/recruitment/documents/${id}/ready`, {}), "Marked ready.")}>Mark ready</button>}
        <button type="button" className="tk-btn" onClick={() => download(`/recruitment/documents/${id}/pdf`, `${d.kind}-v${d.version}.pdf`).catch((e) => setErr(e.message))}>Download PDF</button>
        {write && ["ready", "sent", "viewed", "expired"].includes(d.status) && <>
          <label>Link valid for <input type="number" min={1} max={30} value={days} onChange={(e) => setDays(Number(e.target.value))} style={{ width: 55 }} /> days</label>
          <button type="button" className="tk-btn tk-btn-primary" onClick={() => run(() => post(`/recruitment/documents/${id}/send`, { deliver: "email", expiresInDays: days }), d.status === "ready" ? "Sent by email." : "Sent again by email (the old link no longer works).")}>{d.status === "ready" ? "Send by email" : "Send again"}</button>
          <button type="button" className="tk-btn" onClick={async () => { const r = await run(() => post(`/recruitment/documents/${id}/send`, { deliver: "manual", expiresInDays: days })); if (r?.link) setLink(r.link); }}>Create link to hand over myself</button>
          <button type="button" className="tk-btn tk-btn-danger" onClick={() => { const reason = window.prompt("Reason for withdrawing (required)"); if (reason) run(() => post(`/recruitment/documents/${id}/withdraw`, { reason }), "Withdrawn."); }}>Withdraw</button></>}
      </div>
      {link && <div className="tk-card tk-detail"><strong>Secure link (shown once, give it only to the candidate)</strong><div style={{ wordBreak: "break-all", fontSize: 12 }}>{link}</div><CopyLink url={link} label="Copy link" /></div>}
      {info && <p role="status" style={{ margin: 0, color: "#16a34a" }}>{info}</p>}{err && <p className="tk-error" role="alert">{err}</p>}
      {d.response && <p style={{ margin: 0 }}><strong>{d.response.action === "accept" ? "Accepted" : "Declined"}</strong> by {d.response.typedName || "the candidate"} on {when(d.respondedAt)} (document version {d.response.version}){d.response.reason ? `: ${d.response.reason}` : ""}. Delivered by: {d.deliveredBy}.</p>}
      <div><strong>History</strong>{d.events.map((e: any) => <div key={e.id} style={{ fontSize: 12 }}><span className="tk-muted">{when(e.at)} · {e.by}</span> {e.action}</div>)}</div>
    </div>
  );
}

function Templates({ write }: any) {
  const q = useQuery({ queryKey: ["rc-templates"], queryFn: () => apiFetch<any[]>("/recruitment/templates") });
  const refresh = useRefresh();
  const [f, setF] = useState<any>(null);
  const save = useMutation({ mutationFn: () => (f.id ? post(`/recruitment/templates/${f.id}`, f, "PATCH") : post("/recruitment/templates", f)), onSuccess: () => { setF(null); refresh(); } });
  const retire = useMutation({ mutationFn: (id: number) => post(`/recruitment/templates/${id}`, { active: false }, "PATCH"), onSuccess: refresh });
  return (
    <div className="tk-card tk-detail" style={{ display: "grid", gap: 4 }}><strong>Document templates</strong>
      <span className="tk-muted" style={{ fontSize: 12 }}>Offer letter, contract, NDA and other documents. Use placeholders such as {"{{candidate_name}}"}, {"{{job_title}}"}, {"{{department}}"}, {"{{location}}"}, {"{{employment_type}}"}, {"{{start_date}}"}, {"{{salary}}"}, {"{{benefits}}"}, {"{{offer_expiry_date}}"}, {"{{company_name}}"}, {"{{hr_name}}"}, {"{{today}}"}. A line starting with "# " becomes a heading in the PDF. Built-in templates are samples: have your lawyer review the final wording.</span>
      {(q.data ?? []).map((t: any) => <div key={t.id} style={{ display: "flex", gap: 6, alignItems: "center", flexWrap: "wrap" }}><span>{KINDS[t.kind]}: <strong>{t.name}</strong>{t.builtIn ? " (built in)" : ""}</span>
        {write && <button type="button" className="tk-btn" onClick={() => setF(t.builtIn ? { kind: t.kind, name: `${t.name} (company copy)`, body: t.body } : { id: t.id, kind: t.kind, name: t.name, body: t.body })}>{t.builtIn ? "Make my copy" : "Edit"}</button>}
        {write && !t.builtIn && <button type="button" className="tk-btn" disabled={retire.isPending} onClick={() => window.confirm("Stop using this template?") && retire.mutate(t.id)}>Retire</button>}</div>)}
      {write && f && (
        <form style={{ display: "grid", gap: 6 }} onSubmit={(e) => { e.preventDefault(); save.mutate(); }}>
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}><label>Type <select value={f.kind} disabled={!!f.id} onChange={(e) => setF({ ...f, kind: e.target.value })}>{Object.entries(KINDS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>
            <label>Name <input required value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} maxLength={80} /></label></div>
          <textarea required rows={14} value={f.body} onChange={(e) => setF({ ...f, body: e.target.value })} style={{ width: "100%", fontFamily: "inherit" }} />
          <Err m={save} /><div style={{ display: "flex", gap: 8 }}><button type="submit" className="tk-btn tk-btn-primary" disabled={save.isPending}>Save template</button><button type="button" className="tk-btn" onClick={() => setF(null)}>Cancel</button></div>
        </form>
      )}
    </div>
  );
}
