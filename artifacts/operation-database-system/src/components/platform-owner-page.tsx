// @ts-nocheck -- loosely typed API payloads (see the note at the top of src/App.tsx)
import { useMemo, useState } from "react";
import { Crown, Search, ShieldCheck } from "lucide-react";
import { getListTeamMembersQueryKey, useListTeamMembers } from "@workspace/api-client-react";
import { LayerBar, RoleControl, useLayerState } from "@/components/layer-bar";
import { LevelControl } from "@/components/level-control";
import { useCurrentMember } from "@/hooks/use-current-member";

const ROLES: Array<[string, string]> = [
  ["superadmin", "Cloud Administrator"],
  ["ceo", "CEO"],
  ["director", "Director Operations"],
  ["super_admin", "Super Admin"],
  ["admin", "Admin"],
  ["member", "NOC Agent"],
  ["read_only_member", "Read-only member"],
];
const LABEL = Object.fromEntries(ROLES);

/**
 * Platform Owner page: every account with its role menu and one-step Promote / Demote.
 * Reached from the sidebar (Cloud Control > Platform Owner). Role changes follow the same server rules as the
 * Cloud Administrator panel: your own role is protected, the session must be promoted when the layer lock is on,
 * and once PLATFORM_OWNER_EMAIL is set only the Platform Owner can change a Cloud Administrator.
 */
export default function PlatformOwnerPage() {
  const me = useCurrentMember();
  const layer = useLayerState();
  const members = useListTeamMembers({ query: { queryKey: getListTeamMembersQueryKey() } });
  const [q, setQ] = useState("");
  const [role, setRole] = useState("all");

  const list = members.data ?? [];
  const counts = useMemo(() => Object.fromEntries(ROLES.map(([k]) => [k, list.filter((m) => m.role === k).length])), [list]);
  const shown = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return list
      .filter((m) => role === "all" || m.role === role)
      .filter((m) => !needle || `${m.name} ${m.email} ${LABEL[m.role] ?? m.role}`.toLowerCase().includes(needle));
  }, [list, q, role]);
  const configured = Boolean(layer.state?.platformConfigured);
  const iAmOwner = Boolean(layer.state?.platformOwner || me?.platformOwner);

  return (
    <div className="mx-auto w-full max-w-[1200px] space-y-5">
      <header>
        <p className="text-[10px] font-bold uppercase tracking-[.16em] text-muted-foreground">Restricted · Cloud Control</p>
        <h1 className="flex items-center gap-2 text-xl font-extrabold"><Crown size={20} className="text-primary" /> Platform Owner</h1>
        <p className="max-w-2xl text-xs text-muted-foreground">Promote or demote any account. Use the role menu, or the ▲ Promote and ▼ Demote buttons.</p>
      </header>

      <LayerBar layer={layer} />

      <div role="status" className={`rounded-lg border px-4 py-3 text-xs ${iAmOwner ? "border-emerald-500/40 bg-emerald-500/10" : configured ? "border-amber-500/40 bg-amber-500/10" : "border-border bg-card"}`}>
        <p className="flex items-center gap-2 font-extrabold"><ShieldCheck size={14} />
          {iAmOwner ? "You are the Platform Owner." : configured ? "A Platform Owner is configured; you are a Cloud Administrator." : "No Platform Owner is configured."}
        </p>
        <p className="mt-1 text-muted-foreground">
          {iAmOwner
            ? "You can change Cloud Administrators. Nobody can change your role from the app."
            : configured
              ? "Only the Platform Owner can change a Cloud Administrator. You can manage everyone below that."
              : "To add one, set the server secret PLATFORM_OWNER_EMAIL to the owner's verified e-mail and restart. Until then every Cloud Administrator can manage roles."}
        </p>
      </div>

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-5">
        {ROLES.map(([k, l]) => (
          <button key={k} type="button" onClick={() => setRole(role === k ? "all" : k)} aria-pressed={role === k}
            className={`rounded-xl border px-4 py-3 text-left ${role === k ? "border-primary bg-primary/5" : "border-border bg-card hover:bg-muted/50"}`}>
            <p className="text-[10px] font-bold uppercase tracking-wide text-muted-foreground">{l}</p>
            <p className="mt-1 text-xl font-extrabold">{counts[k] ?? 0}</p>
          </button>
        ))}
      </div>

      <section className="rounded-xl border border-border bg-card" aria-label="Accounts">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border px-5 py-4">
          <h2 className="text-sm font-extrabold">Accounts <span className="ml-1 rounded-full bg-muted px-2 py-0.5 text-[10px] font-bold text-muted-foreground">{shown.length}</span></h2>
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative">
              <Search size={13} className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
              <input aria-label="Search accounts" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search name, e-mail or role…" className="w-64 rounded-lg border border-input bg-background py-2 pl-8 pr-3 text-xs outline-none focus:border-primary" />
            </div>
            <button type="button" disabled={!q && role === "all"} onClick={() => { setQ(""); setRole("all"); }} className="rounded-lg border border-border px-3 py-2 text-xs font-extrabold hover:bg-muted disabled:opacity-40">Clear</button>
          </div>
        </div>
        <div className="divide-y divide-border">
          {members.isLoading && <p className="px-5 py-8 text-center text-xs text-muted-foreground">Loading accounts…</p>}
          {members.isError && <p role="alert" className="px-5 py-8 text-center text-xs font-bold text-red-600">Could not load accounts. <button type="button" className="underline" onClick={() => void members.refetch()}>Retry</button></p>}
          {!members.isLoading && !members.isError && !shown.length && <p className="px-5 py-8 text-center text-xs text-muted-foreground">No accounts match.</p>}
          {shown.map((m) => (
            <div key={m.id} className="flex flex-wrap items-center gap-4 px-5 py-4">
              <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-secondary text-xs font-extrabold text-secondary-foreground">{String(m.name ?? "?").slice(0, 2).toUpperCase()}</div>
              <div className="min-w-[180px] flex-1">
                <p className="text-xs font-extrabold">{m.name} {m.platformOwner === true && <span className="ml-1 rounded-full border border-primary/40 px-2 py-0.5 text-[9px] font-extrabold uppercase text-primary">Platform Owner</span>}</p>
                <p className="mt-0.5 text-[11px] text-muted-foreground">{m.email} · {LABEL[m.role] ?? m.role}{m.status && m.status !== "active" ? ` · ${m.status}` : ""}</p>
              </div>
              <RoleControl member={m} isSelf={m.id === me?.id} unlocked={layer.unlocked} canManageCloud={layer.canManageCloud} />
              <LevelControl member={m} disabled={m.id === me?.id || !layer.unlocked} />
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}
