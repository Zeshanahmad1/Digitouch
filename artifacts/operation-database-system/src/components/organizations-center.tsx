// @ts-nocheck -- loosely typed API payloads (see note at the top of src/App.tsx)
import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Building2, Check, Loader2, Plus, Search, Trash2, X } from "lucide-react";
import { apiFetch } from "@/lib/api-fetch";
import { PriorityPill, StatusPill, fmtDate } from "@/components/ticket-shared";
import { poll } from "@/lib/poll";

function OrganizationDetail({ id, onClose }: { id: number; onClose: () => void }) {
  const qc = useQueryClient();
  const detail = useQuery({ queryKey: ["organization", id], queryFn: () => apiFetch<any>(`/organizations/${id}`), refetchInterval: poll(30000) });
  const [draft, setDraft] = useState<any>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const refresh = () => { void qc.invalidateQueries({ queryKey: ["organization", id] }); void qc.invalidateQueries({ queryKey: ["organizations"] }); };
  const save = useMutation({
    mutationFn: (body: any) => apiFetch(`/organizations/${id}`, { method: "PATCH", body: JSON.stringify(body) }),
    onSuccess: () => { setDraft(null); refresh(); },
  });
  const remove = useMutation({
    mutationFn: () => apiFetch(`/organizations/${id}`, { method: "DELETE" }),
    onSuccess: () => { void qc.invalidateQueries({ queryKey: ["organizations"] }); onClose(); },
  });
  if (detail.isLoading) return <div className="tk-card tk-center"><Loader2 className="animate-spin" size={18} /></div>;
  if (detail.isError || !detail.data) return <div className="tk-card"><p className="tk-error">Could not load this organization.</p></div>;
  const { organization: o, customers, tickets } = detail.data;
  const v = { name: o.name, domain: o.domain, notes: o.notes, ...(draft ?? {}) };
  const set = (k: string) => (e: any) => setDraft((d: any) => ({ ...(d ?? {}), [k]: e.target.value }));
  return (
    <div className="tk-card tk-detail">
      <div className="tk-detail-head">
        <div>
          <p className="tk-ref">Organization</p>
          <h2>{o.name}</h2>
          <p className="tk-muted">{o.customerCount} customer{o.customerCount === 1 ? "" : "s"} · {o.ticketCount} ticket{o.ticketCount === 1 ? "" : "s"} · {o.openCount} open</p>
        </div>
        <button type="button" className="tk-icon-btn" aria-label="Close" onClick={onClose}><X size={16} /></button>
      </div>
      <div className="tk-props">
        <label>Name<input className="tk-input" value={v.name} onChange={set("name")} maxLength={120} /></label>
        <label>Email domain<input className="tk-input" value={v.domain} onChange={set("domain")} placeholder="example.com" maxLength={120} /></label>
      </div>
      <label className="tk-block">Internal notes
        <textarea className="tk-input" rows={3} maxLength={4000} value={v.notes} onChange={set("notes")} placeholder="Only visible to the Cloud Administrator" />
      </label>
      {save.isError && <p className="tk-error">{(save.error as Error).message}</p>}
      <div className="tk-actions">
        <button type="button" className="tk-btn tk-btn-primary" disabled={!draft || save.isPending} onClick={() => save.mutate(draft)}>
          {save.isPending ? <Loader2 size={14} className="animate-spin" /> : <Check size={14} />} Save details
        </button>
        {!confirmDelete ? (
          <button type="button" className="tk-btn tk-btn-danger" onClick={() => setConfirmDelete(true)}><Trash2 size={14} /> Delete organization</button>
        ) : (
          <>
            <span className="tk-muted">Customers and tickets are kept.</span>
            <button type="button" className="tk-btn tk-btn-danger" disabled={remove.isPending} onClick={() => remove.mutate()}>Yes, delete</button>
            <button type="button" className="tk-btn tk-btn-ghost" onClick={() => setConfirmDelete(false)}>Cancel</button>
          </>
        )}
      </div>
      <h3 style={{ margin: "14px 0 6px", fontSize: 14 }}>Customers ({customers.length})</h3>
      {!customers.length ? <p className="tk-muted">No customers match this organization yet. Customers match by the email domain or the company name.</p> : (
        <ul style={{ listStyle: "none", padding: 0, margin: 0, display: "grid", gap: 4 }}>
          {customers.map((c: any) => <li key={c.id}><strong>{c.name}</strong> <span className="tk-muted">{c.email}</span></li>)}
        </ul>
      )}
      <h3 style={{ margin: "14px 0 6px", fontSize: 14 }}>Tickets ({tickets.length})</h3>
      {!tickets.length ? <p className="tk-muted">No tickets yet.</p> : (
        <div className="tk-table-wrap">
          <table className="tk-table">
            <thead><tr><th>Ref</th><th>Subject</th><th>Status</th><th>Priority</th><th>Created</th></tr></thead>
            <tbody>
              {tickets.map((t: any) => (
                <tr key={`${t.kind}-${t.id}`}>
                  <td>{t.ref || `#${t.id}`}</td>
                  <td><span className="tk-cell-subject">{t.subject || "—"}</span></td>
                  <td>{t.status ? <StatusPill status={t.status} /> : "—"}</td>
                  <td>{t.priority ? <PriorityPill priority={t.priority} /> : "—"}</td>
                  <td>{fmtDate(t.createdAt, false)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

export default function OrganizationsCenter() {
  const qc = useQueryClient();
  const [q, setQ] = useState("");
  const [openId, setOpenId] = useState<number | null>(null);
  const [form, setForm] = useState<{ name: string; domain: string } | null>(null);
  const list = useQuery({ queryKey: ["organizations", q], queryFn: () => apiFetch<any>(`/organizations?q=${encodeURIComponent(q)}`), refetchInterval: poll(30000) });
  const add = useMutation({
    mutationFn: (body: any) => apiFetch<any>("/organizations", { method: "POST", body: JSON.stringify(body) }),
    onSuccess: (created: any) => { setForm(null); void qc.invalidateQueries({ queryKey: ["organizations"] }); if (created?.id) setOpenId(created.id); },
  });
  const orgs = list.data?.organizations ?? [];
  const suggestions = list.data?.suggestions ?? [];
  return (
    <div className="tk-page">
      <div className="tk-toolbar">
        <div>
          <h1>Organizations</h1>
          <p className="tk-muted">Group customers and tickets by company. Matching uses the customer's email domain or company name.</p>
        </div>
        <button type="button" className="tk-btn tk-btn-primary" onClick={() => setForm({ name: "", domain: "" })}><Plus size={14} /> New organization</button>
      </div>
      {form && (
        <div className="tk-card tk-detail">
          <div className="tk-props">
            <label>Name<input className="tk-input" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} maxLength={120} autoFocus /></label>
            <label>Email domain (optional)<input className="tk-input" value={form.domain} onChange={(e) => setForm({ ...form, domain: e.target.value })} placeholder="example.com" maxLength={120} /></label>
          </div>
          {add.isError && <p className="tk-error">{(add.error as Error).message}</p>}
          <div className="tk-actions">
            <button type="button" className="tk-btn tk-btn-primary" disabled={!form.name.trim() || add.isPending} onClick={() => add.mutate(form)}>
              {add.isPending ? <Loader2 size={14} className="animate-spin" /> : <Check size={14} />} Create
            </button>
            <button type="button" className="tk-btn tk-btn-ghost" onClick={() => { setForm(null); add.reset(); }}>Cancel</button>
          </div>
        </div>
      )}
      {suggestions.length > 0 && (
        <div className="tk-card tk-detail">
          <p className="tk-ref">Found in your customers</p>
          <div className="tk-actions">
            {suggestions.map((s: any) => (
              <button key={`${s.domain}-${s.name}`} type="button" className="tk-btn tk-btn-ghost" disabled={add.isPending} onClick={() => add.mutate({ name: s.name, domain: s.domain })}>
                <Plus size={14} /> {s.name}{s.domain ? ` (${s.domain})` : ""} · {s.customerCount}
              </button>
            ))}
          </div>
        </div>
      )}
      <div className="tk-filters">
        <button type="button" className="tk-btn tk-btn-ghost" onClick={() => void list.refetch()} disabled={list.isFetching}>Refresh</button>
        <div className="tk-search"><Search size={14} /><input placeholder="Search name or domain…" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search organizations" /></div>
      </div>
      <div className="tk-layout tk-layout-desk">
        <div className="tk-col tk-col-table">
          <div className="tk-card tk-table-wrap">
            <table className="tk-table">
              <thead><tr><th>Organization</th><th>Customers</th><th>Tickets</th><th>Open</th></tr></thead>
              <tbody>
                {list.isLoading && <tr><td colSpan={4} className="tk-center"><Loader2 className="animate-spin" size={16} /></td></tr>}
                {!list.isLoading && !orgs.length && <tr><td colSpan={4} className="tk-muted tk-pad">No organizations yet. Create one, or pick a suggestion above.</td></tr>}
                {orgs.map((o: any) => (
                  <tr key={o.id} className={openId === o.id ? "is-active" : ""} onClick={() => setOpenId(o.id)}>
                    <td><strong className="tk-cell-subject"><Building2 size={12} /> {o.name}</strong>{o.domain ? <small className="tk-sub-line">{o.domain}</small> : null}</td>
                    <td>{o.customerCount}</td>
                    <td>{o.ticketCount}</td>
                    <td>{o.openCount}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
        <div className="tk-col tk-col-wide">
          {openId ? <OrganizationDetail key={openId} id={openId} onClose={() => setOpenId(null)} /> : <div className="tk-card tk-empty"><p>Select an organization to see its customers and tickets.</p></div>}
        </div>
      </div>
    </div>
  );
}
