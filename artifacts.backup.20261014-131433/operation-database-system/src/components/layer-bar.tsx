// @ts-nocheck -- loosely typed API payloads (see the note at the top of src/App.tsx)
import { useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowDown, ArrowUp, Loader2, LockKeyhole, ShieldCheck } from "lucide-react";
import { apiFetch } from "@/lib/api-fetch";

export type LayerState = { enforce: boolean; elevated: boolean; expiresAt: string | null; secondsLeft: number; minutes: number; platformOwner?: boolean; platformConfigured?: boolean };
const KEY = ["layer-state"];

/** Where the Cloud Administrator session stands: monitoring (read-only) or promoted. */
export function useLayerState() {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: KEY, queryFn: () => apiFetch<LayerState>("/layer/state"), refetchInterval: 30000, retry: false });
  const [now, setNow] = useState(Date.now());
  const expires = q.data?.expiresAt ? Date.parse(q.data.expiresAt) : 0;
  const left = q.data?.elevated && expires ? Math.max(0, Math.ceil((expires - now) / 1000)) : 0;
  useEffect(() => {
    if (!q.data?.elevated) return;
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [q.data?.elevated]);
  useEffect(() => { if (q.data?.elevated && left === 0) void q.refetch(); }, [left]);
  const set = (state: LayerState) => qc.setQueryData(KEY, state);
  const promote = useMutation({ mutationFn: (confirm: string) => apiFetch<LayerState>("/layer/promote", { method: "POST", body: JSON.stringify({ confirm }) }), onSuccess: set });
  const demote = useMutation({ mutationFn: () => apiFetch<LayerState>("/layer/demote", { method: "POST", body: "{}" }), onSuccess: set });
  const elevated = Boolean(q.data?.elevated) && left > 0;
  // If the server does not know the layer (older build) or the lock is off, nothing is blocked.
  const unlocked = q.isError || !q.data?.enforce || elevated;
  // A Cloud Administrator can only be changed by the Platform Owner once one is configured on the server.
  const canManageCloud = !q.data?.platformConfigured || Boolean(q.data?.platformOwner);
  return { state: q.data, available: !q.isError && !q.isLoading, elevated, left, unlocked, canManageCloud, promote, demote };
}

const mmss = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;

export function LayerBar({ layer }: { layer: ReturnType<typeof useLayerState> }) {
  const [typing, setTyping] = useState(false);
  const [typed, setTyped] = useState("");
  if (!layer.available) return null;
  const err = (layer.promote.error || layer.demote.error) as any;
  return (
    <div className="mb-5 flex flex-wrap items-center gap-3 rounded-lg border border-border bg-card px-4 py-3" role="status">
      {layer.elevated ? <ShieldCheck size={16} className="text-primary" /> : <LockKeyhole size={16} className="text-muted-foreground" />}
      <div className="min-w-[220px] flex-1">
        <p className="text-xs font-extrabold">
          {layer.state?.platformOwner ? "Platform Owner · " : ""}{layer.elevated ? `Cloud Administrator layer · ${mmss(layer.left)} left` : "Monitoring layer · read-only"}
        </p>
        <p className="text-[11px] text-muted-foreground">
          {layer.state?.enforce
            ? layer.elevated
              ? "Role changes and account removal are unlocked. Demote the session when you are done."
              : "Promote the session to change roles or remove accounts. It drops back automatically after a short time."
            : "The lock is off, so promotion is optional. Set CLOUD_LAYER_LOCK=on on the server to require it."}
        </p>
      </div>
      {err && <span role="alert" className="text-[11px] font-bold text-destructive">{err.message || "Could not update the session."}</span>}
      {layer.elevated ? (
        <button type="button" disabled={layer.demote.isPending} onClick={() => layer.demote.mutate()} className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-background px-3 py-2 text-xs font-extrabold hover:bg-muted disabled:opacity-50">
          {layer.demote.isPending ? <Loader2 size={13} className="animate-spin" /> : <ArrowDown size={13} />} Demote session
        </button>
      ) : !typing ? (
        <button type="button" onClick={() => setTyping(true)} className="inline-flex items-center gap-1.5 rounded-lg bg-primary px-3 py-2 text-xs font-extrabold text-primary-foreground hover:opacity-90">
          <ArrowUp size={13} /> Promote session
        </button>
      ) : (
        <span className="flex items-center gap-2">
          <input autoFocus aria-label="Type PROMOTE to confirm" value={typed} onChange={(e) => setTyped(e.target.value)} placeholder="Type PROMOTE" className="w-32 rounded-md border border-input bg-background px-2 py-1.5 text-xs" />
          <button type="button" disabled={typed.trim() !== "PROMOTE" || layer.promote.isPending} onClick={() => layer.promote.mutate(typed.trim(), { onSuccess: () => { setTyping(false); setTyped(""); } })} className="rounded-lg bg-primary px-3 py-2 text-xs font-extrabold text-primary-foreground disabled:opacity-50">
            {layer.promote.isPending ? "Promoting…" : "Confirm"}
          </button>
          <button type="button" onClick={() => { setTyping(false); setTyped(""); }} className="rounded-lg border border-border px-3 py-2 text-xs font-extrabold hover:bg-muted">Cancel</button>
        </span>
      )}
    </div>
  );
}

const LADDER = ["read_only_member", "member", "admin", "super_admin", "superadmin"];
const LABEL: Record<string, string> = { read_only_member: "Read-only member", member: "NOC Agent", admin: "Admin", super_admin: "Super Admin", superadmin: "Cloud Administrator" };

/** Role dropdown with one-step Promote / Demote for a person in the roster. */
export function RoleControl({ member, isSelf, unlocked, canManageCloud = true }: { member: any; isSelf: boolean; unlocked: boolean; canManageCloud?: boolean }) {
  const qc = useQueryClient();
  const [error, setError] = useState("");
  const change = useMutation({
    mutationFn: (role: string) => apiFetch<any>(`/org/users/${member.id}`, { method: "PATCH", body: JSON.stringify({ role, reason: "Changed from the Cloud Administrator panel" }) }),
    onSuccess: () => { setError(""); void qc.invalidateQueries(); },
    onError: (e: any) => setError(e?.message || "Could not change the role."),
  });
  const current = LADDER.includes(member.role) ? member.role : "member";
  const idx = LADDER.indexOf(current);
  const isRoot = member.platformOwner === true;
  const cloudLocked = !canManageCloud && member.role === "superadmin";
  const blocked = isSelf || isRoot || cloudLocked || !unlocked || change.isPending;
  const apply = (role: string) => {
    if (role === current) return;
    const verb = LADDER.indexOf(role) > idx ? "Promote" : "Demote";
    if (!window.confirm(`${verb} ${member.name} to ${LABEL[role]}?`)) return;
    setError("");
    change.mutate(role);
  };
  const btn = "rounded-md border border-border p-1.5 hover:bg-muted disabled:opacity-40";
  return (
    <div className="flex flex-col items-end gap-1">
      <div className="flex items-center gap-1">
        <button type="button" className={btn} disabled={blocked || idx <= 0} onClick={() => apply(LADDER[idx - 1])} title={idx > 0 ? `Demote to ${LABEL[LADDER[idx - 1]]}` : "Lowest role"} aria-label={`Demote ${member.name}`}><ArrowDown size={13} /></button>
        <select
          aria-label={`Role for ${member.name}`}
          value={current}
          disabled={blocked}
          onChange={(e) => apply(e.target.value)}
          className="rounded-md border border-input bg-background px-2 py-1.5 text-xs font-bold disabled:opacity-60"
        >
          {LADDER.map((role) => <option key={role} value={role}>{LABEL[role]}</option>)}
        </select>
        <button type="button" className={btn} disabled={blocked || idx >= LADDER.length - 1} onClick={() => apply(LADDER[idx + 1])} title={idx < LADDER.length - 1 ? `Promote to ${LABEL[LADDER[idx + 1]]}` : "Highest role"} aria-label={`Promote ${member.name}`}><ArrowUp size={13} /></button>
        {change.isPending && <Loader2 size={13} className="animate-spin" />}
      </div>
      {isRoot && <span className="text-[10px] font-bold text-primary">Platform Owner · set by the server only</span>}
      {isSelf && !isRoot && <span className="text-[10px] text-muted-foreground">Your own role is protected</span>}
      {cloudLocked && !isSelf && !isRoot && <span className="text-[10px] text-muted-foreground">Only the Platform Owner can change a Cloud Administrator</span>}
      {!isSelf && !isRoot && !cloudLocked && !unlocked && <span className="text-[10px] text-muted-foreground">Promote the session to change</span>}
      {error && <span role="alert" className="max-w-[240px] text-right text-[10px] font-bold text-destructive">{error}</span>}
    </div>
  );
}
