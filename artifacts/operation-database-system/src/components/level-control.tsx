// @ts-nocheck -- loosely typed API payloads (see the note at the top of src/App.tsx)
import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowDown, ArrowUp, Loader2 } from "lucide-react";
import { apiFetch } from "@/lib/api-fetch";
import { showInfoToast, showUndoToast } from "@/components/undo-toast";

/**
 * NOC level for a NOC Agent: L1 (the default) -> L2 -> L3 ... with a dropdown and one-step Promote / Demote.
 * Separate from the account role; only shown for role "member" (a NOC Agent). Saves straight away.
 */
export function LevelControl({ member, disabled = false, compact = false }) {
  const qc = useQueryClient();
  const [error, setError] = useState("");
  const meta = useQuery({ queryKey: ["noc-meta"], queryFn: () => apiFetch("/noc/meta"), staleTime: 30000, retry: false });
  const levels = (meta.data?.levels ?? []).filter((l) => l.active !== false).sort((a, b) => a.rank - b.rank);
  const agent = (meta.data?.agents ?? []).find((a) => a.id === member.id);
  const stored = agent?.levelKey || member.levelKey || member.nocLevel || "";
  const current = levels.some((l) => l.key === stored) ? stored : levels[0]?.key ?? ""; // nobody is left without a level: the default is the first (L1)
  const idx = levels.findIndex((l) => l.key === current);
  const nameOf = (k) => levels.find((l) => l.key === k)?.name ?? k;
  const undo = async (prevKey) => {
    try {
      await apiFetch(`/org/users/${member.id}`, { method: "PATCH", body: JSON.stringify({ nocLevel: prevKey, reason: "NOC level change undone" }) });
      void qc.invalidateQueries();
      showInfoToast(`Undone: ${member.name} is back to ${nameOf(prevKey)}`);
    } catch (e) { showInfoToast(e?.message || "Could not undo the change.", true); }
  };
  const change = useMutation({
    mutationFn: ({ key }) => apiFetch(`/org/users/${member.id}`, { method: "PATCH", body: JSON.stringify({ nocLevel: key, reason: "NOC level changed from the roster" }) }),
    onSuccess: (_data, v) => {
      setError(""); void qc.invalidateQueries();
      showUndoToast({ title: `${v.verb} ${member.name}`, description: `Now ${nameOf(v.key)}`, onUndo: () => void undo(v.prev) });
    },
    onError: (e) => setError(e?.message || "Could not change the level."),
  });
  if (member.role !== "member") return <span className="text-[11px] text-muted-foreground">{compact ? "—" : "Not a NOC Agent role"}</span>;
  if (meta.isLoading) return <Loader2 size={13} className="animate-spin" />;
  if (!levels.length) return <span className="text-[11px] text-muted-foreground">No levels set up</span>;
  const blocked = disabled || change.isPending;
  const go = (key) => {
    if (!key || key === current) return;
    const up = levels.findIndex((l) => l.key === key) > idx;
    setError(""); change.mutate({ key, prev: current, verb: up ? "Promoted" : "Demoted" });
  };
  const btn = "rounded-md border border-border p-1 hover:bg-muted disabled:opacity-40";
  return (
    <div className="inline-flex flex-col items-end gap-1" onClick={(e) => e.stopPropagation()}>
      <div className="flex items-center gap-1">
        <button type="button" className={btn} disabled={blocked || idx <= 0} onClick={() => go(levels[idx - 1].key)} aria-label={`Demote ${member.name} one NOC level`} title="Demote one level"><ArrowDown size={12} /></button>
        <select aria-label={`NOC level for ${member.name}`} value={current} disabled={blocked} onChange={(e) => go(e.target.value)} className="rounded-md border border-input bg-background px-2 py-1 text-xs font-bold disabled:opacity-60">
          {levels.map((l, i) => <option key={l.key} value={l.key}>{l.name}{i === 0 ? " (default)" : ""}</option>)}
        </select>
        <button type="button" className={btn} disabled={blocked || idx >= levels.length - 1} onClick={() => go(levels[idx + 1].key)} aria-label={`Promote ${member.name} one NOC level`} title="Promote one level"><ArrowUp size={12} /></button>
        {change.isPending && <Loader2 size={12} className="animate-spin" />}
      </div>
      {error && <span role="alert" className="max-w-[220px] text-right text-[10px] font-bold text-destructive">{error}</span>}
    </div>
  );
}
