// @ts-nocheck -- loosely typed API payloads (see the note at the top of src/App.tsx)
import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Loader2 } from "lucide-react";
import { apiFetch } from "@/lib/api-fetch";

/** NOC Setup > Escalation rules: one-click recommended ladder, and a dry run of what the next sweep would escalate. */
export function EscalationLadderCard() {
  const qc = useQueryClient();
  const [replaceLegacy, setReplaceLegacy] = useState(true);
  const [result, setResult] = useState(null);
  const preview = useQuery({
    queryKey: ["noc-escalation-preview"],
    queryFn: () => apiFetch<{ items: any[] }>("/noc/escalation-rules/preview"),
    retry: false,
    staleTime: 0,
  });
  const install = useMutation({
    mutationFn: () => apiFetch<any>("/noc/escalation-rules/install-ladder", { method: "POST", body: JSON.stringify({ replaceLegacy }) }),
    onSuccess: (r) => {
      setResult(r);
      void qc.invalidateQueries({ predicate: (q) => JSON.stringify(q.queryKey).toLowerCase().includes("noc") });
    },
  });
  const items = preview.data?.items ?? [];
  return (
    <div className="mb-4 rounded-lg border border-border bg-card p-4">
      <p className="text-sm font-extrabold">Automatic escalation ladder</p>
      <p className="tk-sub">
        Adds the recommended rules: tickets move up one level when 75% / 90% of the SLA time is used, then step by step after an SLA breach
        (L3 +15 min, Senior +30 min, Manager +60 min). Urgent and High tickets also move up faster when nobody works on them.
        Rules you already have are kept, and installing twice never creates duplicates.
      </p>
      <label className="mt-2 flex items-center gap-2 text-xs">
        <input type="checkbox" checked={replaceLegacy} onChange={(e) => setReplaceLegacy(e.target.checked)} />
        Turn off the old rule that sends every SLA breach straight to the Operations Manager (it would skip the ladder)
      </label>
      <div className="mt-3 flex flex-wrap items-center gap-2">
        <button type="button" className="tk-btn" disabled={install.isPending} onClick={() => install.mutate()}>
          {install.isPending ? <Loader2 size={13} className="animate-spin" /> : null} Install recommended ladder
        </button>
        <button type="button" className="tk-btn" disabled={preview.isFetching} onClick={() => void preview.refetch()}>
          {preview.isFetching ? <Loader2 size={13} className="animate-spin" /> : null} Preview next sweep
        </button>
      </div>
      {install.error && <p role="alert" className="mt-2 text-[11px] font-bold text-destructive">{install.error.message || "Could not install the ladder."}</p>}
      {result && (
        <p className="mt-2 text-[11px]">
          Added {result.added.length} rule(s), {result.skipped.length} already there
          {result.deactivated.length ? `, turned off: ${result.deactivated.join(", ")}` : ""}.
        </p>
      )}
      <div className="mt-3">
        <p className="tk-sub">{preview.isError ? "Preview is not available for your role." : items.length ? `${items.length} ticket(s) would be escalated in the next minute:` : "Nothing would be escalated right now."}</p>
        {items.slice(0, 10).map((i) => (
          <p key={`${i.kind}-${i.id}`} className="text-[11px]">{i.ref} · {i.subject} · at {i.level} → {i.target} · rule: {i.rule}</p>
        ))}
        {items.length > 10 && <p className="text-[11px]">…and {items.length - 10} more</p>}
      </div>
    </div>
  );
}
