import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Check, Layers, Loader2, RefreshCw } from "lucide-react";
import { apiFetch } from "@/lib/api-fetch";

export function EscalationLadderCard() {
  const qc = useQueryClient();
  const [replaceLegacy, setReplaceLegacy] = useState(true);
  const [days, setDays] = useState(3);
  const [msg, setMsg] = useState("");

  const preview = useQuery({
    queryKey: ["noc-escalation-preview"],
    queryFn: () =>
      apiFetch<{
        items: Array<{ kind: string; id: number; ref: string; subject: string; level: string; rule: string; target: string }>;
      }>("/noc/escalation-rules/preview"),
  });

  const install = useMutation({
    mutationFn: () =>
      apiFetch<{ added: string[]; skipped: string[]; deactivated: string[] }>(
        "/noc/escalation-rules/install-ladder",
        { method: "POST", body: JSON.stringify({ replaceLegacy }) },
      ),
    onSuccess: (r) => {
      setMsg(
        `Ladder installed: ${r.added.length} added, ${r.skipped.length} already present${
          r.deactivated.length ? `, ${r.deactivated.length} legacy jump rule(s) disabled` : ""
        }.`,
      );
      void qc.invalidateQueries({ queryKey: ["noc-meta"] });
      void preview.refetch();
    },
    onError: (e) => setMsg(e instanceof Error ? e.message : "Could not install ladder."),
  });

  const backfill = useMutation({
    mutationFn: () =>
      apiFetch<{ stamped: number; scanned: number }>("/noc/sla/backfill", {
        method: "POST",
        body: JSON.stringify({ days }),
      }),
    onSuccess: (r) => {
      setMsg(`SLA due time set on ${r.stamped} of ${r.scanned} recent open ticket(s).`);
      void preview.refetch();
    },
    onError: (e) => setMsg(e instanceof Error ? e.message : "SLA backfill failed."),
  });

  const items = preview.data?.items ?? [];

  return (
    <section className="tk-card space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h3 className="tk-sub flex items-center gap-2">
            <Layers size={15} className="text-primary" /> Recommended escalation ladder & dry run
          </h3>
          <p className="tk-muted">
            Install SLA-percent and inactivity rules across every NOC tier and inspect which open tickets would escalate on the next sweep.
          </p>
        </div>
        <button
          type="button"
          className="tk-btn tk-btn-ghost"
          onClick={() => void preview.refetch()}
        >
          <RefreshCw size={12} /> Refresh preview
        </button>
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <label className="nc-check">
          <input
            type="checkbox"
            checked={replaceLegacy}
            onChange={(e) => setReplaceLegacy(e.target.checked)}
          />
          Disable legacy rules that jump directly to Admin
        </label>
        <button
          type="button"
          className="tk-btn tk-btn-primary"
          disabled={install.isPending}
          onClick={() => install.mutate()}
        >
          {install.isPending ? <Loader2 size={12} className="animate-spin" /> : <Check size={12} />}
          Install recommended ladder
        </button>
      </div>

      <div className="flex flex-wrap items-center gap-2 border-t border-border pt-3 text-xs">
        <span className="font-semibold">Backfill missing SLA times for last</span>
        <input
          type="number"
          min={1}
          max={30}
          value={days}
          onChange={(e) => setDays(Math.max(1, Math.min(30, Number(e.target.value) || 3)))}
          className="tk-input w-20"
        />
        <span>day(s)</span>
        <button
          type="button"
          className="tk-btn tk-btn-ghost"
          disabled={backfill.isPending}
          onClick={() => backfill.mutate()}
        >
          {backfill.isPending && <Loader2 size={12} className="animate-spin" />}
          Backfill SLA due times
        </button>
      </div>

      {msg && <p className="pf-ok text-xs font-bold">{msg}</p>}

      <div className="rounded-lg border border-border p-3 text-xs">
        <p className="mb-2 font-bold">
          Next sweep dry run ({items.length} ticket{items.length === 1 ? "" : "s"} due)
        </p>
        {!items.length ? (
          <p className="tk-muted">No open tickets would auto-escalate right now.</p>
        ) : (
          <ul className="space-y-1">
            {items.slice(0, 12).map((item) => (
              <li key={`${item.kind}-${item.id}`} className="flex items-center justify-between gap-2">
                <span>
                  <strong>{item.ref}</strong> · {item.subject}
                </span>
                <span className="tk-muted">
                  {item.level} → {item.target} ({item.rule})
                </span>
              </li>
            ))}
          </ul>
        )}
      </div>
    </section>
  );
}
