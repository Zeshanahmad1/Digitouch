import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Loader2, ClipboardCheck } from "lucide-react";
import { apiFetch } from "@/lib/api-fetch";
import { AssessPill } from "@/components/recruitment-applicants";

export default function AssessmentsTab({ write, openId, onOpenCandidate }: { write: boolean; openId: number | null; onOpenCandidate: (id: number) => void }) {
  const qc = useQueryClient();
  const [selectedAttempt, setSelectedAttempt] = useState<number | null>(openId);
  const [stateFilter, setStateFilter] = useState("");
  const [scores, setScores] = useState<Record<string, string>>({});
  const [gradeNote, setGradeNote] = useState("");
  const [msg, setMsg] = useState("");

  const lib = useQuery({ queryKey: ["rc-assessments"], queryFn: () => apiFetch<any[]>("/recruitment/assessments") });
  const attempts = useQuery({
    queryKey: ["rc-attempts", stateFilter],
    queryFn: () => apiFetch<any[]>(`/recruitment/attempts${stateFilter ? `?state=${stateFilter}` : ""}`),
  });
  const detail = useQuery({
    queryKey: ["rc-attempt", selectedAttempt],
    enabled: !!selectedAttempt,
    queryFn: () => apiFetch<any>(`/recruitment/attempts/${selectedAttempt}`),
  });

  const refresh = () => {
    qc.invalidateQueries({ queryKey: ["rc-attempts"] });
    qc.invalidateQueries({ queryKey: ["rc-attempt", selectedAttempt] });
  };

  const grade = useMutation({
    mutationFn: () => apiFetch<any>(`/recruitment/attempts/${selectedAttempt}/grade`, {
      method: "POST",
      body: JSON.stringify({
        scores: Object.fromEntries(Object.entries(scores).map(([k, v]) => [k, Number(v)])),
        note: gradeNote,
      }),
    }),
    onSuccess: (r) => { setMsg(`Graded: ${r.pct}% (${r.passed ? "Passed" : "Failed"})`); refresh(); },
  });
  const resend = useMutation({
    mutationFn: (id: number) => apiFetch<any>(`/recruitment/attempts/${id}/resend`, { method: "POST", body: JSON.stringify({ deliver: "manual" }) }),
    onSuccess: (r) => { setMsg(`New link created: ${r.link}`); refresh(); },
  });

  if (selectedAttempt && detail.data) {
    const a = detail.data;
    return (
      <div className="space-y-3 text-xs">
        <button type="button" className="tk-btn" onClick={() => setSelectedAttempt(null)}>← Back to attempts</button>
        <div className="tk-card tk-detail space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <strong>{a.title}</strong>
            <button type="button" className="underline" onClick={() => onOpenCandidate(a.candidateId)}>Open candidate #{a.candidateId}</button>
          </div>
          <div className="tk-muted">State: {a.label} · Focus lost: {a.focusLost} · Pastes: {a.pastes} {a.marks ? `· Score: ${a.marks.pct}%` : ""}</div>
          {msg && <p className="font-semibold text-primary">{msg}</p>}
          {(a.review ?? []).map((q: any) => (
            <div key={q.id} className="border-t border-border/50 pt-2 space-y-1">
              <div><strong>{q.text}</strong> <span className="tk-muted">({q.marks} marks · {q.kind})</span></div>
              <div>Given: <span className="font-mono">{q.given ?? "—"}</span></div>
              {q.kind === "text" && write && (
                <label>Marks (0–{q.marks}): <input type="number" min={0} max={q.marks} value={scores[q.id] ?? q.manualMarks ?? ""} onChange={(e) => setScores({ ...scores, [q.id]: e.target.value })} style={{ width: 70 }} /></label>
              )}
            </div>
          ))}
          {write && (a.state === "submitted" || a.state === "timed_out") && (
            <div className="flex flex-wrap gap-2 pt-2">
              <input placeholder="Marker note" value={gradeNote} onChange={(e) => setGradeNote(e.target.value)} />
              <button type="button" className="tk-btn tk-btn-primary" disabled={grade.isPending} onClick={() => grade.mutate()}>Save marks</button>
            </div>
          )}
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-4 text-xs">
      <div className="tk-card tk-detail space-y-2">
        <strong className="flex items-center gap-1.5"><ClipboardCheck size={14} /> Assessment Library ({(lib.data ?? []).length})</strong>
        <div className="flex flex-wrap gap-2">
          {(lib.data ?? []).map((a: any) => (
            <div key={a.key} className="rounded-xl border border-border/60 px-3 py-2">
              <div className="font-bold">{a.title}</div>
              <div className="tk-muted">{a.durationMin} min · {a.questions} questions · pass {a.passPct}%</div>
            </div>
          ))}
        </div>
      </div>

      <div className="flex items-center gap-2">
        <label>Filter state <select value={stateFilter} onChange={(e) => setStateFilter(e.target.value)}>
          <option value="">All</option>
          <option value="invited">Invited</option>
          <option value="in_progress">In progress</option>
          <option value="submitted">Submitted</option>
          <option value="timed_out">Timed out</option>
          <option value="expired">Expired</option>
        </select></label>
        {msg && <span className="font-semibold text-primary">{msg}</span>}
      </div>

      {attempts.isLoading && <Loader2 className="animate-spin" size={16} />}
      <div className="tk-card tk-detail overflow-x-auto">
        <table className="tk-table">
          <thead><tr><th>Attempt</th><th>Assessment</th><th>Status</th><th>Invited</th><th>Actions</th></tr></thead>
          <tbody>
            {(attempts.data ?? []).length === 0 && !attempts.isLoading && <tr><td colSpan={5} className="tk-muted text-center py-4">No assessment attempts yet.</td></tr>}
            {(attempts.data ?? []).map((t: any) => (
              <tr key={t.id}>
                <td>#{t.id} (App #{t.applicationId})</td>
                <td>{t.title}</td>
                <td><AssessPill a={{ status: t.state === "submitted" || t.state === "timed_out" ? (t.waitingForMarking ? "pending_marking" : t.marks?.passed ? "passed" : "failed") : t.state, label: t.label, pct: t.marks?.pct ?? null, focusLost: t.focusLost }} /></td>
                <td>{new Date(t.invitedAt).toLocaleDateString()}</td>
                <td className="flex gap-1">
                  <button type="button" className="tk-btn" onClick={() => setSelectedAttempt(t.id)}>Inspect</button>
                  {write && (t.state === "invited" || t.state === "expired") && (
                    <button type="button" className="tk-btn" onClick={() => resend.mutate(t.id)}>New Link</button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
