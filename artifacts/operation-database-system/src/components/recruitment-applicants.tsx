// @ts-nocheck -- loosely typed API payloads (see the note at the top of src/App.tsx)
/**
 * Applicants list for the Recruitment tab: one row per application, from the careers page and every other source in one place.
 * Built for hundreds of candidates: search and filters, sorting, pages of 25 to 200, a wide table that scrolls inside itself,
 * tick boxes with "select this page" and "select all N that match", and bulk actions (send assessment, move stage, add tag).
 * Every bulk action reports one result per candidate, so a failure is never hidden.
 */
import { useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ClipboardCheck, Loader2, Search } from "lucide-react";
import { apiFetch } from "@/lib/api-fetch";

const post = (path: string, body: any) => apiFetch<any>(path, { method: "POST", body: JSON.stringify(body ?? {}) });
const SRC = { careers_page: "Careers page", linkedin: "LinkedIn", indeed: "Indeed", glassdoor: "Glassdoor", referral: "Referral", agency: "Agency", walk_in: "Walk-in", manual_import: "Manual import", other: "Other" };
const ASSESS = { none: "Not invited", invited: "Invited", in_progress: "In progress", pending_marking: "Needs marking", passed: "Passed", failed: "Below pass mark", expired: "Link expired" };
const day = (d?: string) => (d ? new Date(d).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" }) : "—");
const refreshAll = (qc: any) => qc.invalidateQueries({ predicate: (q: any) => String(q.queryKey[0]).startsWith("rc-") });

export function AssessPill({ a }: any) {
  if (!a) return <span className="ap-pill">Not invited</span>;
  const cls = a.status === "passed" ? "is-good" : a.status === "failed" ? "is-bad" : a.status === "pending_marking" || a.status === "in_progress" ? "is-wait" : "";
  return <span className={`ap-pill ${cls}`} title={a.focusLost ? `Left the tab ${a.focusLost} time(s)` : ""}>{ASSESS[a.status] ?? a.label}{a.pct != null ? ` · ${a.pct}%` : ""}</span>;
}

export default function Applicants({ write, onOpen, onOpenAttempt }: any) {
  const qc = useQueryClient();
  const [f, setF] = useState({ q: "", jobId: "", stage: "", source: "", assess: "", city: "", minExp: "", maxExp: "", from: "", to: "", sort: "newest", group: "active", page: 1, pageSize: 50 });
  const [sel, setSel] = useState<Set<number>>(new Set());
  const [panel, setPanel] = useState<"" | "invite" | "move" | "tag">("");
  const [out, setOut] = useState<any>(null);
  const qs = useMemo(() => new URLSearchParams(Object.entries(f).filter(([, v]) => v !== "" && v != null).map(([k, v]) => [k, String(v)])).toString(), [f]);
  const list = useQuery({ queryKey: ["rc-applicants", qs], queryFn: () => apiFetch<any>(`/recruitment/applicants?${qs}`), placeholderData: (p: any) => p });
  const jobs = useQuery({ queryKey: ["rc-jobs"], queryFn: () => apiFetch<any[]>("/recruitment/jobs") });
  const cfg = useQuery({ queryKey: ["rc-config"], queryFn: () => apiFetch<any>("/recruitment/config") });
  const lib = useQuery({ queryKey: ["rc-assessments"], queryFn: () => apiFetch<any[]>("/recruitment/assessments") });
  const stages = (cfg.data?.stages ?? []).filter((s: any) => s.enabled);
  const rows = list.data?.rows ?? [], total = list.data?.total ?? 0, pages = Math.max(1, Math.ceil(total / f.pageSize));
  const set = (k: string) => (e: any) => setF({ ...f, [k]: e.target.value, page: k === "page" || k === "pageSize" ? f.page : 1 });
  const pageIds = rows.map((r: any) => r.applicationId);
  const allOnPage = pageIds.length > 0 && pageIds.every((id: number) => sel.has(id));
  const toggle = (id: number) => setSel((s) => { const n = new Set(s); n.has(id) ? n.delete(id) : n.add(id); return n; });
  const togglePage = () => setSel((s) => { const n = new Set(s); allOnPage ? pageIds.forEach((i: number) => n.delete(i)) : pageIds.forEach((i: number) => n.add(i)); return n; });
  const [err, setErr] = useState("");
  const selectAllMatching = async () => { setErr(""); try { const r = await apiFetch<any>(`/recruitment/applicants?${qs}&idsOnly=1`); setSel(new Set(r.ids)); } catch (e: any) { setErr(e.message); } };

  // invite
  const [inv, setInv] = useState({ assessmentKey: "", expiresInHours: 72, deliver: "email", retakeReason: "" });
  const invite = useMutation({ mutationFn: () => post("/recruitment/assessments/invite", { ...inv, applicationIds: [...sel] }), onSuccess: (r) => { setOut({ title: "Assessment invitations", ...r }); refreshAll(qc); }, onError: (e: any) => setErr(e.message) });
  // move
  const [mv, setMv] = useState({ stage: "", reason: "" });
  const move = useMutation({ mutationFn: () => post("/recruitment/bulk", { action: "move", applicationIds: [...sel], ...mv }), onSuccess: (r) => { setOut({ title: "Move result", ...r }); setSel(new Set()); refreshAll(qc); }, onError: (e: any) => setErr(e.message) });
  const [tag, setTag] = useState("");
  const tagIt = useMutation({ mutationFn: () => post("/recruitment/bulk", { action: "tag", applicationIds: [...sel], tag }), onSuccess: (r) => { setOut({ title: "Tag result", ...r }); setTag(""); refreshAll(qc); }, onError: (e: any) => setErr(e.message) });

  const chips = Object.entries(list.data?.facets?.stages ?? {});
  return (
    <div style={{ display: "grid", gap: 10 }}>
      <div className="ap-bar" style={{ gap: 6 }}>
        {[["active", "Active"], ["pool", "Talent pool"], ["closed", "Closed"], ["", "Everyone"]].map(([k, l]) => <button key={l} type="button" className={`tk-btn ${f.group === k ? "tk-btn-primary" : ""}`} onClick={() => setF({ ...f, group: k, page: 1 })}>{l}</button>)}
        <span className="tk-muted" style={{ marginLeft: "auto", fontSize: 12 }}>{list.isFetching ? "Loading…" : `${total.toLocaleString()} match${total === 1 ? "es" : ""} of ${(list.data?.all ?? 0).toLocaleString()}`}</span>
      </div>

      <div className="ap-filters">
        <label style={{ position: "relative" }}><Search size={14} style={{ position: "absolute", left: 9, top: 9, opacity: .5 }} /><input style={{ paddingLeft: 28 }} placeholder="Search name, email, phone, skill, company…" value={f.q} onChange={set("q")} aria-label="Search" /></label>
        <select value={f.jobId} onChange={set("jobId")} aria-label="Vacancy"><option value="">All vacancies</option>{(jobs.data ?? []).map((j: any) => <option key={j.id} value={j.id}>{j.title}</option>)}</select>
        <select value={f.stage} onChange={set("stage")} aria-label="Stage"><option value="">All stages</option>{stages.map((s: any) => <option key={s.key} value={s.key}>{s.label}</option>)}</select>
        <select value={f.source} onChange={set("source")} aria-label="Source"><option value="">All sources</option>{Object.entries(SRC).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>
        <select value={f.assess} onChange={set("assess")} aria-label="Assessment"><option value="">Any assessment status</option>{Object.entries(ASSESS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>
        <input placeholder="City" value={f.city} onChange={set("city")} aria-label="City" />
        <input type="number" min={0} placeholder="Min years" value={f.minExp} onChange={set("minExp")} aria-label="Minimum years of experience" />
        <input type="number" min={0} placeholder="Max years" value={f.maxExp} onChange={set("maxExp")} aria-label="Maximum years of experience" />
        <label className="tk-muted" style={{ fontSize: 11 }}>Applied from<input type="date" value={f.from} onChange={set("from")} /></label>
        <label className="tk-muted" style={{ fontSize: 11 }}>to<input type="date" value={f.to} onChange={set("to")} /></label>
        <select value={f.sort} onChange={set("sort")} aria-label="Sort"><option value="newest">Newest first</option><option value="oldest">Oldest first</option><option value="name">Name A–Z</option><option value="experience">Most experience</option><option value="score">Highest assessment score</option><option value="stage">Stage</option></select>
        <select value={f.pageSize} onChange={(e) => setF({ ...f, pageSize: Number(e.target.value), page: 1 })} aria-label="Rows per page">{[25, 50, 100, 200].map((n) => <option key={n} value={n}>{n} per page</option>)}</select>
      </div>
      {chips.length > 0 && <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>{chips.map(([k, n]: any) => <button key={k} type="button" className={`ap-pill ${f.stage === k ? "is-good" : ""}`} style={{ border: 0, cursor: "pointer" }} onClick={() => setF({ ...f, stage: f.stage === k ? "" : k, page: 1 })}>{stages.find((s: any) => s.key === k)?.label ?? k}: {n}</button>)}</div>}

      {sel.size > 0 && write && (
        <div className="ap-bar is-sticky" role="toolbar" aria-label="Bulk actions">
          <strong>{sel.size.toLocaleString()} selected</strong>
          {sel.size < total && <button type="button" className="tk-btn" onClick={selectAllMatching}>Select all {total.toLocaleString()} that match</button>}
          <button type="button" className="tk-btn" onClick={() => setSel(new Set())}>Clear selection</button>
          <span style={{ marginLeft: "auto", display: "flex", gap: 6, flexWrap: "wrap" }}>
            <button type="button" className={`tk-btn ${panel === "invite" ? "tk-btn-primary" : ""}`} onClick={() => setPanel(panel === "invite" ? "" : "invite")}><ClipboardCheck size={14} /> Send assessment</button>
            <button type="button" className={`tk-btn ${panel === "move" ? "tk-btn-primary" : ""}`} onClick={() => setPanel(panel === "move" ? "" : "move")}>Move stage</button>
            <button type="button" className={`tk-btn ${panel === "tag" ? "tk-btn-primary" : ""}`} onClick={() => setPanel(panel === "tag" ? "" : "tag")}>Add tag</button>
          </span>
        </div>
      )}
      {sel.size > 200 && write && <p className="tk-error" role="alert">Bulk actions work on 200 candidates at a time. Narrow the selection (for example by vacancy or stage).</p>}

      {panel === "invite" && write && (
        <div className="tk-card tk-detail" style={{ display: "grid", gap: 8 }}>
          <strong>Send an assessment to {sel.size} candidate(s)</strong>
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "end" }}>
            <label>Assessment <select value={inv.assessmentKey} onChange={(e) => setInv({ ...inv, assessmentKey: e.target.value })}><option value="">Automatic: the one that fits each vacancy</option>{(lib.data ?? []).map((a: any) => <option key={a.key} value={a.key}>{a.title} · {a.durationMin} min · {a.questions} q</option>)}</select></label>
            <label>Link valid for <select value={inv.expiresInHours} onChange={(e) => setInv({ ...inv, expiresInHours: Number(e.target.value) })}>{[[24, "1 day"], [48, "2 days"], [72, "3 days"], [168, "7 days"], [336, "14 days"]].map(([h, l]) => <option key={h} value={h}>{l}</option>)}</select></label>
            <label>Send by <select value={inv.deliver} onChange={(e) => setInv({ ...inv, deliver: e.target.value })}><option value="email">Email (company mailbox)</option><option value="manual">I will send the link myself</option></select></label>
            <label>Retake reason (only if they already took it)<input value={inv.retakeReason} onChange={(e) => setInv({ ...inv, retakeReason: e.target.value })} maxLength={300} placeholder="Why a second attempt is allowed" style={{ minWidth: 240 }} /></label>
            <button type="button" className="tk-btn tk-btn-primary" disabled={invite.isPending || sel.size > 200} onClick={() => window.confirm(`Send ${sel.size} assessment invitation(s)?`) && invite.mutate()}>{invite.isPending ? "Sending…" : "Send invitations"}</button>
          </div>
          <span className="tk-muted" style={{ fontSize: 12 }}>One attempt per candidate. The test is strictly timed on the server from the moment the candidate presses Start.</span>
        </div>
      )}
      {panel === "move" && write && (
        <div className="tk-card tk-detail" style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "end" }}>
          <label>Move {sel.size} candidate(s) to <select value={mv.stage} onChange={(e) => setMv({ ...mv, stage: e.target.value })}><option value="">Choose stage</option>{stages.map((s: any) => <option key={s.key} value={s.key}>{s.label}</option>)}</select></label>
          <label>Reason (required for rejection, going back…)<input value={mv.reason} onChange={(e) => setMv({ ...mv, reason: e.target.value })} maxLength={500} style={{ minWidth: 260 }} /></label>
          <button type="button" className="tk-btn tk-btn-primary" disabled={!mv.stage || move.isPending || sel.size > 200} onClick={() => window.confirm(`Move ${sel.size} candidate(s)?`) && move.mutate()}>{move.isPending ? "Moving…" : "Move"}</button>
        </div>
      )}
      {panel === "tag" && write && (
        <div className="tk-card tk-detail" style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "end" }}>
          <label>Add tag to {sel.size} candidate(s)<input value={tag} onChange={(e) => setTag(e.target.value)} maxLength={24} placeholder="e.g. night-shift" /></label>
          <button type="button" className="tk-btn tk-btn-primary" disabled={tag.trim().length < 2 || tagIt.isPending || sel.size > 200} onClick={() => tagIt.mutate()}>Add tag</button>
        </div>
      )}
      {err && <p className="tk-error" role="alert">{err}</p>}

      {out && (
        <div className="tk-card tk-detail" style={{ display: "grid", gap: 6 }}>
          <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}><strong>{out.title}</strong><span className="tk-muted">{out.sent ?? out.done} done · {out.failed} not done</span><button type="button" className="tk-btn" style={{ marginLeft: "auto" }} onClick={() => setOut(null)}>Close</button></div>
          <div style={{ maxHeight: 220, overflow: "auto", display: "grid", gap: 4, fontSize: 13 }}>
            {(out.results ?? []).map((r: any) => (
              <div key={r.applicationId} style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
                <span className={`ap-pill ${r.ok ? "is-good" : "is-bad"}`}>{r.ok ? "OK" : "Not done"}</span><strong>{r.name ?? `APP-${String(r.applicationId).padStart(5, "0")}`}</strong><span className="tk-muted">{r.message}</span>
                {r.link && !r.emailed && <button type="button" className="tk-btn" onClick={async () => { try { await navigator.clipboard.writeText(r.link); } catch { window.prompt("Copy this link", r.link); } }}>Copy link</button>}
              </div>
            ))}
          </div>
          {(out.results ?? []).some((r: any) => r.link) && <span className="tk-muted" style={{ fontSize: 12 }}>Links are shown only now. They are not stored; use "Resend" in Assessments to make a new one.</span>}
        </div>
      )}

      <div className="ap-scroll">
        <table className="ap-table">
          <thead><tr>
            {write && <th style={{ width: 34 }}><input type="checkbox" checked={allOnPage} onChange={togglePage} aria-label="Select all on this page" /></th>}
            <th>Candidate</th><th>Vacancy</th><th>Stage</th><th>Experience</th><th>City</th><th>Expected pay</th><th>Applied</th><th>Source</th><th>Assessment</th>
          </tr></thead>
          <tbody>
            {rows.map((r: any) => (
              <tr key={r.applicationId} className={sel.has(r.applicationId) ? "is-sel" : ""}>
                {write && <td><input type="checkbox" checked={sel.has(r.applicationId)} onChange={() => toggle(r.applicationId)} aria-label={`Select ${r.name}`} /></td>}
                <td><button type="button" className="ap-name" onClick={() => onOpen(r.candidateId)}>{r.name}</button><div className="tk-muted" style={{ fontSize: 11 }}>{r.reference} · {r.email || r.phone}</div>{r.skills.length > 0 && <div className="tk-muted" style={{ fontSize: 11 }}>{r.skills.slice(0, 4).join(", ")}</div>}</td>
                <td>{r.job}<div className="tk-muted" style={{ fontSize: 11 }}>{r.department}</div></td>
                <td><span className="ap-pill">{r.stageLabel}</span>{r.talentPool && <span className="ap-pill" style={{ marginLeft: 4 }}>Pool</span>}</td>
                <td>{r.years != null ? `${r.years} yrs` : "—"}{r.noticeDays != null && <div className="tk-muted" style={{ fontSize: 11 }}>notice {r.noticeDays}d</div>}</td>
                <td>{r.city || "—"}</td>
                <td>{r.expectedSalary != null ? `${r.salaryCurrency} ${Number(r.expectedSalary).toLocaleString()}` : "—"}</td>
                <td>{day(r.appliedAt)}</td>
                <td>{SRC[r.source] ?? r.source}</td>
                <td>{r.assessment ? <button type="button" className="ap-name" style={{ fontWeight: 600 }} onClick={() => onOpenAttempt?.(r.assessment.id)}><AssessPill a={r.assessment} /></button> : <AssessPill a={null} />}</td>
              </tr>
            ))}
            {rows.length === 0 && !list.isLoading && <tr><td colSpan={write ? 10 : 9} className="tk-muted" style={{ padding: 24, textAlign: "center" }}>{(list.data?.all ?? 0) === 0 ? "No applications yet." : "No candidate matches these filters."}</td></tr>}
          </tbody>
        </table>
        {list.isLoading && <p style={{ padding: 12 }}><Loader2 className="animate-spin" size={16} /></p>}
      </div>

      <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap", justifyContent: "space-between" }}>
        <span className="tk-muted" style={{ fontSize: 12 }}>Page {f.page} of {pages}</span>
        <span style={{ display: "flex", gap: 6 }}>
          <button type="button" className="tk-btn" disabled={f.page <= 1} onClick={() => setF({ ...f, page: 1 })}>« First</button>
          <button type="button" className="tk-btn" disabled={f.page <= 1} onClick={() => setF({ ...f, page: f.page - 1 })}>‹ Previous</button>
          <button type="button" className="tk-btn" disabled={f.page >= pages} onClick={() => setF({ ...f, page: f.page + 1 })}>Next ›</button>
          <button type="button" className="tk-btn" disabled={f.page >= pages} onClick={() => setF({ ...f, page: pages })}>Last »</button>
        </span>
      </div>
    </div>
  );
}
