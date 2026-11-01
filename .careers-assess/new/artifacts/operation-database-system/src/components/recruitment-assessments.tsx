// @ts-nocheck -- loosely typed API payloads (see the note at the top of src/App.tsx)
/**
 * Assessments tab of the Recruitment workspace:
 *  - Results: every invitation with its state and score; open one to read the answers, mark the written answers, cancel or resend the link.
 *  - Library: the built-in assessments (answer keys are shown to the HR Manager only) and the ones HR wrote.
 *  - New manual assessment: HR writes their own questions, time limit and pass mark.
 * Tab-leave and paste counts are shown as signals for a person to read, never as proof.
 */
import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Loader2, Plus, Trash2 } from "lucide-react";
import { apiFetch } from "@/lib/api-fetch";
import { AssessPill } from "@/components/recruitment-applicants";

const post = (path: string, body: any) => apiFetch<any>(path, { method: "POST", body: JSON.stringify(body ?? {}) });
const when = (iso?: string) => (iso ? new Date(iso).toLocaleString() : "—");
const refresh = (qc: any) => qc.invalidateQueries({ predicate: (q: any) => String(q.queryKey[0]).startsWith("rc-") });
const STATE_FILTER = [["", "All"], ["in_progress", "In progress"], ["submitted", "Submitted"], ["timed_out", "Time ended"], ["invited", "Invited"], ["expired", "Link expired"], ["revoked", "Cancelled"]];

export function AttemptDetail({ id, write, onClose, onOpenCandidate }: any) {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ["rc-attempt", id], queryFn: () => apiFetch<any>(`/recruitment/attempts/${id}`) });
  const [scores, setScores] = useState<any>({}); const [note, setNote] = useState(""); const [msg, setMsg] = useState(""); const [link, setLink] = useState("");
  const a = q.data;
  const run = async (fn: () => Promise<any>) => { setMsg(""); try { await fn(); refresh(qc); } catch (e: any) { setMsg(e?.message || "That did not work."); } };
  if (q.isLoading) return <Loader2 className="animate-spin" size={16} />;
  if (!a) return <p className="tk-error">This attempt could not be loaded.</p>;
  const written = (a.review ?? []).filter((x: any) => x.kind === "text");
  const m = a.marks;
  return (
    <div style={{ display: "grid", gap: 10 }}>
      <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}><button type="button" className="tk-btn" onClick={onClose}>← Back</button><button type="button" className="tk-btn" onClick={() => onOpenCandidate?.(a.candidateId)}>Open candidate</button></div>
      <div className="tk-card tk-detail" style={{ display: "grid", gap: 6 }}>
        <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}><h2 style={{ margin: 0 }}>{a.title}</h2><span className="ap-pill">{a.label}</span>{m?.pct != null && <span className={`ap-pill ${m.passed ? "is-good" : "is-bad"}`}>{m.pct}% · {m.passed ? "passed" : `below ${a.passPct}%`}</span>}{a.waitingForMarking && <span className="ap-pill is-wait">Written answers need marking</span>}</div>
        <div className="tk-muted" style={{ fontSize: 13 }}>APP-{String(a.applicationId).padStart(5, "0")} · {a.durationMin} min · pass mark {a.passPct}% · invited {when(a.invitedAt)} by {a.invitedBy} · link valid until {when(a.expiresAt)}</div>
        <div className="tk-muted" style={{ fontSize: 13 }}>Started {when(a.startedAt)} · {a.submittedAt ? `ended ${when(a.submittedAt)}` : "not finished"}{a.retakeReason ? ` · retake allowed: ${a.retakeReason}` : ""}</div>
        {(a.state === "submitted" || a.state === "timed_out") && <div className="tk-muted" style={{ fontSize: 13 }}>Integrity signals (for a person to read, not proof): left the tab {a.focusLost} time(s), pasted into written answers {a.pastes} time(s).{a.state === "timed_out" ? " Time ran out, so the saved answers were submitted automatically." : ""}</div>}
        {m && <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>{m.sections.map((s: any) => <span key={s.topic} className="ap-pill">{s.topic}: {s.got}/{s.max}</span>)}</div>}
        {m && <div className="tk-muted" style={{ fontSize: 13 }}>Answered {m.answered} of {m.questions} · automatic marks {m.autoScore}/{m.autoMax}{m.manualMax ? ` · written ${m.manualScore ?? "waiting"}/${m.manualMax}` : ""}</div>}
        {a.gradedBy && <div className="tk-muted" style={{ fontSize: 13 }}>Marked by {a.gradedBy} on {when(a.gradedAt)}{a.gradeNote ? `: ${a.gradeNote}` : ""}</div>}
      </div>
      {msg && <p className="tk-error" role="alert">{msg}</p>}
      {write && (a.state === "invited" || a.state === "expired" || a.state === "in_progress") && (
        <div className="tk-card tk-detail" style={{ display: "flex", gap: 6, flexWrap: "wrap", alignItems: "center" }}>
          {(a.state === "invited" || a.state === "expired") && <button type="button" className="tk-btn" onClick={() => run(async () => { const r = await post(`/recruitment/attempts/${id}/resend`, { deliver: "email" }); setLink(r.link); setMsg(r.message); })}>Make a new link and email it</button>}
          {(a.state === "invited" || a.state === "expired") && <button type="button" className="tk-btn" onClick={() => run(async () => { const r = await post(`/recruitment/attempts/${id}/resend`, { deliver: "manual" }); setLink(r.link); })}>Make a new link (I will send it)</button>}
          <button type="button" className="tk-btn tk-btn-danger" onClick={() => { const why = window.prompt("Reason for cancelling this invitation (required)"); if (why) run(() => post(`/recruitment/attempts/${id}/revoke`, { reason: why })); }}>Cancel invitation</button>
          {link && <button type="button" className="tk-btn" onClick={async () => { try { await navigator.clipboard.writeText(link); } catch { window.prompt("Copy this link", link); } }}>Copy new link</button>}
        </div>
      )}
      {(a.review ?? []).length > 0 && (
        <div className="tk-card tk-detail" style={{ display: "grid", gap: 10 }}>
          <strong>Answers</strong>
          {a.review.map((x: any, i: number) => {
            const given = x.given, right = x.answer;
            const ok = x.kind !== "text" && Array.isArray(given) && right && given.length === right.length && [...given].sort().every((v: number, n: number) => v === [...right].sort()[n]);
            return (
              <div key={x.id} style={{ borderTop: "1px solid var(--border,#e5e7eb)", paddingTop: 8, display: "grid", gap: 4 }}>
                <div><strong>{i + 1}. </strong><span className="ap-pill">{x.topic}</span> <span className="tk-muted" style={{ fontSize: 12 }}>{x.marks} mark(s)</span> {x.kind !== "text" && <span className={`ap-pill ${ok ? "is-good" : "is-bad"}`}>{ok ? "Correct" : given ? "Wrong" : "Not answered"}</span>}</div>
                <div style={{ whiteSpace: "pre-wrap" }}>{x.text}</div>
                {x.kind === "text" ? (
                  <>
                    <div className="tk-card" style={{ padding: 8, whiteSpace: "pre-wrap", fontSize: 13 }}>{given ? String(given) : <span className="tk-muted">No answer</span>}</div>
                    {write && a.waitingForMarking !== undefined && <label style={{ fontSize: 12 }}>Marks (0–{x.marks}) <input type="number" min={0} max={x.marks} step={0.5} value={scores[x.id] ?? x.manualMarks ?? ""} onChange={(e) => setScores({ ...scores, [x.id]: e.target.value })} style={{ width: 80 }} /></label>}
                    {!write && x.manualMarks != null && <span className="tk-muted" style={{ fontSize: 12 }}>Marks: {x.manualMarks}/{x.marks}</span>}
                  </>
                ) : (
                  <div style={{ display: "grid", gap: 2, fontSize: 13 }}>{x.options.map((o: string, n: number) => <div key={n} style={{ color: right?.includes(n) ? "#15803d" : undefined, fontWeight: given?.includes(n) ? 700 : 400 }}>{given?.includes(n) ? "● " : "○ "}{o}{right?.includes(n) ? "  ✓ correct" : ""}</div>)}</div>
                )}
              </div>
            );
          })}
          {write && written.length > 0 && (
            <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "end" }}>
              <label>Note (optional)<input value={note} onChange={(e) => setNote(e.target.value)} maxLength={500} style={{ minWidth: 260 }} /></label>
              <button type="button" className="tk-btn tk-btn-primary" onClick={() => run(() => post(`/recruitment/attempts/${id}/grade`, { scores: Object.fromEntries(written.map((x: any) => [x.id, scores[x.id] ?? x.manualMarks ?? ""])), note }))}>Save marks</button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

function Results({ onOpen }: any) {
  const [state, setState] = useState("");
  const q = useQuery({ queryKey: ["rc-attempts", state], queryFn: () => apiFetch<any[]>(`/recruitment/attempts${state ? `?state=${state}` : ""}`) });
  return (
    <div style={{ display: "grid", gap: 8 }}>
      <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>{STATE_FILTER.map(([k, l]) => <button key={k} type="button" className={`tk-btn ${state === k ? "tk-btn-primary" : ""}`} onClick={() => setState(k)}>{l}</button>)}</div>
      <p className="tk-muted" style={{ margin: 0, fontSize: 12 }}>To invite candidates, tick them in the Applicants list and press "Send assessment".</p>
      {q.isLoading && <Loader2 className="animate-spin" size={16} />}
      {q.data && q.data.length === 0 && <p className="tk-muted">No assessments here yet.</p>}
      <div className="ap-scroll" style={{ maxHeight: "60vh" }}>
        <table className="ap-table" style={{ minWidth: 760 }}>
          <thead><tr><th>Application</th><th>Assessment</th><th>Status</th><th>Score</th><th>Invited</th><th>Signals</th></tr></thead>
          <tbody>{(q.data ?? []).map((a: any) => (
            <tr key={a.id}>
              <td><button type="button" className="ap-name" onClick={() => onOpen(a.id)}>APP-{String(a.applicationId).padStart(5, "0")}</button></td>
              <td>{a.title}</td>
              <td><AssessPill a={{ status: a.state === "submitted" || a.state === "timed_out" ? (a.waitingForMarking ? "pending_marking" : a.marks?.passed ? "passed" : "failed") : a.state, label: a.label, pct: a.marks?.pct ?? null, focusLost: a.focusLost }} /></td>
              <td>{a.marks?.pct != null ? `${a.marks.pct}%` : a.waitingForMarking ? "waiting" : "—"}</td>
              <td>{when(a.invitedAt)}</td>
              <td>{a.state === "submitted" || a.state === "timed_out" ? `${a.focusLost} tab leaves · ${a.pastes} pastes` : "—"}</td>
            </tr>
          ))}</tbody>
        </table>
      </div>
    </div>
  );
}

function Library({ write }: any) {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ["rc-assessments"], queryFn: () => apiFetch<any[]>("/recruitment/assessments") });
  const [open, setOpen] = useState("");
  const one = useQuery({ queryKey: ["rc-assessment", open], queryFn: () => apiFetch<any>(`/recruitment/assessments/${open}`), enabled: !!open });
  const [msg, setMsg] = useState("");
  return (
    <div style={{ display: "grid", gap: 8 }}>
      <p className="tk-muted" style={{ margin: 0, fontSize: 12 }}>The built-in tests are original, written for this company from the skills employers list for each role. They are hard, time-limited, and use a different question and option order for every candidate. Nothing is copied from another organisation's test.</p>
      {msg && <p className="tk-error" role="alert">{msg}</p>}
      <div className="cr-grid" style={{ gridTemplateColumns: "repeat(auto-fill,minmax(280px,1fr))" }}>
        {(q.data ?? []).map((a: any) => (
          <div key={a.key} className="tk-card tk-detail" style={{ display: "grid", gap: 4 }}>
            <strong>{a.title}</strong>
            <div className="tk-muted" style={{ fontSize: 12 }}>{a.track}{a.custom ? " · written by HR" : " · built-in"}</div>
            <div style={{ fontSize: 13 }}>{a.durationMin} min · {a.questions} questions ({a.written} written) · {a.marks} marks · pass {a.passPct}%</div>
            <div style={{ display: "flex", gap: 6 }}>
              <button type="button" className="tk-btn" onClick={() => setOpen(open === a.key ? "" : a.key)}>{open === a.key ? "Hide" : write ? "Preview with answers" : "Preview"}</button>
              {write && a.custom && <button type="button" className="tk-btn" onClick={async () => { if (!window.confirm("Archive this assessment? Past results stay.")) return; try { await post(`/recruitment/assessments/${a.key}/archive`, {}); refresh(qc); } catch (e: any) { setMsg(e.message); } }}>Archive</button>}
            </div>
          </div>
        ))}
      </div>
      {open && one.isLoading && <Loader2 className="animate-spin" size={16} />}
      {open && one.data && (
        <div className="tk-card tk-detail" style={{ display: "grid", gap: 10 }}>
          <strong>{one.data.title}</strong><span className="tk-muted" style={{ fontSize: 12 }}>{one.data.instructions}</span>
          {one.data.questions.map((x: any, i: number) => (
            <div key={x.id} style={{ borderTop: "1px solid var(--border,#e5e7eb)", paddingTop: 6, display: "grid", gap: 2 }}>
              <div><strong>{i + 1}.</strong> <span className="ap-pill">{x.topic}</span> <span className="tk-muted" style={{ fontSize: 12 }}>{x.kind === "text" ? "written, marked by a person" : x.kind === "multi" ? "select all" : "one answer"} · {x.marks} mark(s)</span></div>
              <div style={{ whiteSpace: "pre-wrap" }}>{x.text}</div>
              {x.options.map((o: string, n: number) => <div key={n} style={{ fontSize: 13, color: x.answer?.includes(n) ? "#15803d" : undefined }}>○ {o}{x.answer?.includes(n) ? "  ✓" : ""}</div>)}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

const blankQ = () => ({ kind: "single", topic: "", text: "", marks: 2, options: ["", "", "", ""], answer: [0] });
function Builder({ onSaved }: any) {
  const qc = useQueryClient();
  const [f, setF] = useState<any>({ title: "", track: "Custom", durationMin: 30, passPct: 70, instructions: "", questions: [blankQ()] });
  const [msg, setMsg] = useState("");
  const save = useMutation({ mutationFn: () => post("/recruitment/assessments", { ...f, questions: f.questions.map((x: any) => (x.kind === "text" ? { kind: "text", topic: x.topic, text: x.text, marks: x.marks } : { ...x, options: x.options.filter((o: string) => o.trim()) })) }), onSuccess: () => { setMsg("Saved. It is now in the library and can be chosen when sending invitations."); setF({ title: "", track: "Custom", durationMin: 30, passPct: 70, instructions: "", questions: [blankQ()] }); refresh(qc); onSaved?.(); }, onError: (e: any) => setMsg(e.message) });
  const setQ = (i: number, p: any) => setF({ ...f, questions: f.questions.map((x: any, n: number) => (n === i ? { ...x, ...p } : x)) });
  return (
    <form className="tk-card tk-detail" style={{ display: "grid", gap: 8 }} onSubmit={(e) => { e.preventDefault(); setMsg(""); save.mutate(); }}>
      <strong>Write your own assessment</strong>
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
        <label>Title<input required value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} maxLength={100} style={{ minWidth: 240 }} /></label>
        <label>Job area<input value={f.track} onChange={(e) => setF({ ...f, track: e.target.value })} maxLength={40} /></label>
        <label>Time limit (min)<input type="number" min={5} max={180} value={f.durationMin} onChange={(e) => setF({ ...f, durationMin: Number(e.target.value) })} style={{ width: 90 }} /></label>
        <label>Pass mark (%)<input type="number" min={1} max={100} value={f.passPct} onChange={(e) => setF({ ...f, passPct: Number(e.target.value) })} style={{ width: 90 }} /></label>
      </div>
      <label>Instructions for the candidate (optional; the standard strict rules are used if empty)<textarea rows={2} value={f.instructions} onChange={(e) => setF({ ...f, instructions: e.target.value })} maxLength={1500} style={{ width: "100%" }} /></label>
      {f.questions.map((x: any, i: number) => (
        <div key={i} className="tk-card" style={{ padding: 10, display: "grid", gap: 6 }}>
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "end" }}>
            <strong>Q{i + 1}</strong>
            <label>Type<select value={x.kind} onChange={(e) => setQ(i, { kind: e.target.value, answer: e.target.value === "multi" ? [] : [0] })}><option value="single">One correct answer</option><option value="multi">Several correct answers</option><option value="text">Written answer (marked by you)</option></select></label>
            <label>Topic<input value={x.topic} onChange={(e) => setQ(i, { topic: e.target.value })} maxLength={40} /></label>
            <label>Marks<input type="number" min={1} max={20} value={x.marks} onChange={(e) => setQ(i, { marks: Number(e.target.value) })} style={{ width: 70 }} /></label>
            {f.questions.length > 1 && <button type="button" className="tk-btn" onClick={() => setF({ ...f, questions: f.questions.filter((_: any, n: number) => n !== i) })}><Trash2 size={13} /> Remove</button>}
          </div>
          <textarea required rows={2} placeholder="Question" value={x.text} onChange={(e) => setQ(i, { text: e.target.value })} maxLength={1500} style={{ width: "100%" }} />
          {x.kind !== "text" && x.options.map((o: string, n: number) => (
            <div key={n} style={{ display: "flex", gap: 6, alignItems: "center" }}>
              <input type={x.kind === "single" ? "radio" : "checkbox"} name={`ans-${i}`} checked={x.answer.includes(n)} onChange={() => setQ(i, { answer: x.kind === "single" ? [n] : x.answer.includes(n) ? x.answer.filter((v: number) => v !== n) : [...x.answer, n] })} aria-label={`Option ${n + 1} is correct`} />
              <input value={o} placeholder={`Option ${n + 1}`} onChange={(e) => setQ(i, { options: x.options.map((v: string, k: number) => (k === n ? e.target.value : v)) })} maxLength={300} style={{ flex: 1 }} />
            </div>
          ))}
          {x.kind !== "text" && x.options.length < 8 && <button type="button" className="tk-btn" onClick={() => setQ(i, { options: [...x.options, ""] })}>+ Option</button>}
          {x.kind !== "text" && <span className="tk-muted" style={{ fontSize: 12 }}>Tick the correct option{x.kind === "multi" ? "s" : ""}. Blank options are ignored.</span>}
        </div>
      ))}
      <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
        <button type="button" className="tk-btn" disabled={f.questions.length >= 80} onClick={() => setF({ ...f, questions: [...f.questions, blankQ()] })}><Plus size={13} /> Add question</button>
        <button type="submit" className="tk-btn tk-btn-primary" disabled={save.isPending}>{save.isPending ? "Saving…" : "Save assessment"}</button>
        {msg && <span role="status">{msg}</span>}
      </div>
    </form>
  );
}

export default function Assessments({ write, openId, onOpenCandidate }: any) {
  const [sub, setSub] = useState("results");
  const [attempt, setAttempt] = useState<number | null>(openId ?? null);
  if (attempt) return <AttemptDetail id={attempt} write={write} onClose={() => setAttempt(null)} onOpenCandidate={onOpenCandidate} />;
  const tabs = [["results", "Results"], ["library", "Library"], ...(write ? [["new", "Write my own"]] : [])];
  return (
    <div style={{ display: "grid", gap: 10 }}>
      <div className="ca-tabs" role="tablist" aria-label="Assessments">{tabs.map(([k, l]) => <button key={k} type="button" role="tab" aria-selected={sub === k} className={sub === k ? "is-active" : ""} onClick={() => setSub(k)}>{l}</button>)}</div>
      {sub === "results" && <Results onOpen={setAttempt} />}
      {sub === "library" && <Library write={write} />}
      {sub === "new" && write && <Builder onSaved={() => setSub("library")} />}
    </div>
  );
}
