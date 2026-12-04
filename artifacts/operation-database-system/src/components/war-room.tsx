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
import { EmptyState, SectionPanel, StatusTag, type Tone } from "@/design-system/primitives";

const when = (iso?: string) => (iso ? new Date(iso).toLocaleString() : "-");
const err = (m: any) => (m?.error ? <p className="tk-error" role="alert">{m.error?.message || "That did not work."}</p> : null);
const SEV_TONE: Record<string, Tone> = { P1: "destructive", P2: "warning", P3: "primary", P4: "neutral" };
const ST_META: Record<string, { label: string; tone: Tone }> = {
  open: { label: "Open", tone: "destructive" },
  mitigated: { label: "Mitigated", tone: "warning" },
  resolved: { label: "Resolved", tone: "success" },
};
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
    <div className="tk-page space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="tk-title m-0">Incident War Room</h1>
          <p className="tk-muted text-xs">One shared room per serious incident: who owns it, what was decided, what is linked, and a closing report.</p>
        </div>
        <label className="flex items-center gap-1.5 text-xs font-medium cursor-pointer">
          <input type="checkbox" checked={all} onChange={(e) => setAll(e.target.checked)} /> Show resolved
        </label>
      </div>
      {q.isLoading && <div className="flex items-center gap-2 py-4 text-xs text-muted-foreground"><Loader2 className="animate-spin" size={16} /> Loading war rooms…</div>}
      {q.isError && <p className="tk-error" role="alert">War rooms could not be loaded.</p>}
      {q.data?.can.open && <OpenForm onOpen={(id: number) => { q.refetch(); setSel(id); }} />}
      {q.data && q.data.rooms.length === 0 && (
        <EmptyState title={all ? "No war rooms yet" : "No open incidents"} subtitle={all ? "Create a room when coordinating a multi-team outage." : "Active P1/P2 incident rooms appear here."} />
      )}
      <div className="grid gap-2.5">
        {q.data?.rooms.map((r: any) => {
          const st = ST_META[r.status] ?? { label: r.status, tone: "neutral" as Tone };
          return (
            <button
              key={r.id}
              type="button"
              className="tk-card tk-detail text-left grid gap-1.5 hover:border-primary/50 cursor-pointer"
              onClick={() => setSel(r.id)}
            >
              <div className="flex flex-wrap items-center gap-2">
                <strong className="text-sm">{r.title}</strong>
                <StatusTag tone={SEV_TONE[r.severity] ?? "neutral"}>{r.severity}</StatusTag>
                <StatusTag tone={st.tone} dot>{st.label}</StatusTag>
                {r.mine && <StatusTag tone="info">You own it</StatusTag>}
              </div>
              <div className="text-xs text-muted-foreground tabular-nums">
                Owner {r.owner} · opened {when(r.openedAt)} · {r.updates} update(s), {r.links} linked · last activity {when(r.lastAt)}
                {r.status === "resolved" ? ` · resolved in ${r.toResolve}` : ""}
              </div>
            </button>
          );
        })}
      </div>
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
    <SectionPanel title="Open a war room">
      <div className="grid gap-3 text-xs">
        <div className="flex flex-wrap gap-3">
          <label className="flex-1 min-w-[220px] grid gap-1 font-medium">Title <input className="tk-input w-full" value={f.title} maxLength={120} onChange={(e) => setF({ ...f, title: e.target.value })} /></label>
          <label className="grid gap-1 font-medium">Severity <select className="tk-input" value={f.severity} onChange={(e) => setF({ ...f, severity: e.target.value })}>{["P1", "P2", "P3", "P4"].map((s) => <option key={s}>{s}</option>)}</select></label>
        </div>
        <label className="grid gap-1 font-medium">What is happening <textarea className="tk-input w-full" rows={3} maxLength={600} value={f.summary} onChange={(e) => setF({ ...f, summary: e.target.value })} /></label>
        <div>
          <div className="text-muted-foreground mb-1">Link firing alarms and open tickets (optional)</div>
          {cand.isLoading && <Loader2 className="animate-spin" size={14} />}
          {!cand.isLoading && list.length === 0 && <div className="text-muted-foreground">Nothing firing or open to link.</div>}
          <div className="grid gap-1 max-h-44 overflow-auto">
            {list.map((x: any) => (
              <label key={key(x)} className="flex items-center gap-2 text-xs">
                <input type="checkbox" checked={links.some((l) => key(l) === key(x))} onChange={() => toggle(x)} />
                <span className="text-muted-foreground">{x.kind}</span>
                <span>{x.label}</span>
                {x.severity && <StatusTag tone={SEV_TONE[x.severity] ?? "neutral"}>{x.severity}</StatusTag>}
              </label>
            ))}
          </div>
        </div>
        {err(open)}
        <div className="flex flex-wrap gap-2">
          <button type="button" className="tk-btn tk-btn-primary" disabled={open.isPending} onClick={() => open.mutate()}>Open room</button>
          <button type="button" className="tk-btn" onClick={() => setShow(false)}>Cancel</button>
        </div>
        <div className="text-muted-foreground">P1 and P2 rooms notify the managers. You become the incident owner.</div>
      </div>
    </SectionPanel>
  );
}

const RB_MARK = /^Runbook step done: “(.+)” · step (\d+): /;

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
    <SectionPanel title="Runbook: what to do">
      <div className="grid gap-2 text-xs">
        {list.map((rb, i) => {
          const finished = rb.steps.filter((_: string, k: number) => done.has(`${rb.title}#${k + 1}`)).length;
          return (
            <details key={rb.id ?? rb.title} open={i === 0}>
              <summary className="cursor-pointer font-semibold tabular-nums">
                {rb.title} <span className="font-normal text-muted-foreground">({finished}/{rb.steps.length} done)</span>
              </summary>
              <ol className="mt-1.5 list-none p-0 grid gap-1.5">
                {rb.steps.map((s: string, k: number) => {
                  const isDone = done.has(`${rb.title}#${k + 1}`);
                  return (
                    <li key={k} className="flex items-start gap-2 text-xs tabular-nums">
                      <input type="checkbox" aria-label={`Step ${k + 1} done`} checked={isDone} disabled={isDone || !d.can.post || tick.isPending} onChange={() => tick.mutate({ title: rb.title, n: k + 1, step: s })} className="mt-0.5" />
                      <span className={isDone ? "line-through opacity-60" : ""}>{k + 1}. {s}</span>
                    </li>
                  );
                })}
              </ol>
              {rb.notes && <p className="mt-1.5 text-muted-foreground m-0">{rb.notes}</p>}
            </details>
          );
        })}
        <p className="text-muted-foreground m-0">Ticking a step is recorded in the timeline with your name and timestamp. It cannot be undone.</p>
        {err(tick)}
      </div>
    </SectionPanel>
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
  const st = ST_META[d.status] ?? { label: d.status, tone: "neutral" as Tone };
  return (
    <div className="tk-page space-y-3">
      <div><button type="button" className="tk-btn" onClick={back}>Back to rooms</button></div>
      <SectionPanel
        title={
          <span className="flex flex-wrap items-center gap-2">
            <span>{d.title}</span>
            <StatusTag tone={SEV_TONE[d.severity] ?? "neutral"}>{d.severity}</StatusTag>
            <StatusTag tone={st.tone} dot>{st.label}</StatusTag>
          </span>
        }
        actions={
          <>
            <button type="button" className="tk-btn" onClick={() => download(`/war-room/${id}/report.pdf`, `war-room-${id}-report.pdf`, setDl)}>Report (PDF)</button>
            <button type="button" className="tk-btn" onClick={() => download(`/war-room/${id}/timeline.csv`, `war-room-${id}-timeline.csv`, setDl)}>Timeline (CSV)</button>
          </>
        }
      >
        <div className="space-y-2 text-xs">
          <div className="text-sm">{d.summary}</div>
          <div className="text-muted-foreground tabular-nums">Owner {d.owner.name} · opened {when(d.openedAt)} by {d.openedBy} · to mitigate {d.times.toMitigate} · to resolve {d.times.toResolve}</div>
          {dl && <p className="tk-error m-0" role="alert">{dl}</p>}
        </div>
      </SectionPanel>

      {d.links.length > 0 && (
        <SectionPanel title="Linked alarms and tickets">
          <div className="grid gap-1.5 text-xs">
            {d.links.map((l: any) => (
              <div key={`${l.kind}${l.id}`} className="flex flex-wrap items-center gap-2">
                <span className="text-muted-foreground">{l.kind}</span>
                <Link href={l.href} className="text-primary underline">{l.label}</Link>
                {l.state && <StatusTag tone="neutral">{l.state}</StatusTag>}
                {l.severity && <StatusTag tone={SEV_TONE[l.severity] ?? "neutral"}>{l.severity}</StatusTag>}
              </div>
            ))}
          </div>
        </SectionPanel>
      )}

      <RunbookPanel id={id} d={d} refresh={refresh} />

      <SectionPanel title="Timeline">
        <div className="space-y-2 text-xs">
          {d.events.length === 0 && <p className="text-muted-foreground m-0">No messages yet.</p>}
          {d.events.map((e: any) => {
            const eventTone: Tone = e.type === "decision" ? "info" : e.type === "action" ? "primary" : e.type === "resolved" ? "success" : e.type === "mitigated" ? "warning" : "neutral";
            return (
              <div key={e.id} className="flex flex-wrap items-baseline gap-2 tabular-nums">
                <span className="text-muted-foreground">{when(e.at)} · {e.by}</span>
                <StatusTag tone={eventTone}>{e.type}</StatusTag>
                <span>{e.text}</span>
              </div>
            );
          })}
          {d.can.post && (
            <div className="pt-2 space-y-2">
              <div className="flex flex-wrap gap-2">
                <select className="tk-input" value={msg.type} onChange={(e) => setMsg({ ...msg, type: e.target.value })}>
                  <option value="update">Update</option>
                  <option value="action">Action taken / assigned</option>
                  <option value="decision">Decision</option>
                </select>
                <input className="tk-input flex-1 min-w-[220px]" maxLength={1000} placeholder="What happened, what was done, what was decided" value={msg.text} onChange={(e) => setMsg({ ...msg, text: e.target.value })} onKeyDown={(e) => { if (e.key === "Enter" && msg.text.trim().length >= 3) send.mutate(); }} />
                <button type="button" className="tk-btn tk-btn-primary" disabled={send.isPending} onClick={() => send.mutate()}>Post</button>
              </div>
              {err(send)}
            </div>
          )}
          {d.status === "resolved" && <p className="text-muted-foreground m-0">Resolved. Reopen the incident to add more.</p>}
        </div>
      </SectionPanel>

      {(d.can.status || d.can.owner) && (
        <SectionPanel title="Owner actions">
          <div className="space-y-3 text-xs">
            {d.can.status && (
              <>
                <input className="tk-input w-full" maxLength={1000} placeholder={d.status === "open" ? "Note: what reduced the impact (mitigated) or what fixed it and the cause (resolved)" : "Note: what fixed it and the cause (resolved), or why it is reopened"} value={note} onChange={(e) => setNote(e.target.value)} />
                <div className="flex flex-wrap gap-2">
                  {d.status === "open" && <button type="button" className="tk-btn" disabled={status.isPending} onClick={() => status.mutate("mitigated")}>Mark mitigated</button>}
                  {d.status !== "resolved" && <button type="button" className="tk-btn tk-btn-primary" disabled={status.isPending} onClick={() => status.mutate("resolved")}>Resolve</button>}
                  {d.status !== "open" && <button type="button" className="tk-btn" disabled={status.isPending} onClick={() => status.mutate("reopened")}>Reopen</button>}
                </div>
                {err(status)}
              </>
            )}
            {d.can.owner && (
              <div className="flex flex-wrap items-center gap-2">
                <label className="flex items-center gap-2">
                  <span>Hand over to</span>
                  <select className="tk-input" value={owner} onChange={(e) => setOwner(e.target.value)}>
                    <option value="">Choose...</option>
                    {agents.map((a: any) => <option key={a.id} value={a.id}>{a.name}</option>)}
                  </select>
                </label>
                <button type="button" className="tk-btn" disabled={!owner || assign.isPending} onClick={() => assign.mutate()}>Hand over</button>
                {err(assign)}
              </div>
            )}
          </div>
        </SectionPanel>
      )}
    </div>
  );
}
