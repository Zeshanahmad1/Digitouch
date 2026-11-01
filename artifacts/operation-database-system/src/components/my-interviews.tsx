// @ts-nocheck -- loosely typed API payloads (see the note at the top of src/App.tsx)
/**
 * My interviews: for every team member who is an interviewer. Shows only the interviews assigned to them, a limited view of the candidate
 * (no email, phone or HR notes), the CV, the join details and their own scorecard form. Other interviewers' scores are never shown here.
 */
import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ExternalLink, Loader2 } from "lucide-react";
import { apiFetch, apiUrl } from "@/lib/api-fetch";

const REC = { strong_yes: "Strong yes", yes: "Yes", no: "No", strong_no: "Strong no" };
const STATUS = { scheduled: ["Scheduled", "#2563eb"], completed: ["Completed", "#16a34a"], cancelled: ["Cancelled", "#6b7280"], no_show: ["No-show", "#dc2626"] };
const fmt = (iso: string, tz?: string) => new Date(iso).toLocaleString([], { dateStyle: "medium", timeStyle: "short", ...(tz ? { timeZone: tz } : {}) });
async function download(path: string, name: string) {
  const res = await fetch(apiUrl(path), { credentials: "include" });
  if (!res.ok) throw new Error("The download failed.");
  const url = URL.createObjectURL(await res.blob());
  const a = document.createElement("a"); a.href = url; a.download = name; a.click(); URL.revokeObjectURL(url);
}

function Scorecard({ item, criteria, onDone }: any) {
  const prev = item.myScorecard;
  const [scores, setScores] = useState<any>(prev?.scores ?? {});
  const [rec, setRec] = useState(prev?.recommendation ?? "");
  const [strengths, setStrengths] = useState(prev?.strengths ?? "");
  const [concerns, setConcerns] = useState(prev?.concerns ?? "");
  const save = useMutation({ mutationFn: () => apiFetch(`/recruitment/my-interviews/${item.id}/scorecard`, { method: "POST", body: JSON.stringify({ scores, recommendation: rec, strengths, concerns }) }), onSuccess: onDone });
  return (
    <form className="tk-card tk-detail" style={{ display: "grid", gap: 6 }} onSubmit={(e) => { e.preventDefault(); save.mutate(); }}>
      <strong>{prev ? "Your scorecard (you can update it)" : "Your scorecard"}</strong>
      {criteria.map((c: any) => (
        <div key={c.key} style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
          <span style={{ minWidth: 190 }}>{c.label}</span>
          {[1, 2, 3, 4, 5].map((n) => <label key={n} style={{ display: "flex", gap: 3 }}><input type="radio" name={`${item.id}-${c.key}`} checked={scores[c.key] === n} onChange={() => setScores({ ...scores, [c.key]: n })} />{n}</label>)}
        </div>
      ))}
      <span className="tk-muted" style={{ fontSize: 12 }}>1 = poor, 5 = excellent</span>
      <label>Recommendation <select value={rec} onChange={(e) => setRec(e.target.value)} required><option value="">Choose…</option>{Object.entries(REC).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>
      <label>Strengths <textarea rows={2} value={strengths} onChange={(e) => setStrengths(e.target.value)} maxLength={1500} style={{ width: "100%" }} /></label>
      <label>Concerns {(rec === "no" || rec === "strong_no") && "(required)"} <textarea rows={2} value={concerns} onChange={(e) => setConcerns(e.target.value)} maxLength={1500} style={{ width: "100%" }} /></label>
      {save.error && <p className="tk-error" role="alert">{save.error.message}</p>}
      <div><button type="submit" className="tk-btn tk-btn-primary" disabled={save.isPending}>{save.isPending ? "Saving…" : prev ? "Update scorecard" : "Submit scorecard"}</button></div>
    </form>
  );
}

export default function MyInterviews() {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ["rc-my-interviews"], queryFn: () => apiFetch<any>("/recruitment/my-interviews") });
  const [err, setErr] = useState("");
  const list = q.data?.interviews ?? [];
  return (
    <div className="tk-page" style={{ display: "grid", gap: 12 }}>
      <div><h1 className="tk-title" style={{ margin: 0 }}>My interviews</h1><div className="tk-muted" style={{ fontSize: 12 }}>Interviews you are assigned to (the last 30 days and upcoming). Candidate details are for this interview only; please keep them private.</div></div>
      {q.isLoading && <Loader2 className="animate-spin" size={16} />}
      {q.isError && <p className="tk-error" role="alert">Your interviews could not be loaded.</p>}
      {q.data && list.length === 0 && <p className="tk-muted">You have no interviews assigned.</p>}
      {err && <p className="tk-error" role="alert">{err}</p>}
      {list.map((i: any) => (
        <div key={i.id} className="tk-card tk-detail" style={{ display: "grid", gap: 6 }}>
          <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
            <strong>{i.roundLabel}: {i.candidate?.name ?? "Candidate"}</strong>
            <span style={{ padding: "1px 9px", borderRadius: 99, fontSize: 12, fontWeight: 700, color: "#fff", background: STATUS[i.status]?.[1] }}>{STATUS[i.status]?.[0]}</span>
            <span className="tk-muted" style={{ fontSize: 12 }}>{i.job} · {i.reference}</span>
          </div>
          <div>{fmt(i.startsAt)} <span className="tk-muted">({i.durationMin} min · your time)</span>{i.timeZone ? <span className="tk-muted"> · {fmt(i.startsAt, i.timeZone)} {i.timeZone}</span> : null}</div>
          <div>{i.modeLabel === "online" ? "Online" : i.mode === "phone" ? `By telephone${i.phoneNote ? `: ${i.phoneNote}` : ""}` : `In person: ${i.location}`}
            {i.join && i.status === "scheduled" && <> · <a className="tk-btn tk-btn-primary" href={i.join} target="_blank" rel="noopener noreferrer">Join meeting <ExternalLink size={12} style={{ verticalAlign: "-2px" }} /></a></>}</div>
          {i.notes && <div style={{ whiteSpace: "pre-wrap", fontSize: 13 }}>{i.notes}</div>}
          {i.candidate && (
            <details><summary>Candidate</summary>
              <div style={{ display: "grid", gap: 3, paddingTop: 6 }}>
                <div className="tk-muted">{[i.candidate.headline, i.candidate.currentCompany, i.candidate.experienceYears != null ? `${i.candidate.experienceYears} yrs` : ""].filter(Boolean).join(" · ")}</div>
                {i.candidate.skills.length > 0 && <div><strong>Skills:</strong> {i.candidate.skills.join(", ")}</div>}
                {i.candidate.qualifications && <div style={{ whiteSpace: "pre-wrap" }}><strong>Qualifications:</strong> {i.candidate.qualifications}</div>}
                {i.candidate.coverNote && <div style={{ whiteSpace: "pre-wrap" }}><strong>Message to HR:</strong> {i.candidate.coverNote}</div>}
                <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                  {i.candidate.links.map((l: any) => <a key={l.url} className="tk-btn" href={l.url} target="_blank" rel="noopener noreferrer">Open {l.platform}</a>)}
                  {i.cvs.map((f: any) => <button key={f.id} type="button" className="tk-btn" onClick={() => download(`/recruitment/my-interviews/${i.id}/cv/${f.id}`, f.fileName).catch((e) => setErr(e.message))}>Download CV ({f.fileName})</button>)}
                </div>
              </div>
            </details>
          )}
          {i.status !== "cancelled" && <details><summary>{i.myScorecard ? "Your scorecard (submitted)" : "Scorecard"}</summary><div style={{ paddingTop: 6 }}><Scorecard item={i} criteria={q.data.criteria} onDone={() => qc.invalidateQueries({ queryKey: ["rc-my-interviews"] })} /></div></details>}
        </div>
      ))}
    </div>
  );
}
