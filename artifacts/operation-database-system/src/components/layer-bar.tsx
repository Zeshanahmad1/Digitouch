import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ChevronDown, ChevronUp, Loader2, Lock, ShieldCheck, Unlock } from "lucide-react";
import { apiFetch } from "@/lib/api-fetch";
import { getListTeamMembersQueryKey } from "@workspace/api-client-react";
import { roleLabel, useCurrentMember, type MemberRole } from "@/hooks/use-current-member";

export type LayerState = {
  enforce: boolean;
  elevated: boolean;
  expiresAt: string | null;
  secondsLeft: number;
  minutes: number;
  platformOwner: boolean;
  platformConfigured: boolean;
};

const ROLE_ORDER: MemberRole[] = [
  "read_only_member",
  "member",
  "hr_manager",
  "finance_manager",
  "admin",
  "super_admin",
  "director",
  "ceo",
  "superadmin",
];

export function useLayerState() {
  const qc = useQueryClient();
  const me = useCurrentMember();
  const isCloud = me?.role === "superadmin";

  const query = useQuery({
    queryKey: ["layer-state"],
    enabled: Boolean(isCloud),
    queryFn: () => apiFetch<LayerState>("/layer/state"),
    retry: false,
    refetchInterval: 15_000,
  });

  const promote = useMutation({
    mutationFn: (confirm: string) =>
      apiFetch<LayerState>("/layer/promote", {
        method: "POST",
        body: JSON.stringify({ confirm }),
      }),
    onSuccess: (next) => {
      qc.setQueryData(["layer-state"], next);
    },
  });

  const demote = useMutation({
    mutationFn: () =>
      apiFetch<LayerState>("/layer/demote", {
        method: "POST",
        body: "{}",
      }),
    onSuccess: (next) => {
      qc.setQueryData(["layer-state"], next);
    },
  });

  const state = query.data;
  const unlocked = !state?.enforce || Boolean(state?.elevated);
  const canManageCloud =
    !state?.platformConfigured || Boolean(state?.platformOwner || me?.platformOwner);

  return {
    state,
    unlocked,
    canManageCloud,
    isLoading: query.isLoading,
    promote,
    demote,
    refetch: query.refetch,
  };
}

export function LayerBar({ layer }: { layer: ReturnType<typeof useLayerState> }) {
  const [openPrompt, setOpenPrompt] = useState(false);
  const [confirmText, setConfirmText] = useState("");
  const [err, setErr] = useState("");
  const st = layer.state;

  if (!st) return null;

  const minsLeft = Math.max(1, Math.ceil((st.secondsLeft || 0) / 60));

  const submitPromote = async () => {
    setErr("");
    try {
      await layer.promote.mutateAsync(confirmText.trim());
      setConfirmText("");
      setOpenPrompt(false);
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Could not promote session.");
    }
  };

  return (
    <div
      className={`mb-4 rounded-xl border px-4 py-3 text-xs ${
        st.enforce && !st.elevated
          ? "border-amber-500/40 bg-amber-500/10"
          : "border-emerald-500/30 bg-emerald-500/5"
      }`}
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          {layer.unlocked ? (
            <Unlock size={15} className="text-emerald-600 dark:text-emerald-400" />
          ) : (
            <Lock size={15} className="text-amber-600 dark:text-amber-400" />
          )}
          <div>
            <p className="font-extrabold">
              {st.enforce
                ? st.elevated
                  ? `Cloud Layer Promoted (${minsLeft} min remaining)`
                  : "Cloud Layer Locked (Read-Only Monitoring)"
                : "Cloud Layer Unlocked"}
            </p>
            <p className="text-[11px] text-muted-foreground">
              {st.enforce
                ? st.elevated
                  ? "Sensitive role changes and account removals are enabled for this session."
                  : "Promote this session to change user roles or remove accounts."
                : "CLOUD_LAYER_LOCK is off, so administrative role and account controls are active."}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          {st.elevated ? (
            <button
              type="button"
              disabled={layer.demote.isPending}
              onClick={() => void layer.demote.mutateAsync()}
              className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-background px-3 py-1.5 text-[11px] font-bold hover:bg-muted disabled:opacity-50"
            >
              {layer.demote.isPending ? <Loader2 size={12} className="animate-spin" /> : <Lock size={12} />}
              Demote layer
            </button>
          ) : (
            <button
              type="button"
              onClick={() => {
                setOpenPrompt((v) => !v);
                setErr("");
              }}
              className="inline-flex items-center gap-1.5 rounded-lg bg-primary px-3 py-1.5 text-[11px] font-bold text-primary-foreground hover:opacity-90"
            >
              <ShieldCheck size={12} /> Promote session
            </button>
          )}
        </div>
      </div>

      {openPrompt && !st.elevated && (
        <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-border/60 pt-3">
          <span className="font-semibold">
            Type <code className="rounded bg-muted px-1.5 py-0.5">PROMOTE</code> to unlock for {st.minutes} min:
          </span>
          <input
            value={confirmText}
            onChange={(e) => setConfirmText(e.target.value)}
            placeholder="PROMOTE"
            aria-label="Type PROMOTE"
            className="w-32 rounded-lg border border-input bg-background px-2.5 py-1.5 text-xs outline-none focus:border-primary"
          />
          <button
            type="button"
            disabled={confirmText.trim() !== "PROMOTE" || layer.promote.isPending}
            onClick={() => void submitPromote()}
            className="inline-flex items-center gap-1.5 rounded-lg bg-primary px-3 py-1.5 text-[11px] font-bold text-primary-foreground disabled:opacity-40"
          >
            {layer.promote.isPending && <Loader2 size={12} className="animate-spin" />} Confirm
          </button>
          <button
            type="button"
            onClick={() => {
              setOpenPrompt(false);
              setConfirmText("");
              setErr("");
            }}
            className="rounded-lg border border-border px-2.5 py-1.5 text-[11px] font-bold hover:bg-muted"
          >
            Cancel
          </button>
          {err && <span className="text-[11px] font-bold text-destructive">{err}</span>}
        </div>
      )}
    </div>
  );
}

export function RoleControl({
  member,
  isSelf,
  unlocked,
  canManageCloud,
}: {
  member: { id: number; role: string; platformOwner?: boolean };
  isSelf: boolean;
  unlocked: boolean;
  canManageCloud: boolean;
}) {
  const qc = useQueryClient();
  const [err, setErr] = useState("");
  const currentRole = (member.role || "member") as MemberRole;
  const idx = ROLE_ORDER.indexOf(currentRole);

  const changeRole = useMutation({
    mutationFn: (role: MemberRole) =>
      apiFetch(`/team/members/${member.id}/role`, {
        method: "PATCH",
        body: JSON.stringify({ role }),
      }),
    onSuccess: () => {
      setErr("");
      void qc.invalidateQueries({ queryKey: getListTeamMembersQueryKey() });
      void qc.invalidateQueries({ queryKey: ["org-users"] });
      void qc.invalidateQueries({ queryKey: ["noc-meta"] });
    },
    onError: (e) => {
      setErr(e instanceof Error ? e.message : "Could not update role.");
    },
  });

  const locked =
    isSelf ||
    !unlocked ||
    member.platformOwner === true ||
    (!canManageCloud && currentRole === "superadmin") ||
    changeRole.isPending;

  const canPromote =
    !locked &&
    idx >= 0 &&
    idx < ROLE_ORDER.length - 1 &&
    (ROLE_ORDER[idx + 1] !== "superadmin" || canManageCloud);

  const canDemote = !locked && idx > 0;

  return (
    <div className="flex flex-col items-end gap-1">
      <div className="flex flex-wrap items-center gap-1.5">
        <select
          aria-label="Role"
          disabled={locked}
          value={currentRole}
          onChange={(e) => changeRole.mutate(e.target.value as MemberRole)}
          className="rounded-lg border border-input bg-background px-2.5 py-1.5 text-xs font-semibold outline-none focus:border-primary disabled:opacity-50"
        >
          {ROLE_ORDER.map((r) => (
            <option
              key={r}
              value={r}
              disabled={r === "superadmin" && !canManageCloud && currentRole !== "superadmin"}
            >
              {roleLabel(r)}
            </option>
          ))}
        </select>
        <button
          type="button"
          disabled={!canPromote}
          onClick={() => canPromote && changeRole.mutate(ROLE_ORDER[idx + 1])}
          title="Promote one step"
          className="inline-flex items-center gap-0.5 rounded-lg border border-border px-2 py-1.5 text-[11px] font-bold hover:bg-muted disabled:opacity-40"
        >
          <ChevronUp size={12} /> Promote
        </button>
        <button
          type="button"
          disabled={!canDemote}
          onClick={() => canDemote && changeRole.mutate(ROLE_ORDER[idx - 1])}
          title="Demote one step"
          className="inline-flex items-center gap-0.5 rounded-lg border border-border px-2 py-1.5 text-[11px] font-bold hover:bg-muted disabled:opacity-40"
        >
          <ChevronDown size={12} /> Demote
        </button>
      </div>
      {err && <span className="text-[10px] font-bold text-destructive">{err}</span>}
    </div>
  );
}
