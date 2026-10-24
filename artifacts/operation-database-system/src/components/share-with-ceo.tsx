// @ts-nocheck -- loosely typed API payloads (see the note at the top of src/App.tsx)
// NEW PAGE. Anyone (except Read-only) can share their biggest issue with the CEO and follow the answer.
import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Loader2, Send, Trash2 } from "lucide-react";
import { apiFetch } from "@/lib/api-fetch";
import { poll } from "@/lib/poll";

const STATUS = { new: "Sent", seen: "Seen by the CEO", done: "Closed by the CEO" };

function Reply({ id, onSent }) {
  const [text, setText] = useState("");
  const send = useMutation({ mutationFn: () => apiFetch(`/ceo-shares/${id}/comments`, { method: "POST", body: JSON.stringify({ text }) }), onSuccess: () => { setText(""); onSent(); } });
  return (
    <div className="mt-2 flex gap-2">
      <input className="tk-input flex-1" value={text} maxLength={1000} onChange={(e) => setText(e.target.value)} placeholder="Add a message…" aria-label="Add a message" />
      <button type="button" className="tk-btn" disabled={!text.trim() || send.isPending} onClick={() => send.mutate()}>Send</button>
    </div>
  );
}

export default function ShareWithCeo() {
  const qc = useQueryClient();
  const params = new URLSearchParams(typeof window !== "undefined" ? window.location.search : "");
  const [title, setTitle] = useState("");
  const [note, setNote] = useState("");
  const [priority, setPriority] = useState("high");
  const [kind] = useState(params.get("kind") || "");
  const [ticketId] = useState(Number(params.get("id")) || 0);
  const [msg, setMsg] = useState("");
  const q = useQuery({ queryKey: ["ceo-shares"], queryFn: () => apiFetch("/ceo-shares"), refetchInterval: poll(30000) });
  const refresh = () => void qc.invalidateQueries({ queryKey: ["ceo-shares"] });
  const send = useMutation({
    mutationFn: () => apiFetch("/ceo-shares", { method: "POST", body: JSON.stringify({ title, note, priority, kind: kind || undefined, ticketId: ticketId || undefined }) }),
    onSuccess: () => { setTitle(""); setNote(""); setMsg("Shared. The CEO has been notified."); refresh(); },
    onError: (e) => setMsg(e?.message || "Could not share."),
  });
  const del = useMutation({ mutationFn: (id) => apiFetch(`/ceo-shares/${id}`, { method: "DELETE" }), onSuccess: refresh });
  const mine = (q.data?.shares ?? []).filter((s) => s.own && s.origin !== "watch");
  return (
    <div className="tk-page space-y-4">
      <div className="tk-card tk-pad space-y-2">
        <h1 className="tk-title">Share with CEO</h1>
        <p className="tk-muted">Tell the CEO about the biggest issue right now. Keep it short: what is wrong, who is affected, what you need. The CEO is notified at once and can reply here.</p>
        {kind && ticketId > 0 && <p className="text-xs">Linked to {kind === "complaint" ? "complaint" : "ticket"} #{ticketId} (details are attached automatically).</p>}
        <label className="block text-[11px] font-bold">Issue<input className="tk-input w-full" value={title} maxLength={140} onChange={(e) => setTitle(e.target.value)} placeholder="e.g. Fibre cut: 3 corporate customers down" /></label>
        <label className="block text-[11px] font-bold">Details (optional)<textarea className="tk-input w-full" rows={4} maxLength={2000} value={note} onChange={(e) => setNote(e.target.value)} placeholder="Impact, customers affected, what has been tried, what you need from the CEO" /></label>
        <div className="flex flex-wrap items-center gap-2">
          <select className="tk-input" value={priority} onChange={(e) => setPriority(e.target.value)} aria-label="Priority"><option value="normal">Normal</option><option value="high">High</option><option value="critical">Critical</option></select>
          <button type="button" className="tk-btn tk-btn-primary" disabled={title.trim().length < 3 || send.isPending} onClick={() => send.mutate()}>{send.isPending ? <Loader2 className="animate-spin" size={13} /> : <Send size={13} />} Share with CEO</button>
          {msg && <span role="status" className="text-xs text-muted-foreground">{msg}</span>}
        </div>
      </div>
      <div className="space-y-2">
        <h2 className="text-sm font-extrabold">What I shared</h2>
        {q.isLoading && <p className="tk-muted"><Loader2 className="inline animate-spin" size={13} /> Loading…</p>}
        {!q.isLoading && mine.length === 0 && <p className="tk-muted tk-card tk-pad">Nothing shared yet.</p>}
        {mine.map((s) => (
          <div key={s.id} className="tk-card tk-pad">
            <div className="flex items-start justify-between gap-2">
              <div><strong>{s.title}</strong> <span className="tk-pill">{STATUS[s.status] ?? s.status}</span>
                <div className="text-[11px] text-muted-foreground">{new Date(s.createdAt).toLocaleString()}{s.ticketRef ? ` · ${s.ticketRef}` : ""}</div></div>
              {s.canDelete && <button type="button" className="tk-btn" aria-label="Withdraw" onClick={() => { if (window.confirm("Withdraw this share?")) del.mutate(s.id); }}><Trash2 size={13} /></button>}
            </div>
            {s.note && <p className="mt-1 whitespace-pre-wrap text-xs">{s.note}</p>}
            {s.comments.map((c, i) => <p key={i} className="mt-1 rounded bg-muted/50 px-2 py-1 text-xs"><strong>{c.by}</strong> <span className="text-[10px] text-muted-foreground">{new Date(c.at).toLocaleString()}</span><br />{c.text}</p>)}
            <Reply id={s.id} onSent={refresh} />
          </div>
        ))}
      </div>
    </div>
  );
}
