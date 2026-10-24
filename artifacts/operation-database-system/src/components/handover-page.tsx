// @ts-nocheck -- loosely typed API payloads (see the note at the top of src/App.tsx)
import { useEffect, useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Check, FileText, Loader2, RefreshCw, Trash2 } from "lucide-react";
import { apiFetch } from "@/lib/api-fetch";
import { handoverReportHtml, openPrintReport } from "@/lib/print-report";
import { pruneSelection, toggleAll, toggleId } from "@/lib/selection";
import { Collapsible, useUndoDelete } from "@/components/ui-bits";
import { useCurrentMember } from "@/hooks/use-current-member";
import { poll } from "@/lib/poll";

const field = "w-full rounded-md border bg-background px-2.5 py-1.5 text-sm outline-none focus:border-primary";

/** Shift sign-off: hand your shift to a colleague (alert + e-mail), they acknowledge, anyone can print the report as PDF. */
export default function HandoverPage() {
  const qc = useQueryClient();
  const me = useCurrentMember();
  const [box, setBox] = useState("received");
  const [toId, setToId] = useState("");
  const [summary, setSummary] = useState("");
  const [msg, setMsg] = useState(null);
  const [selected, setSelected] = useState([]);

  const members = useQuery({ queryKey: ["tasks", "members"], queryFn: () => apiFetch("/team/members"), retry: false, staleTime: 60000 });
  const list = useQuery({ queryKey: ["handover", box], queryFn: () => apiFetch(`/handover?box=${box}`), refetchInterval: poll(30000) });
  const refresh = () => qc.invalidateQueries({ queryKey: ["handover"] });
  const undo = useUndoDelete(async (ids) => { await apiFetch("/handover/delete", { method: "POST", body: JSON.stringify({ ids }) }).catch(() => undefined); refresh(); });
  const rows = useMemo(() => (Array.isArray(list.data) ? list.data : []).filter((r) => !undo.hidden.includes(r.id)), [list.data, undo.hidden]);
  const ids = rows.map((r) => r.id);
  useEffect(() => { setSelected((s) => pruneSelection(s, ids)); }, [rows.length, box]);

  const draft = useMutation({
    mutationFn: () => apiFetch("/v1/handover/draft"),
    onSuccess: (d) => setSummary(d?.text ?? ""),
    onError: () => setMsg({ ok: false, text: "Could not build a draft." }),
  });
  const send = useMutation({
    mutationFn: () => apiFetch("/handover", { method: "POST", body: JSON.stringify({ toId: Number(toId), summary }) }),
    onSuccess: (r) => { setSummary(""); setToId(""); setMsg({ ok: true, text: r?.emailed ? "Handover sent (alert and e-mail)." : "Handover sent (in-app alert; they have e-mail off or no address)." }); setBox("sent"); refresh(); },
    onError: (e) => setMsg({ ok: false, text: e?.message || "Could not send." }),
  });
  const ack = useMutation({ mutationFn: (id) => apiFetch(`/handover/${id}/ack`, { method: "POST" }), onSettled: refresh });

  const printRows = (items) => {
    if (!openPrintReport(handoverReportHtml(items, me?.name || "User"))) setMsg({ ok: false, text: "Allow pop-ups to print the report." });
  };
  const deleteSelected = () => { if (!selected.length) return; undo.schedule(selected, `${selected.length} handover${selected.length > 1 ? "s" : ""} deleted`); setSelected([]); };

  return (
    <div className="mx-auto max-w-4xl space-y-4 p-4">
      <div>
        <h1 className="text-2xl font-semibold">Shift handover</h1>
        <p className="text-sm text-muted-foreground">Hand your shift to a colleague. They get an alert and an e-mail, you get a copy, and they confirm with Acknowledge.</p>
      </div>

      <Collapsible id="handover-new" title="New handover">
        <div className="space-y-2">
          <div className="flex flex-wrap gap-2">
            <select value={toId} onChange={(e) => setToId(e.target.value)} aria-label="Hand over to" className={field + " max-w-xs"}>
              <option value="">Hand over to…</option>
              {(members.data ?? []).filter((m) => m.id !== me?.id).map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
            </select>
            <button type="button" onClick={() => draft.mutate()} disabled={draft.isPending} className="rounded-md border px-3 py-1.5 text-sm hover:bg-accent">{draft.isPending ? "Building…" : "Fill from live data"}</button>
          </div>
          <textarea value={summary} onChange={(e) => setSummary(e.target.value)} rows={6} maxLength={4000} placeholder="Open incidents, customers waiting, what to watch, next action…" className={field} aria-label="Handover note" />
          <div className="flex items-center gap-3">
            <button type="button" disabled={send.isPending || !toId || summary.trim().length < 10} onClick={() => send.mutate()} className="clay-btn bg-primary px-4 py-1.5 text-sm text-primary-foreground disabled:opacity-50">{send.isPending ? "Sending…" : "Sign off and send"}</button>
            {msg && <span role="status" className={`text-sm ${msg.ok ? "text-emerald-600" : "text-red-600"}`}>{msg.text}</span>}
          </div>
        </div>
      </Collapsible>

      <div className="flex flex-wrap items-center gap-2">
        <div className="inline-flex overflow-hidden rounded-md border text-sm">
          {[["received", "Received"], ["sent", "Sent"], ["all", "All"]].map(([k, l]) => <button key={k} type="button" onClick={() => { setBox(k); setSelected([]); }} className={`px-3 py-1.5 ${box === k ? "bg-primary text-primary-foreground" : "hover:bg-accent"}`}>{l}</button>)}
        </div>
        <button type="button" onClick={() => setSelected((s) => toggleAll(s, ids))} className="rounded border px-2 py-1 text-xs hover:bg-accent">Select all</button>
        <button type="button" onClick={() => setSelected([])} disabled={!selected.length} className="rounded border px-2 py-1 text-xs hover:bg-accent disabled:opacity-50">Clear</button>
        <button type="button" onClick={() => printRows(rows.filter((r) => selected.includes(r.id)))} disabled={!selected.length} className="flex items-center gap-1 rounded border px-2 py-1 text-xs hover:bg-accent disabled:opacity-50"><FileText className="h-3.5 w-3.5" /> PDF report ({selected.length})</button>
        <button type="button" onClick={deleteSelected} disabled={!selected.length} className="flex items-center gap-1 rounded bg-red-600 px-2 py-1 text-xs font-semibold text-white disabled:opacity-50"><Trash2 className="h-3.5 w-3.5" /> Delete</button>
        <button type="button" aria-label="Refresh" onClick={() => list.refetch()} className="ml-auto rounded-md border p-2 hover:bg-accent"><RefreshCw className={`h-4 w-4 ${list.isFetching ? "animate-spin" : ""}`} /></button>
      </div>
      <p className="text-[11px] text-muted-foreground">You can delete only acknowledged handovers (management can delete any). Deleted ones can be restored with Undo for a few seconds.</p>

      {list.isLoading && <div className="flex items-center gap-2 text-sm text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" /> Loading…</div>}
      {list.isError && <div className="rounded-md border border-red-500/40 bg-red-500/10 p-3 text-sm">Could not load handovers. <button className="underline" onClick={() => list.refetch()}>Retry</button></div>}
      {list.data && rows.length === 0 && <p className="text-sm text-muted-foreground">Nothing here yet.</p>}

      <ul className="space-y-2">
        {rows.map((r) => (
          <li key={r.id} className={`clay-sm border bg-card p-3 ${selected.includes(r.id) ? "ring-2 ring-primary" : ""}`}>
            <div className="flex flex-wrap items-center gap-2 text-sm">
              <input type="checkbox" checked={selected.includes(r.id)} onChange={() => setSelected((s) => toggleId(s, r.id))} aria-label="Select handover" />
              <span className="font-medium">{String(r.fromName).split(" ")[0]} → {String(r.toName).split(" ")[0]}</span>
              <span className="text-xs text-muted-foreground">{new Date(r.createdAt).toLocaleString([], { dateStyle: "medium", timeStyle: "short" })}</span>
              <span className={`rounded px-1.5 py-0.5 text-[11px] font-semibold ${r.status === "acknowledged" ? "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300" : "bg-amber-500/15 text-amber-700 dark:text-amber-300"}`}>{r.status === "acknowledged" ? "Acknowledged" : "Waiting"}</span>
              {r.snapshot && <span className="text-xs text-muted-foreground">{r.snapshot.openTickets} open · {r.snapshot.urgent} urgent · {r.snapshot.overdue} overdue</span>}
              <span className="ml-auto flex gap-1">
                {r.status === "pending" && r.toId === me?.id && <button type="button" onClick={() => ack.mutate(r.id)} disabled={ack.isPending} className="flex items-center gap-1 rounded bg-emerald-600 px-2 py-1 text-xs font-semibold text-white"><Check className="h-3.5 w-3.5" /> Acknowledge</button>}
                <button type="button" onClick={() => printRows([r])} className="flex items-center gap-1 rounded border px-2 py-1 text-xs hover:bg-accent"><FileText className="h-3.5 w-3.5" /> PDF</button>
              </span>
            </div>
            <Collapsible id={`handover-note-${r.id}`} title="Note" defaultOpen={r.status === "pending"} className="mt-2 border-0 bg-transparent">
              <p className="whitespace-pre-wrap break-words text-sm">{r.summary}</p>
            </Collapsible>
          </li>
        ))}
      </ul>
      {undo.view}
    </div>
  );
}
