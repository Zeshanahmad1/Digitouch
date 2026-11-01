// @ts-nocheck -- loosely typed API payloads (see the note at the top of src/App.tsx)
/**
 * Audit & Compliance section inside the CEO and Director Operations dashboards.
 * Mounted for those two roles only (the API answers 404 to everyone else). Every row comes from /compliance/* (real audit trails);
 * with nothing recorded it shows an empty state. The confidential bonus trail is deliberately not part of this view.
 */
import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Loader2, ShieldCheck } from "lucide-react";
import { apiFetch, apiUrl, deviceId } from "@/lib/api-fetch";
import { useCurrentMemberState } from "@/hooks/use-current-member";

const when = (iso?: string) => (iso ? new Date(iso).toLocaleString() : "—");
const CAT = { permissions: "Permission changes", people: "People", security: "Security", performance: "Performance reviews", finance: "Finance", hr: "HR", approvals: "Approvals", traffic: "Traffic & Money", operations: "Operations" };
const SEV = { info: "#6b7280", notice: "#2563eb", warning: "#dc2626" };
const CHECK = { ok: ["OK", "#16a34a"], attention: ["Needs attention", "#d97706"], unknown: ["Not checked yet", "#6b7280"] };
const err = (m: any) => (m?.error ? <p className="tk-error" role="alert">{m.error?.message || "That did not work."}</p> : null);

export default function ComplianceSection() {
  const { member } = useCurrentMemberState();
  if (member?.role !== "ceo" && member?.role !== "director") return null; // other roles never mount it, so no request is made
  return <Inner />;
}

function Inner() {
  const [tab, setTab] = useState("overview");
  const [days, setDays] = useState(30);
  return (
    <div className="tk-card tk-pad" style={{ display: "grid", gap: 12, borderLeft: "5px solid #0f766e" }}>
      <div style={{ display: "flex", flexWrap: "wrap", gap: 8, alignItems: "center", justifyContent: "space-between" }}>
        <div>
          <h2 className="tk-title" style={{ margin: 0 }}><ShieldCheck size={16} style={{ verticalAlign: -2 }} /> Audit & Compliance</h2>
          <div className="tk-muted" style={{ fontSize: 12 }}>One read-only view of who did what, when, to which record, why and with what outcome. Audit records cannot be edited or deleted from the app.</div>
        </div>
        <div style={{ display: "flex", gap: 6, flexWrap: "wrap", alignItems: "center" }}>
          <label>Period <select value={days} onChange={(e) => setDays(Number(e.target.value))}>{[7, 30, 90, 365].map((d) => <option key={d} value={d}>{d} days</option>)}</select></label>
          {[["overview", "Overview"], ["ledger", "Ledger"], ["integrity", "Integrity"]].map(([k, l]) => <button key={k} type="button" className={`tk-btn ${tab === k ? "tk-btn-primary" : ""}`} onClick={() => setTab(k)}>{l}</button>)}
        </div>
      </div>
      {tab === "overview" && <Overview days={days} />}
      {tab === "ledger" && <Ledger days={days} />}
      {tab === "integrity" && <Integrity days={days} />}
    </div>
  );
}

function Overview({ days }: any) {
  const q = useQuery({ queryKey: ["compliance-summary", days], queryFn: () => apiFetch<any>(`/compliance/summary?days=${days}`) });
  if (q.isLoading) return <Loader2 className="animate-spin" size={16} />;
  if (q.isError) return <p className="tk-error" role="alert">The compliance summary could not be loaded.</p>;
  const d = q.data, s = d.summary;
  return (
    <div style={{ display: "grid", gap: 10 }}>
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
        <div className="tk-card tk-detail" style={{ minWidth: 120 }}><div className="tk-muted" style={{ fontSize: 12 }}>Events (last {d.windowDays} days)</div><strong style={{ fontSize: 22 }}>{s.total}</strong></div>
        <div className="tk-card tk-detail" style={{ minWidth: 120 }}><div className="tk-muted" style={{ fontSize: 12 }}>Warnings</div><strong style={{ fontSize: 22, color: s.warnings ? "#dc2626" : undefined }}>{s.warnings}</strong></div>
        <div className="tk-card tk-detail" style={{ minWidth: 120 }}><div className="tk-muted" style={{ fontSize: 12 }}>Refused / blocked</div><strong style={{ fontSize: 22 }}>{s.refused}</strong></div>
        {Object.entries(s.byCategory).map(([k, v]) => <div key={k} className="tk-card tk-detail" style={{ minWidth: 110 }}><div className="tk-muted" style={{ fontSize: 12 }}>{CAT[k] ?? k}</div><strong style={{ fontSize: 22 }}>{v}</strong></div>)}
      </div>
      <div className="tk-card tk-detail"><h3 style={{ margin: "0 0 6px", fontSize: 15 }}>Compliance checks</h3>
        {d.checks.map((c: any) => (
          <div key={c.key} style={{ display: "flex", gap: 8, alignItems: "baseline", padding: "3px 0", borderTop: "2px solid rgba(128,128,128,.2)" }}>
            <span style={{ display: "inline-block", minWidth: 118, padding: "1px 8px", borderRadius: 99, fontSize: 12, fontWeight: 700, color: "#fff", background: CHECK[c.status][1], textAlign: "center" }}>{CHECK[c.status][0]}</span>
            <strong style={{ fontSize: 13 }}>{c.label}</strong><span className="tk-muted" style={{ fontSize: 12 }}>{c.detail}</span>
          </div>))}
      </div>
      <div className="tk-muted" style={{ fontSize: 12 }}>Sources: {d.sources.join("; ")}. {d.excluded}</div>
    </div>
  );
}

function Ledger({ days }: any) {
  const [f, setF] = useState({ category: "", outcome: "", severity: "", actor: "", q: "" });
  const qs = new URLSearchParams({ days: String(days), limit: "200", ...Object.fromEntries(Object.entries(f).filter(([, v]) => v)) }).toString();
  const q = useQuery({ queryKey: ["compliance-events", qs], queryFn: () => apiFetch<any>(`/compliance/events?${qs}`) });
  const [msg, setMsg] = useState("");
  const download = async () => {
    setMsg("");
    try {
      const res = await fetch(apiUrl(`/compliance/export.csv?${qs}`), { credentials: "include", headers: { "X-Device-Id": deviceId() } });
      if (!res.ok) throw new Error(`The export failed (${res.status}).`);
      const url = URL.createObjectURL(await res.blob());
      const a = document.createElement("a"); a.href = url; a.download = "audit-ledger.csv"; a.click(); URL.revokeObjectURL(url);
    } catch (e: any) { setMsg(e?.message || "The export failed."); }
  };
  const set = (k: string) => (e: any) => setF({ ...f, [k]: e.target.value });
  return (
    <div style={{ display: "grid", gap: 8 }}>
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "end" }}>
        <label>Type <select value={f.category} onChange={set("category")}><option value="">all</option>{Object.entries(CAT).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></label>
        <label>Outcome <select value={f.outcome} onChange={set("outcome")}><option value="">all</option>{["recorded", "refused", "blocked", "approved", "rejected", "pending", "expired", "passed", "failed"].map((o) => <option key={o} value={o}>{o}</option>)}</select></label>
        <label>Severity <select value={f.severity} onChange={set("severity")}><option value="">all</option><option value="warning">warning</option><option value="notice">notice</option><option value="info">info</option></select></label>
        <label>Who <input value={f.actor} onChange={set("actor")} placeholder="name" style={{ width: 120 }} /></label>
        <label>Search <input value={f.q} onChange={set("q")} placeholder="action, record or reason" style={{ width: 180 }} /></label>
        <button type="button" className="tk-btn" onClick={download}>Export CSV</button>
      </div>
      {msg && <p className="tk-error" role="alert">{msg}</p>}
      {q.isLoading && <Loader2 className="animate-spin" size={16} />}
      {q.isError && <p className="tk-error" role="alert">The ledger could not be loaded.</p>}
      {q.data && <div className="tk-muted" style={{ fontSize: 12 }}>Showing {q.data.shown} of {q.data.total} events, newest first. Exports are recorded in the ledger.</div>}
      {q.data && q.data.events.length === 0 && <p className="tk-muted" style={{ margin: 0 }}>No events match.</p>}
      {q.data && q.data.events.length > 0 && (
        <div style={{ overflowX: "auto" }}><table className="tk-table"><thead><tr><th>When</th><th>Type</th><th>Action</th><th>Who</th><th>Affected record</th><th>Reason</th><th>Outcome</th></tr></thead><tbody>
          {q.data.events.map((e: any) => (
            <tr key={e.key}><td style={{ whiteSpace: "nowrap" }}>{when(e.at)}</td><td>{CAT[e.category] ?? e.category}</td><td><span style={{ color: SEV[e.severity] }}>●</span> {e.action}</td><td>{e.actor}{e.actorRole ? <span className="tk-muted"> ({e.actorRole})</span> : null}</td><td>{e.target || "—"}</td><td>{e.reason || "—"}</td><td>{e.outcome}</td></tr>))}
        </tbody></table></div>)}
    </div>
  );
}

function Integrity() {
  const qc = useQueryClient();
  const seals = useQuery({ queryKey: ["compliance-seals"], queryFn: () => apiFetch<any[]>("/compliance/seals") });
  const refresh = () => { qc.invalidateQueries({ queryKey: ["compliance-seals"] }); qc.invalidateQueries({ queryKey: ["compliance-summary"] }); qc.invalidateQueries({ queryKey: ["compliance-events"] }); };
  const seal = useMutation({ mutationFn: () => apiFetch<any>("/compliance/seal", { method: "POST", body: "{}" }), onSuccess: refresh });
  const verify = useMutation({ mutationFn: () => apiFetch<any>("/compliance/verify", { method: "POST", body: "{}" }), onSuccess: refresh });
  const v = verify.data;
  return (
    <div style={{ display: "grid", gap: 10 }}>
      <div className="tk-card tk-detail" style={{ display: "grid", gap: 6 }}>
        <strong>Tamper evidence</strong>
        <div className="tk-muted" style={{ fontSize: 12 }}>A seal records a fingerprint of every Performance, Finance and HR audit trail. Seals are chained to each other. Verify later to find anything that was changed or removed after sealing. This detects changes; it cannot stop someone with direct database access from making them.</div>
        {err(seal)}{err(verify)}
        <div style={{ display: "flex", gap: 8 }}>
          <button type="button" className="tk-btn tk-btn-primary" disabled={seal.isPending} onClick={() => seal.mutate()}>{seal.isPending ? "Sealing…" : "Seal now"}</button>
          <button type="button" className="tk-btn" disabled={verify.isPending} onClick={() => verify.mutate()}>{verify.isPending ? "Verifying…" : "Verify against the latest seal"}</button>
        </div>
        {seal.isSuccess && <p style={{ margin: 0, color: "#16a34a" }}>Sealed {seal.data.records} records.</p>}
        {v && (
          <div style={{ borderTop: "2px solid rgba(128,128,128,.25)", paddingTop: 6 }}>
            <strong style={{ color: v.ok ? "#16a34a" : "#dc2626" }}>{v.ok ? "Verification passed" : "Verification FAILED"}</strong>
            {v.sealedAt && <span className="tk-muted"> · latest seal {when(v.sealedAt)}</span>}
            {v.problems.map((p: string, i: number) => <div key={i} style={{ color: "#dc2626", fontSize: 13 }}>{p}</div>)}
            {v.sources.length > 0 && <details style={{ fontSize: 12 }}><summary style={{ cursor: "pointer" }}>Per trail ({v.sources.length})</summary>{v.sources.map((s: any) => <div key={s.name}>{s.match ? "✓" : "✗"} {s.name}: {s.sealedCount} sealed, {s.nowCount} now{s.newSince ? `, ${s.newSince} added since` : ""}</div>)}</details>}
          </div>)}
      </div>
      <div className="tk-card tk-detail"><strong>Seal history</strong>
        {seals.isLoading && <Loader2 className="animate-spin" size={16} />}
        {seals.data && seals.data.length === 0 && <p className="tk-muted" style={{ margin: "4px 0 0" }}>Nothing has been sealed yet.</p>}
        {seals.data && seals.data.length > 0 && <table className="tk-table"><thead><tr><th>#</th><th>When</th><th>By</th><th>Records</th><th>Fingerprint</th></tr></thead><tbody>{seals.data.map((s: any) => <tr key={s.id}><td>{s.id}</td><td>{when(s.at)}</td><td>{s.by} ({s.byRole})</td><td>{s.records}</td><td style={{ fontFamily: "monospace" }}>{s.hash}</td></tr>)}</tbody></table>}
      </div>
    </div>
  );
}
