import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { apiFetch } from "@/lib/api-fetch";
import { getListTeamMembersQueryKey } from "@workspace/api-client-react";

type NocLevel = { key: string; name: string; rank: number; active?: boolean };

export function LevelControl({
  member,
  disabled,
}: {
  member: { id: number; nocLevel?: string | null; levelKey?: string | null };
  disabled?: boolean;
}) {
  const qc = useQueryClient();
  const [err, setErr] = useState("");
  const current = String(member.nocLevel ?? member.levelKey ?? "").trim();

  const meta = useQuery({
    queryKey: ["noc-meta"],
    queryFn: () => apiFetch<{ levels: NocLevel[] }>("/noc/meta"),
    staleTime: 30_000,
    retry: false,
  });

  const updateLevel = useMutation({
    mutationFn: (nocLevel: string) =>
      apiFetch(`/noc/agents/${member.id}`, {
        method: "PATCH",
        body: JSON.stringify({ nocLevel }),
      }),
    onSuccess: () => {
      setErr("");
      void qc.invalidateQueries({ queryKey: getListTeamMembersQueryKey() });
      void qc.invalidateQueries({ queryKey: ["noc-meta"] });
      void qc.invalidateQueries({ queryKey: ["org-users"] });
    },
    onError: (e) => {
      setErr(e instanceof Error ? e.message : "Could not update NOC level.");
    },
  });

  const levels = meta.data?.levels ?? [
    { key: "l1", name: "NOC L1", rank: 1 },
    { key: "l2", name: "NOC L2", rank: 2 },
    { key: "l3", name: "NOC L3", rank: 3 },
  ];

  return (
    <div className="flex flex-col items-end gap-1">
      <select
        aria-label="NOC level"
        disabled={disabled || updateLevel.isPending}
        value={current}
        onChange={(e) => updateLevel.mutate(e.target.value)}
        className="rounded-lg border border-input bg-background px-2.5 py-1.5 text-xs font-semibold outline-none focus:border-primary disabled:opacity-50"
      >
        <option value="">Not a NOC agent</option>
        {levels
          .filter((l) => l.active !== false || l.key === current)
          .map((l) => (
            <option key={l.key} value={l.key}>
              {l.name}
            </option>
          ))}
      </select>
      {err && <span className="text-[10px] font-bold text-destructive">{err}</span>}
    </div>
  );
}
