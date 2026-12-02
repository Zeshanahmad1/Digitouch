import { useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Check, Loader2, Search, Shield, Users, X } from "lucide-react";
import { apiFetch } from "@/lib/api-fetch";
import { getListTeamMembersQueryKey } from "@workspace/api-client-react";
import { roleLabel, useCurrentMember, type MemberRole } from "@/hooks/use-current-member";

type OrgUser = {
  id: number;
  name: string;
  email: string;
  role: MemberRole;
  roleLabel: string;
  status: string;
  levelKey: string | null;
  designationId: number | null;
  designation: string;
  teamIds: number[];
  availability: string;
  shiftStart: string;
  shiftEnd: string;
  managerId: number | null;
  load: number;
  active: boolean;
  manageable: boolean;
  platformOwner?: boolean;
};

type NocMeta = {
  levels: Array<{ key: string; name: string; rank: number; active?: boolean }>;
  designations: Array<{ id: number; name: string; levelKey?: string; active?: boolean }>;
  teams: Array<{ id: number; name: string; active?: boolean }>;
  availability: string[];
};

const ALL_ROLES: MemberRole[] = [
  "member",
  "admin",
  "super_admin",
  "director",
  "ceo",
  "hr_manager",
  "finance_manager",
  "read_only_member",
  "superadmin",
];

export default function UserManagement() {
  const qc = useQueryClient();
  const me = useCurrentMember();
  const isCloud = me?.role === "superadmin";

  const [search, setSearch] = useState("");
  const [roleFilter, setRoleFilter] = useState("all");
  const [selected, setSelected] = useState<OrgUser | null>(null);
  const [form, setForm] = useState({
    role: "member",
    nocLevel: "",
    designationId: "",
    teamIds: [] as number[],
    status: "active",
    managerId: "",
    shiftStart: "",
    shiftEnd: "",
    availability: "available",
    reason: "",
  });
  const [feedback, setFeedback] = useState<{ ok: boolean; text: string } | null>(null);

  const users = useQuery({
    queryKey: ["org-users"],
    queryFn: () => apiFetch<OrgUser[]>("/org/users"),
  });

  const meta = useQuery({
    queryKey: ["noc-meta"],
    queryFn: () => apiFetch<NocMeta>("/noc/meta"),
    retry: false,
  });

  const save = useMutation({
    mutationFn: () => {
      if (!selected) throw new Error("No user selected");
      const body: Record<string, unknown> = {
        nocLevel: form.nocLevel,
        designationId: Number(form.designationId) || 0,
        teamIds: form.teamIds,
        status: form.status,
        managerId: Number(form.managerId) || 0,
        shiftStart: form.shiftStart,
        shiftEnd: form.shiftEnd,
        availability: form.availability,
        reason: form.reason,
      };
      if (isCloud && form.role !== selected.role) {
        body.role = form.role;
      }
      return apiFetch<{ changed: number; user?: OrgUser }>(`/org/users/${selected.id}`, {
        method: "PATCH",
        body: JSON.stringify(body),
      });
    },
    onSuccess: (res) => {
      setFeedback({ ok: true, text: res.changed ? "User profile updated." : "No changes detected." });
      void qc.invalidateQueries({ queryKey: ["org-users"] });
      void qc.invalidateQueries({ queryKey: getListTeamMembersQueryKey() });
      void qc.invalidateQueries({ queryKey: ["noc-meta"] });
      if (res.user) setSelected(res.user);
    },
    onError: (e) => {
      setFeedback({ ok: false, text: e instanceof Error ? e.message : "Could not update user." });
    },
  });

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return (users.data ?? []).filter((u) => {
      if (roleFilter !== "all" && u.role !== roleFilter) return false;
      if (!q) return true;
      return `${u.name} ${u.email} ${u.roleLabel} ${u.designation} ${u.levelKey ?? ""}`
        .toLowerCase()
        .includes(q);
    });
  }, [users.data, search, roleFilter]);

  const openEditor = (u: OrgUser) => {
    setSelected(u);
    setFeedback(null);
    setForm({
      role: u.role,
      nocLevel: u.levelKey ?? "",
      designationId: u.designationId ? String(u.designationId) : "",
      teamIds: u.teamIds ?? [],
      status: u.status || "active",
      managerId: u.managerId ? String(u.managerId) : "",
      shiftStart: u.shiftStart || "",
      shiftEnd: u.shiftEnd || "",
      availability: u.availability || "available",
      reason: "",
    });
  };

  const toggleTeam = (id: number) =>
    setForm((f) => ({
      ...f,
      teamIds: f.teamIds.includes(id) ? f.teamIds.filter((t) => t !== id) : [...f.teamIds, id],
    }));

  const levels = meta.data?.levels ?? [];
  const designations = meta.data?.designations ?? [];
  const teams = meta.data?.teams ?? [];
  const availabilities = meta.data?.availability ?? ["available", "busy", "away", "offline", "on_leave", "dnd"];

  return (
    <div className="grid gap-5 xl:grid-cols-[minmax(0,1.25fr)_minmax(0,0.85fr)]">
      <section className="rounded-xl border border-border bg-card">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border px-4 py-3.5">
          <div className="flex items-center gap-2">
            <Users size={16} className="text-primary" />
            <div>
              <h3 className="text-sm font-extrabold">User directory & operational profiles</h3>
              <p className="text-[11px] text-muted-foreground">
                {users.data?.length ?? 0} account(s). {isCloud ? "Full Cloud Admin control." : "Super Admin operational profile management."}
              </p>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative">
              <Search size={13} className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-muted-foreground" />
              <input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search user…"
                className="w-48 rounded-lg border border-input bg-background py-1.5 pl-8 pr-2.5 text-xs outline-none focus:border-primary"
              />
            </div>
            <select
              value={roleFilter}
              onChange={(e) => setRoleFilter(e.target.value)}
              className="rounded-lg border border-input bg-background px-2.5 py-1.5 text-xs outline-none focus:border-primary"
            >
              <option value="all">All roles</option>
              {ALL_ROLES.map((r) => (
                <option key={r} value={r}>
                  {roleLabel(r)}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-muted/50 text-[10px] font-bold uppercase tracking-wide text-muted-foreground">
              <tr>
                <th className="px-4 py-2.5">Person</th>
                <th className="px-3 py-2.5">Role</th>
                <th className="px-3 py-2.5">NOC Level</th>
                <th className="px-3 py-2.5">Status</th>
                <th className="px-3 py-2.5">Load</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {users.isLoading && (
                <tr>
                  <td colSpan={5} className="px-4 py-8 text-center text-muted-foreground">
                    <Loader2 className="inline animate-spin" size={14} /> Loading users…
                  </td>
                </tr>
              )}
              {!users.isLoading && !filtered.length && (
                <tr>
                  <td colSpan={5} className="px-4 py-8 text-center text-muted-foreground">
                    No matching accounts.
                  </td>
                </tr>
              )}
              {filtered.map((u) => (
                <tr
                  key={u.id}
                  onClick={() => openEditor(u)}
                  className={`cursor-pointer transition-colors ${
                    selected?.id === u.id ? "bg-primary/10" : "hover:bg-muted/40"
                  }`}
                >
                  <td className="px-4 py-3">
                    <p className="font-extrabold">{u.name}</p>
                    <p className="text-[11px] text-muted-foreground">
                      {u.email}
                      {u.designation ? ` · ${u.designation}` : ""}
                    </p>
                  </td>
                  <td className="px-3 py-3 font-semibold">{u.roleLabel || roleLabel(u.role)}</td>
                  <td className="px-3 py-3">{u.levelKey || "—"}</td>
                  <td className="px-3 py-3">
                    <span
                      className={`inline-flex rounded-full px-2 py-0.5 text-[10px] font-bold capitalize ${
                        u.status === "active"
                          ? "bg-emerald-500/10 text-emerald-700 dark:text-emerald-300"
                          : "bg-red-500/10 text-red-700 dark:text-red-300"
                      }`}
                    >
                      {u.status || "active"}
                    </span>
                  </td>
                  <td className="px-3 py-3 font-mono">{u.load ?? 0}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section className="rounded-xl border border-border bg-card">
        {!selected ? (
          <div className="flex h-full min-h-[280px] items-center justify-center p-6 text-center text-xs text-muted-foreground">
            Select any user from the directory to update role, NOC level, designation, teams, shift or account status.
          </div>
        ) : (
          <div className="space-y-4 p-4 text-xs">
            <div className="flex items-start justify-between gap-2 border-b border-border pb-3">
              <div>
                <p className="text-[10px] font-bold uppercase tracking-wide text-muted-foreground">
                  Edit user profile
                </p>
                <h4 className="text-sm font-extrabold">{selected.name}</h4>
                <p className="text-[11px] text-muted-foreground">{selected.email}</p>
              </div>
              <button
                type="button"
                aria-label="Close user editor"
                onClick={() => setSelected(null)}
                className="rounded p-1 hover:bg-muted"
              >
                <X size={15} />
              </button>
            </div>

            {!selected.manageable && (
              <p className="flex items-center gap-1.5 rounded-lg border border-amber-500/40 bg-amber-500/10 px-3 py-2 font-semibold text-amber-800 dark:text-amber-200">
                <Shield size={13} /> This account is above your permission scope or protected.
              </p>
            )}

            <div className="grid gap-3 sm:grid-cols-2">
              <label className="space-y-1">
                <span className="text-[10px] font-bold uppercase text-muted-foreground">System role</span>
                <select
                  disabled={!isCloud || !selected.manageable}
                  value={form.role}
                  onChange={(e) => setForm({ ...form, role: e.target.value })}
                  className="w-full rounded-lg border border-input bg-background px-2.5 py-2 outline-none focus:border-primary disabled:opacity-50"
                >
                  {ALL_ROLES.map((r) => (
                    <option key={r} value={r}>
                      {roleLabel(r)}
                    </option>
                  ))}
                </select>
              </label>

              <label className="space-y-1">
                <span className="text-[10px] font-bold uppercase text-muted-foreground">Account status</span>
                <select
                  disabled={!selected.manageable}
                  value={form.status}
                  onChange={(e) => setForm({ ...form, status: e.target.value })}
                  className="w-full rounded-lg border border-input bg-background px-2.5 py-2 outline-none focus:border-primary disabled:opacity-50"
                >
                  <option value="active">Active</option>
                  <option value="suspended">Suspended</option>
                  <option value="disabled">Disabled</option>
                </select>
              </label>

              <label className="space-y-1">
                <span className="text-[10px] font-bold uppercase text-muted-foreground">NOC level</span>
                <select
                  disabled={!selected.manageable}
                  value={form.nocLevel}
                  onChange={(e) => setForm({ ...form, nocLevel: e.target.value })}
                  className="w-full rounded-lg border border-input bg-background px-2.5 py-2 outline-none focus:border-primary disabled:opacity-50"
                >
                  <option value="">None</option>
                  {levels.map((l) => (
                    <option key={l.key} value={l.key}>
                      {l.name}
                    </option>
                  ))}
                </select>
              </label>

              <label className="space-y-1">
                <span className="text-[10px] font-bold uppercase text-muted-foreground">Designation</span>
                <select
                  disabled={!selected.manageable}
                  value={form.designationId}
                  onChange={(e) => setForm({ ...form, designationId: e.target.value })}
                  className="w-full rounded-lg border border-input bg-background px-2.5 py-2 outline-none focus:border-primary disabled:opacity-50"
                >
                  <option value="">None</option>
                  {designations
                    .filter((d) => d.active !== false || String(d.id) === form.designationId)
                    .map((d) => (
                      <option key={d.id} value={d.id}>
                        {d.name}
                      </option>
                    ))}
                </select>
              </label>

              <label className="space-y-1">
                <span className="text-[10px] font-bold uppercase text-muted-foreground">Availability</span>
                <select
                  disabled={!selected.manageable}
                  value={form.availability}
                  onChange={(e) => setForm({ ...form, availability: e.target.value })}
                  className="w-full rounded-lg border border-input bg-background px-2.5 py-2 outline-none focus:border-primary disabled:opacity-50"
                >
                  {availabilities.map((a) => (
                    <option key={a} value={a}>
                      {a.replace("_", " ")}
                    </option>
                  ))}
                </select>
              </label>

              <label className="space-y-1">
                <span className="text-[10px] font-bold uppercase text-muted-foreground">Manager</span>
                <select
                  disabled={!selected.manageable}
                  value={form.managerId}
                  onChange={(e) => setForm({ ...form, managerId: e.target.value })}
                  className="w-full rounded-lg border border-input bg-background px-2.5 py-2 outline-none focus:border-primary disabled:opacity-50"
                >
                  <option value="">None</option>
                  {(users.data ?? [])
                    .filter((u) => u.id !== selected.id)
                    .map((u) => (
                      <option key={u.id} value={u.id}>
                        {u.name}
                      </option>
                    ))}
                </select>
              </label>

              <label className="space-y-1">
                <span className="text-[10px] font-bold uppercase text-muted-foreground">Shift start</span>
                <input
                  type="time"
                  disabled={!selected.manageable}
                  value={form.shiftStart}
                  onChange={(e) => setForm({ ...form, shiftStart: e.target.value })}
                  className="w-full rounded-lg border border-input bg-background px-2.5 py-2 outline-none focus:border-primary disabled:opacity-50"
                />
              </label>

              <label className="space-y-1">
                <span className="text-[10px] font-bold uppercase text-muted-foreground">Shift end</span>
                <input
                  type="time"
                  disabled={!selected.manageable}
                  value={form.shiftEnd}
                  onChange={(e) => setForm({ ...form, shiftEnd: e.target.value })}
                  className="w-full rounded-lg border border-input bg-background px-2.5 py-2 outline-none focus:border-primary disabled:opacity-50"
                />
              </label>
            </div>

            {teams.length > 0 && (
              <div className="space-y-1.5">
                <span className="text-[10px] font-bold uppercase text-muted-foreground">Teams</span>
                <div className="flex flex-wrap gap-1.5">
                  {teams
                    .filter((t) => t.active !== false || form.teamIds.includes(t.id))
                    .map((t) => {
                      const active = form.teamIds.includes(t.id);
                      return (
                        <button
                          key={t.id}
                          type="button"
                          disabled={!selected.manageable}
                          onClick={() => toggleTeam(t.id)}
                          className={`rounded-full border px-2.5 py-1 text-[11px] font-bold ${
                            active
                              ? "border-primary bg-primary text-primary-foreground"
                              : "border-border bg-background hover:bg-muted"
                          }`}
                        >
                          {t.name}
                        </button>
                      );
                    })}
                </div>
              </div>
            )}

            <label className="block space-y-1">
              <span className="text-[10px] font-bold uppercase text-muted-foreground">
                Audit reason (optional)
              </span>
              <input
                disabled={!selected.manageable}
                value={form.reason}
                onChange={(e) => setForm({ ...form, reason: e.target.value })}
                placeholder="Reason logged in system audit trail…"
                maxLength={300}
                className="w-full rounded-lg border border-input bg-background px-2.5 py-2 outline-none focus:border-primary disabled:opacity-50"
              />
            </label>

            {feedback && (
              <p
                role="status"
                className={`rounded-lg border px-3 py-2 font-bold ${
                  feedback.ok
                    ? "border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300"
                    : "border-red-500/40 bg-red-500/10 text-red-700 dark:text-red-300"
                }`}
              >
                {feedback.text}
              </p>
            )}

            <div className="flex justify-end">
              <button
                type="button"
                disabled={!selected.manageable || save.isPending}
                onClick={() => save.mutate()}
                className="inline-flex items-center gap-1.5 rounded-lg bg-primary px-4 py-2 text-xs font-extrabold text-primary-foreground hover:opacity-90 disabled:opacity-40"
              >
                {save.isPending ? <Loader2 size={13} className="animate-spin" /> : <Check size={13} />}
                Save changes
              </button>
            </div>
          </div>
        )}
      </section>
    </div>
  );
}
