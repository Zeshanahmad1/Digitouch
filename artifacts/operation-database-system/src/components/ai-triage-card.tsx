// @ts-nocheck -- loosely typed API payloads (see the note at the top of src/App.tsx)
import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Loader2 } from "lucide-react";
import { apiFetch } from "@/lib/api-fetch";

/** NOC Setup > Settings: AI triage of new tickets (category, priority, skills, summary, draft reply). Suggestions only, unless auto-apply is ticked. */
export function AiTriageCard({ meta }) {
  const qc = useQueryClient();
  const s = meta.settings ?? {};
  const [f, setF] = useState({ aiTriage: s.aiTriage === true, aiTriageAutoApply: s.aiTriageAutoApply === true, supportBotAuto: s.supportBotAuto === true });
  const [msg, setMsg] = useState("");
  const recent = useQuery({ queryKey: ["noc-ai-triage"], queryFn: () => apiFetch<{ configured: boolean; items: any[] }>("/noc/ai-triage/recent"), retry: false, staleTime: 0 });
  const refresh = () => { void recent.refetch(); void qc.invalidateQueries({ predicate: (q) => JSON.stringify(q.queryKey).toLowerCase().includes("noc") }); };
  const save = useMutation({
    mutationFn: () => apiFetch("/noc/settings", { method: "PUT", body: JSON.stringify(f) }),
    onSuccess: () => { setMsg("Saved."); void qc.invalidateQueries({ queryKey: ["noc-meta"] }); },
    onError: (e) => setMsg(e.message || "Could not save."),
  });
  const tryNew = useMutation({
    mutationFn: () => apiFetch<any>("/noc/ai-triage/run-recent", { method: "POST" }),
    onSuccess: (r) => { setMsg(`Checked the newest tickets: ${r.done} triaged.`); refresh(); },
    onError: (e) => setMsg(e.message || "That did not work."),
  });
  const apply = useMutation({
    mutationFn: (id) => apiFetch<any>(`/noc/ai-triage/${id}/apply`, { method: "POST" }),
    onSuccess: () => { setMsg("Applied."); refresh(); },
    onError: (e) => setMsg(e.message || "Could not apply."),
  });
  const items = recent.data?.items ?? [];
  const configured = recent.data?.configured !== false;
  return (
    <section className="tk-card">
      <h3 className="tk-sub">AI triage of new tickets</h3>
      <p className="tk-muted">
        For every new ticket the built-in Support Brain (free, no key, no cost) suggests a category, priority and skills, writes a one-line summary and drafts a reply in the customer's own language
        (English, Roman Urdu, Polish, French, German, Spanish, Italian, Portuguese, Dutch, Turkish, Ukrainian, Russian). Answers come only from your published Knowledge Base articles and replies your team approved. The draft is never sent; a person reads and sends it.
        If an Anthropic key is set on the server it is used first and the built-in brain is the backup. Alarm and internal tickets are skipped. Off until you switch it on.
      </p>
      <div className="nc-form">
        <label className="nc-check"><input type="checkbox" checked={f.aiTriage} onChange={(e) => setF({ ...f, aiTriage: e.target.checked, aiTriageAutoApply: e.target.checked ? f.aiTriageAutoApply : false })} /> Triage new tickets with AI</label>
        <label className="nc-check"><input type="checkbox" disabled={!f.aiTriage} checked={f.aiTriageAutoApply} onChange={(e) => setF({ ...f, aiTriageAutoApply: e.target.checked })} /> Also apply it automatically before routing (fills an empty category and skills, only ever raises a priority, only when the AI is confident). Off = suggestions only.</label>
        <label className="nc-check"><input type="checkbox" checked={f.supportBotAuto} onChange={(e) => setF({ ...f, supportBotAuto: e.target.checked })} /> Live chat assistant: answer customers in the guest chat automatically (only from published articles; hands over to a person for anything sensitive, urgent, angry or unclear; stops as soon as a team member replies). Off = people answer everything.</label>
        {msg && <p className="pf-ok">{msg}</p>}
        <div className="tk-actions">
          <button type="button" className="tk-btn" disabled={save.isPending} onClick={() => save.mutate()}>{save.isPending ? <Loader2 size={13} className="animate-spin" /> : null} Save</button>
          <button type="button" className="tk-btn tk-btn-ghost" disabled={tryNew.isPending || !configured} onClick={() => tryNew.mutate()}>{tryNew.isPending ? <Loader2 size={13} className="animate-spin" /> : null} Try it on the 5 newest tickets</button>
        </div>
        <p className="tk-sub">{recent.isError ? "Suggestions are not available for your role." : items.length ? "Latest suggestions:" : "No suggestions yet."}</p>
        {items.map((i) => (
          <div key={i.id} className="rounded-lg border border-border p-3">
            <p className="text-xs font-bold">{i.ref} · {i.subject}</p>
            <p className="text-[11px]">{i.ai.summary}</p>
            <p className="text-[11px]">Suggested: {i.ai.category} · {i.ai.priority}{i.ai.skills?.length ? ` · ${i.ai.skills.join(", ")}` : ""} · {Math.round((i.ai.confidence ?? 0) * 100)}% sure{i.ai.needsHuman ? " · needs a person" : ""}{i.ai.engine === "local" ? ` · built-in AI${i.ai.lang ? ` · ${i.ai.lang}` : ""}${i.ai.sentiment ? ` · ${i.ai.sentiment}` : ""}` : ""}</p>
            <p className="text-[11px]">Now: {i.current.category || "no category"} · {i.current.priority}{i.ai.appliedAt ? ` · applied ${new Date(i.ai.appliedAt).toLocaleString()}` : i.ai.applied?.length ? ` · applied automatically: ${i.ai.applied.join(", ")}` : ""}</p>
            {i.ai.draft && (
              <details className="mt-1"><summary className="text-[11px] font-bold">Draft reply (not sent)</summary>
                <pre className="whitespace-pre-wrap text-[11px]">{i.ai.draft}</pre>
                <button type="button" className="tk-btn tk-btn-ghost" onClick={() => navigator.clipboard?.writeText(i.ai.draft)}>Copy draft</button>
              </details>
            )}
            <div className="tk-actions mt-1"><button type="button" className="tk-btn tk-btn-ghost" disabled={apply.isPending} onClick={() => apply.mutate(i.id)}>Apply category, priority and skills</button></div>
          </div>
        ))}
      </div>
    </section>
  );
}
