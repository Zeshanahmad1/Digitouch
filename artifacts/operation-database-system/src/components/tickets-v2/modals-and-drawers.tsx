import { useState } from "react";
import { Command } from "cmdk";
import { GitMerge, Link2, Plus, Search, Shield, Trash2, X, Zap } from "lucide-react";
import {
  PRIORITY_OPTIONS,
  STATUS_OPTIONS,
  type CanonicalStatus,
  type SlaPolicy,
  type TicketChannel,
  type TicketItem,
  type TicketMacro,
  type TicketPriority,
} from "./types";

function ModalFrame({
  title,
  subtitle,
  onClose,
  children,
  wide = false,
}: {
  title: string;
  subtitle?: string;
  onClose: () => void;
  children: React.ReactNode;
  wide?: boolean;
}) {
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-xs">
      <div
        className={`flex max-h-[88vh] w-full flex-col overflow-hidden rounded-xl border border-border bg-card shadow-2xl ${
          wide ? "max-w-3xl" : "max-w-lg"
        }`}
      >
        <div className="flex items-center justify-between border-b border-border px-5 py-3.5">
          <div>
            <h3 className="text-sm font-semibold text-foreground">{title}</h3>
            {subtitle && <p className="mt-0.5 text-xs text-muted-foreground">{subtitle}</p>}
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-muted-foreground hover:bg-muted hover:text-foreground"
          >
            <X size={16} />
          </button>
        </div>
        <div className="overflow-y-auto p-5">{children}</div>
      </div>
    </div>
  );
}

export function CreateTicketModal({
  assignees,
  canReassign,
  onClose,
  onCreate,
}: {
  assignees: Array<{ id: number; name: string }>;
  canReassign: boolean;
  onClose: () => void;
  onCreate: (payload: {
    subject: string;
    body: string;
    channel: TicketChannel;
    priority: TicketPriority;
    category: string;
    ticketType: string;
    requesterName: string;
    requesterEmail: string;
    requesterCompany: string;
    requesterPhone: string;
    assignedTo: number | null;
    tags: string[];
  }) => Promise<void>;
}) {
  const [subject, setSubject] = useState("");
  const [body, setBody] = useState("");
  const [channel, setChannel] = useState<TicketChannel>("manual");
  const [priority, setPriority] = useState<TicketPriority>("medium");
  const [category, setCategory] = useState("General");
  const [ticketType, setTicketType] = useState("incident");
  const [requesterName, setRequesterName] = useState("");
  const [requesterEmail, setRequesterEmail] = useState("");
  const [requesterCompany, setRequesterCompany] = useState("");
  const [requesterPhone, setRequesterPhone] = useState("");
  const [assignedTo, setAssignedTo] = useState<string>("");
  const [tagsText, setTagsText] = useState("");
  const [saving, setSaving] = useState(false);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!subject.trim()) return;
    setSaving(true);
    try {
      await onCreate({
        subject: subject.trim(),
        body: body.trim(),
        channel,
        priority,
        category: category.trim() || "General",
        ticketType,
        requesterName: requesterName.trim(),
        requesterEmail: requesterEmail.trim(),
        requesterCompany: requesterCompany.trim(),
        requesterPhone: requesterPhone.trim(),
        assignedTo: assignedTo ? Number(assignedTo) : null,
        tags: tagsText
          .split(",")
          .map((t) => t.trim())
          .filter(Boolean),
      });
      onClose();
    } finally {
      setSaving(false);
    }
  };

  return (
    <ModalFrame
      title="Log Omnichannel Ticket"
      subtitle="Creates ticket with automatic business-hours SLA assignment and AI triage"
      onClose={onClose}
      wide
    >
      <form onSubmit={submit} className="space-y-4 text-xs">
        <div className="grid gap-3 sm:grid-cols-2">
          <div>
            <label className="mb-1 block font-medium text-muted-foreground">Channel</label>
            <select
              value={channel}
              onChange={(e) => setChannel(e.target.value as TicketChannel)}
              className="w-full rounded-lg border border-border bg-background px-3 py-2 text-foreground focus:border-primary focus:outline-none"
            >
              <option value="manual">Manual Desk Entry</option>
              <option value="email">Inbound Email</option>
              <option value="live_chat">Live Chat</option>
              <option value="sms">SMS / Assurance</option>
              <option value="portal">Customer Portal</option>
            </select>
          </div>
          <div>
            <label className="mb-1 block font-medium text-muted-foreground">Priority</label>
            <select
              value={priority}
              onChange={(e) => setPriority(e.target.value as TicketPriority)}
              className="w-full rounded-lg border border-border bg-background px-3 py-2 text-foreground focus:border-primary focus:outline-none"
            >
              {PRIORITY_OPTIONS.map((p) => (
                <option key={p.value} value={p.value}>
                  {p.label}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div>
          <label className="mb-1 block font-medium text-muted-foreground">Subject *</label>
          <input
            required
            value={subject}
            onChange={(e) => setSubject(e.target.value)}
            placeholder="e.g. SIP 503 drops on Carrier UK interconnect"
            className="w-full rounded-lg border border-border bg-background px-3 py-2 text-foreground focus:border-primary focus:outline-none"
          />
        </div>

        <div className="grid gap-3 sm:grid-cols-2">
          <div>
            <label className="mb-1 block font-medium text-muted-foreground">Requester Name</label>
            <input
              value={requesterName}
              onChange={(e) => setRequesterName(e.target.value)}
              placeholder="e.g. Ali Raza"
              className="w-full rounded-lg border border-border bg-background px-3 py-2 text-foreground focus:border-primary focus:outline-none"
            />
          </div>
          <div>
            <label className="mb-1 block font-medium text-muted-foreground">Requester Email</label>
            <input
              type="email"
              value={requesterEmail}
              onChange={(e) => setRequesterEmail(e.target.value)}
              placeholder="noc@partner.com"
              className="w-full rounded-lg border border-border bg-background px-3 py-2 text-foreground focus:border-primary focus:outline-none"
            />
          </div>
          <div>
            <label className="mb-1 block font-medium text-muted-foreground">Company / Carrier</label>
            <input
              value={requesterCompany}
              onChange={(e) => setRequesterCompany(e.target.value)}
              placeholder="Carrier Name"
              className="w-full rounded-lg border border-border bg-background px-3 py-2 text-foreground focus:border-primary focus:outline-none"
            />
          </div>
          <div>
            <label className="mb-1 block font-medium text-muted-foreground">Phone (SMS / Voice)</label>
            <input
              value={requesterPhone}
              onChange={(e) => setRequesterPhone(e.target.value)}
              placeholder="+44 20 7946 0000"
              className="w-full rounded-lg border border-border bg-background px-3 py-2 text-foreground focus:border-primary focus:outline-none"
            />
          </div>
        </div>

        <div className="grid gap-3 sm:grid-cols-3">
          <div>
            <label className="mb-1 block font-medium text-muted-foreground">Category</label>
            <input
              value={category}
              onChange={(e) => setCategory(e.target.value)}
              placeholder="General / Billing / HR / NOC"
              className="w-full rounded-lg border border-border bg-background px-3 py-2 text-foreground focus:border-primary focus:outline-none"
            />
          </div>
          <div>
            <label className="mb-1 block font-medium text-muted-foreground">Type</label>
            <select
              value={ticketType}
              onChange={(e) => setTicketType(e.target.value)}
              className="w-full rounded-lg border border-border bg-background px-3 py-2 text-foreground focus:border-primary focus:outline-none"
            >
              <option value="incident">Incident</option>
              <option value="problem">Problem / Major</option>
              <option value="question">Question</option>
              <option value="task">Task</option>
            </select>
          </div>
          {canReassign && (
            <div>
              <label className="mb-1 block font-medium text-muted-foreground">Assign Agent</label>
              <select
                value={assignedTo}
                onChange={(e) => setAssignedTo(e.target.value)}
                className="w-full rounded-lg border border-border bg-background px-3 py-2 text-foreground focus:border-primary focus:outline-none"
              >
                <option value="">Auto / Pool</option>
                {assignees.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.name}
                  </option>
                ))}
              </select>
            </div>
          )}
        </div>

        <div>
          <label className="mb-1 block font-medium text-muted-foreground">Tags (comma separated)</label>
          <input
            value={tagsText}
            onChange={(e) => setTagsText(e.target.value)}
            placeholder="sip, carrier-uk, urgent-route"
            className="w-full rounded-lg border border-border bg-background px-3 py-2 text-foreground focus:border-primary focus:outline-none"
          />
        </div>

        <div>
          <label className="mb-1 block font-medium text-muted-foreground">Description / Initial Message</label>
          <textarea
            rows={4}
            value={body}
            onChange={(e) => setBody(e.target.value)}
            placeholder="Describe technical symptoms, CLI/B-party numbers, or customer inquiry…"
            className="w-full rounded-lg border border-border bg-background p-3 text-foreground focus:border-primary focus:outline-none"
          />
        </div>

        <div className="flex justify-end gap-2 border-t border-border pt-3">
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg border border-border bg-background px-4 py-2 font-medium text-foreground hover:bg-muted"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={saving || !subject.trim()}
            className="rounded-lg bg-primary px-4 py-2 font-semibold text-primary-foreground disabled:opacity-50"
          >
            {saving ? "Creating…" : "Create Ticket"}
          </button>
        </div>
      </form>
    </ModalFrame>
  );
}

export function MergeTicketsModal({
  primary,
  candidates,
  onClose,
  onMerge,
}: {
  primary: TicketItem;
  candidates: TicketItem[];
  onClose: () => void;
  onMerge: (duplicateIds: number[]) => Promise<void>;
}) {
  const [search, setSearch] = useState("");
  const [selected, setSelected] = useState<number[]>([]);
  const [saving, setSaving] = useState(false);

  const filtered = candidates.filter(
    (c) =>
      c.id !== primary.id &&
      !c.mergedIntoTicketId &&
      (!search.trim() ||
        `${c.dtReference} ${c.subject} ${c.requesterEmail}`.toLowerCase().includes(search.toLowerCase())),
  );

  const toggle = (id: number) => {
    setSelected((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  };

  return (
    <ModalFrame
      title={`Merge Duplicates into ${primary.dtReference}`}
      subtitle="All messages and DT references are losslessly consolidated; duplicate tickets close cleanly."
      onClose={onClose}
    >
      <div className="space-y-3 text-xs">
        <div className="relative">
          <Search size={13} className="absolute left-3 top-2.5 text-muted-foreground" />
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Filter duplicate tickets by ref, subject, or email…"
            className="w-full rounded-lg border border-border bg-background py-2 pl-8 pr-3 text-foreground focus:border-primary focus:outline-none"
          />
        </div>

        <div className="max-h-60 divide-y divide-border overflow-y-auto rounded-lg border border-border">
          {filtered.slice(0, 30).map((t) => (
            <label
              key={t.id}
              className="flex cursor-pointer items-center gap-3 px-3 py-2.5 hover:bg-muted/40"
            >
              <input
                type="checkbox"
                checked={selected.includes(t.id)}
                onChange={() => toggle(t.id)}
                className="h-3.5 w-3.5 rounded accent-primary"
              />
              <div className="min-w-0 flex-1">
                <div className="font-mono font-semibold text-foreground">{t.dtReference}</div>
                <div className="truncate text-muted-foreground">{t.subject}</div>
              </div>
              <span className="text-[11px] capitalize text-muted-foreground">{t.priority}</span>
            </label>
          ))}
          {!filtered.length && (
            <div className="p-4 text-center text-muted-foreground">No matching tickets found.</div>
          )}
        </div>

        <div className="flex justify-end gap-2 pt-2">
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg border border-border px-4 py-2 font-medium text-foreground hover:bg-muted"
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={!selected.length || saving}
            onClick={async () => {
              setSaving(true);
              try {
                await onMerge(selected);
                onClose();
              } finally {
                setSaving(false);
              }
            }}
            className="inline-flex items-center gap-1.5 rounded-lg bg-primary px-4 py-2 font-semibold text-primary-foreground disabled:opacity-40"
          >
            <GitMerge size={14} /> {saving ? "Merging…" : `Merge ${selected.length || ""} Ticket(s)`}
          </button>
        </div>
      </div>
    </ModalFrame>
  );
}

export function LinkTicketModal({
  source,
  candidates,
  onClose,
  onLink,
}: {
  source: TicketItem;
  candidates: TicketItem[];
  onClose: () => void;
  onLink: (targetId: number, linkType: "parent_child" | "blocks" | "blocked_by" | "related") => Promise<void>;
}) {
  const [targetId, setTargetId] = useState<string>("");
  const [linkType, setLinkType] = useState<"parent_child" | "blocks" | "blocked_by" | "related">("parent_child");
  const [saving, setSaving] = useState(false);

  const opts = candidates.filter((c) => c.id !== source.id && !c.mergedIntoTicketId);

  return (
    <ModalFrame
      title={`Link Ticket to ${source.dtReference}`}
      subtitle="Connect Parent-Child Major Incidents or operational dependencies."
      onClose={onClose}
    >
      <div className="space-y-3 text-xs">
        <div>
          <label className="mb-1 block font-medium text-muted-foreground">Relationship Type</label>
          <select
            value={linkType}
            onChange={(e) => setLinkType(e.target.value as typeof linkType)}
            className="w-full rounded-lg border border-border bg-background px-3 py-2 text-foreground"
          >
            <option value="parent_child">Child Incident (selected ticket rolls up into this Parent)</option>
            <option value="related">Related Ticket</option>
            <option value="blocks">Blocks Selected Ticket</option>
            <option value="blocked_by">Blocked By Selected Ticket</option>
          </select>
        </div>

        <div>
          <label className="mb-1 block font-medium text-muted-foreground">Target Ticket</label>
          <select
            value={targetId}
            onChange={(e) => setTargetId(e.target.value)}
            className="w-full rounded-lg border border-border bg-background px-3 py-2 text-foreground"
          >
            <option value="">Select target ticket…</option>
            {opts.slice(0, 60).map((t) => (
              <option key={t.id} value={t.id}>
                {t.dtReference} — {t.subject.slice(0, 70)}
              </option>
            ))}
          </select>
        </div>

        <div className="flex justify-end gap-2 pt-2">
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg border border-border px-4 py-2 font-medium text-foreground hover:bg-muted"
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={!targetId || saving}
            onClick={async () => {
              setSaving(true);
              try {
                await onLink(Number(targetId), linkType);
                onClose();
              } finally {
                setSaving(false);
              }
            }}
            className="inline-flex items-center gap-1.5 rounded-lg bg-primary px-4 py-2 font-semibold text-primary-foreground disabled:opacity-40"
          >
            <Link2 size={14} /> {saving ? "Linking…" : "Create Link"}
          </button>
        </div>
      </div>
    </ModalFrame>
  );
}

export function MacroManagerModal({
  macros,
  canManage,
  onClose,
  onSave,
  onDelete,
}: {
  macros: TicketMacro[];
  canManage: boolean;
  onClose: () => void;
  onSave: (macro: {
    name: string;
    shortcut: string;
    description: string;
    actions: { status?: string; priority?: string; addTag?: string };
    replyBody: string;
  }) => Promise<void>;
  onDelete: (id: number) => Promise<void>;
}) {
  const [name, setName] = useState("");
  const [shortcut, setShortcut] = useState("");
  const [status, setStatus] = useState("");
  const [priority, setPriority] = useState("");
  const [addTag, setAddTag] = useState("");
  const [replyBody, setReplyBody] = useState("");
  const [saving, setSaving] = useState(false);

  return (
    <ModalFrame
      title="Automation Macros & Reply Shortcuts"
      subtitle="Combine status/priority/tag updates with tokenized response templates ({{name}}, {{ref}})"
      onClose={onClose}
      wide
    >
      <div className="space-y-4 text-xs">
        <div className="divide-y divide-border rounded-lg border border-border">
          {macros.map((m) => (
            <div key={m.id} className="flex items-start justify-between gap-3 p-3">
              <div>
                <div className="flex items-center gap-2 font-semibold text-foreground">
                  <Zap size={12} className="text-amber-500" />
                  {m.name}
                  {m.shortcut && (
                    <span className="font-mono text-[11px] text-primary">{m.shortcut}</span>
                  )}
                </div>
                {m.description && <p className="mt-0.5 text-muted-foreground">{m.description}</p>}
                {m.replyBody && (
                  <p className="mt-1 line-clamp-2 text-[11px] text-muted-foreground/90">
                    "{m.replyBody}"
                  </p>
                )}
              </div>
              {canManage && (
                <button
                  type="button"
                  onClick={() => onDelete(m.id)}
                  className="rounded p-1 text-muted-foreground hover:bg-destructive/10 hover:text-destructive"
                >
                  <Trash2 size={14} />
                </button>
              )}
            </div>
          ))}
        </div>

        {canManage && (
          <div className="space-y-3 rounded-lg border border-border bg-muted/20 p-4">
            <div className="font-semibold text-foreground">Create New Macro</div>
            <div className="grid gap-2 sm:grid-cols-2">
              <input
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Macro name (e.g. Carrier Maintenance Window)"
                className="rounded-lg border border-border bg-background px-3 py-2 text-foreground"
              />
              <input
                value={shortcut}
                onChange={(e) => setShortcut(e.target.value)}
                placeholder="Shortcut (e.g. /maint)"
                className="rounded-lg border border-border bg-background px-3 py-2 font-mono text-foreground"
              />
            </div>
            <div className="grid gap-2 sm:grid-cols-3">
              <select
                value={status}
                onChange={(e) => setStatus(e.target.value)}
                className="rounded-lg border border-border bg-background px-2.5 py-2 text-foreground"
              >
                <option value="">Keep Status</option>
                {STATUS_OPTIONS.map((o) => (
                  <option key={o.value} value={o.value}>
                    Set: {o.label}
                  </option>
                ))}
              </select>
              <select
                value={priority}
                onChange={(e) => setPriority(e.target.value)}
                className="rounded-lg border border-border bg-background px-2.5 py-2 text-foreground"
              >
                <option value="">Keep Priority</option>
                {PRIORITY_OPTIONS.map((o) => (
                  <option key={o.value} value={o.value}>
                    Set: {o.label}
                  </option>
                ))}
              </select>
              <input
                value={addTag}
                onChange={(e) => setAddTag(e.target.value)}
                placeholder="Optional tag to add"
                className="rounded-lg border border-border bg-background px-3 py-2 text-foreground"
              />
            </div>
            <textarea
              rows={3}
              value={replyBody}
              onChange={(e) => setReplyBody(e.target.value)}
              placeholder="Reply template body using {{name}} and {{ref}}…"
              className="w-full rounded-lg border border-border bg-background p-2.5 text-foreground"
            />
            <button
              type="button"
              disabled={!name.trim() || saving}
              onClick={async () => {
                setSaving(true);
                try {
                  await onSave({
                    name: name.trim(),
                    shortcut: shortcut.trim(),
                    description: "",
                    actions: {
                      ...(status ? { status } : {}),
                      ...(priority ? { priority } : {}),
                      ...(addTag.trim() ? { addTag: addTag.trim() } : {}),
                    },
                    replyBody,
                  });
                  setName("");
                  setShortcut("");
                  setStatus("");
                  setPriority("");
                  setAddTag("");
                  setReplyBody("");
                } finally {
                  setSaving(false);
                }
              }}
              className="inline-flex items-center gap-1.5 rounded-lg bg-primary px-4 py-2 font-semibold text-primary-foreground disabled:opacity-40"
            >
              <Plus size={14} /> {saving ? "Saving…" : "Add Macro"}
            </button>
          </div>
        )}
      </div>
    </ModalFrame>
  );
}

export function SlaPolicyManagerModal({
  policies,
  canManage,
  onClose,
  onSave,
  onDelete,
}: {
  policies: SlaPolicy[];
  canManage: boolean;
  onClose: () => void;
  onSave: (policy: {
    name: string;
    priority: string;
    companyDomain: string | null;
    frtMinutes: number;
    resolutionMinutes: number;
    workDays: number[];
    workStartHour: number;
    workEndHour: number;
    holidays: string[];
  }) => Promise<void>;
  onDelete: (id: number) => Promise<void>;
}) {
  const [name, setName] = useState("");
  const [priority, setPriority] = useState("high");
  const [companyDomain, setCompanyDomain] = useState("");
  const [frtMinutes, setFrtMinutes] = useState(30);
  const [resolutionMinutes, setResolutionMinutes] = useState(240);
  const [workStartHour, setWorkStartHour] = useState(9);
  const [workEndHour, setWorkEndHour] = useState(18);
  const [is24x7, setIs24x7] = useState(false);
  const [holidaysRaw, setHolidaysRaw] = useState("");
  const [saving, setSaving] = useState(false);

  return (
    <ModalFrame
      title="Dynamic SLA Policies & Business Hours"
      subtitle="FRT + Resolution targets automatically pause during Waiting on Customer."
      onClose={onClose}
      wide
    >
      <div className="space-y-4 text-xs">
        <div className="divide-y divide-border rounded-lg border border-border">
          {policies.map((p) => (
            <div key={p.id} className="flex items-center justify-between gap-3 p-3">
              <div>
                <div className="flex items-center gap-2 font-semibold text-foreground">
                  <Shield size={12} className="text-primary" />
                  {p.name}
                  <span className="font-mono text-[11px] uppercase text-muted-foreground">
                    · {p.priority} {p.companyDomain ? `· @${p.companyDomain}` : ""}
                  </span>
                </div>
                <div className="mt-0.5 font-mono text-[11px] text-muted-foreground tabular-nums">
                  FRT {p.frtMinutes}m · Resolution {p.resolutionMinutes}m ·{" "}
                  {p.workDays.length === 7 && p.workStartHour === 0 && p.workEndHour === 24
                    ? "24/7 Calendar"
                    : `${p.workStartHour}:00–${p.workEndHour}:00 (${p.workDays.length}d/wk)`}
                  {p.holidays.length ? ` · Holidays: ${p.holidays.join(", ")}` : ""}
                </div>
              </div>
              {canManage && (
                <button
                  type="button"
                  onClick={() => onDelete(p.id)}
                  className="rounded p-1 text-muted-foreground hover:bg-destructive/10 hover:text-destructive"
                >
                  <Trash2 size={14} />
                </button>
              )}
            </div>
          ))}
        </div>

        {canManage && (
          <div className="space-y-3 rounded-lg border border-border bg-muted/20 p-4">
            <div className="font-semibold text-foreground">Add Custom SLA Policy</div>
            <div className="grid gap-2 sm:grid-cols-3">
              <input
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Policy name"
                className="rounded-lg border border-border bg-background px-3 py-2 text-foreground"
              />
              <select
                value={priority}
                onChange={(e) => setPriority(e.target.value)}
                className="rounded-lg border border-border bg-background px-2.5 py-2 text-foreground"
              >
                {PRIORITY_OPTIONS.map((o) => (
                  <option key={o.value} value={o.value}>
                    Priority: {o.label}
                  </option>
                ))}
              </select>
              <input
                value={companyDomain}
                onChange={(e) => setCompanyDomain(e.target.value)}
                placeholder="Optional VIP domain (vip.com)"
                className="rounded-lg border border-border bg-background px-3 py-2 text-foreground"
              />
            </div>

            <div className="grid gap-2 sm:grid-cols-4">
              <div>
                <label className="mb-1 block text-[11px] text-muted-foreground">FRT (min)</label>
                <input
                  type="number"
                  min={5}
                  value={frtMinutes}
                  onChange={(e) => setFrtMinutes(Number(e.target.value))}
                  className="w-full rounded-lg border border-border bg-background px-2.5 py-1.5 font-mono text-foreground"
                />
              </div>
              <div>
                <label className="mb-1 block text-[11px] text-muted-foreground">Resolution (min)</label>
                <input
                  type="number"
                  min={15}
                  value={resolutionMinutes}
                  onChange={(e) => setResolutionMinutes(Number(e.target.value))}
                  className="w-full rounded-lg border border-border bg-background px-2.5 py-1.5 font-mono text-foreground"
                />
              </div>
              <div>
                <label className="mb-1 block text-[11px] text-muted-foreground">Start Hour UTC</label>
                <input
                  type="number"
                  min={0}
                  max={23}
                  disabled={is24x7}
                  value={workStartHour}
                  onChange={(e) => setWorkStartHour(Number(e.target.value))}
                  className="w-full rounded-lg border border-border bg-background px-2.5 py-1.5 font-mono text-foreground disabled:opacity-40"
                />
              </div>
              <div>
                <label className="mb-1 block text-[11px] text-muted-foreground">End Hour UTC</label>
                <input
                  type="number"
                  min={1}
                  max={24}
                  disabled={is24x7}
                  value={workEndHour}
                  onChange={(e) => setWorkEndHour(Number(e.target.value))}
                  className="w-full rounded-lg border border-border bg-background px-2.5 py-1.5 font-mono text-foreground disabled:opacity-40"
                />
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-4">
              <label className="inline-flex items-center gap-2">
                <input
                  type="checkbox"
                  checked={is24x7}
                  onChange={(e) => setIs24x7(e.target.checked)}
                  className="rounded accent-primary"
                />
                <span>24/7 Continuous Operations</span>
              </label>
              <input
                value={holidaysRaw}
                onChange={(e) => setHolidaysRaw(e.target.value)}
                placeholder="Holidays YYYY-MM-DD, YYYY-MM-DD"
                className="flex-1 rounded-lg border border-border bg-background px-3 py-1.5 font-mono text-foreground"
              />
            </div>

            <button
              type="button"
              disabled={!name.trim() || saving}
              onClick={async () => {
                setSaving(true);
                try {
                  await onSave({
                    name: name.trim(),
                    priority,
                    companyDomain: companyDomain.trim() || null,
                    frtMinutes,
                    resolutionMinutes,
                    workDays: is24x7 ? [0, 1, 2, 3, 4, 5, 6] : [1, 2, 3, 4, 5],
                    workStartHour: is24x7 ? 0 : workStartHour,
                    workEndHour: is24x7 ? 24 : workEndHour,
                    holidays: holidaysRaw
                      .split(",")
                      .map((h) => h.trim())
                      .filter(Boolean),
                  });
                  setName("");
                  setCompanyDomain("");
                } finally {
                  setSaving(false);
                }
              }}
              className="inline-flex items-center gap-1.5 rounded-lg bg-primary px-4 py-2 font-semibold text-primary-foreground disabled:opacity-40"
            >
              <Plus size={14} /> {saving ? "Saving…" : "Save Policy"}
            </button>
          </div>
        )}
      </div>
    </ModalFrame>
  );
}

export function TicketCommandPalette({
  open,
  onOpenChange,
  macros,
  hasActiveTicket,
  canEdit,
  onSwitchView,
  onSwitchQueue,
  onApplyMacro,
  onChangeStatus,
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  macros: TicketMacro[];
  hasActiveTicket: boolean;
  canEdit: boolean;
  onSwitchView: (v: "desk" | "kanban" | "grid" | "analytics") => void;
  onSwitchQueue: (q: string) => void;
  onApplyMacro: (macroId: number) => void;
  onChangeStatus: (status: CanonicalStatus) => void;
}) {
  return (
    <Command.Dialog
      open={open}
      onOpenChange={onOpenChange}
      label="Ticket Command Palette"
      className="fixed inset-0 z-50 flex items-start justify-center bg-black/55 pt-[14vh] backdrop-blur-xs"
    >
      <div className="w-full max-w-lg overflow-hidden rounded-xl border border-border bg-card shadow-2xl">
        <div className="flex items-center border-b border-border px-3">
          <Search size={14} className="text-muted-foreground" />
          <Command.Input
            placeholder="Jump to queue, switch view, or run macro…"
            className="w-full bg-transparent px-3 py-3 text-xs text-foreground placeholder:text-muted-foreground focus:outline-none"
          />
          <button
            type="button"
            onClick={() => onOpenChange(false)}
            className="rounded px-1.5 py-0.5 text-[10px] text-muted-foreground hover:bg-muted"
          >
            ESC
          </button>
        </div>
        <Command.List className="max-h-72 overflow-y-auto p-2 text-xs">
          <Command.Empty className="py-6 text-center text-muted-foreground">
            No matching commands.
          </Command.Empty>

          <Command.Group heading="Workspace Views" className="px-2 py-1 text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
            {[
              ["desk", "Open 3-Pane Command Desk"],
              ["kanban", "Open Kanban Board"],
              ["grid", "Open High-Density Grid"],
              ["analytics", "Open SLA & CSAT Analytics"],
            ].map(([val, label]) => (
              <Command.Item
                key={val}
                onSelect={() => {
                  onSwitchView(val as "desk" | "kanban" | "grid" | "analytics");
                  onOpenChange(false);
                }}
                className="flex cursor-pointer items-center justify-between rounded-lg px-2.5 py-2 text-foreground aria-selected:bg-primary/10 aria-selected:text-primary"
              >
                <span>{label}</span>
              </Command.Item>
            ))}
          </Command.Group>

          <Command.Group heading="Smart Queues" className="px-2 py-1 text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
            {[
              ["my_assigned", "Queue: My Assigned"],
              ["unassigned", "Queue: Unassigned Pool"],
              ["sla_risk", "Queue: SLA At-Risk & Breached"],
              ["pending_customer", "Queue: Waiting on Customer"],
              ["escalated", "Queue: Escalated & Urgent"],
              ["all", "Queue: All Visible Tickets"],
            ].map(([q, label]) => (
              <Command.Item
                key={q}
                onSelect={() => {
                  onSwitchQueue(q);
                  onOpenChange(false);
                }}
                className="flex cursor-pointer items-center rounded-lg px-2.5 py-2 text-foreground aria-selected:bg-primary/10 aria-selected:text-primary"
              >
                <span>{label}</span>
              </Command.Item>
            ))}
          </Command.Group>

          {hasActiveTicket && canEdit && (
            <>
              <Command.Group heading="Update Active Ticket Status" className="px-2 py-1 text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
                {STATUS_OPTIONS.map((st) => (
                  <Command.Item
                    key={st.value}
                    onSelect={() => {
                      onChangeStatus(st.value);
                      onOpenChange(false);
                    }}
                    className="flex cursor-pointer items-center rounded-lg px-2.5 py-2 text-foreground aria-selected:bg-primary/10 aria-selected:text-primary"
                  >
                    <span>Set Status → {st.label}</span>
                  </Command.Item>
                ))}
              </Command.Group>

              <Command.Group heading="Apply Macro" className="px-2 py-1 text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
                {macros.map((m) => (
                  <Command.Item
                    key={m.id}
                    onSelect={() => {
                      onApplyMacro(m.id);
                      onOpenChange(false);
                    }}
                    className="flex cursor-pointer items-center justify-between rounded-lg px-2.5 py-2 text-foreground aria-selected:bg-primary/10 aria-selected:text-primary"
                  >
                    <span>Macro: {m.name}</span>
                    {m.shortcut && <span className="font-mono text-[11px] text-muted-foreground">{m.shortcut}</span>}
                  </Command.Item>
                ))}
              </Command.Group>
            </>
          )}
        </Command.List>
      </div>
    </Command.Dialog>
  );
}
