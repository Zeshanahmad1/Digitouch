import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Loader2, MailCheck, RefreshCw } from "lucide-react";
import { apiFetch } from "@/lib/api-fetch";

export function AutoChaseCard({ meta }: { meta: any }) {
  const qc = useQueryClient();
  const s = meta?.settings ?? {};
  const [autoChase, setAutoChase] = useState(s.autoChase === true);
  const [firstHours, setFirstHours] = useState(Number(s.chaseFirstHours) || 48);
  const [secondHours, setSecondHours] = useState(Number(s.chaseSecondHours) || 96);
  const [closeHours, setCloseHours] = useState(Number(s.chaseCloseHours) || 168);
  const [msg, setMsg] = useState("");

  const preview = useQuery({
    queryKey: ["noc-chase-preview"],
    queryFn: () =>
      apiFetch<{ items: Array<{ id: number; ref: string; subject: string; to: string; action: string }> }>(
        "/noc/chase/preview",
      ),
  });

  const save = useMutation({
    mutationFn: () =>
      apiFetch("/noc/settings", {
        method: "PUT",
        body: JSON.stringify({
          autoChase,
          chaseFirstHours: firstHours,
          chaseSecondHours: secondHours,
          chaseCloseHours: closeHours,
        }),
      }),
    onSuccess: () => {
      setMsg("Customer follow-up chaser settings saved.");
      void qc.invalidateQueries({ queryKey: ["noc-meta"] });
      void preview.refetch();
    },
    onError: (e) => setMsg(e instanceof Error ? e.message : "Could not save follow-up settings."),
  });

  const items = preview.data?.items ?? [];

  return (
    <section className="tk-card space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h3 className="tk-sub flex items-center gap-2">
            <MailCheck size={15} className="text-primary" /> Customer follow-up chaser
          </h3>
          <p className="tk-muted">
            Automatically reminds customers on pending tickets and resolves stale threads when no reply arrives.
          </p>
        </div>
        <button type="button" className="tk-btn tk-btn-ghost" onClick={() => void preview.refetch()}>
          <RefreshCw size={12} /> Preview queue
        </button>
      </div>

      <label className="nc-check">
        <input
          type="checkbox"
          checked={autoChase}
          onChange={(e) => setAutoChase(e.target.checked)}
        />
        Enable automated customer follow-up reminders & auto-close
      </label>

      <div className="tk-grid2">
        <label>
          First reminder after (hours)
          <input
            type="number"
            min={1}
            className="tk-input"
            value={firstHours}
            onChange={(e) => setFirstHours(Number(e.target.value))}
          />
        </label>
        <label>
          Second reminder after (hours)
          <input
            type="number"
            min={2}
            className="tk-input"
            value={secondHours}
            onChange={(e) => setSecondHours(Number(e.target.value))}
          />
        </label>
        <label>
          Auto-resolve after (hours)
          <input
            type="number"
            min={3}
            className="tk-input"
            value={closeHours}
            onChange={(e) => setCloseHours(Number(e.target.value))}
          />
        </label>
      </div>

      {msg && <p className="pf-ok text-xs font-bold">{msg}</p>}

      <div className="tk-actions">
        <button
          type="button"
          className="tk-btn tk-btn-primary"
          disabled={save.isPending}
          onClick={() => save.mutate()}
        >
          {save.isPending && <Loader2 size={12} className="animate-spin" />}
          Save follow-up schedule
        </button>
      </div>

      <div className="rounded-lg border border-border p-3 text-xs">
        <p className="mb-1.5 font-bold">Due on next run ({items.length})</p>
        {!items.length ? (
          <p className="tk-muted">No pending tickets are due for follow-up right now.</p>
        ) : (
          <ul className="space-y-1">
            {items.slice(0, 10).map((item) => (
              <li key={item.id} className="flex justify-between gap-2">
                <span>
                  <strong>{item.ref}</strong> · {item.subject}
                </span>
                <span className="tk-muted">
                  {item.action} → {item.to}
                </span>
              </li>
            ))}
          </ul>
        )}
      </div>
    </section>
  );
}
