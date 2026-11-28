// @ts-nocheck -- loosely typed API payloads (see note at the top of src/App.tsx)
import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ExternalLink, Loader2, Plus, Star, Trash2 } from "lucide-react";
import { apiFetch } from "@/lib/api-fetch";

const fmt = (iso: string) => (iso ? new Date(iso).toLocaleString() : "—");
const Stars = ({ n }: { n: number }) => <span style={{ color: "#d97706", fontWeight: 700 }}>{"★".repeat(Math.round(n))}{"☆".repeat(5 - Math.round(n))}</span>;
const LEVELS = [["info", "Information"], ["warning", "Warning"], ["outage", "Outage"]];

function Feedback({ data }: any) {
  const s = data.csat.summary;
  return (
    <div style={{ display: "grid", gap: 12 }}>
      <p className="tk-muted">{data.scope === "all" ? "Ratings customers gave after their ticket was resolved, for all agents." : "Ratings customers gave for tickets you handled."}</p>
      {!s.count ? <p className="tk-muted">No ratings yet. Customers can rate a ticket on its tracking page once it is resolved.</p> : (
        <div className="tk-card tk-detail">
          <div className="tk-props">
            <div><span>Average</span><strong>{s.average} / 5 <Stars n={s.average ?? 0} /></strong></div>
            <div><span>Ratings</span><strong>{s.count}</strong></div>
            <div><span>Satisfied (4–5)</span><strong>{s.satisfiedPct}%</strong></div>
          </div>
        </div>
      )}
      {data.csat.perAgent.length > 0 && (
        <div className="tk-card tk-detail">
          <h3>By agent</h3>
          <table className="tk-table"><thead><tr><th>Agent</th><th>Ratings</th><th>Average</th><th>Satisfied</th></tr></thead>
            <tbody>{data.csat.perAgent.map((a: any) => <tr key={`${a.agentId}-${a.agentName}`}><td>{a.agentName || "Unassigned"}</td><td>{a.count}</td><td>{a.average ?? "—"}</td><td>{a.satisfiedPct}%</td></tr>)}</tbody></table>
        </div>
      )}
      {data.csat.recent.length > 0 && (
        <div className="tk-card tk-detail">
          <h3>Recent feedback</h3>
          {data.csat.recent.map((r: any, i: number) => (
            <div key={i} style={{ padding: "8px 0", borderTop: i ? "2px solid var(--border, #e5e7eb)" : "none" }}>
              <div><Stars n={r.score} /> <strong>{r.ref}</strong> <span className="tk-muted">{r.subject}</span></div>
              {r.comment && <p style={{ margin: "4px 0", whiteSpace: "pre-wrap" }}>{r.comment}</p>}
              <span className="tk-muted" style={{ fontSize: 12 }}>{r.agentName ? `${r.agentName} · ` : ""}{fmt(r.at)}</span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

function Knowledge({ data }: any) {
  const qc = useQueryClient();
  const blank = { id: 0, title: "", category: "General", keywords: "", body: "", published: false };
  const [edit, setEdit] = useState<any>(null);
  const refresh = () => void qc.invalidateQueries({ queryKey: ["support-hub"] });
  const save = useMutation({
    mutationFn: () => {
      const b = { title: edit.title, category: edit.category, keywords: edit.keywords, body: edit.body, published: edit.published };
      return apiFetch(edit.id ? `/support-hub/articles/${edit.id}` : "/support-hub/articles", { method: edit.id ? "PATCH" : "POST", body: JSON.stringify(b) });
    },
    onSuccess: () => { setEdit(null); refresh(); },
  });
  const del = useMutation({ mutationFn: (id: number) => apiFetch(`/support-hub/articles/${id}`, { method: "DELETE" }), onSuccess: refresh });
  const [search, setSearch] = useState("");
  const [note, setNote] = useState("");
  const starter = useMutation({
    mutationFn: (publish: boolean) => apiFetch<{ added: number; skipped: number }>("/support-hub/starter", { method: "POST", body: JSON.stringify({ publish }) }),
    onSuccess: (r) => { setNote(`${r.added} starter article(s) added, ${r.skipped} were already there.`); refresh(); },
    onError: (e) => setNote((e as Error).message),
  });
  const list = data.articles.filter((a: any) => !search || `${a.title} ${a.category} ${(a.keywords ?? []).join(" ")}`.toLowerCase().includes(search.toLowerCase()));
  const set = (k: string) => (e: any) => setEdit((x: any) => ({ ...x, [k]: e.target.value }));
  if (edit) {
    return (
      <div className="tk-card tk-detail" style={{ display: "grid", gap: 8 }}>
        <label>Title<input value={edit.title} onChange={set("title")} maxLength={140} /></label>
        <label>Category<input value={edit.category} onChange={set("category")} maxLength={60} /></label>
        <label>Search words (comma separated)<input value={edit.keywords} onChange={set("keywords")} maxLength={200} /></label>
        <label>Article (plain text, 20 to 20000 characters)<textarea rows={12} value={edit.body} onChange={set("body")} maxLength={20000} /></label>
        {data.canManage ? (
          <label><input type="checkbox" checked={edit.published} onChange={(e) => setEdit((x: any) => ({ ...x, published: e.target.checked }))} /> Publish on the public help center</label>
        ) : <p className="tk-muted">This is saved as a draft. An admin publishes it.</p>}
        {save.isError && <p className="tk-error" role="alert">{(save.error as Error).message}</p>}
        <div style={{ display: "flex", gap: 8 }}>
          <button className="tk-btn tk-btn-primary" disabled={save.isPending} onClick={() => save.mutate()}>{save.isPending && <Loader2 size={14} className="animate-spin" />} Save</button>
          <button className="tk-btn" onClick={() => setEdit(null)}>Cancel</button>
        </div>
      </div>
    );
  }
  return (
    <div style={{ display: "grid", gap: 12 }}>
      <div style={{ display: "flex", gap: 8 }}>
        <input aria-label="Search articles" placeholder="Search articles…" value={search} onChange={(e) => setSearch(e.target.value)} style={{ flex: 1 }} />
        {data.canWrite && <button className="tk-btn tk-btn-primary" onClick={() => setEdit({ ...blank })}><Plus size={14} /> New article</button>}
        {data.canManage && <button className="tk-btn" disabled={starter.isPending} onClick={() => starter.mutate(false)} title="Adds ready-made SMS, voice, billing and account articles as drafts. Nothing goes public until you publish.">Starter articles (drafts)</button>}
        {data.canManage && <button className="tk-btn" disabled={starter.isPending} onClick={() => { if (window.confirm("Add the starter articles and publish them now?\n\nThe Support Brain and the public help centre will use them. Read them first if you are not sure.")) starter.mutate(true); }}>Starter articles (publish)</button>}
        <a className="tk-btn" href="/help" target="_blank" rel="noreferrer"><ExternalLink size={14} /> Public help center</a>
      </div>
      {note && <p className="tk-muted" role="status">{note}</p>}
      {!list.length && <p className="tk-muted">No articles yet.</p>}
      {list.map((a: any) => {
        const canEdit = data.canManage || (a.mine && !a.published);
        return (
          <div key={a.id} className="tk-card tk-detail" style={{ display: "flex", justifyContent: "space-between", gap: 8 }}>
            <div><strong>{a.title}</strong> <span className="tk-pill">{a.published ? "Published" : "Draft"}</span>
              <div className="tk-muted" style={{ fontSize: 12 }}>{a.category}{a.createdBy ? ` · ${a.createdBy}` : ""}</div>
              <p style={{ margin: "4px 0", whiteSpace: "pre-wrap" }}>{a.body.slice(0, 220)}{a.body.length > 220 ? "…" : ""}</p></div>
            {canEdit && data.canWrite && (
              <div style={{ display: "flex", gap: 6, alignItems: "flex-start" }}>
                <button className="tk-btn" onClick={() => setEdit({ ...a, keywords: (a.keywords ?? []).join(", ") })}>Edit</button>
                <button className="tk-btn" aria-label="Delete article" onClick={() => { if (window.confirm("Delete this article?")) del.mutate(a.id); }}><Trash2 size={14} /></button>
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}

function StatusTab({ data }: any) {
  const qc = useQueryClient();
  const [message, setMessage] = useState("");
  const [level, setLevel] = useState("info");
  const refresh = () => void qc.invalidateQueries({ queryKey: ["support-hub"] });
  const post = useMutation({ mutationFn: () => apiFetch("/support-hub/notice", { method: "POST", body: JSON.stringify({ message, level }) }), onSuccess: () => { setMessage(""); refresh(); } });
  const clear = useMutation({ mutationFn: () => apiFetch("/support-hub/notice", { method: "DELETE" }), onSuccess: refresh });
  return (
    <div className="tk-card tk-detail" style={{ display: "grid", gap: 10 }}>
      <p className="tk-muted">The public status page shows only the gateway nodes the Cloud Administrator marked “Show on status page” (Network Guard), and the notice below.</p>
      <p><strong>Shown now:</strong> {data.statusNodes.length ? data.statusNodes.join(", ") : "no nodes yet"}</p>
      <p><a className="tk-btn" href="/status" target="_blank" rel="noreferrer"><ExternalLink size={14} /> Open public status page</a></p>
      {data.notice && <p style={{ borderLeft: "3px solid #d97706", paddingLeft: 8 }}><strong>Current notice ({data.notice.level}):</strong> {data.notice.message}<br /><span className="tk-muted" style={{ fontSize: 12 }}>{data.notice.by} · {fmt(data.notice.at)}</span></p>}
      {data.canManage ? (
        <>
          <label>New notice<textarea rows={3} maxLength={400} value={message} onChange={(e) => setMessage(e.target.value)} placeholder="For example: We are fixing a fault in Lahore. Service will return soon." /></label>
          <label>Level<select value={level} onChange={(e) => setLevel(e.target.value)}>{LEVELS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></label>
          {post.isError && <p className="tk-error" role="alert">{(post.error as Error).message}</p>}
          <div style={{ display: "flex", gap: 8 }}>
            <button className="tk-btn tk-btn-primary" disabled={post.isPending || !message.trim()} onClick={() => post.mutate()}>Publish notice</button>
            {data.notice && <button className="tk-btn" disabled={clear.isPending} onClick={() => clear.mutate()}>Remove notice</button>}
          </div>
        </>
      ) : <p className="tk-muted">Only admins can change the notice.</p>}
    </div>
  );
}

export default function SupportHub() {
  const [tab, setTab] = useState("feedback");
  const q = useQuery({ queryKey: ["support-hub"], queryFn: () => apiFetch<any>("/support-hub/overview"), retry: 1 });
  const tabs = [["feedback", "Customer feedback"], ["kb", "Knowledge base"], ["status", "Status page"]];
  return (
    <div className="tk-page" style={{ display: "grid", gap: 12 }}>
      <h1 className="tk-title"><Star size={20} /> Support Hub</h1>
      <div role="tablist" style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
        {tabs.map(([id, label]) => <button key={id} role="tab" aria-selected={tab === id} className={`tk-btn${tab === id ? " tk-btn-primary" : ""}`} onClick={() => setTab(id)}>{label}</button>)}
      </div>
      {q.isLoading && <Loader2 className="animate-spin" size={18} />}
      {q.isError && <p className="tk-error" role="alert">Could not load the Support Hub.</p>}
      {q.data && (tab === "feedback" ? <Feedback data={q.data} /> : tab === "kb" ? <Knowledge data={q.data} /> : <StatusTab data={q.data} />)}
    </div>
  );
}
