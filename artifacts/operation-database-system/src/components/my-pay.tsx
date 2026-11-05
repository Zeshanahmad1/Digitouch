// @ts-nocheck -- loosely typed API payloads (see the note at the top of src/App.tsx)
/**
 * My Pay & Appraisals (Phase 8): every employee sees only their own payslips and their own appraisal self-assessments.
 * A payslip appears after the CEO has approved the month's payroll. Nothing here shows anyone else's data.
 */
import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Loader2 } from "lucide-react";
import { apiFetch, apiUrl, deviceId } from "@/lib/api-fetch";
import { useCurrentMemberState } from "@/hooks/use-current-member";

const money = (minor: number, c: string) => { const a = (minor ?? 0) / 100; try { return new Intl.NumberFormat(undefined, { style: "currency", currency: c }).format(a); } catch { return `${c} ${a.toFixed(2)}`; } };
const err = (m: any) => (m?.error ? <p className="tk-error" role="alert">{m.error?.message || "That did not work."}</p> : null);

export default function MyPayPage() {
  const { member } = useCurrentMemberState();
  if (!member || member.role === "read_only_member") return null;
  return (
    <div className="tk-page" style={{ display: "grid", gap: 12 }}>
      <div><h1 className="tk-title" style={{ margin: 0 }}>My Pay & Appraisals</h1>
        <div className="tk-muted" style={{ fontSize: 12 }}>Only you can see this page's data.</div></div>
      <Payslips />
      <Appraisals />
    </div>
  );
}

function Payslips() {
  const [msg, setMsg] = useState("");
  const q = useQuery({ queryKey: ["my-payslips"], queryFn: () => apiFetch<any>("/my/payslips") });
  const pdf = async (p: any) => {
    setMsg("");
    try {
      const res = await fetch(apiUrl(`/my/payslips/${p.runId}/pdf`), { credentials: "include", headers: { "X-Device-Id": deviceId() } });
      if (!res.ok) throw new Error(`The download failed (${res.status}).`);
      const url = URL.createObjectURL(await res.blob());
      const a = document.createElement("a"); a.href = url; a.download = `payslip-${p.period}.pdf`; a.click(); URL.revokeObjectURL(url);
    } catch (e: any) { setMsg(e?.message || "The download failed."); }
  };
  return (
    <div className="tk-card tk-detail" style={{ display: "grid", gap: 8 }}>
      <h3 style={{ margin: 0, fontSize: 15 }}>My payslips</h3>
      <div className="tk-muted" style={{ fontSize: 12 }}>{q.data?.note}</div>
      {q.isLoading && <Loader2 className="animate-spin" size={16} />}
      {q.isError && <p className="tk-error" role="alert">Your payslips could not be loaded.</p>}
      {msg && <p className="tk-error" role="alert">{msg}</p>}
      {q.data && q.data.payslips.length === 0 && <p className="tk-muted" style={{ margin: 0 }}>No payslips yet.</p>}
      {(q.data?.payslips ?? []).map((p: any) => (
        <div key={p.runId} style={{ display: "flex", justifyContent: "space-between", gap: 8, flexWrap: "wrap", alignItems: "center", borderTop: "1px solid var(--border, #e5e7eb)", paddingTop: 6 }}>
          <span><strong>{p.period}</strong> <span className="tk-muted" style={{ fontSize: 12 }}>{p.status === "paid" ? `paid ${p.paidOn}` : "approved, payment pending"}</span></span>
          <span><strong>{money(p.line.netMinor, p.currency)}</strong> <button type="button" className="tk-btn" onClick={() => pdf(p)}>Download PDF</button></span>
        </div>))}
    </div>
  );
}

function Appraisals() {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ["my-appraisals"], queryFn: () => apiFetch<any>("/hr/my/appraisals") });
  const [form, setForm] = useState({});
  const submit = useMutation({ mutationFn: (id: number) => apiFetch(`/hr/my/appraisals/${id}/self`, { method: "POST", body: JSON.stringify(form[id] ?? {}) }), onSuccess: () => qc.invalidateQueries({ queryKey: ["my-appraisals"] }) });
  const set = (id: number, k: string, v: string) => setForm({ ...form, [id]: { ...form[id], [k]: v } });
  return (
    <div className="tk-card tk-detail" style={{ display: "grid", gap: 8 }}>
      <h3 style={{ margin: 0, fontSize: 15 }}>My appraisals</h3>
      {q.isLoading && <Loader2 className="animate-spin" size={16} />}
      {q.isError && <p className="tk-error" role="alert">Your appraisals could not be loaded.</p>}
      {q.data && q.data.cycles.length === 0 && <p className="tk-muted" style={{ margin: 0 }}>No appraisal cycle is open for you.</p>}
      {err(submit)}
      {(q.data?.cycles ?? []).map((c: any) => (
        <div key={c.id} style={{ display: "grid", gap: 6, borderTop: "1px solid var(--border, #e5e7eb)", paddingTop: 6 }}>
          <strong>{c.name}</strong>
          <div className="tk-muted" style={{ fontSize: 12 }}>Period {c.periodFrom} to {c.periodTo} · self-assessment due {c.selfDue}</div>
          {c.mine ? (
            <div style={{ fontSize: 13 }}>You submitted your self-assessment (rating {c.mine.rating}/5). Your reviewer will record the review.</div>
          ) : (
            <>
              <label>Self rating (1 to 5) <select value={form[c.id]?.rating ?? ""} onChange={(e) => set(c.id, "rating", e.target.value)}><option value="">Choose…</option>{[1, 2, 3, 4, 5].map((n) => <option key={n} value={n}>{n}</option>)}</select></label>
              <label>What I achieved<textarea rows={3} style={{ width: "100%" }} maxLength={1500} value={form[c.id]?.achievements ?? ""} onChange={(e) => set(c.id, "achievements", e.target.value)} /></label>
              <label>Challenges<textarea rows={2} style={{ width: "100%" }} maxLength={1000} value={form[c.id]?.challenges ?? ""} onChange={(e) => set(c.id, "challenges", e.target.value)} /></label>
              <label>Goals for next period<textarea rows={2} style={{ width: "100%" }} maxLength={1000} value={form[c.id]?.goals ?? ""} onChange={(e) => set(c.id, "goals", e.target.value)} /></label>
              <div><button type="button" className="tk-btn tk-btn-primary" disabled={submit.isPending} onClick={() => { if (confirm("Submit your self-assessment? You cannot change it afterwards.")) submit.mutate(c.id); }}>Submit self-assessment</button></div>
            </>)}
        </div>))}
    </div>
  );
}
