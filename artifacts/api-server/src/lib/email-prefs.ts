/**
 * Per-agent email preferences, and who may touch the SHARED mailbox settings.
 * Personal preferences: every active team member (NOC agents included).
 * Shared mailbox setup (connect, test, sync, edit): NOC agents, CEO and staff. Read-only members
 * may view it. Only admins can disconnect it. NOC_AGENTS_CAN_EDIT_MAILBOX is no longer needed.
 */
export type EmailPrefs = {
  notifyOnCreate: boolean; notifyOnAssign: boolean; notifyOnEscalate: boolean; notifyOnResolve: boolean;
  digest: "off" | "hourly" | "daily";
  quietHours: { enabled: boolean; start: string; end: string };
  replyUpdatesTicket: boolean;
  autoReply: { enabled: boolean; subject: string; body: string; onlyOutsideShift: boolean };
  rules: Array<{ id: string; from: string; subjectContains: string; action: "create-ticket" | "ignore" | "tag"; tag: string }>;
};

export const DEFAULT_PREFS: EmailPrefs = {
  notifyOnCreate: true, notifyOnAssign: true, notifyOnEscalate: true, notifyOnResolve: true,
  digest: "off",
  quietHours: { enabled: false, start: "22:00", end: "07:00" },
  replyUpdatesTicket: true,
  autoReply: { enabled: false, subject: "", body: "", onlyOutsideShift: true },
  rules: [],
};

const bool = (v: unknown, d: boolean) => (typeof v === "boolean" ? v : d);
const text = (v: unknown, max: number) => String(v ?? "").replace(/[\u0000-\u001f]/g, " ").trim().slice(0, max);
const hhmm = (v: unknown, d: string) => (/^([01]\d|2[0-3]):[0-5]\d$/.test(String(v)) ? String(v) : d);

export function sanitizePrefs(input: unknown): EmailPrefs {
  const p: any = input && typeof input === "object" ? input : {};
  const rules = (Array.isArray(p.rules) ? p.rules : []).slice(0, 20).map((r: any, i: number) => ({
    id: text(r?.id, 40) || `rule-${i + 1}`,
    from: text(r?.from, 120).toLowerCase(),
    subjectContains: text(r?.subjectContains, 120),
    action: (["create-ticket", "ignore", "tag"].includes(r?.action) ? r.action : "create-ticket") as "create-ticket" | "ignore" | "tag",
    tag: text(r?.tag, 40),
  })).filter((r: { from: string; subjectContains: string }) => r.from || r.subjectContains);
  const d = DEFAULT_PREFS;
  return {
    notifyOnCreate: bool(p.notifyOnCreate, d.notifyOnCreate), notifyOnAssign: bool(p.notifyOnAssign, d.notifyOnAssign),
    notifyOnEscalate: bool(p.notifyOnEscalate, d.notifyOnEscalate), notifyOnResolve: bool(p.notifyOnResolve, d.notifyOnResolve),
    digest: (["off", "hourly", "daily"].includes(p.digest) ? p.digest : "off") as EmailPrefs["digest"],
    quietHours: { enabled: bool(p.quietHours?.enabled, false), start: hhmm(p.quietHours?.start, "22:00"), end: hhmm(p.quietHours?.end, "07:00") },
    replyUpdatesTicket: bool(p.replyUpdatesTicket, true),
    autoReply: { enabled: bool(p.autoReply?.enabled, false), subject: text(p.autoReply?.subject, 150), body: text(p.autoReply?.body, 2000), onlyOutsideShift: bool(p.autoReply?.onlyOutsideShift, true) },
    rules,
  };
}

export type EmailAccess = { personalPrefs: boolean; sharedMailbox: "none" | "masked" | "full"; sharedMailboxEdit: boolean; canDisconnect: boolean };

/**
 * Email is open to EVERY signed-in account (any role, including Read-only and roles added later):
 * personal preferences, reading and setting up the shared mailbox, testing it and syncing it.
 * The only thing kept for administrators is DISCONNECTING (deleting) the shared mailbox, because that stops mail for everybody.
 * `role` is kept in the signature so callers do not change; it only decides the disconnect right.
 */
export function emailAccess(role: string, _opts: { agentsCanEditMailbox?: boolean } = {}): EmailAccess {
  const staff = ["admin", "super_admin", "superadmin"].includes(role);
  return { personalPrefs: true, sharedMailbox: "full", sharedMailboxEdit: true, canDisconnect: staff };
}
