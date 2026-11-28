// @ts-nocheck -- loosely typed API payloads (see the note at the top of src/App.tsx)
/**
 * Incident War Room: one shared room per serious incident (owner, timeline, decisions, linked alarms and tickets, closing report).
 * Everything shown is recorded data. The API decides who may post or change status; this page only hides buttons that would be refused.
 */
import { useState } from "react";
import { Link } from "wouter";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Loader2 } from "lucide-react";
import { apiFetch, apiUrl, deviceId } from "@/lib/api-fetch";

const when = (iso?: string) => (iso ? new Date(iso).toLocaleString() : "-");
const err = (m: any) => (m?.error ? <p className="tk-error" role="alert">{m.error?.message || "That did not work."}</p> : null);
const SEV = { P1: "#dc2626", P2: "#d97706", P3: "#2563eb", P4: "#6b7280" };
const ST = { open: ["Open", "#dc2626"], mitigated: ["Mitigated", "#d97706"], resolved: ["Resolved", "#16a34a"] };
const Pill = ({ c, children }: any) => <span className="hx-pill" style={{ background: c }}>{children}</span>;
const post = (path: string, body: any) => apiFetch<any>(path, { method: "POST", body: JSON.stringify(body) });

async function download(path: string, filename: string, setMsg: (m: string) => void) {
  setMsg("");
  try {
    const res = await fetch(apiUrl(path), { credentials: "include", headers: { "X-Device-Id": deviceId() } });
    if (!res.ok) throw new Error(`The download failed (${res.status}).`);
    const url = URL.createObjectURL(await res.blob());
    const a = document.createElement("a"); a.href = url; a.download = filename; a.click(); URL.revokeObjectURL(url);
  } catch (e: any) { setMsg(e?.message || "The download failed."); }
}

export default function WarRoomPage() {
  const [sel, setSel] = useState<number | null>(null);
  const [all, setAll] = useState(false);
  const q = useQuery({ queryKey: ["war-rooms", all], queryFn: () => apiFetch<any>(`/war-room?status=${all ? "all" : "open"}`), refetchInterval: 15_000 });
  if (sel) return <Room id={sel} back={() => setSel(null)} />;
  return (
    <div className="tk-page" style={{ display: "grid", gap: 12 }}>
      <div style={{ display: "flex", justifyContent: "space-between", flexWrap: "wrap", gap: 8, alignItems: "center" }}>
        <div><h1 className="tk-title" style={{ margin: 0 }}>Incident War Room</h1><div className="tk-muted" style={{ fontSize: 12 }}>One shared room per serious incident: who owns it, what was decided, what is linked, and a closing report.</div></div>
        <label style={{ display: "flex", gap: 4, alignItems: "center" }}><input type="checkbox" checked={all} onChange={(e) => setAll(e.target.checked)} /> Show resolved</label>
      </div>
      {q.isLoading && <Loader2 className="animate-spin" size={16} />}
      {q.isError && <p className="tk-error" role="alert">War rooms could not be loaded.</p>}
      {q.data?.can.open && <OpenForm onOpen={(id: number) => { q.refetch(); setSel(id); }} />}
      {q.data && q.data.rooms.length === 0 && <p className="tk-muted" style={{ margin: 0 }}>{all ? "No war rooms yet." : "No open incidents. That is good news."}</p>}
      {q.data?.rooms.map((r: any) => (
        <button key={r.id} type="button" className="tk-card tk-detail" onClick={() => setSel(r.id)} style={{ textAlign: "left", display: "grid", gap: 2, borderLeft: `4px solid ${SEV[r.severity] ?? "#6b7280"}`, cursor: "pointer" }}>
          <div><strong>{r.title}</strong> <Pill c={SEV[r.severity] ?? "#6b7280"}>{r.severity}</Pill> <Pill c={ST[r.status][1]}>{ST[r.status][0]}</Pill>{r.mine && <Pill c="#2563eb">You own it</Pill>}</div>
          <div className="tk-muted" style={{ fontSize: 12 }}>Owner {r.owner} - opened {when(r.openedAt)} - {r.updates} update(s), {r.links} linked - last activity {when(r.lastAt)}{r.status === "resolved" ? ` - resolved in ${r.toResolve}` : ""}</div>
        </button>))}
    </div>
  );
}

function OpenForm({ onOpen }: any) {
  const [show, setShow] = useState(false);
  const [f, setF] = useState({ title: "", severity: "P2", summary: "" });
  const [links, setLinks] = useState([]);
  const cand = useQuery({ queryKey: ["war-candidates"], queryFn: () => apiFetch<any>("/war-room/candidates"), enabled: show });
  const open = useMutation({ mutationFn: () => post("/war-room", { ...f, links }), onSuccess: (r: any) => { setShow(false); setF({ title: "", severity: "P2", summary: "" }); setLinks([]); onOpen(r.id); } });
  const key = (x: any) => `${x.kind}:${x.id}`;
  const toggle = (x: any) => setLinks(links.some((l) => key(l) === key(x)) ? links.filter((l) => key(l) !== key(x)) : [...links, { kind: x.kind, id: x.id }]);
  if (!show) return <div><button type="button" className="tk-btn tk-btn-primary" onClick={() => setShow(true)}>Open a war room</button></div>;
  const list = [...(cand.data?.alarms ?? []), ...(cand.data?.tickets ?? [])];
  return (
    <div className="tk-card tk-detail" style={{ display: "grid", gap: 8 }}>
      <h3 style={{ margin: 0, fontSize: 15 }}>Open a war room</h3>
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
        <label style={{ flex: 1, minWidth: 220 }}>Title <input value={f.title} maxLength={120} onChange={(e) => setF({ ...f, title: e.target.value })} style={{ width: "100%" }} /></label>
        <label>Severity <select value={f.severity} onChange={(e) => setF({ ...f, severity: e.target.value })}>{["P1", "P2", "P3", "P4"].map((s) => <option key={s}>{s}</option>)}</select></label>
      </div>
      <label>What is happening <textarea rows={3} maxLength={600} value={f.summary} onChange={(e) => setF({ ...f, summary: e.target.value })} style={{ width: "100%" }} /></label>
      <div>
        <div className="tk-muted" style={{ fontSize: 12 }}>Link firing alarms and open tickets (optional)</div>
        {cand.isLoading && <Loader2 className="animate-spin" size={14} />}
        {!cand.isLoading && list.length === 0 && <div className="tk-muted" style={{ fontSize: 12 }}>Nothing firing or open to link.</div>}
        <div style={{ display: "grid", gap: 2, maxHeight: 180, overflow: "auto" }}>{list.map((x: any) => <label key={key(x)} style={{ display: "flex", gap: 6, alignItems: "center", fontSize: 13 }}><input type="checkbox" checked={links.some((l) => key(l) === key(x))} onChange={() => toggle(x)} /> <span className="tk-muted">{x.kind}</span> {x.label} {x.severity && <Pill c={SEV[x.severity] ?? "#6b7280"}>{x.severity}</Pill>}</label>)}</div>
      </div>
      {err(open)}
      <div style={{ display: "flex", gap: 8 }}><button type="button" className="tk-btn tk-btn-primary" disabled={open.isPending} onClick={() => open.mutate()}>Open room</button><button type="button" className="tk-btn" onClick={() => setShow(false)}>Cancel</button></div>
      <div className="tk-muted" style={{ fontSize: 12 }}>P1 and P2 rooms notify the managers. You become the incident owner.</div>
    </div>
  );
}

const RB_MARK = /^Runbook step done: “(.+)” · step (\d+): /;

/** The runbook for this incident: steps can be ticked, and every tick is written into the incident timeline. */
function RunbookPanel({ id, d, refresh }: any) {
  const text = `${d.title} ${d.summary} ${(d.links ?? []).map((l: any) => l.label).join(" ")}`.slice(0, 2500);
  const q = useQuery({ queryKey: ["war-runbooks", id, text], queryFn: () => apiFetch<any>(`/runbook-suggest?text=${encodeURIComponent(text)}`), staleTime: 60_000 });
  const tick = useMutation({
    mutationFn: (v: { title: string; n: number; step: string }) => post(`/war-room/${id}/post`, { type: "action", text: `Runbook step done: “${v.title}” · step ${v.n}: ${v.step}`.slice(0, 1000) }),
    onSuccess: refresh,
  });
  const done = new Set<string>();
  for (const e of d.events ?? []) { const m = RB_MARK.exec(String(e.text ?? "")); if (m) done.add(`${m[1]}#${Number(m[2])}`); }
  const list: any[] = q.data?.runbooks ?? [];
  if (!list.length) return null;
  return (
    <div className="tk-card tk-detail" style={{ display: "grid", gap: 8 }}>
      <h3 style={{ margin: 0, fontSize: 15 }}>Runbook: what to do</h3>
      {list.map((rb, i) => {
        const finished = rb.steps.filter((_: string, k: number) => done.has(`${rb.title}#${k + 1}`)).length;
        return (
          <details key={rb.id ?? rb.title} open={i === 0}>
            <summary style={{ cursor: "pointer", fontWeight: 600 }}>{rb.title} <span className="tk-muted" style={{ fontWeight: 400, fontSize: 12 }}>({finished}/{rb.steps.length} done)</span></summary>
            <ol style={{ margin: "6px 0 0", paddingLeft: 0, listStyle: "none", display: "grid", gap: 4 }}>
              {rb.steps.map((s: string, k: number) => {
                const isDone = done.has(`${rb.title}#${k + 1}`);
                return (
                  <li key={k} style={{ display: "flex", gap: 8, alignItems: "flex-start", fontSize: 13 }}>
                    <input type="checkbox" aria-label={`Step ${k + 1} done`} checked={isDone} disabled={isDone || !d.can.post || tick.isPending} onChange={() => tick.mutate({ title: rb.title, n: k + 1, step: s })} style={{ marginTop: 3 }} />
                    <span style={isDone ? { textDecoration: "line-through", opacity: 0.65 } : undefined}>{k + 1}. {s}</span>
                  </li>
                );
              })}
            </ol>
            {rb.notes && <p className="tk-muted" style={{ margin: "6px 0 0", fontSize: 12 }}>{rb.notes}</p>}
          </details>
        );
      })}
      <p className="tk-muted" style={{ margin: 0, fontSize: 12 }}>Ticking a step is recorded in the timeline with your name and the time. It cannot be undone.</p>
      {err(tick)}
    </div>
  );
}

function Room({ id, back }: any) {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ["war-room", id], queryFn: () => apiFetch<any>(`/war-room/${id}`), refetchInterval: 8_000 });
  const [msg, setMsg] = useState({ type: "update", text: "" });
  const [note, setNote] = useState("");
  const [owner, setOwner] = useState("");
  const [dl, setDl] = useState("");
  const refresh = () => { qc.invalidateQueries({ queryKey: ["war-room", id] }); qc.invalidateQueries({ queryKey: ["war-rooms"] }); };
  const send = useMutation({ mutationFn: () => post(`/war-room/${id}/post`, msg), onSuccess: () => { setMsg({ ...msg, text: "" }); refresh(); } });
  const status = useMutation({ mutationFn: (to: string) => post(`/war-room/${id}/status`, { to, note }), onSuccess: () => { setNote(""); refresh(); } });
  const assign = useMutation({ mutationFn: () => post(`/war-room/${id}/owner`, { ownerId: Number(owner) }), onSuccess: () => { setOwner(""); refresh(); } });
  const d = q.data;
  const members = useQuery({ queryKey: ["war-members"], queryFn: () => apiFetch<any>("/war-room/people"), enabled: Boolean(d?.can.owner) });
  if (q.isLoading) return <Loader2 className="animate-spin" size={16} />;
  if (q.isError || !d) return <div className="tk-page"><button type="button" className="tk-btn" onClick={back}>Back</button><p className="tk-error" role="alert">This room could not be loaded.</p></div>;
  const agents = members.data?.people ?? [];
  return (
    <div className="tk-page" style={{ display: "grid", gap: 12 }}>
      <div><button type="button" className="tk-btn" onClick={back}>Back to rooms</button></div>
      <div className="tk-card tk-detail" style={{ display: "grid", gap: 6, borderLeft: `4px solid ${SEV[d.severity] ?? "#6b7280"}` }}>
        <div><strong style={{ fontSize: 17 }}>{d.title}</strong> <Pill c={SEV[d.severity] ?? "#6b7280"}>{d.severity}</Pill> <Pill c={ST[d.status][1]}>{ST[d.status][0]}</Pill></div>
        <div>{d.summary}</div>
        <div className="tk-muted" style={{ fontSize: 12 }}>Owner {d.owner.name} - opened {when(d.openedAt)} by {d.openedBy} - to mitigate {d.times.toMitigate} - to resolve {d.times.toResolve}</div>
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
          <button type="button" className="tk-btn" onClick={() => download(`/war-room/${id}/report.pdf`, `war-room-${id}-report.pdf`, setDl)}>Report (PDF)</button>
          <button type="button" className="tk-btn" onClick={() => download(`/war-room/${id}/timeline.csv`, `war-room-${id}-timeline.csv`, setDl)}>Timeline (CSV)</button>
        </div>
        {dl && <p className="tk-error" role="alert">{dl}</p>}
      </div>
      {d.links.length > 0 && (
        <div className="tk-card tk-detail" style={{ display: "grid", gap: 4 }}>
          <h3 style={{ margin: 0, fontSize: 15 }}>Linked alarms and tickets</h3>
          {d.links.map((l: any) => <div key={`${l.kind}${l.id}`} style={{ display: "flex", gap: 6, flexWrap: "wrap", alignItems: "center", fontSize: 13 }}><span className="tk-muted">{l.kind}</span><Link href={l.href}>{l.label}</Link>{l.state && <Pill c="#6b7280">{l.state}</Pill>}{l.severity && <Pill c={SEV[l.severity] ?? "#6b7280"}>{l.severity}</Pill>}</div>)}
        </div>)}
      <RunbookPanel id={id} d={d} refresh={refresh} />
      <div className="tk-card tk-detail" style={{ display: "grid", gap: 6 }}>
        <h3 style={{ margin: 0, fontSize: 15 }}>Timeline</h3>
        {d.events.length === 0 && <p className="tk-muted" style={{ margin: 0 }}>No messages yet.</p>}
        {d.events.map((e: any) => <div key={e.id} style={{ fontSize: 13 }}><span className="tk-muted">{when(e.at)} - {e.by}</span> <Pill c={e.type === "decision" ? "#9333ea" : e.type === "action" ? "#2563eb" : e.type === "resolved" ? "#16a34a" : e.type === "mitigated" ? "#d97706" : "#6b7280"}>{e.type}</Pill> {e.text}</div>)}
        {d.can.post && (
          <div style={{ display: "grid", gap: 6, marginTop: 6 }}>
            <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
              <select value={msg.type} onChange={(e) => setMsg({ ...msg, type: e.target.value })}><option value="update">Update</option><option value="action">Action taken / assigned</option><option value="decision">Decision</option></select>
              <input style={{ flex: 1, minWidth: 220 }} maxLength={1000} placeholder="What happened, what was done, what was decided" value={msg.text} onChange={(e) => setMsg({ ...msg, text: e.target.value })} onKeyDown={(e) => { if (e.key === "Enter" && msg.text.trim().length >= 3) send.mutate(); }} />
              <button type="button" className="tk-btn tk-btn-primary" disabled={send.isPending} onClick={() => send.mutate()}>Post</button>
            </div>
            {err(send)}
          </div>)}
        {d.status === "resolved" && <p className="tk-muted" style={{ margin: 0, fontSize: 12 }}>Resolved. Reopen the incident to add more.</p>}
      </div>
      {(d.can.status || d.can.owner) && (
        <div className="tk-card tk-detail" style={{ display: "grid", gap: 8 }}>
          <h3 style={{ margin: 0, fontSize: 15 }}>Owner actions</h3>
          {d.can.status && (<>
            <input maxLength={1000} placeholder={d.status === "open" ? "Note: what reduced the impact (mitigated) or what fixed it and the cause (resolved)" : "Note: what fixed it and the cause (resolved), or why it is reopened"} value={note} onChange={(e) => setNote(e.target.value)} style={{ width: "100%" }} />
            <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
              {d.status === "open" && <button type="button" className="tk-btn" disabled={status.isPending} onClick={() => status.mutate("mitigated")}>Mark mitigated</button>}
              {d.status !== "resolved" && <button type="button" className="tk-btn tk-btn-primary" disabled={status.isPending} onClick={() => status.mutate("resolved")}>Resolve</button>}
              {d.status !== "open" && <button type="button" className="tk-btn" disabled={status.isPending} onClick={() => status.mutate("reopened")}>Reopen</button>}
            </div>
            {err(status)}
          </>)}
          {d.can.owner && (
            <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
              <label>Hand over to <select value={owner} onChange={(e) => setOwner(e.target.value)}><option value="">Choose...</option>{agents.map((a: any) => <option key={a.id} value={a.id}>{a.name}</option>)}</select></label>
              <button type="button" className="tk-btn" disabled={!owner || assign.isPending} onClick={() => assign.mutate()}>Hand over</button>{err(assign)}
            </div>)}
        </div>)}
    </div>
  );
}
