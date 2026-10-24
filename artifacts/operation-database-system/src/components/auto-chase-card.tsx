// @ts-nocheck -- loosely typed API payloads (see the note at the top of src/App.tsx)
import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Loader2 } from "lucide-react";
import { apiFetch } from "@/lib/api-fetch";

const LABEL = { remind1: "reminder 1", remind2: "final reminder", close: "close the ticket" };

/** NOC Setup > Settings: automatic reminders and auto-close for tickets that wait for the customer. */
export function AutoChaseCard({ meta }) {
  const qc = useQueryClient();
  const s = meta.settings ?? {};
  const [f, setF] = useState({
    autoChase: s.autoChase === true,
    chaseFirstHours: s.chaseFirstHours ?? 48,
    chaseSecondHours: s.chaseSecondHours ?? 96,
    chaseCloseHours: s.chaseCloseHours ?? 168,
  });
  const [msg, setMsg] = useState("");
  const preview = useQuery({ queryKey: ["noc-chase-preview"], queryFn: () => apiFetch<{ items: any[] }>("/noc/chase/preview"), retry: false, staleTime: 0 });
  const save = useMutation({
    mutationFn: () => apiFetch("/noc/settings", { method: "PUT", body: JSON.stringify(f) }),
    onSuccess: () => { setMsg("Saved."); void qc.invalidateQueries({ queryKey: ["noc-meta"] }); void preview.refetch(); },
    onError: (e) => setMsg(e.message || "Could not save."),
  });
  const items = preview.data?.items ?? [];
  const num = (key) => (e) => setF({ ...f, [key]: Number(e.target.value) });
  return (
    <section className="tk-card">
      <h3 className="tk-sub">Customer follow-up automation</h3>
      <p className="tk-muted">
        For tickets that are Pending with the reason "Waiting for Customer": the customer gets two reminders, and the ticket is closed automatically if there is still no reply.
        If the customer answers, the automation stops and the agent continues. A reply on a closed ticket reopens it. Off until you switch it on.
      </p>
      <div className="nc-form">
        <label className="nc-check"><input type="checkbox" checked={f.autoChase} onChange={(e) => setF({ ...f, autoChase: e.target.checked })} /> Send reminders and close tickets automatically</label>
        <div className="tk-grid2">
          <label>Reminder 1 after (hours)<input type="number" min="1" className="tk-input" value={f.chaseFirstHours} onChange={num("chaseFirstHours")} /></label>
          <label>Final reminder after (hours)<input type="number" min="2" className="tk-input" value={f.chaseSecondHours} onChange={num("chaseSecondHours")} /></label>
          <label>Close after (hours)<input type="number" min="3" className="tk-input" value={f.chaseCloseHours} onChange={num("chaseCloseHours")} /></label>
        </div>
        <p className="tk-muted">Hours are counted from the moment the ticket became Pending. Steps are at least a day apart, and tickets waiting more than 30 days are left alone.</p>
        {msg && <p className="pf-ok">{msg}</p>}
        <div className="tk-actions">
          <button type="button" className="tk-btn" disabled={save.isPending} onClick={() => save.mutate()}>{save.isPending ? <Loader2 size={13} className="animate-spin" /> : null} Save</button>
          <button type="button" className="tk-btn tk-btn-ghost" disabled={preview.isFetching} onClick={() => void preview.refetch()}>{preview.isFetching ? <Loader2 size={13} className="animate-spin" /> : null} Preview what would happen now</button>
        </div>
        <p className="tk-sub">{preview.isError ? "Preview is not available for your role." : !f.autoChase && !s.autoChase ? "Switch it on and save to see what would happen." : items.length ? `${items.length} ticket(s) due right now:` : "Nothing is due right now."}</p>
        {items.slice(0, 10).map((i) => <p key={i.id} className="text-[11px]">{i.ref} · {i.subject} · {i.to} → {LABEL[i.action] ?? i.action}</p>)}
        {items.length > 10 && <p className="text-[11px]">…and {items.length - 10} more</p>}
      </div>
    </section>
  );
}
