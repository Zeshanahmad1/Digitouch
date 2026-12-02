import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { CheckCircle2, Clock, Loader2, UserCheck, UserMinus, ArrowRightLeft, DollarSign } from "lucide-react";
import { apiFetch } from "@/lib/api-fetch";

const when = (iso?: string | null) => (iso ? new Date(iso).toLocaleDateString() : "—");
const post = (path: string, body: unknown) => apiFetch<any>(path, { method: "POST", body: JSON.stringify(body ?? {}) });

export default function LifecycleTab({ write, role }: { write: boolean; role?: string; me?: number }) {
  const qc = useQueryClient();
  const [sub, setSub] = useState<"hires" | "probation" | "changes" | "salary" | "exits">("hires");
  const refresh = () => {
    ["lc-overview", "lc-hires", "lc-probation", "lc-changes", "lc-salary", "lc-exits", "hr-overview", "hr-employees"].forEach((k) =>
      qc.invalidateQueries({ queryKey: [k] })
    );
  };

  const ov = useQuery({ queryKey: ["lc-overview"], queryFn: () => apiFetch<any>("/lifecycle/overview") });
  const o = ov.data ?? {};

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
        {[
          ["Ready to convert", o.readyToConvert ?? 0],
          ["Awaiting account", o.awaitingAccount ?? 0],
          ["Probation due", o.probationDue ?? 0],
          ["Changes waiting", o.changesWaiting ?? 0],
          ["Salary waiting", o.salaryWaiting ?? 0],
          ["Exits open", o.exitsOpen ?? 0],
        ].map(([label, val]) => (
          <div key={String(label)} className="rounded-2xl border border-border/60 bg-card p-3">
            <div className="text-[11px] text-muted-foreground">{label}</div>
            <div className="mt-1 text-xl font-extrabold tabular-nums">{val}</div>
          </div>
        ))}
      </div>

      <div className="ca-tabs" role="tablist">
        {[
          ["hires", "New Hires & Linking"],
          ["probation", "Probation"],
          ["changes", "Promotions & Transfers"],
          ["salary", "Salary History"],
          ["exits", "Exits & Interviews"],
        ].map(([k, l]) => (
          <button key={k} type="button" role="tab" aria-selected={sub === k} className={sub === k ? "is-active" : ""} onClick={() => setSub(k as any)}>
            {l}
          </button>
        ))}
      </div>

      {sub === "hires" && <HiresSection write={write} onChanged={refresh} />}
      {sub === "probation" && <ProbationSection write={write} onChanged={refresh} />}
      {sub === "changes" && <ChangesSection write={write} role={role} onChanged={refresh} />}
      {sub === "salary" && <SalarySection write={write} role={role} onChanged={refresh} />}
      {sub === "exits" && <ExitsSection write={write} onChanged={refresh} />}
    </div>
  );
}

function HiresSection({ write, onChanged }: { write: boolean; onChanged: () => void }) {
  const q = useQuery({ queryKey: ["lc-hires"], queryFn: () => apiFetch<any>("/lifecycle/hires") });
  const emps = useQuery({ queryKey: ["hr-employees"], queryFn: () => apiFetch<any[]>("/hr/employees") });
  const deps = useQuery({ queryKey: ["hr-departments"], queryFn: () => apiFetch<any[]>("/hr/departments") });
  const [linkTarget, setLinkTarget] = useState<any>(null);
  const [form, setForm] = useState({ memberId: "", departmentId: "", jobTitle: "", employmentType: "full_time", startDate: new Date().toISOString().slice(0, 10), probationMonths: "3", items: "Employment details recorded\nAccount & access verified\nEquipment issued\nIntroduced to team" });
  const [err, setErr] = useState("");

  const convert = useMutation({
    mutationFn: (applicationId: number) => post("/lifecycle/hires", { applicationId }),
    onSuccess: () => { setErr(""); onChanged(); },
    onError: (e: Error) => setErr(e.message),
  });
  const link = useMutation({
    mutationFn: () =>
      post(`/lifecycle/hires/${linkTarget.id}/link`, {
        memberId: Number(form.memberId),
        departmentId: form.departmentId ? Number(form.departmentId) : null,
        jobTitle: form.jobTitle || linkTarget.jobTitle,
        employmentType: form.employmentType,
        startDate: form.startDate,
        probationMonths: Number(form.probationMonths) || 0,
        items: form.items.split("\n").map((s) => s.trim()).filter(Boolean),
      }),
    onSuccess: () => { setErr(""); setLinkTarget(null); onChanged(); },
    onError: (e: Error) => setErr(e.message),
  });

  if (q.isLoading) return <Loader2 className="animate-spin" size={16} />;
  const ready = q.data?.ready ?? [];
  const hires = q.data?.hires ?? [];

  return (
    <div className="space-y-4">
      {err && <p className="tk-error" role="alert">{err}</p>}
      <div className="tk-card tk-detail space-y-2">
        <strong className="flex items-center gap-1.5"><UserCheck size={14} /> Hired candidates ready to convert</strong>
        {ready.length === 0 ? (
          <p className="tk-muted text-xs m-0">No hired candidates are waiting to be converted.</p>
        ) : (
          ready.map((r: any) => (
            <div key={r.applicationId} className="flex flex-wrap items-center justify-between gap-2 border-t border-border/40 pt-2 text-xs">
              <div><strong>{r.candidate}</strong> · {r.job} <span className="tk-muted">({r.reference})</span> {r.acceptanceOnFile ? <span className="text-emerald-600 font-semibold">· Accepted offer on file</span> : <span className="text-amber-600">· Awaiting signed acceptance</span>}</div>
              {write && (
                <button type="button" className="tk-btn tk-btn-primary" disabled={convert.isPending || !r.acceptanceOnFile} onClick={() => convert.mutate(r.applicationId)}>
                  Convert to Hire
                </button>
              )}
            </div>
          ))
        )}
      </div>

      {linkTarget && write && (
        <div className="tk-card tk-detail space-y-2 border-primary">
          <strong>Link {linkTarget.candidate} to a user account</strong>
          <div className="flex flex-wrap gap-2 text-xs">
            <label>Account <select value={form.memberId} onChange={(e) => setForm({ ...form, memberId: e.target.value })}><option value="">Select account…</option>{(emps.data ?? []).map((p: any) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></label>
            <label>Department <select value={form.departmentId} onChange={(e) => setForm({ ...form, departmentId: e.target.value })}><option value="">None</option>{(deps.data ?? []).filter((d: any) => d.current && d.active).map((d: any) => <option key={d.key} value={d.key}>{d.name}</option>)}</select></label>
            <label>Job title <input value={form.jobTitle} onChange={(e) => setForm({ ...form, jobTitle: e.target.value })} /></label>
            <label>Start date <input type="date" value={form.startDate} onChange={(e) => setForm({ ...form, startDate: e.target.value })} /></label>
            <label>Probation (months) <input type="number" min={0} max={24} value={form.probationMonths} onChange={(e) => setForm({ ...form, probationMonths: e.target.value })} style={{ width: 70 }} /></label>
          </div>
          <label className="block text-xs">Onboarding checklist (one per line)<textarea rows={3} className="w-full" value={form.items} onChange={(e) => setForm({ ...form, items: e.target.value })} /></label>
          <div className="flex gap-2">
            <button type="button" className="tk-btn tk-btn-primary" disabled={link.isPending || !form.memberId} onClick={() => link.mutate()}>Link & Initialize HR Profile</button>
            <button type="button" className="tk-btn" onClick={() => setLinkTarget(null)}>Cancel</button>
          </div>
        </div>
      )}

      <div className="tk-card tk-detail space-y-2">
        <strong>Active & Linked Hires</strong>
        {hires.length === 0 ? (
          <p className="tk-muted text-xs m-0">No hires recorded yet.</p>
        ) : (
          hires.map((h: any) => (
            <div key={h.id} className="flex flex-wrap items-center justify-between gap-2 border-t border-border/40 pt-2 text-xs">
              <div><strong>{h.candidate}</strong> · {h.jobTitle} {h.department ? `(${h.department})` : ""} · starts {h.startDate || "—"} · <span className="font-semibold">{h.status === "linked" ? `Linked to ${h.memberName}` : "Awaiting Cloud Admin account"}</span></div>
              {write && h.status === "awaiting_account" && (
                <button type="button" className="tk-btn tk-btn-primary" onClick={() => { setLinkTarget(h); setForm((f) => ({ ...f, jobTitle: h.jobTitle, startDate: h.startDate || f.startDate })); }}>
                  Link Account
                </button>
              )}
            </div>
          ))
        )}
      </div>
    </div>
  );
}

function ProbationSection({ write, onChanged }: { write: boolean; onChanged: () => void }) {
  const q = useQuery({ queryKey: ["lc-probation"], queryFn: () => apiFetch<any[]>("/lifecycle/probation") });
  const [notes, setNotes] = useState<Record<number, string>>({});
  const [err, setErr] = useState("");
  const decide = useMutation({
    mutationFn: ({ id, action, months }: { id: number; action: string; months?: number }) =>
      post(`/lifecycle/probation/${id}/decision`, { action, months: months ?? 1, note: notes[id] ?? "" }),
    onSuccess: () => { setErr(""); onChanged(); },
    onError: (e: Error) => setErr(e.message),
  });
  if (q.isLoading) return <Loader2 className="animate-spin" size={16} />;
  const list = q.data ?? [];
  return (
    <div className="space-y-3">
      {err && <p className="tk-error" role="alert">{err}</p>}
      {list.length === 0 ? <p className="tk-muted text-xs">No active or past probation records.</p> : list.map((p: any) => (
        <div key={p.id} className="tk-card tk-detail space-y-2 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div><strong>{p.memberName}</strong> · {p.startDate} → {p.endDate} ({p.months} mo)</div>
            <span className="hx-pill" style={{ background: p.status === "confirmed" ? "#16a34a" : p.status === "ended" ? "#dc2626" : "#d97706" }}>{p.status} ({p.due})</span>
          </div>
          {write && (p.status === "active" || p.status === "extended") && (
            <div className="flex flex-wrap gap-2 items-center">
              <input placeholder="Decision note" value={notes[p.id] ?? ""} onChange={(e) => setNotes({ ...notes, [p.id]: e.target.value })} />
              <button type="button" className="tk-btn tk-btn-primary" disabled={decide.isPending} onClick={() => decide.mutate({ id: p.id, action: "confirm" })}>Confirm permanent</button>
              <button type="button" className="tk-btn" disabled={decide.isPending} onClick={() => decide.mutate({ id: p.id, action: "extend", months: 2 })}>Extend 2 mo</button>
              <button type="button" className="tk-btn tk-btn-danger" disabled={decide.isPending} onClick={() => decide.mutate({ id: p.id, action: "end" })}>End probation</button>
            </div>
          )}
        </div>
      ))}
    </div>
  );
}

function ChangesSection({ write, role, onChanged }: { write: boolean; role?: string; onChanged: () => void }) {
  const q = useQuery({ queryKey: ["lc-changes"], queryFn: () => apiFetch<any[]>("/lifecycle/changes") });
  const emps = useQuery({ queryKey: ["hr-employees"], queryFn: () => apiFetch<any[]>("/hr/employees") });
  const deps = useQuery({ queryKey: ["hr-departments"], queryFn: () => apiFetch<any[]>("/hr/departments") });
  const [f, setF] = useState({ memberId: "", kind: "promotion", newJobTitle: "", newDepartmentId: "", effectiveDate: new Date().toISOString().slice(0, 10), reason: "" });
  const [notes, setNotes] = useState<Record<number, string>>({});
  const [err, setErr] = useState("");
  const decider = role === "ceo" || role === "director";

  const createCh = useMutation({
    mutationFn: () => post("/lifecycle/changes", { ...f, memberId: Number(f.memberId), newDepartmentId: f.newDepartmentId ? Number(f.newDepartmentId) : null }),
    onSuccess: () => { setErr(""); setF({ ...f, newJobTitle: "", reason: "" }); onChanged(); },
    onError: (e: Error) => setErr(e.message),
  });
  const act = useMutation({
    mutationFn: ({ id, path, body }: { id: number; path: string; body?: unknown }) => post(`/lifecycle/changes/${id}/${path}`, body ?? {}),
    onSuccess: () => { setErr(""); onChanged(); },
    onError: (e: Error) => setErr(e.message),
  });

  if (q.isLoading) return <Loader2 className="animate-spin" size={16} />;
  return (
    <div className="space-y-4">
      {err && <p className="tk-error" role="alert">{err}</p>}
      {write && (
        <div className="tk-card tk-detail space-y-2 text-xs">
          <strong className="flex items-center gap-1.5"><ArrowRightLeft size={14} /> Propose role change / transfer / promotion</strong>
          <div className="flex flex-wrap gap-2">
            <label>Employee <select value={f.memberId} onChange={(e) => setF({ ...f, memberId: e.target.value })}><option value="">Select…</option>{(emps.data ?? []).filter((p: any) => p.profile && p.profile.status !== "exited").map((p: any) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></label>
            <label>Kind <select value={f.kind} onChange={(e) => setF({ ...f, kind: e.target.value })}><option value="promotion">Promotion</option><option value="transfer">Transfer</option><option value="title_change">Title change</option></select></label>
            <label>New title <input value={f.newJobTitle} onChange={(e) => setF({ ...f, newJobTitle: e.target.value })} /></label>
            <label>New department <select value={f.newDepartmentId} onChange={(e) => setF({ ...f, newDepartmentId: e.target.value })}><option value="">Unchanged</option>{(deps.data ?? []).filter((d: any) => d.current && d.active).map((d: any) => <option key={d.key} value={d.key}>{d.name}</option>)}</select></label>
            <label>Effective date <input type="date" value={f.effectiveDate} onChange={(e) => setF({ ...f, effectiveDate: e.target.value })} /></label>
          </div>
          <label className="block">Reason <input className="w-full" value={f.reason} onChange={(e) => setF({ ...f, reason: e.target.value })} /></label>
          <button type="button" className="tk-btn tk-btn-primary" disabled={createCh.isPending || !f.memberId} onClick={() => createCh.mutate()}>Submit change proposal</button>
        </div>
      )}
      {(q.data ?? []).length === 0 ? <p className="tk-muted text-xs">No role changes recorded.</p> : (q.data ?? []).map((c: any) => (
        <div key={c.id} className="tk-card tk-detail space-y-2 text-xs">
          <div><strong>{c.memberName}</strong> · {c.kind.replace("_", " ")} · {c.fromTitle || "—"} → <strong>{c.newJobTitle || c.fromTitle}</strong> ({c.status}) · Effective {c.effectiveDate}</div>
          <div className="tk-muted">Reason: {c.reason} · Proposed by {c.proposedBy}</div>
          {c.status === "proposed" && decider && (
            <div className="flex gap-2 flex-wrap">
              <input placeholder="Note (required for reject)" value={notes[c.id] ?? ""} onChange={(e) => setNotes({ ...notes, [c.id]: e.target.value })} />
              <button type="button" className="tk-btn tk-btn-primary" onClick={() => act.mutate({ id: c.id, path: "decision", body: { decision: "approve", note: notes[c.id] ?? "" } })}>Approve</button>
              <button type="button" className="tk-btn tk-btn-danger" onClick={() => act.mutate({ id: c.id, path: "decision", body: { decision: "reject", note: notes[c.id] ?? "" } })}>Reject</button>
            </div>
          )}
          {c.status === "approved" && !c.appliedAt && write && (
            <button type="button" className="tk-btn tk-btn-primary" onClick={() => act.mutate({ id: c.id, path: "apply" })}>Apply Change Now</button>
          )}
        </div>
      ))}
    </div>
  );
}

function SalarySection({ write, role, onChanged }: { write: boolean; role?: string; onChanged: () => void }) {
  const q = useQuery({ queryKey: ["lc-salary"], queryFn: () => apiFetch<any>("/lifecycle/salary") });
  const emps = useQuery({ queryKey: ["hr-employees"], queryFn: () => apiFetch<any[]>("/hr/employees") });
  const [f, setF] = useState({ memberId: "", amount: "", currency: "PKR", period: "monthly", effectiveFrom: new Date().toISOString().slice(0, 10), kind: "increase", reason: "" });
  const [notes, setNotes] = useState<Record<number, string>>({});
  const [err, setErr] = useState("");
  const ceo = role === "ceo";

  const propose = useMutation({
    mutationFn: () => post("/lifecycle/salary", { ...f, memberId: Number(f.memberId), amount: Number(f.amount) }),
    onSuccess: () => { setErr(""); setF({ ...f, amount: "", reason: "" }); onChanged(); },
    onError: (e: Error) => setErr(e.message),
  });
  const decide = useMutation({
    mutationFn: ({ id, decision }: { id: number; decision: string }) => post(`/lifecycle/salary/${id}/decision`, { decision, note: notes[id] ?? "" }),
    onSuccess: () => { setErr(""); onChanged(); },
    onError: (e: Error) => setErr(e.message),
  });

  if (q.isLoading) return <Loader2 className="animate-spin" size={16} />;
  const rows = q.data?.rows ?? [];
  return (
    <div className="space-y-4">
      {err && <p className="tk-error" role="alert">{err}</p>}
      {write && (
        <div className="tk-card tk-detail space-y-2 text-xs">
          <strong className="flex items-center gap-1.5"><DollarSign size={14} /> Propose salary change (CEO approval required)</strong>
          <div className="flex flex-wrap gap-2">
            <label>Employee <select value={f.memberId} onChange={(e) => setF({ ...f, memberId: e.target.value })}><option value="">Select…</option>{(emps.data ?? []).filter((p: any) => p.profile).map((p: any) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></label>
            <label>Amount <input type="number" min={1} value={f.amount} onChange={(e) => setF({ ...f, amount: e.target.value })} /></label>
            <label>Currency <input value={f.currency} maxLength={3} style={{ width: 65 }} onChange={(e) => setF({ ...f, currency: e.target.value.toUpperCase() })} /></label>
            <label>Period <select value={f.period} onChange={(e) => setF({ ...f, period: e.target.value })}><option value="monthly">Monthly</option><option value="annual">Annual</option></select></label>
            <label>Effective from <input type="date" value={f.effectiveFrom} onChange={(e) => setF({ ...f, effectiveFrom: e.target.value })} /></label>
          </div>
          <label className="block">Reason <input className="w-full" value={f.reason} onChange={(e) => setF({ ...f, reason: e.target.value })} /></label>
          <button type="button" className="tk-btn tk-btn-primary" disabled={propose.isPending || !f.memberId || !f.amount} onClick={() => propose.mutate()}>Propose Salary</button>
        </div>
      )}
      {rows.length === 0 ? <p className="tk-muted text-xs">No salary records yet.</p> : rows.map((r: any) => (
        <div key={r.id} className="tk-card tk-detail space-y-1 text-xs">
          <div><strong>{r.memberName}</strong> · {r.kind} · Effective {r.effectiveFrom} · <span className="font-bold">{r.pay ? `${r.pay.currency} ${Number(r.pay.amount).toLocaleString()} / ${r.pay.period}` : "Restricted"}</span> {r.current && <span className="text-emerald-600 font-bold">· Current</span>} ({r.status})</div>
          <div className="tk-muted">{r.reason}</div>
          {r.status === "proposed" && ceo && (
            <div className="flex gap-2 flex-wrap pt-1">
              <input placeholder="Decision note" value={notes[r.id] ?? ""} onChange={(e) => setNotes({ ...notes, [r.id]: e.target.value })} />
              <button type="button" className="tk-btn tk-btn-primary" onClick={() => decide.mutate({ id: r.id, decision: "approve" })}>Approve</button>
              <button type="button" className="tk-btn tk-btn-danger" onClick={() => decide.mutate({ id: r.id, decision: "reject" })}>Reject</button>
            </div>
          )}
        </div>
      ))}
    </div>
  );
}

function ExitsSection({ write, onChanged }: { write: boolean; onChanged: () => void }) {
  const q = useQuery({ queryKey: ["lc-exits"], queryFn: () => apiFetch<any[]>("/lifecycle/exits") });
  const emps = useQuery({ queryKey: ["hr-employees"], queryFn: () => apiFetch<any[]>("/hr/employees") });
  const [f, setF] = useState({ memberId: "", kind: "resignation", noticeGivenOn: new Date().toISOString().slice(0, 10), lastDay: new Date().toISOString().slice(0, 10), note: "" });
  const [ivForm, setIvForm] = useState<any>(null);
  const [err, setErr] = useState("");

  const start = useMutation({
    mutationFn: () => post("/lifecycle/exits", { ...f, memberId: Number(f.memberId) }),
    onSuccess: () => { setErr(""); setF({ ...f, memberId: "", note: "" }); onChanged(); },
    onError: (e: Error) => setErr(e.message),
  });
  const saveIv = useMutation({
    mutationFn: () => post(`/lifecycle/exits/${ivForm.id}/interview`, { waived: ivForm.waived, summary: ivForm.summary, wouldRecommend: ivForm.wouldRecommend }),
    onSuccess: () => { setErr(""); setIvForm(null); onChanged(); },
    onError: (e: Error) => setErr(e.message),
  });
  const complete = useMutation({
    mutationFn: (id: number) => post(`/lifecycle/exits/${id}/complete`, {}),
    onSuccess: () => { setErr(""); onChanged(); },
    onError: (e: Error) => setErr(e.message),
  });

  if (q.isLoading) return <Loader2 className="animate-spin" size={16} />;
  return (
    <div className="space-y-4">
      {err && <p className="tk-error" role="alert">{err}</p>}
      {write && (
        <div className="tk-card tk-detail space-y-2 text-xs">
          <strong className="flex items-center gap-1.5"><UserMinus size={14} /> Start employee exit / offboarding</strong>
          <div className="flex flex-wrap gap-2">
            <label>Employee <select value={f.memberId} onChange={(e) => setF({ ...f, memberId: e.target.value })}><option value="">Select…</option>{(emps.data ?? []).filter((p: any) => p.profile && !["exited", "offboarding"].includes(p.profile.status)).map((p: any) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></label>
            <label>Reason <select value={f.kind} onChange={(e) => setF({ ...f, kind: e.target.value })}><option value="resignation">Resignation</option><option value="termination">Termination</option><option value="contract_end">Contract end</option><option value="mutual">Mutual separation</option></select></label>
            <label>Notice date <input type="date" value={f.noticeGivenOn} onChange={(e) => setF({ ...f, noticeGivenOn: e.target.value })} /></label>
            <label>Last working day <input type="date" value={f.lastDay} onChange={(e) => setF({ ...f, lastDay: e.target.value })} /></label>
          </div>
          <label className="block">Notes <input className="w-full" value={f.note} onChange={(e) => setF({ ...f, note: e.target.value })} /></label>
          <button type="button" className="tk-btn tk-btn-primary" disabled={start.isPending || !f.memberId} onClick={() => start.mutate()}>Start Exit Process</button>
        </div>
      )}

      {ivForm && (
        <div className="tk-card tk-detail space-y-2 text-xs border-primary">
          <strong>Record exit interview</strong>
          <label className="flex items-center gap-2"><input type="checkbox" checked={ivForm.waived} onChange={(e) => setIvForm({ ...ivForm, waived: e.target.checked })} /> Exit interview waived / declined</label>
          {!ivForm.waived && <textarea rows={3} className="w-full" placeholder="Key feedback, handover status, retention notes…" value={ivForm.summary} onChange={(e) => setIvForm({ ...ivForm, summary: e.target.value })} />}
          <div className="flex gap-2">
            <button type="button" className="tk-btn tk-btn-primary" onClick={() => saveIv.mutate()}>Save Interview</button>
            <button type="button" className="tk-btn" onClick={() => setIvForm(null)}>Cancel</button>
          </div>
        </div>
      )}

      {(q.data ?? []).length === 0 ? <p className="tk-muted text-xs">No exit records.</p> : (q.data ?? []).map((e: any) => (
        <div key={e.id} className="tk-card tk-detail space-y-1 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div><strong>{e.memberName}</strong> · {e.kind.replace("_", " ")} · Last day {e.lastDay} · Status: <strong>{e.status}</strong></div>
            <div className="flex items-center gap-2">
              <span className="text-muted-foreground">{e.checklistDone ? <CheckCircle2 size={13} className="inline text-emerald-600" /> : <Clock size={13} className="inline text-amber-600" />} Checklist {e.checklistDone ? "done" : "open"}</span>
              <span>· Interview: {e.interviewState}</span>
            </div>
          </div>
          {write && e.status === "in_progress" && (
            <div className="flex gap-2 pt-1">
              {e.interviewState === "pending" && <button type="button" className="tk-btn" onClick={() => setIvForm({ id: e.id, waived: false, summary: "", wouldRecommend: true })}>Record Exit Interview</button>}
              <button type="button" className="tk-btn tk-btn-primary" disabled={!e.checklistDone || e.interviewState === "pending"} onClick={() => complete.mutate(e.id)}>Complete Exit</button>
            </div>
          )}
        </div>
      ))}
    </div>
  );
}
