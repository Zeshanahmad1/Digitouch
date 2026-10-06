// artifacts/operation-database-system/src/components/ticket-automation-panel.tsx
import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Building2, History, ShieldCheck, Tag } from "lucide-react";
import { apiFetch } from "@/lib/api-fetch";
import { DtTag } from "./ticket-table";

type TicketLike = {
  id: number;
  dtReference?: string | null;
  dtType?: string | null;
  dtiTagEnabled?: boolean | null;
  dtoTagEnabled?: boolean | null;
  requesterCompany?: string | null;
  companySource?: string | null;
  senderDomain?: string | null;
  sdTagsRemoved?: boolean | null;
  retentionFlag?: boolean | null;
  retentionDueAt?: string | null;
  linkedDtos?: string[] | null;
};

type ThreadRow = {
  id: number;
  kind: "inbound" | "reply" | "activity";
  direction: "incoming" | "outgoing";
  dtReference: string | null;
  dtoReference?: string | null;
  subject: string;
  from: string | null;
  to: string | null;
  body: string;
  loggedAt: string;
  deliveryStatus?: string | null;
  retentionStatus: string;
};

function Toggle({
  label,
  hint,
  checked,
  disabled,
  onChange,
}: {
  label: string;
  hint: string;
  checked: boolean;
  disabled?: boolean;
  onChange: (v: boolean) => void;
}) {
  return (
    <label
      className={`flex cursor-pointer items-start gap-3 rounded-xl border p-3 transition ${checked ? "border-info/30 bg-info/10" : "border-border bg-card"} ${disabled ? "opacity-60" : ""}`}
    >
      <input
        type="checkbox"
        className="mt-0.5 h-4 w-4 accent-sky-500"
        checked={checked}
        disabled={disabled}
        onChange={(e) => onChange(e.target.checked)}
      />
      <span>
        <span className="block text-[13px] font-medium text-foreground">
          {label}
        </span>
        <span className="block text-[11px] font-medium text-muted-foreground">
          {hint}
        </span>
      </span>
    </label>
  );
}

/** Per-ticket DTI/DTO toggles, company details, SD clean-up and thread log. */
export function TicketAutomationPanel({
  ticket,
  canEdit,
  onChanged,
}: {
  ticket: TicketLike;
  canEdit: boolean;
  onChanged?: () => void;
}) {
  const qc = useQueryClient();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const thread = useQuery({
    queryKey: ["ticket-thread", ticket.id],
    queryFn: () =>
      apiFetch<ThreadRow[]>(`/support/tickets/${ticket.id}/thread`),
  });

  const save = async (patch: {
    dtiTagEnabled?: boolean;
    dtoTagEnabled?: boolean;
  }) => {
    setBusy(true);
    setError(null);
    try {
      await apiFetch(`/support/tickets/${ticket.id}/tags`, {
        method: "PATCH",
        body: JSON.stringify(patch),
      });
      await qc.invalidateQueries({ queryKey: ["ticket-thread", ticket.id] });
      onChanged?.();
    } catch (e) {
      setError(
        e instanceof Error ? e.message : "Could not update tag options.",
      );
    } finally {
      setBusy(false);
    }
  };

  const company =
    ticket.requesterCompany && ticket.requesterCompany !== "Not available"
      ? ticket.requesterCompany
      : null;
  const sourceLabel =
    {
      signature: "from signature",
      domain: "from email domain",
      history: "from earlier tickets",
      none: "",
    }[String(ticket.companySource ?? "none")] ?? "";

  return (
    <div className="grid gap-4 border-b border-border bg-muted/50 p-4 lg:grid-cols-3">
      <div className="space-y-2">
        <p className="flex items-center gap-1.5 text-[11px] font-medium uppercase tracking-wide text-muted-foreground">
          <Tag size={12} /> Ticket tags
        </p>
        <Toggle
          label="Tag as DTI (incoming)"
          hint="Keeps [DTIxxx] on the ticket subject."
          checked={ticket.dtiTagEnabled !== false}
          disabled={!canEdit || busy}
          onChange={(v) => void save({ dtiTagEnabled: v })}
        />
        <Toggle
          label="Tag replies as DTO (outgoing)"
          hint="Each reply gets its own [DTOxxx] number."
          checked={ticket.dtoTagEnabled !== false}
          disabled={!canEdit || busy}
          onChange={(v) => void save({ dtoTagEnabled: v })}
        />
        {error && (
          <p className="text-[11px] font-medium text-destructive">{error}</p>
        )}
        {(ticket.linkedDtos?.length ?? 0) > 0 && (
          <div className="flex flex-wrap gap-1 pt-1">
            {ticket.linkedDtos!.map((ref) => (
              <DtTag key={ref} reference={ref} type="DTO" />
            ))}
          </div>
        )}
      </div>

      <div className="space-y-2">
        <p className="flex items-center gap-1.5 text-[11px] font-medium uppercase tracking-wide text-muted-foreground">
          <Building2 size={12} /> Sender company
        </p>
        <div className="rounded-xl border border-border bg-card p-3">
          <p className="text-sm font-medium text-foreground">
            {company ?? "Not detected"}
          </p>
          <p className="text-[11px] font-medium text-muted-foreground">
            {ticket.senderDomain ? `@${ticket.senderDomain}` : "—"}
            {sourceLabel && ` · ${sourceLabel}`}
          </p>
        </div>
        <p className="flex items-center gap-1.5 text-[11px] font-medium text-muted-foreground">
          <ShieldCheck size={12} className="text-success" />
          {ticket.sdTagsRemoved
            ? "Deprecated [SDxxxx] tags were removed"
            : "No deprecated [SDxxxx] tags found"}
        </p>
        <p className="text-[11px] font-medium text-muted-foreground">
          {ticket.retentionFlag
            ? "Retention: due — 5 days after processing"
            : ticket.retentionDueAt
              ? `Retention due ${new Date(ticket.retentionDueAt).toLocaleDateString()}`
              : "Retention: starts when resolved (5 days)"}
        </p>
      </div>

      <div className="min-w-0 space-y-2">
        <p className="flex items-center gap-1.5 text-[11px] font-medium uppercase tracking-wide text-muted-foreground">
          <History size={12} /> Thread log
        </p>
        <ol className="max-h-40 space-y-1.5 overflow-y-auto pr-1">
          {(thread.data ?? []).map((row) => (
            <li
              key={row.id}
              className="rounded-lg border border-border bg-card px-2.5 py-1.5 text-[11px] font-medium"
            >
              <div className="flex items-center justify-between gap-2">
                <span
                  className={
                    row.direction === "incoming"
                      ? "text-info"
                      : "text-primary"
                  }
                >
                  {row.direction === "incoming" ? "Received" : "Sent"}
                  {row.dtoReference ? ` · ${row.dtoReference}` : ""}
                </span>
                <span className="shrink-0 text-muted-foreground">
                  {new Date(row.loggedAt).toLocaleString()}
                </span>
              </div>
              <p className="truncate text-muted-foreground" title={row.subject}>
                {row.subject}
              </p>
            </li>
          ))}
          {!thread.isLoading && !thread.data?.length && (
            <li className="text-[11px] font-medium text-muted-foreground">
              No thread activity logged yet.
            </li>
          )}
        </ol>
      </div>
    </div>
  );
}
