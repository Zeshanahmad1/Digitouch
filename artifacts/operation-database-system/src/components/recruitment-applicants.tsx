import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Loader2, Search, CheckSquare, Send } from "lucide-react";
import { apiFetch } from "@/lib/api-fetch";

const PILL: Record<string, string> = {
  passed: "#16a34a",
  failed: "#dc2626",
  pending_marking: "#d97706",
  in_progress: "#2563eb",
  invited: "#6366f1",
  expired: "#6b7280",
  none: "#9ca3af",
};

export function AssessPill({ a }: { a?: { status?: string; label?: string; pct?: number | null; focusLost?: number } | null }) {
  if (!a || a.status === "none") return <span className="tk-muted text-[11px]">No test</span>;
  const bg = PILL[a.status ?? "none"] ?? "#6b7280";
  return (
    <span className="hx-pill" style={{ background: bg }}>
      {a.label ?? a.status}{a.pct != null ? ` ${a.pct}%` : ""}{a.focusLost ? ` · ${a.focusLost} blur` : ""}
    </span>
  );
}

export default function Applicants({ write, onOpen, onOpenAttempt }: { write: boolean; onOpen: (id: number) => void; onOpenAttempt: (id: number) => void }) {
  const qc = useQueryClient();
  const [q, setQ] = useState("");
  const [stage, setStage] = useState("");
  const [jobId, setJobId] = useState("");
  const [page, setPage] = useState(1);
  const [selected, setSelected] = useState<number[]>([]);
  const [bulkStage, setBulkStage] = useState("");
  const [bulkReason, setBulkReason] = useState("");
  const [msg, setMsg] = useState("");

  const params = new URLSearchParams({ page: String(page), pageSize: "50" });
  if (q.trim()) params.set("q", q.trim());
  if (stage) params.set("stage", stage);
  if (jobId) params.set("jobId", jobId);

  const list = useQuery({
    queryKey: ["rc-applicants", q, stage, jobId, page],
    queryFn: () => apiFetch<any>(`/recruitment/applicants?${params.toString()}`),
  });
  const jobs = useQuery({ queryKey: ["rc-jobs"], queryFn: () => apiFetch<any[]>("/recruitment/jobs") });
  const cfg = useQuery({ queryKey: ["rc-config"], queryFn: () => apiFetch<any>("/recruitment/config") });

  const invite = useMutation({
    mutationFn: (ids: number[]) => apiFetch<any>("/recruitment/assessments/invite", { method: "POST", body: JSON.stringify({ applicationIds: ids, deliver: "manual" }) }),
    onSuccess: (r) => { setMsg(`Invited: ${r.sent}, Failed: ${r.failed}`); qc.invalidateQueries({ queryKey: ["rc-applicants"] }); },
  });
  const bulkMove = useMutation({
    mutationFn: () => apiFetch<any>("/recruitment/bulk", { method: "POST", body: JSON.stringify({ applicationIds: selected, action: "move", stage: bulkStage, reason: bulkReason }) }),
    onSuccess: (r) => { setMsg(`Moved ${r.done}, Failed ${r.failed}`); setSelected([]); setBulkStage(""); setBulkReason(""); qc.invalidateQueries({ queryKey: ["rc-applicants"] }); },
  });

  const rows = list.data?.rows ?? [];
  const total = list.data?.total ?? 0;

  return (
    <div className="space-y-3 text-xs">
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative">
          <Search size={13} className="absolute left-2.5 top-2 text-muted-foreground" />
          <input className="pl-7 pr-2 py-1 border rounded" placeholder="Search applicants…" value={q} onChange={(e) => { setQ(e.target.value); setPage(1); }} />
        </div>
        <select value={jobId} onChange={(e) => { setJobId(e.target.value); setPage(1); }}>
          <option value="">All vacancies</option>
          {(jobs.data ?? []).map((j: any) => <option key={j.id} value={j.id}>{j.title}</option>)}
        </select>
        <select value={stage} onChange={(e) => { setStage(e.target.value); setPage(1); }}>
          <option value="">All stages</option>
          {(cfg.data?.stages ?? []).filter((s: any) => s.enabled).map((s: any) => <option key={s.key} value={s.key}>{s.label}</option>)}
        </select>
        <span className="tk-muted">{total} matching applicant(s)</span>
      </div>

      {write && selected.length > 0 && (
        <div className="tk-card tk-detail flex flex-wrap items-center gap-2">
          <strong className="flex items-center gap-1"><CheckSquare size={13} /> {selected.length} selected</strong>
          <button type="button" className="tk-btn" disabled={invite.isPending} onClick={() => invite.mutate(selected)}>
            <Send size={12} /> Send assessment invite
          </button>
          <select value={bulkStage} onChange={(e) => setBulkStage(e.target.value)}>
            <option value="">Move stage to…</option>
            {(cfg.data?.stages ?? []).filter((s: any) => s.enabled).map((s: any) => <option key={s.key} value={s.key}>{s.label}</option>)}
          </select>
          <input placeholder="Reason / note" value={bulkReason} onChange={(e) => setBulkReason(e.target.value)} />
          <button type="button" className="tk-btn tk-btn-primary" disabled={!bulkStage || bulkMove.isPending} onClick={() => bulkMove.mutate()}>Apply bulk move</button>
        </div>
      )}

      {msg && <p className="font-semibold text-primary" role="status">{msg}</p>}
      {list.isLoading && <Loader2 className="animate-spin" size={16} />}

      <div className="tk-card tk-detail overflow-x-auto">
        <table className="tk-table">
          <thead>
            <tr>
              <th><input type="checkbox" checked={rows.length > 0 && rows.every((r: any) => selected.includes(r.applicationId))} onChange={(e) => setSelected(e.target.checked ? rows.map((r: any) => r.applicationId) : [])} /></th>
              <th>Applicant</th>
              <th>Vacancy</th>
              <th>Stage</th>
              <th>Exp</th>
              <th>Assessment</th>
              <th>Applied</th>
            </tr>
          </thead>
          <tbody>
            {rows.length === 0 && !list.isLoading && <tr><td colSpan={7} className="tk-muted text-center py-4">No applicants match your filters.</td></tr>}
            {rows.map((r: any) => (
              <tr key={r.applicationId}>
                <td><input type="checkbox" checked={selected.includes(r.applicationId)} onChange={(e) => setSelected((cur) => e.target.checked ? [...cur, r.applicationId] : cur.filter((id) => id !== r.applicationId))} /></td>
                <td>
                  <button type="button" className="font-bold text-left hover:underline" onClick={() => onOpen(r.candidateId)}>{r.name}</button>
                  <div className="tk-muted text-[11px]">{[r.email, r.city].filter(Boolean).join(" · ")}</div>
                </td>
                <td>{r.job}</td>
                <td><span className="tk-chip">{r.stageLabel}</span></td>
                <td>{r.years != null ? `${r.years}y` : "—"}</td>
                <td>
                  {r.assessment ? (
                    <button type="button" className="underline" onClick={() => onOpenAttempt(r.assessment.id)}>
                      <AssessPill a={r.assessment} />
                    </button>
                  ) : <AssessPill a={null} />}
                </td>
                <td>{r.appliedAt ? new Date(r.appliedAt).toLocaleDateString() : "—"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
