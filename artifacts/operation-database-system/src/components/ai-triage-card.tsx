import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Check, Loader2, Play, Sparkles } from "lucide-react";
import { apiFetch } from "@/lib/api-fetch";

export function AiTriageCard({ meta }: { meta: any }) {
  const qc = useQueryClient();
  const s = meta?.settings ?? {};
  const [aiTriage, setAiTriage] = useState(s.aiTriage === true);
  const [aiTriageAutoApply, setAiTriageAutoApply] = useState(s.aiTriageAutoApply === true);
  const [msg, setMsg] = useState("");

  const recent = useQuery({
    queryKey: ["noc-ai-triage-recent"],
    queryFn: () =>
      apiFetch<{
        configured: boolean;
        paidAi: boolean;
        items: Array<{
          id: number;
          ref: string;
          subject: string;
          at: string;
          current: { category: string; priority: string };
          ai: {
            category?: string;
            priority?: string;
            confidence?: number;
            summary?: string;
            engine?: string;
            applied?: string[];
          };
        }>;
      }>("/noc/ai-triage/recent"),
  });

  const save = useMutation({
    mutationFn: (next: { aiTriage: boolean; aiTriageAutoApply: boolean }) =>
      apiFetch("/noc/settings", { method: "PUT", body: JSON.stringify(next) }),
    onSuccess: () => {
      setMsg("Triage preferences saved.");
      void qc.invalidateQueries({ queryKey: ["noc-meta"] });
    },
    onError: (e) => setMsg(e instanceof Error ? e.message : "Could not save triage settings."),
  });

  const runRecent = useMutation({
    mutationFn: () =>
      apiFetch<{ done: number }>("/noc/ai-triage/run-recent", { method: "POST", body: "{}" }),
    onSuccess: (r) => {
      setMsg(`Analyzed ${r.done} recent open ticket(s).`);
      void recent.refetch();
    },
    onError: (e) => setMsg(e instanceof Error ? e.message : "Triage run failed."),
  });

  const applyOne = useMutation({
    mutationFn: (id: number) =>
      apiFetch<{ applied: string[] }>(`/noc/ai-triage/${id}/apply`, { method: "POST", body: "{}" }),
    onSuccess: (r) => {
      setMsg(`Applied: ${r.applied.join(", ")}.`);
      void recent.refetch();
    },
    onError: (e) => setMsg(e instanceof Error ? e.message : "Could not apply triage suggestion."),
  });

  const items = recent.data?.items ?? [];

  return (
    <section className="tk-card space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h3 className="tk-sub flex items-center gap-2">
            <Sparkles size={15} className="text-primary" /> Automated ticket triage
          </h3>
          <p className="tk-muted">
            Classifies incoming e-mail tickets by category, priority and required skills ({recent.data?.paidAi ? "External LLM active" : "Built-in rule & KB classifier active"}).
          </p>
        </div>
        <button
          type="button"
          className="tk-btn tk-btn-ghost"
          disabled={runRecent.isPending}
          onClick={() => runRecent.mutate()}
        >
          {runRecent.isPending ? <Loader2 size={12} className="animate-spin" /> : <Play size={12} />}
          Analyze recent open tickets
        </button>
      </div>

      <label className="nc-check">
        <input
          type="checkbox"
          checked={aiTriage}
          onChange={(e) => {
            const v = e.target.checked;
            setAiTriage(v);
            save.mutate({ aiTriage: v, aiTriageAutoApply });
          }}
        />
        Run triage classification automatically on new incoming e-mail tickets
      </label>

      <label className="nc-check">
        <input
          type="checkbox"
          checked={aiTriageAutoApply}
          onChange={(e) => {
            const v = e.target.checked;
            setAiTriageAutoApply(v);
            save.mutate({ aiTriage, aiTriageAutoApply: v });
          }}
        />
        Automatically apply high-confidence category, priority and skill suggestions before routing
      </label>

      {msg && <p className="pf-ok text-xs font-bold">{msg}</p>}

      {items.length > 0 && (
        <div className="overflow-x-auto rounded-lg border border-border">
          <table className="tk-table">
            <thead>
              <tr>
                <th>Ticket</th>
                <th>Suggested</th>
                <th>Summary</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {items.slice(0, 10).map((item) => {
                const alreadyApplied = Array.isArray(item.ai.applied) && item.ai.applied.length > 0;
                return (
                  <tr key={item.id}>
                    <td>
                      <strong>{item.ref}</strong>
                      <small className="tk-sub-line">{item.subject}</small>
                    </td>
                    <td>
                      <span className="font-semibold">
                        {item.ai.category || "—"} · {item.ai.priority || "—"}
                      </span>
                      <small className="tk-sub-line">
                        {item.ai.confidence != null ? `${Math.round(item.ai.confidence * 100)}%` : ""} ({item.ai.engine || "built-in"})
                      </small>
                    </td>
                    <td className="max-w-xs text-xs">{item.ai.summary || "—"}</td>
                    <td>
                      {alreadyApplied ? (
                        <span className="inline-flex items-center gap-1 text-[11px] font-bold text-emerald-600">
                          <Check size={12} /> Applied
                        </span>
                      ) : (
                        <button
                          type="button"
                          className="tk-btn tk-btn-ghost"
                          disabled={applyOne.isPending}
                          onClick={() => applyOne.mutate(item.id)}
                        >
                          Apply
                        </button>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
