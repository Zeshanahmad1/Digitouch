// @ts-nocheck -- loosely typed API payloads (see note at the top of src/App.tsx)
import { useEffect, useState } from "react";
import { Link, useSearch } from "wouter";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Building2, Check, Loader2, Mail, Phone, Search, Send, Trash2, X } from "lucide-react";
import { apiFetch } from "@/lib/api-fetch";
import { CopyButton } from "@/components/toolbar-bits";
import { customersCsvRows, dormant, hasOpenTickets, sortCustomers, type CustomerSort } from "@/lib/customer-insights";
import { toCsv } from "@/lib/admin-insights";
import { PriorityPill, StatusPill, TYPE_LABEL, fmtDate } from "@/components/ticket-shared";

const TYPES = ["customer", "vendor", "client"];

function CustomerDetail({ id, onClose }: { id: number; onClose: () => void }) {
  const qc = useQueryClient();
  const detail = useQuery({
    queryKey: ["customer", id],
    queryFn: () => apiFetch<any>(`/customers/${id}`),
    refetchInterval: 20000,
  });
  const [draft, setDraft] = useState<any>(null);
  useEffect(() => { if (detail.data) setDraft(null); }, [detail.data?.customer?.id]);
  const save = useMutation({
    mutationFn: (body: any) => apiFetch(`/customers/${id}`, { method: "PATCH", body: JSON.stringify(body) }),
    onSuccess: () => {
      setDraft(null);
      void qc.invalidateQueries({ queryKey: ["customer", id] });
      void qc.invalidateQueries({ queryKey: ["customers"] });
    },
  });
  const invite = useMutation({
    mutationFn: () => apiFetch<any>(`/customers/${id}/portal-invite`, { method: "POST" }),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ["customer", id] }),
  });
  const [confirmDelete, setConfirmDelete] = useState(false);
  // Their tickets are kept (detached). Deleting now asks once.
  const remove = useMutation({
    mutationFn: () => apiFetch(`/customers/${id}`, { method: "DELETE" }),
    onSuccess: () => { void qc.invalidateQueries({ queryKey: ["customers"] }); onClose(); },
  });
  if (detail.isLoading) return <div className="tk-card tk-center"><Loader2 className="animate-spin" size={18} /></div>;
  if (detail.isError || !detail.data) return <div className="tk-card"><p className="tk-error">Could not load this record.</p></div>;
  const { customer: c, tickets } = detail.data;
  const v = { name: c.name, company: c.company, phone: c.phone, type: c.type, notes: c.notes, ...(draft ?? {}) };
  const set = (k: string) => (e: any) => setDraft((d: any) => ({ ...(d ?? {}), [k]: e.target.value }));

  return (
    <div className="tk-card tk-detail">
      <div className="tk-detail-head">
        <div>
          <p className="tk-ref">{TYPE_LABEL[c.type] ?? c.type}</p>
          <h2>{c.name}</h2>
          <p className="tk-muted"><Mail size={12} /> {c.email}{c.phone ? <> · <Phone size={12} /> {c.phone}</> : null}</p>
        </div>
        <button type="button" className="tk-icon-btn" aria-label="Close" onClick={onClose}><X size={16} /></button>
      </div>

      <div className="tk-props">
        <label>Name<input className="tk-input" value={v.name} onChange={set("name")} /></label>
        <label>Company<input className="tk-input" value={v.company} onChange={set("company")} /></label>
        <label>Phone<input className="tk-input" value={v.phone} onChange={set("phone")} /></label>
        <label>Type<select className="tk-input" value={v.type} onChange={set("type")}>{TYPES.map((t) => <option key={t} value={t}>{TYPE_LABEL[t]}</option>)}</select></label>
      </div>
      <label className="tk-block">Internal notes
        <textarea className="tk-input" rows={3} maxLength={4000} value={v.notes} onChange={set("notes")} placeholder="Only visible to the Cloud Administrator" />
      </label>
      {save.isError && <p className="tk-error">{(save.error as Error).message}</p>}
      {invite.isError && <p className="tk-error">{(invite.error as Error).message}</p>}
      {invite.data && <p className="pf-ok">{invite.data.sent ? `Portal access e-mail sent to ${c.email}.` : `E-mail could not be sent. Share this link manually: ${invite.data.link}`}</p>}
      <div className="tk-actions">
        <button type="button" className="tk-btn tk-btn-primary" disabled={!draft || save.isPending} onClick={() => save.mutate(draft)}>
          {save.isPending ? <Loader2 size={14} className="animate-spin" /> : <Check size={14} />} Save details
        </button>
        <button type="button" className="tk-btn tk-btn-ghost" disabled={invite.isPending} onClick={() => invite.mutate()}>
          {invite.isPending ? <Loader2 size={14} className="animate-spin" /> : <Send size={14} />} Send portal access
        </button>
        {c.email && <a className="tk-btn tk-btn-ghost" href={`mailto:${c.email}`}><Mail size={14} /> Email customer</a>}
        {c.email && <CopyButton text={c.email} label="Copy email" className="tk-btn tk-btn-ghost" />}
        {!confirmDelete ? (
          <button type="button" className="tk-btn tk-btn-danger" onClick={() => setConfirmDelete(true)}>
            <Trash2 size={14} /> Delete
          </button>
        ) : (
          <>
            <button type="button" className="tk-btn tk-btn-danger" disabled={remove.isPending} onClick={() => remove.mutate()}>
              <Trash2 size={14} /> Yes, delete (tickets are kept)
            </button>
            <button type="button" className="tk-btn tk-btn-ghost" onClick={() => setConfirmDelete(false)}>Cancel</button>
          </>
        )}
      </div>

      <div className="tk-props" aria-label="Ticket summary">
        <label>Total<strong>{tickets.length}</strong></label>
        <label>Open<strong>{tickets.filter((t: any) => t.status !== "resolved").length}</strong></label>
        <label>Resolved<strong>{tickets.filter((t: any) => t.status === "resolved").length}</strong></label>
        <label>Customer since<strong>{fmtDate(c.createdAt, false)}</strong></label>
      </div>
      <h3 className="tk-sub">Tickets ({tickets.length}) · history since {fmtDate(c.createdAt, false)}</h3>
      {!tickets.length ? <p className="tk-muted">No tickets yet.</p> : (
        <ul className="tk-history">
          {tickets.map((t: any) => (
            <li key={t.id}>
              <Link href="/complaints" className="tk-history-link" onClick={() => sessionStorage.setItem("complaints-open", String(t.id))}>
                <span className="tk-ref">{t.ref}</span><strong>{t.subject}</strong>
              </Link>
              <span className="tk-item-meta"><StatusPill status={t.status} /><PriorityPill priority={t.priority} /><time>{fmtDate(t.createdAt, false)}</time></span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

export default function CustomersCenter() {
  const search = useSearch();
  const initial = Number(new URLSearchParams(search).get("id")) || null;
  const [openId, setOpenId] = useState<number | null>(initial);
  const [type, setType] = useState("all");
  const [q, setQ] = useState("");
  const [dq, setDq] = useState("");
  const [sortKey, setSortKey] = useState<CustomerSort>("last");
  const [sortDir, setSortDir] = useState<"asc" | "desc">("desc");
  const [quick, setQuick] = useState<"all" | "open" | "dormant">("all");
  const [selected, setSelected] = useState<number[]>([]);
  const [confirming, setConfirming] = useState(false);
  const [typed, setTyped] = useState("");
  const [busy, setBusy] = useState(false);
  const [bulkError, setBulkError] = useState("");
  const qc = useQueryClient();
  useEffect(() => { const t = window.setTimeout(() => setDq(q), 250); return () => window.clearTimeout(t); }, [q]);
  useEffect(() => { if (initial) setOpenId(initial); }, [initial]);

  const params = new URLSearchParams();
  if (type !== "all") params.set("type", type);
  if (dq) params.set("q", dq);
  const list = useQuery({
    queryKey: ["customers", params.toString()],
    queryFn: () => apiFetch<any>(`/customers?${params}`),
    refetchInterval: 20000,
  });
  const counts = list.data?.counts ?? {};
  const rows = sortCustomers(
    (list.data?.customers ?? []).filter((c: any) => (quick === "open" ? hasOpenTickets(c) : quick === "dormant" ? dormant(c, 90) : true)),
    sortKey,
    sortDir,
  );
  const rowIds = rows.map((c: any) => c.id);
  useEffect(() => { setSelected((prev) => prev.filter((id) => rowIds.includes(id))); }, [rowIds.join(",")]);
  const allSelected = rowIds.length > 0 && selected.length === rowIds.length;
  const sortBy = (key: CustomerSort) => { if (key === sortKey) setSortDir((d) => (d === "asc" ? "desc" : "asc")); else { setSortKey(key); setSortDir(key === "name" ? "asc" : "desc"); } };
  const arrow = (key: CustomerSort) => (sortKey === key ? (sortDir === "asc" ? " ▲" : " ▼") : "");
  const exportCsv = () => {
    const url = URL.createObjectURL(new Blob([toCsv(customersCsvRows(rows))], { type: "text/csv;charset=utf-8" }));
    const a = document.createElement("a");
    a.href = url; a.download = `customers-${new Date().toISOString().slice(0, 10)}.csv`; a.click();
    URL.revokeObjectURL(url);
  };
  const deleteSelected = async () => {
    setBusy(true); setBulkError("");
    const res = await Promise.allSettled(selected.map((id) => apiFetch(`/customers/${id}`, { method: "DELETE" })));
    const failed = res.filter((r) => r.status === "rejected").length;
    if (failed) setBulkError(`${failed} of ${selected.length} could not be deleted.`);
    if (selected.includes(openId as number)) setOpenId(null);
    setSelected([]); setConfirming(false); setTyped(""); setBusy(false);
    await qc.invalidateQueries({ queryKey: ["customers"] });
  };
  const filtersActive = type !== "all" || Boolean(q) || quick !== "all";

  return (
    <div className="tk-page">
      <div className="tk-toolbar">
        <div>
          <h1>Customers</h1>
          <p className="tk-muted">Customer, vendor and client records created from the public complaint portal.</p>
        </div>
      </div>
      <div className="tk-stats">
        {["all", ...TYPES].map((t) => (
          <button key={t} type="button" className={`tk-stat ${type === t ? "is-active" : ""}`} onClick={() => setType(t)}>
            <strong>{counts[t] ?? 0}</strong><span>{t === "all" ? "All" : `${TYPE_LABEL[t]}s`}</span>
          </button>
        ))}
      </div>
      <div className="tk-filters">
        <button type="button" className="tk-btn tk-btn-ghost" onClick={() => void list.refetch()} disabled={list.isFetching}>Refresh</button>
        <button type="button" className="tk-btn tk-btn-ghost" disabled={!filtersActive} onClick={() => { setType("all"); setQ(""); setQuick("all"); }}>Clear filters</button>
        <button type="button" className="tk-btn tk-btn-ghost" disabled={!rows.length} onClick={exportCsv}>Export CSV ({rows.length})</button>
        {[["all", "Everyone"], ["open", "Has open tickets"], ["dormant", "No ticket in 90 days"]].map(([v, label]) => (
          <button key={v} type="button" aria-pressed={quick === v} className={`tk-btn tk-btn-ghost ${quick === v ? "is-active" : ""}`} onClick={() => setQuick(v as any)}>{label}</button>
        ))}
        <div className="tk-search"><Search size={14} /><input placeholder="Search name, company, email, phone…" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search customers" /></div>
      </div>
      {selected.length > 0 && (
        <div className="tk-bulk" role="status">
          <strong>{selected.length} selected</strong>
          {!confirming ? (
            <button type="button" className="tk-btn tk-btn-danger" onClick={() => setConfirming(true)}><Trash2 size={14} /> Delete selected</button>
          ) : (
            <>
              <span>Delete {selected.length} record{selected.length === 1 ? "" : "s"}? Their tickets are kept.</span>
              <input aria-label="Type DELETE to confirm" value={typed} onChange={(e) => setTyped(e.target.value)} placeholder="Type DELETE" style={{ width: 110, padding: "4px 8px", border: "1px solid hsl(var(--border))", borderRadius: 8, background: "transparent", fontSize: 12 }} />
              <button type="button" className="tk-btn tk-btn-danger" disabled={busy || typed.trim() !== "DELETE"} onClick={() => void deleteSelected()}>Yes, delete</button>
              <button type="button" className="tk-btn tk-btn-ghost" disabled={busy} onClick={() => { setConfirming(false); setTyped(""); }}>Cancel</button>
            </>
          )}
          <button type="button" className="tk-btn tk-btn-ghost" onClick={() => { setSelected([]); setConfirming(false); }}>Clear selection</button>
          {bulkError && <span className="tk-error" role="alert">{bulkError}</span>}
        </div>
      )}
      <div className="tk-layout tk-layout-desk">
        <div className="tk-col tk-col-table">
          <div className="tk-card tk-table-wrap">
            <table className="tk-table">
              <thead><tr>
                <th style={{ width: 36 }}><input type="checkbox" aria-label="Select all customers" checked={allSelected} disabled={!rowIds.length} onChange={() => { setConfirming(false); setSelected(allSelected ? [] : rowIds); }} /></th>
                <th><button type="button" style={{ background: "none", border: 0, font: "inherit", fontWeight: "inherit", color: "inherit", cursor: "pointer", padding: 0 }} onClick={() => sortBy("name")}>Name{arrow("name")}</button></th><th>Type</th><th>Company</th>
                <th><button type="button" style={{ background: "none", border: 0, font: "inherit", fontWeight: "inherit", color: "inherit", cursor: "pointer", padding: 0 }} onClick={() => sortBy("tickets")}>Tickets{arrow("tickets")}</button></th>
                <th><button type="button" style={{ background: "none", border: 0, font: "inherit", fontWeight: "inherit", color: "inherit", cursor: "pointer", padding: 0 }} onClick={() => sortBy("last")}>Last ticket{arrow("last")}</button></th></tr></thead>
              <tbody>
                {list.isLoading && <tr><td colSpan={6} className="tk-center"><Loader2 className="animate-spin" size={16} /></td></tr>}
                {!list.isLoading && !list.data?.customers.length && <tr><td colSpan={6} className="tk-muted tk-pad">No records yet. They appear automatically when someone submits the portal form.</td></tr>}
                {rows.map((c: any) => (
                  <tr key={c.id} className={openId === c.id ? "is-active" : ""} onClick={() => setOpenId(c.id)}>
                    <td onClick={(e) => e.stopPropagation()}><input type="checkbox" aria-label={`Select ${c.name}`} checked={selected.includes(c.id)} onChange={() => { setConfirming(false); setSelected((prev) => (prev.includes(c.id) ? prev.filter((x) => x !== c.id) : [...prev, c.id])); }} /></td>
                    <td><strong className="tk-cell-subject">{c.name}</strong><small className="tk-sub-line">{c.email}</small></td>
                    <td><span className="tk-pill tk-type">{TYPE_LABEL[c.type] ?? c.type}</span></td>
                    <td>{c.company ? <><Building2 size={12} /> {c.company}</> : <span className="tk-muted">—</span>}</td>
                    <td>{c.ticketCount}{c.openCount ? <small className="tk-sub-line">{c.openCount} open</small> : null}</td>
                    <td>{fmtDate(c.lastTicketAt, false)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
        <div className="tk-col tk-col-wide">
          {openId ? <CustomerDetail key={openId} id={openId} onClose={() => setOpenId(null)} /> : <div className="tk-card tk-empty"><p>Select a record to see full details and all tickets.</p></div>}
        </div>
      </div>
    </div>
  );
}
