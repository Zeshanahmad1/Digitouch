// @ts-nocheck -- see the note at the top of src/App.tsx
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Activity, Copy, ShieldCheck, Trash2 } from "lucide-react";
import { apiFetch } from "@/lib/api-fetch";
import {
  getListTeamMembersQueryKey,
  useListTeamMembers,
  useUpdateMemberRole,
} from "@workspace/api-client-react";
import type { MemberRole } from "@/hooks/use-current-member";
import { roleLabel } from "@/hooks/use-current-member";
import { useConfirmDelete } from "@/components/confirm-delete";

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

export function SuperadminPanel() {
  const confirmDelete = useConfirmDelete();
  const qc = useQueryClient();
  const members = useListTeamMembers({
    query: { queryKey: getListTeamMembersQueryKey() },
  });
  const updateRole = useUpdateMemberRole();
  const removeMember = useMutation({
    mutationFn: (memberId: number) =>
      apiFetch<void>(`/team/members/${memberId}`, { method: "DELETE" }),
    onSuccess: () =>
      void qc.invalidateQueries({ queryKey: getListTeamMembersQueryKey() }),
  });
  const log = useQuery({
    queryKey: ["admin-system-log"],
    queryFn: () => apiFetch<SystemLogEntry[]>("/admin/system-log"),
    refetchInterval: 15000,
  });
  const clearEntry = useMutation({
    mutationFn: (entryId: number) =>
      apiFetch<void>(`/admin/system-log/${entryId}`, { method: "DELETE" }),
    onSuccess: () =>
      void qc.invalidateQueries({ queryKey: ["admin-system-log"] }),
  });

  return (
    <div className="grid gap-5 xl:grid-cols-[1.2fr_.8fr]">
      <div className="rounded-lg border border-border bg-card">
        <div className="flex items-center gap-2 border-b border-border p-4">
          <ShieldCheck size={16} className="text-primary" />
          <div>
            <h3 className="text-sm font-extrabold">User & role management</h3>
            <p className="text-[11px] text-muted-foreground">
              Only visible to superadmins — promote or demote any account.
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
              <select
                value={member.role}
                onChange={(event) =>
                  updateRole.mutate(
                    {
                      memberId: member.id,
                      data: { role: event.target.value as MemberRole },
                    },
                    {
                      onSuccess: () =>
                        void qc.invalidateQueries({
                          queryKey: getListTeamMembersQueryKey(),
                        }),
                    },
                  )
                }
                className="rounded-md border border-input bg-background px-3 py-2 text-xs font-bold"
              >
                <option value="member">{roleLabel("member")}</option>
                <option value="admin">{roleLabel("admin")}</option>
                <option value="superadmin">{roleLabel("superadmin")}</option>
              </select>
              <button
                onClick={async () =>
                  (await confirmDelete({ detail: `${member.name} will be removed from the team roster.` })) &&
                  removeMember.mutate(member.id)
                }
                disabled={removeMember.isPending}
                title="Remove this account"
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
              Every mutating action across the workspace. Copy or clear entries
              one at a time.
            </p>
          </div>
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
  );
}
