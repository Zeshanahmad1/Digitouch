// @ts-nocheck -- loosely typed API payloads (see note at the top of src/App.tsx)
import { useEffect, useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Loader2, Search, Trash2 } from "lucide-react";
import { apiFetch } from "@/lib/api-fetch";
import { TYPE_LABEL, fmtDate } from "@/components/ticket-shared";
import { poll } from "@/lib/poll";

/**
 * Customers table shown under the Live support console (Cloud Administrator only —
 * the /customers API is Cloud-Administrator-only on the server as well).
 * Select rows or "select all", then delete. Deleting a customer keeps their tickets.
 */
export default function LiveSupportCustomers({ canDelete = false }: { canDelete?: boolean }) {
  const qc = useQueryClient();
  const [type, setType] = useState("all");
  const [q, setQ] = useState("");
  const [dq, setDq] = useState("");
  const [selected, setSelected] = useState<number[]>([]);
  const [confirming, setConfirming] = useState(false);
  const [typed, setTyped] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => { const t = window.setTimeout(() => setDq(q), 250); return () => window.clearTimeout(t); }, [q]);

  const params = new URLSearchParams();
  if (type !== "all") params.set("type", type);
  if (dq) params.set("q", dq);
  const list = useQuery({
    queryKey: ["customers", params.toString()],
    queryFn: () => apiFetch<any>(`/customers?${params}`),
    refetchInterval: poll(20000),
  });
  const rows = list.data?.customers ?? [];
  const counts = list.data?.counts ?? {};
  const ids = useMemo(() => rows.map((c: any) => c.id), [rows]);
  // Drop selections that are no longer visible (filtered out or deleted).
  useEffect(() => { setSelected((prev) => prev.filter((id) => ids.includes(id))); }, [ids.join(",")]);
  const allSelected = ids.length > 0 && selected.length === ids.length;
  const toggle = (id: number) => { setConfirming(false); setSelected((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id])); };
  const toggleAll = () => { setConfirming(false); setSelected(allSelected ? [] : ids); };

  const deleteSelected = async () => {
    setBusy(true); setError("");
    const results = await Promise.allSettled(selected.map((id) => apiFetch(`/customers/${id}`, { method: "DELETE" })));
    const failed = results.filter((r) => r.status === "rejected").length;
    if (failed) setError(`${failed} of ${selected.length} could not be deleted.`);
    setSelected([]); setConfirming(false); setTyped(""); setBusy(false);
    await qc.invalidateQueries({ queryKey: ["customers"] });
  };

  return (
    <section className="tk-card" style={{ marginTop: 16 }} aria-label="Customers">
      <div className="tk-toolbar" style={{ padding: "14px 16px 0" }}>
        <div>
          <h2 style={{ margin: 0 }}>Customers</h2>
          <p className="tk-muted">Everyone who has contacted support · {counts.all ?? 0} records.{canDelete ? " Deleting a customer keeps their tickets." : ""}</p>
        </div>
      </div>
      <div className="tk-filters" style={{ padding: "8px 16px" }}>
        <div className="tk-search"><Search size={14} /><input placeholder="Search name, company, email, phone…" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search customers" /></div>
        <button type="button" className="tk-btn tk-btn-ghost" onClick={() => void list.refetch()} disabled={list.isFetching}>Refresh</button>
        <button type="button" className="tk-btn tk-btn-ghost" onClick={() => { setQ(""); setType("all"); }} disabled={!q && type === "all"}>Clear filters</button>
        {["all", "customer", "vendor", "client"].map((t) => (
          <button key={t} type="button" className={`tk-btn tk-btn-ghost ${type === t ? "is-active" : ""}`} aria-pressed={type === t} onClick={() => setType(t)}>
            {t === "all" ? "All" : `${TYPE_LABEL[t] ?? t}s`} ({counts[t] ?? 0})
          </button>
        ))}
      </div>
      {canDelete && selected.length > 0 && (
        <div className="tk-bulk" role="status" style={{ margin: "0 16px 8px" }}>
          <strong>{selected.length} selected</strong>
          {!confirming ? (
            <button type="button" className="tk-btn tk-btn-danger" onClick={() => setConfirming(true)}><Trash2 size={14} /> Delete selected</button>
          ) : (
            <>
              <span>Delete {selected.length} customer record{selected.length === 1 ? "" : "s"}? Their tickets are kept.</span>
              <input aria-label="Type DELETE to confirm" value={typed} onChange={(e) => setTyped(e.target.value)} placeholder="Type DELETE" style={{ width: 110, padding: "4px 8px", border: "2px solid hsl(var(--border))", borderRadius: 8, background: "transparent", fontSize: 12 }} />
              <button type="button" className="tk-btn tk-btn-danger" disabled={busy || typed.trim() !== "DELETE"} onClick={() => void deleteSelected()}>
                {busy ? <Loader2 size={14} className="animate-spin" /> : <Trash2 size={14} />} Yes, delete
              </button>
              <button type="button" className="tk-btn tk-btn-ghost" disabled={busy} onClick={() => { setConfirming(false); setTyped(""); }}>Cancel</button>
            </>
          )}
          <button type="button" className="tk-btn tk-btn-ghost" onClick={() => { setSelected([]); setConfirming(false); }}>Clear selection</button>
        </div>
      )}
      {error && <p className="tk-error" role="alert" style={{ margin: "0 16px 8px" }}>{error}</p>}
      <div className="tk-table-wrap" style={{ overflowX: "auto" }}>
        <table className="tk-table zd-table">
          <thead>
            <tr>
              {canDelete && <th style={{ width: 36 }}><input type="checkbox" aria-label="Select all customers" checked={allSelected} onChange={toggleAll} disabled={!ids.length} /></th>}
              <th>Name</th><th>Type</th><th>Company</th><th>Tickets</th><th>Last ticket</th>
            </tr>
          </thead>
          <tbody>
            {list.isLoading && <tr><td colSpan={canDelete ? 6 : 5} className="tk-center"><Loader2 className="animate-spin" size={16} /></td></tr>}
            {list.isError && <tr><td colSpan={canDelete ? 6 : 5} className="tk-error tk-pad">Could not load customers.</td></tr>}
            {!list.isLoading && !list.isError && !rows.length && <tr><td colSpan={canDelete ? 6 : 5} className="tk-muted tk-pad">No customers match.</td></tr>}
            {rows.map((c: any) => (
              <tr key={c.id} className={selected.includes(c.id) ? "is-active" : ""}>
                {canDelete && <td><input type="checkbox" aria-label={`Select ${c.name}`} checked={selected.includes(c.id)} onChange={() => toggle(c.id)} /></td>}
                <td><strong className="tk-cell-subject">{c.name}</strong><small className="tk-sub-line">{c.email}</small></td>
                <td><span className="tk-pill tk-type">{TYPE_LABEL[c.type] ?? c.type}</span></td>
                <td>{c.company || <span className="tk-muted">—</span>}</td>
                <td>{c.ticketCount}{c.openCount ? <small className="tk-sub-line">{c.openCount} open</small> : null}</td>
                <td>{fmtDate(c.lastTicketAt, false)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}
