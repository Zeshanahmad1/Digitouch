// @ts-nocheck -- loosely typed API payloads (see note at the top of src/App.tsx)
import { useEffect, useState } from "react";
import { Link, useSearch } from "wouter";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Building2, Check, Loader2, Mail, Phone, Search, Send, Trash2, X } from "lucide-react";
import { apiFetch } from "@/lib/api-fetch";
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
  // Fast delete: no confirmation popup. Their tickets are kept (detached).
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
        <button type="button" className="tk-btn tk-btn-danger" disabled={remove.isPending} onClick={() => remove.mutate()}>
          <Trash2 size={14} /> Delete
        </button>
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
        <div className="tk-search"><Search size={14} /><input placeholder="Search name, company, email, phone…" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search customers" /></div>
      </div>
      <div className="tk-layout tk-layout-desk">
        <div className="tk-col tk-col-table">
          <div className="tk-card tk-table-wrap">
            <table className="tk-table">
              <thead><tr><th>Name</th><th>Type</th><th>Company</th><th>Tickets</th><th>Last ticket</th></tr></thead>
              <tbody>
                {list.isLoading && <tr><td colSpan={5} className="tk-center"><Loader2 className="animate-spin" size={16} /></td></tr>}
                {!list.isLoading && !list.data?.customers.length && <tr><td colSpan={5} className="tk-muted tk-pad">No records yet. They appear automatically when someone submits the portal form.</td></tr>}
                {list.data?.customers.map((c) => (
                  <tr key={c.id} className={openId === c.id ? "is-active" : ""} onClick={() => setOpenId(c.id)}>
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
