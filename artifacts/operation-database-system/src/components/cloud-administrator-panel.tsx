// @ts-nocheck -- see the note at the top of src/App.tsx
// Cloud Administrator panel (formerly "Superadmin"). Loaded lazily so the
// control code is only ever downloaded by the Cloud Administrator.
import { Broadcast, CommandCenter, Integrations, SecurityAccess } from "@/components/cloud-admin-extras";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Activity, Copy, Eye, Globe2, Lock, Unlock, ShieldCheck, Trash2, Wrench, Power, Layers, Check, Loader2 } from "lucide-react";
import { useState } from "react";
import UserManagement from "@/components/user-management";
import { DeviceAdmin } from "@/components/device-security";
import { apiFetch } from "@/lib/api-fetch";
import {
  getListTeamMembersQueryKey,
  useListTeamMembers,
  useUpdateMemberRole,
} from "@workspace/api-client-react";
import type { MemberRole } from "@/hooks/use-current-member";
import { roleLabel } from "@/hooks/use-current-member";
import { useConfirmDelete } from "@/components/confirm-delete";
import { LayerBar, RoleControl, useLayerState } from "@/components/layer-bar";
import { LevelControl } from "@/components/level-control";
import { useCurrentMember } from "@/hooks/use-current-member";
import { poll } from "@/lib/poll";

type SystemLogEntry = {
  id: number;
  action: string;
  category: string;
  detail: string | null;
  createdAt: string;
};

function formatWhen(value: string) {
  return new Date(value).toLocaleString([], {
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function UsersAndLogs() {
  const confirmDelete = useConfirmDelete();
  const qc = useQueryClient();
  const members = useListTeamMembers({
    query: { queryKey: getListTeamMembersQueryKey() },
  });
  const layer = useLayerState();
  const me = useCurrentMember();
  const removeMember = useMutation({
    mutationFn: (memberId: number) =>
      apiFetch<void>(`/team/members/${memberId}`, { method: "DELETE" }),
    onSuccess: () =>
      void qc.invalidateQueries({ queryKey: getListTeamMembersQueryKey() }),
  });
  const log = useQuery({
    queryKey: ["admin-system-log"],
    queryFn: () => apiFetch<SystemLogEntry[]>("/admin/system-log"),
    refetchInterval: poll(15000),
  });
  const clearEntry = useMutation({
    mutationFn: (entryId: number) =>
      apiFetch<void>(`/admin/system-log/${entryId}`, { method: "DELETE" }),
    onSuccess: () =>
      void qc.invalidateQueries({ queryKey: ["admin-system-log"] }),
  });
  const [selectedLogs, setSelectedLogs] = useState<number[]>([]);
  const [bulkLogBusy, setBulkLogBusy] = useState(false);
  const bulkDeleteLogs = async () => {
    if (!selectedLogs.length || bulkLogBusy) return;
    setBulkLogBusy(true);
    try {
      for (const id of selectedLogs) await apiFetch<void>(`/admin/system-log/${id}`, { method: "DELETE" });
      setSelectedLogs([]);
      await qc.invalidateQueries({ queryKey: ["admin-system-log"] });
    } finally { setBulkLogBusy(false); }
  };

  return (
    <>
    <LayerBar layer={layer} />
    <div className="grid gap-5 xl:grid-cols-[1.2fr_.8fr]">
      <div className="rounded-lg border border-border bg-card">
        <div className="flex items-center gap-2 border-b border-border p-4">
          <ShieldCheck size={16} className="text-primary" />
          <div>
            <h3 className="text-sm font-extrabold">User & role management</h3>
            <p className="text-[11px] text-muted-foreground">
              Only visible to the Cloud Administrator. Use the role menu, or the ▲ Promote and ▼ Demote buttons, on any account.
            </p>
          </div>
        </div>
        <div className="divide-y divide-border">
          {members.data?.map((member) => (
            <div
              key={member.id}
              className="flex flex-wrap items-center gap-4 px-4 py-4"
            >
              <div className="flex h-9 w-9 items-center justify-center rounded-full bg-secondary text-xs font-extrabold text-secondary-foreground">
                {member.name.slice(0, 2).toUpperCase()}
              </div>
              <div className="min-w-[160px] flex-1">
                <p className="text-xs font-extrabold">{member.name}</p>
                <p className="mt-1 text-[11px] text-muted-foreground">
                  {member.email}
                </p>
              </div>
              <RoleControl member={member} isSelf={member.id === me?.id} unlocked={layer.unlocked} canManageCloud={layer.canManageCloud} />
              <LevelControl member={member} disabled={member.id === me?.id || !layer.unlocked} />
              <button
                onClick={async () =>
                  (await confirmDelete({ detail: `${member.name} will be removed from the team roster.` })) &&
                  removeMember.mutate(member.id)
                }
                disabled={removeMember.isPending || !layer.unlocked || member.id === me?.id || member.platformOwner === true || (!layer.canManageCloud && member.role === "superadmin")}
                title={layer.unlocked ? "Remove this account" : "Promote the session to remove accounts"}
                className="rounded p-1.5 text-muted-foreground hover:bg-destructive/10 hover:text-destructive disabled:opacity-40"
              >
                <Trash2 size={14} />
              </button>
            </div>
          ))}
        </div>
      </div>

      <div className="rounded-lg border border-border bg-card">
        <div className="flex items-center gap-2 border-b border-border p-4">
          <Activity size={16} className="text-primary" />
          <div className="flex-1">
            <h3 className="text-sm font-extrabold">System activity log</h3>
            <p className="text-[11px] text-muted-foreground">
              Every mutating action across the workspace. Select individual entries or select all and delete in one operation.
            </p>
          </div>
        </div>
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border p-3">
          <label className="flex items-center gap-2 text-xs font-bold"><input type="checkbox" checked={Boolean(log.data?.length) && (log.data ?? []).every((entry) => selectedLogs.includes(entry.id))} onChange={(event) => setSelectedLogs(event.target.checked ? (log.data ?? []).map((entry) => entry.id) : [])} /> Select all ({log.data?.length ?? 0})</label>
          <button type="button" disabled={!selectedLogs.length || bulkLogBusy} onClick={() => void bulkDeleteLogs()} className="rounded-md border border-destructive/30 px-2.5 py-1.5 text-[11px] font-bold text-destructive disabled:opacity-40">{bulkLogBusy ? "Deleting…" : `Delete selected (${selectedLogs.length})`}</button>
        </div>
        <div className="max-h-[520px] divide-y divide-border overflow-y-auto">
          {!log.data?.length ? (
            <p className="p-4 text-xs text-muted-foreground">
              No activity recorded yet.
            </p>
          ) : (
            log.data.map((entry) => {
              const line = `${entry.action} — ${entry.category}${entry.detail ? ` · ${entry.detail}` : ""} · ${formatWhen(entry.createdAt)}`;
              return (
                <div
                  key={entry.id}
                  className="flex items-start gap-3 px-4 py-3"
                >
                  <input type="checkbox" aria-label={`Select log entry ${entry.id}`} checked={selectedLogs.includes(entry.id)} onChange={(event) => setSelectedLogs((current) => event.target.checked ? [...current, entry.id] : current.filter((id) => id !== entry.id))} />
                  <div className="min-w-0 flex-1">
                    <p className="text-xs font-bold">{entry.action}</p>
                    <p className="mt-0.5 text-[11px] text-muted-foreground">
                      {entry.category}
                      {entry.detail ? ` · ${entry.detail}` : ""} ·{" "}
                      {formatWhen(entry.createdAt)}
                    </p>
                  </div>
                  <button
                    onClick={() => void navigator.clipboard?.writeText(line)}
                    title="Copy this entry"
                    className="rounded p-1.5 text-muted-foreground hover:bg-muted hover:text-primary"
                  >
                    <Copy size={13} />
                  </button>
                  <button
                    onClick={async () =>
                      (await confirmDelete({ detail: "This log entry." })) &&
                      clearEntry.mutate(entry.id)
                    }
                    disabled={clearEntry.isPending}
                    title="Clear this entry"
                    className="rounded p-1.5 text-muted-foreground hover:bg-destructive/10 hover:text-destructive disabled:opacity-40"
                  >
                    <Trash2 size={13} />
                  </button>
                </div>
              );
            })
          )}
        </div>
      </div>
    </div>
    </>
  );
}

export type PanelPage = { href: string; label: string };

type Overview = {
  controls: { pageId: string; enabled: boolean; locked: boolean; readOnly: boolean }[];
  maintenance: {
    enabled: boolean;
    active: boolean;
    note: string;
    scheduleStart: string | null;
    scheduleEnd: string | null;
    banner: string;
    log: { id: number; action: string; by: string; detail: string; at: string }[];
  };
};

function Toggle({ checked, onChange, disabled, label }: { checked: boolean; onChange: (v: boolean) => void; disabled?: boolean; label: string }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className={`ca-switch ${checked ? "is-on" : ""}`}
    >
      <span />
    </button>
  );
}

/** Dropdown of ALL pages (built from the app's own route list) + per-page controls. */
function PageControls({ pages }: { pages: PanelPage[] }) {
  const qc = useQueryClient();
  const [selected, setSelected] = useState(pages[0]?.href ?? "/");
  const [selectedPages, setSelectedPages] = useState<string[]>([]);
  const [bulkMessage, setBulkMessage] = useState("");
  const [bulkBusy, setBulkBusy] = useState(false);
  const eligiblePages = pages.filter((p) => !["/cloud-administrator", "/customers", "/profile"].includes(p.href));
  const allSelected = eligiblePages.length > 0 && eligiblePages.every((p) => selectedPages.includes(p.href));
  const partiallySelected = selectedPages.length > 0 && !allSelected;
  const modules = [
    { label: "NOC Operations", routes: ["/noc-operations", "/noc-setup", "/monitoring"] },
    { label: "Support Inbox", routes: ["/tickets", "/live-support", "/complaints"] },
    { label: "Team Communication", routes: ["/chat", "/notices", "/meetings"] },
    { label: "System & Data", routes: ["/databases", "/duplicates", "/translator"] },
    { label: "People & Settings", routes: ["/team", "/settings", "/"] },
  ];
  const selectModule = (routes: string[]) => {
    const targets = eligiblePages.filter((page) => routes.includes(page.href)).map((page) => page.href);
    setSelectedPages((current) => [...new Set([...current, ...targets])]);
  };
  const bulkApply = async (patch: { enabled?: boolean; locked?: boolean; readOnly?: boolean }) => {
    const targets = selectedPages.filter((pageId) => eligiblePages.some((p) => p.href === pageId));
    if (!targets.length) { setBulkMessage("Select at least one page first. Use Select all or Select module."); return; }
    setBulkBusy(true); setBulkMessage("");
    try {
      for (const pageId of targets) {
        await apiFetch("/cloud/pages", { method: "PUT", body: JSON.stringify({ pageId, ...patch }) });
      }
      setBulkMessage(`Updated ${targets.length} page(s).`);
      await qc.invalidateQueries({ queryKey: ["cloud-overview"] });
      await qc.invalidateQueries({ queryKey: ["access-state"] });
    } catch (error) {
      setBulkMessage(error instanceof Error ? error.message : "Bulk update failed. Some earlier changes may have saved.");
      await qc.invalidateQueries({ queryKey: ["cloud-overview"] });
    } finally { setBulkBusy(false); }
  };
  const overview = useQuery({
    queryKey: ["cloud-overview"],
    queryFn: () => apiFetch<Overview>("/cloud/overview"),
    refetchInterval: poll(15000),
  });
  const save = useMutation({
    mutationFn: (v: { pageId: string; enabled?: boolean; locked?: boolean; readOnly?: boolean }) =>
      apiFetch("/cloud/pages", { method: "PUT", body: JSON.stringify(v) }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["cloud-overview"] });
      void qc.invalidateQueries({ queryKey: ["access-state"] });
    },
  });
  const controls = new Map((overview.data?.controls ?? []).map((c) => [c.pageId, c]));
  const current = controls.get(selected) ?? { pageId: selected, enabled: true, locked: false, readOnly: false };
  const page = pages.find((p) => p.href === selected);

  return (
    <section className="ca-card">
      <header className="ca-head">
        <Layers size={16} className="text-primary" />
        <div>
          <h3>Page controls</h3>
          <p>Pick any page, then switch it on/off, lock it, or make it read-only. Changes apply to every non-Cloud-Administrator user within seconds.</p>
        </div>
      </header>
      <div className="ca-body">
        <label className="ca-label" htmlFor="ca-page-select">Page</label>
        <select id="ca-page-select" className="ca-select" value={selected} onChange={(e) => setSelected(e.target.value)}>
          {pages.filter((p) => !["/cloud-administrator", "/infrastructure", "/customers", "/profile"].includes(p.href)).map((p) => (
            <option key={p.href} value={p.href}>
              {p.label} ({p.href})
            </option>
          ))}
        </select>

        {save.isError && <p className="ca-error">{(save.error as Error).message}</p>}

        <div className="mb-4 rounded-lg border border-border p-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <label className="flex cursor-pointer items-center gap-2 text-xs font-bold">
              <input type="checkbox" aria-checked={partiallySelected ? "mixed" : allSelected} checked={allSelected} ref={(element) => { if (element) element.indeterminate = partiallySelected; }} onChange={(event) => setSelectedPages(event.target.checked ? eligiblePages.map((p) => p.href) : [])} />
              Select all pages ({eligiblePages.length})
            </label>
            <div className="flex items-center gap-2">
              <span className="text-[10px] font-bold text-muted-foreground">{selectedPages.filter((href) => eligiblePages.some((p) => p.href === href)).length} selected</span>
              <button type="button" onClick={() => setSelectedPages([])} disabled={!selectedPages.length || bulkBusy} className="rounded-md border border-border px-2.5 py-1.5 text-[11px] font-bold disabled:opacity-40">Clear all</button>
            </div>
          </div>
          <p className="mt-1 text-[11px] text-muted-foreground">Select pages to bulk-apply settings. Cloud Administrator, Customers-only and profile routes are excluded from bulk restrictions; role gates remain enforced server-side.</p>
          <div className="mt-3 flex flex-wrap gap-2">
            {modules.map((module) => <button key={module.label} type="button" onClick={() => selectModule(module.routes)} disabled={bulkBusy} className="rounded-md border border-border px-2.5 py-1.5 text-[11px] font-bold hover:bg-muted disabled:opacity-40">Select {module.label}</button>)}
          </div>
          <div className="mt-3 flex flex-wrap gap-2">
            <button type="button" disabled={bulkBusy || save.isPending} onClick={() => void bulkApply({ enabled: true })} className="rounded-md border border-border px-2.5 py-1.5 text-[11px] font-bold disabled:opacity-50">Enable selected</button>
            <button type="button" disabled={bulkBusy || save.isPending} onClick={() => void bulkApply({ enabled: false })} className="rounded-md border border-border px-2.5 py-1.5 text-[11px] font-bold disabled:opacity-50">Disable selected</button>
            <button type="button" disabled={bulkBusy || save.isPending} onClick={() => void bulkApply({ locked: true })} className="rounded-md border border-border px-2.5 py-1.5 text-[11px] font-bold disabled:opacity-50">Lock selected</button>
            <button type="button" disabled={bulkBusy || save.isPending} onClick={() => void bulkApply({ locked: false })} className="rounded-md border border-border px-2.5 py-1.5 text-[11px] font-bold disabled:opacity-50">Unlock selected</button>
            <button type="button" disabled={bulkBusy || save.isPending} onClick={() => void bulkApply({ readOnly: true })} className="rounded-md border border-border px-2.5 py-1.5 text-[11px] font-bold disabled:opacity-50">Read-only selected</button>
            <button type="button" disabled={bulkBusy || save.isPending} onClick={() => void bulkApply({ readOnly: false })} className="rounded-md border border-border px-2.5 py-1.5 text-[11px] font-bold disabled:opacity-50">Editable selected</button>
          </div>
          {bulkMessage && <p role="status" className="mt-2 text-[11px] font-semibold">{bulkMessage}</p>}
        </div>
        <div className="ca-rows" aria-busy={save.isPending || bulkBusy}>
          <div className="ca-row">
            <div>
              <strong><Power size={13} /> Page access</strong>
              <span>{current.enabled ? "On — users can open this page." : "Off — hidden from the menu and blocked."}</span>
            </div>
            <Toggle label="Page on/off" checked={current.enabled} disabled={save.isPending} onChange={(v) => save.mutate({ pageId: selected, enabled: v })} />
          </div>
          <div className="ca-row">
            <div>
              <strong>{current.locked ? <Lock size={13} /> : <Unlock size={13} />} {current.locked ? "🔐 Locked" : "🔓 Unlocked"}</strong>
              <span>{current.locked ? "Shown with a lock icon; users cannot open it." : "Normal access."}</span>
            </div>
            <Toggle label="Lock or unlock" checked={current.locked} disabled={save.isPending} onChange={(v) => save.mutate({ pageId: selected, locked: v })} />
          </div>
          <div className="ca-row">
            <div>
              <strong><Eye size={13} /> Read-only mode</strong>
              <span>{current.readOnly ? "Users can view but every change is refused." : "Users can view and change data."}</span>
            </div>
            <Toggle label="Read-only mode" checked={current.readOnly} disabled={save.isPending} onChange={(v) => save.mutate({ pageId: selected, readOnly: v })} />
          </div>
        </div>
        <p className="ca-hint">
          The Cloud Administrator is never restricted. {page ? `Editing: ${page.label}.` : ""}
        </p>
      </div>

      <div className="ca-table-wrap">
        <table className="ca-table">
          <thead>
            <tr><th>Page</th><th>On</th><th>Lock</th><th>Read-only</th></tr>
          </thead>
          <tbody>
            {pages.map((p) => {
              const c = controls.get(p.href);
              return (
                <tr key={p.href} onClick={() => setSelected(p.href)} className={p.href === selected ? "is-selected" : ""}>
                  <td><label className="flex items-center gap-2"><input type="checkbox" aria-label={`Select ${p.label}`} checked={selectedPages.includes(p.href)} disabled={["/cloud-administrator", "/customers", "/profile"].includes(p.href)} onClick={(event) => event.stopPropagation()} onChange={(event) => setSelectedPages((current) => event.target.checked ? [...new Set([...current, p.href])] : current.filter((href) => href !== p.href))} />{p.label}</label></td>
                  <td>{c && !c.enabled ? "Off" : "On"}</td>
                  <td>{c?.locked ? "🔐" : "—"}</td>
                  <td>{c?.readOnly ? "Yes" : "—"}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </section>
  );
}

/** Hide or disable pages for ONE chosen person. Everyone else keeps normal access; the Cloud Administrator is never restricted. */
function UserPageControls({ pages }: { pages: PanelPage[] }) {
  const qc = useQueryClient();
  const members = useListTeamMembers({ query: { queryKey: getListTeamMembersQueryKey() } });
  const people = (members.data ?? []).filter((m: any) => m.role !== "superadmin");
  const [memberId, setMemberId] = useState(0);
  const [filter, setFilter] = useState("");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const rules = useQuery({
    queryKey: ["cloud-user-pages", memberId],
    enabled: memberId > 0,
    queryFn: () => apiFetch<{ controls: { pageId: string; hidden: boolean; disabled: boolean }[] }>(`/cloud/user-pages?memberId=${memberId}`),
    refetchInterval: poll(15000),
  });
  const byPage = new Map((rules.data?.controls ?? []).map((c) => [c.pageId, c]));
  const refresh = async () => {
    await qc.invalidateQueries({ queryKey: ["cloud-user-pages"] });
    await qc.invalidateQueries({ queryKey: ["access-state"] });
  };
  const apply = async (changes: { pageId: string; hidden?: boolean; disabled?: boolean }[]) => {
    setBusy(true); setMessage("");
    try {
      for (const change of changes) await apiFetch("/cloud/user-pages", { method: "PUT", body: JSON.stringify({ memberId, ...change }) });
      setMessage("Saved. The change reaches this user within a few seconds.");
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Could not save. Some earlier changes may have saved.");
    } finally { setBusy(false); await refresh(); }
  };
  const eligible = pages.filter((p) => !["/cloud-administrator", "/customers", "/profile", "/"].includes(p.href));
  const shown = eligible.filter((p) => `${p.label} ${p.href}`.toLowerCase().includes(filter.trim().toLowerCase()));
  const person = people.find((m: any) => m.id === memberId);
  const hrFin = eligible.filter((p) => ["/hr", "/finance"].includes(p.href)).map((p) => p.href);
  const hiddenCount = [...byPage.values()].filter((c) => c.hidden).length;
  const disabledCount = [...byPage.values()].filter((c) => c.disabled).length;

  return (
    <section className="ca-card">
      <header className="ca-head">
        <Layers size={16} className="text-primary" />
        <div>
          <h3>Page controls by user</h3>
          <p>Pick one person, then hide or disable any page just for them. Hidden: gone from their menu and blocked. Disabled: shown with a lock and blocked. Nobody else is affected.</p>
        </div>
      </header>
      <div className="ca-body">
        <label className="ca-label" htmlFor="ca-user-select">User</label>
        <select id="ca-user-select" className="ca-select" value={memberId} onChange={(e) => { setMemberId(Number(e.target.value)); setMessage(""); }}>
          <option value={0}>Choose a user…</option>
          {people.map((m: any) => <option key={m.id} value={m.id}>{m.name} — {roleLabel(m.role)}</option>)}
        </select>
        {!memberId && <p className="ca-hint">Choose a user to see and change their page access.</p>}
        {memberId > 0 && (
          <>
            <p className="ca-hint">{person ? `${person.name}: ` : ""}{hiddenCount} hidden, {disabledCount} disabled.</p>
            <div className="mb-3 flex flex-wrap items-center gap-2">
              <input className="ca-select" style={{ maxWidth: 220 }} placeholder="Find a page…" aria-label="Find a page" value={filter} onChange={(e) => setFilter(e.target.value)} />
              {hrFin.length > 0 && <button type="button" disabled={busy} onClick={() => void apply(hrFin.map((pageId) => ({ pageId, hidden: true })))} className="rounded-md border border-border px-2.5 py-1.5 text-[11px] font-bold disabled:opacity-50">Hide HR &amp; Finance</button>}
              <button type="button" disabled={busy || !byPage.size} onClick={() => void apply([...byPage.keys()].map((pageId) => ({ pageId, hidden: false, disabled: false })))} className="rounded-md border border-border px-2.5 py-1.5 text-[11px] font-bold disabled:opacity-50">Reset all for this user</button>
            </div>
            {message && <p role="status" className="mb-2 text-[11px] font-semibold">{message}</p>}
            <div className="ca-table-wrap" aria-busy={busy || rules.isFetching}>
              <table className="ca-table">
                <thead><tr><th>Page</th><th>Hide</th><th>Disable</th></tr></thead>
                <tbody>
                  {shown.map((p) => {
                    const c = byPage.get(p.href);
                    return (
                      <tr key={p.href}>
                        <td>{p.label} <span className="text-muted-foreground">({p.href})</span></td>
                        <td><Toggle label={`Hide ${p.label}`} checked={Boolean(c?.hidden)} disabled={busy} onChange={(v) => void apply([{ pageId: p.href, hidden: v }])} /></td>
                        <td><Toggle label={`Disable ${p.label}`} checked={Boolean(c?.disabled)} disabled={busy} onChange={(v) => void apply([{ pageId: p.href, disabled: v }])} /></td>
                      </tr>
                    );
                  })}
                  {!shown.length && <tr><td colSpan={3}>No page matches.</td></tr>}
                </tbody>
              </table>
            </div>
          </>
        )}
      </div>
    </section>
  );
}

const toLocalInput = (iso: string | null) => {
  if (!iso) return "";
  const d = new Date(iso);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
};

/** Master maintenance switch + optional schedule + history. */
function MaintenanceControls() {
  const qc = useQueryClient();
  const overview = useQuery({
    queryKey: ["cloud-overview"],
    queryFn: () => apiFetch<Overview>("/cloud/overview"),
    refetchInterval: poll(15000),
  });
  const m = overview.data?.maintenance;
  const [note, setNote] = useState<string | null>(null);
  const [start, setStart] = useState<string | null>(null);
  const [end, setEnd] = useState<string | null>(null);
  const save = useMutation({
    mutationFn: (v: Record<string, unknown>) => apiFetch("/cloud/maintenance", { method: "PUT", body: JSON.stringify(v) }),
    onSuccess: () => {
      setNote(null); setStart(null); setEnd(null);
      void qc.invalidateQueries({ queryKey: ["cloud-overview"] });
      void qc.invalidateQueries({ queryKey: ["access-state"] });
      void qc.invalidateQueries({ queryKey: ["public-maintenance"] });
    },
  });
  const noteValue = note ?? m?.note ?? "";
  const startValue = start ?? toLocalInput(m?.scheduleStart ?? null);
  const endValue = end ?? toLocalInput(m?.scheduleEnd ?? null);
  const dirty = note !== null || start !== null || end !== null;

  return (
    <section className="ca-card">
      <header className="ca-head">
        <Wrench size={16} className="text-primary" />
        <div>
          <h3>Maintenance mode</h3>
          <p>When ON, everyone except the Cloud Administrator (and the public customer portal) sees the "Under maintenance" page. Turning it OFF restores the app immediately.</p>
        </div>
      </header>
      <div className="ca-body">
        <div className={`ca-master ${m?.active ? "is-on" : ""}`}>
          <div>
            <strong>{m?.active ? "Maintenance is ON" : "Maintenance is OFF"}</strong>
            <span>{m?.enabled ? "Switched on manually." : m?.active ? "Active by schedule." : "The app is running normally."}</span>
          </div>
          <Toggle label="Maintenance master switch" checked={Boolean(m?.enabled)} disabled={save.isPending || !m} onChange={(v) => save.mutate({ enabled: v })} />
        </div>
        <p className="ca-preview">{m?.banner}</p>

        {save.isError && <p className="ca-error">{(save.error as Error).message}</p>}

        <label className="ca-label" htmlFor="ca-note">Optional extra note (shown under the banner)</label>
        <input id="ca-note" className="ca-input" maxLength={300} value={noteValue} onChange={(e) => setNote(e.target.value)} placeholder="e.g. Back at 6:00 PM" />

        <div className="ca-grid2">
          <div>
            <label className="ca-label" htmlFor="ca-start">Schedule start (optional)</label>
            <input id="ca-start" type="datetime-local" className="ca-input" value={startValue} onChange={(e) => setStart(e.target.value)} />
          </div>
          <div>
            <label className="ca-label" htmlFor="ca-end">Schedule end (optional)</label>
            <input id="ca-end" type="datetime-local" className="ca-input" value={endValue} onChange={(e) => setEnd(e.target.value)} />
          </div>
        </div>
        <div className="ca-actions">
          <button
            type="button"
            className="ca-btn"
            disabled={!dirty || save.isPending}
            onClick={() =>
              save.mutate({
                note: noteValue,
                scheduleStart: startValue ? new Date(startValue).toISOString() : "",
                scheduleEnd: endValue ? new Date(endValue).toISOString() : "",
              })
            }
          >
            {save.isPending ? <Loader2 size={13} className="animate-spin" /> : <Check size={13} />} Save note & schedule
          </button>
        </div>
      </div>
      <div className="ca-log">
        <h4>Maintenance history</h4>
        {!m?.log?.length ? (
          <p className="ca-hint">No maintenance changes yet.</p>
        ) : (
          <ul>
            {m.log.map((e) => (
              <li key={e.id}>
                <strong>{e.action}</strong>
                <span>{e.by} · {formatWhen(e.at)}{e.detail ? ` · ${e.detail}` : ""}</span>
              </li>
            ))}
          </ul>
        )}
      </div>
    </section>
  );
}

/** Share the public customer portal link + embeddable Help button. */
function PortalSharing() {
  const meta = useQuery({
    queryKey: ["complaints-meta"],
    queryFn: () => apiFetch<{ portalUrl: string | null; widgetUrl: string | null }>("/complaints/meta"),
  });
  const base = (import.meta.env.BASE_URL || "/").replace(/\/$/, "");
  const portal = `${window.location.origin}${base}/portal`;
  const widget = meta.data?.widgetUrl ?? `${window.location.origin}/api/public/portal/widget.js`;
  const snippet = `<script src="${widget}" data-portal="${portal}" async></script>`;
  const [copied, setCopied] = useState("");
  const copy = async (key: string, text: string) => {
    await navigator.clipboard?.writeText(text);
    setCopied(key);
    window.setTimeout(() => setCopied(""), 1500);
  };
  return (
    <section className="ca-card">
      <header className="ca-head">
        <Globe2 size={16} className="text-primary" />
        <div>
          <h3>Customer complaint portal</h3>
          <p>Share this link in e-mails, or paste the snippet on any website for a floating "Help" button.</p>
        </div>
      </header>
      <div className="ca-body">
        <label className="ca-label">Portal link</label>
        <div className="ca-copy"><code>{portal}</code><button type="button" className="ca-btn" onClick={() => void copy("link", portal)}>{copied === "link" ? "Copied" : "Copy"}</button></div>
        <label className="ca-label">Embeddable Help button</label>
        <div className="ca-copy"><code>{snippet}</code><button type="button" className="ca-btn" onClick={() => void copy("snip", snippet)}>{copied === "snip" ? "Copied" : "Copy"}</button></div>
        <label className="ca-label">E-mail signature link</label>
        <div className="ca-copy"><code>{`<a href="${portal}">Need help? Contact support</a>`}</code><button type="button" className="ca-btn" onClick={() => void copy("mail", `<a href="${portal}">Need help? Contact support</a>`)}>{copied === "mail" ? "Copied" : "Copy"}</button></div>
      </div>
    </section>
  );
}

/** The people editor, with the layer bar above it (role changes need a promoted session when the lock is on). */
function PeopleWithLayer() {
  const layer = useLayerState();
  return (
    <>
      <LayerBar layer={layer} />
      <UserManagement />
    </>
  );
}

type Tab = "overview" | "devices" | "controls" | "maintenance" | "portal" | "people" | "users" | "security" | "integrations" | "broadcast";
const TABS: { id: Tab; label: string }[] = [
  { id: "overview", label: "Command center" },
  { id: "people", label: "User management" },
  { id: "controls", label: "Page controls" },
  { id: "maintenance", label: "Maintenance" },
  { id: "portal", label: "Portal & sharing" },
  { id: "devices", label: "Devices & access" },
  { id: "users", label: "Activity log" },
  { id: "security", label: "Security & audit" },
  { id: "integrations", label: "Integrations" },
  { id: "broadcast", label: "Broadcast" },
];

export default function CloudAdministratorPanel({ pages }: { pages: PanelPage[] }) {
  const [tab, setTab] = useState<Tab>("overview");
  return (
    <div className="ca-wrap">
      <div className="ca-tabs" role="tablist" aria-label="Cloud Administrator sections">
        {TABS.map((t) => (
          <button key={t.id} type="button" role="tab" aria-selected={tab === t.id} className={tab === t.id ? "is-active" : ""} onClick={() => setTab(t.id)}>
            {t.label}
          </button>
        ))}
      </div>
      {tab === "overview" && <CommandCenter />}
      {tab === "people" && <PeopleWithLayer />}
      {tab === "controls" && <><PageControls pages={pages} /><UserPageControls pages={pages} /></>}
      {tab === "maintenance" && <MaintenanceControls />}
      {tab === "portal" && <PortalSharing />}
      {tab === "devices" && <DeviceAdmin />}
      {tab === "users" && <UsersAndLogs />}
      {tab === "security" && <SecurityAccess />}
      {tab === "integrations" && <Integrations />}
      {tab === "broadcast" && <Broadcast />}
    </div>
  );
}
