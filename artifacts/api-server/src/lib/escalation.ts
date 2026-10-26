/**
 * Escalation rules, kept free of database and network code so they can be tested on their own.
 *
 * The ladder (lowest to highest):
 *   NOC Agent L1 -> L2 -> L3 ... (by NOC level rank)
 *   -> Operations Manager (admin) -> Senior Operations Manager (super_admin) -> CEO -> Cloud Administrator (superadmin)
 * A ticket can only be escalated UP the ladder, to a named, active person.
 */
export type LadderAgent = {
  id: number;
  name: string;
  email?: string;
  role: string;
  levelKey: string | null;
  levelRank: number;
  designation?: string;
  availability?: string;
  onDuty?: boolean | null;
  load?: number;
  active: boolean;
  notifyEmail?: boolean;
};

const MGMT_TIER: Record<string, number> = { admin: 100, super_admin: 200, director: 225, ceo: 250, superadmin: 300 };
const MGMT_LABEL: Record<string, string> = { admin: "Operations Manager", super_admin: "Senior Operations Manager", director: "Director Operations", ceo: "CEO", superadmin: "Cloud Administrator" };

/** Position on the ladder. 0 = no NOC level, -1 = may never take part (read-only). */
export function tierOf(a: Pick<LadderAgent, "role" | "levelRank">): number {
  if (a.role === "read_only_member") return -1;
  if (MGMT_TIER[a.role]) return MGMT_TIER[a.role];
  return Math.max(0, Number(a.levelRank) || 0);
}

export function ladderLabel(a: Pick<LadderAgent, "role" | "levelKey">, levelName?: string): string {
  if (MGMT_LABEL[a.role]) return MGMT_LABEL[a.role];
  return (levelName || a.levelKey || "NOC Agent").toString();
}

/** Who the actor may escalate to: active, a different person, strictly higher on the ladder. */
export function eligibleTargets<T extends LadderAgent>(actor: LadderAgent, agents: T[]): T[] {
  const mine = tierOf(actor);
  if (mine < 0) return [];
  const avail = (a: T) => (a.availability === "available" ? 0 : a.availability === "busy" ? 1 : 2);
  return agents
    .filter((a) => a.active && a.id !== actor.id && tierOf(a) > mine && tierOf(a) > 0)
    .sort((a, b) => tierOf(a) - tierOf(b) || avail(a) - avail(b) || (a.load ?? 0) - (b.load ?? 0) || a.name.localeCompare(b.name));
}

/** "Next level": the best person on the nearest higher layer (never skips a layer that has someone active). */
export function pickNext<T extends LadderAgent>(actor: LadderAgent, agents: T[]): T | null {
  const list = eligibleTargets(actor, agents); // already ordered: nearest layer first, then availability, then load
  if (!list.length) return null;
  const nearest = tierOf(list[0]);
  return list.find((a) => tierOf(a) === nearest) ?? null;
}

export type LadderStep<T> = { tier: number; label: string; people: T[] };

/** The layers above the actor, nearest first, each with the people on it (for showing the whole path). */
export function ladderAbove<T extends LadderAgent>(actor: LadderAgent, agents: T[], labelOf: (a: T) => string): Array<LadderStep<T>> {
  const steps: Array<LadderStep<T>> = [];
  for (const a of eligibleTargets(actor, agents)) {
    const tier = tierOf(a);
    const last = steps[steps.length - 1];
    if (last && last.tier === tier) last.people.push(a);
    else steps.push({ tier, label: labelOf(a), people: [a] });
  }
  return steps;
}

export type Channel = { ok: boolean; error?: string };
export type EmailChannel = { status: "sent" | "skipped" | "failed"; message: string };
export type Overall = "delivered" | "partial" | "failed";

/**
 * The truth about an alert, from what really happened:
 *  - in-app alert not saved                   -> failed   (nothing reached the person)
 *  - in-app saved but the e-mail was rejected -> partial  (they will see it in the app, the e-mail did not go)
 *  - in-app saved and e-mail sent or not applicable -> delivered
 */
export function summarizeDelivery(inApp: Channel, email: EmailChannel): Overall {
  if (!inApp.ok) return "failed";
  if (email.status === "failed") return "partial";
  return "delivered";
}

export const OVERALL_LABEL: Record<Overall, string> = { delivered: "Delivered", partial: "Partly delivered", failed: "Not delivered" };

const clean = (v: unknown) => String(v ?? "").replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, " ").trim();

export type EscalationInput = { reason: string; problem: string; actionsTaken: string };
export const LIMITS = { reason: 600, problem: 800, actionsTaken: 600, minText: 5 } as const;

export function validateEscalationInput(body: { reason?: unknown; problem?: unknown; actionsTaken?: unknown }): { ok: true; value: EscalationInput } | { ok: false; error: string } {
  const reason = clean(body.reason);
  const problem = clean(body.problem);
  const actionsTaken = clean(body.actionsTaken);
  if (reason.length < LIMITS.minText) return { ok: false, error: "Write the reason for escalating (at least 5 characters)." };
  if (problem.length < LIMITS.minText) return { ok: false, error: "Describe the problem (at least 5 characters)." };
  if (reason.length > LIMITS.reason) return { ok: false, error: `The reason must be ${LIMITS.reason} characters or fewer.` };
  if (problem.length > LIMITS.problem) return { ok: false, error: `The problem description must be ${LIMITS.problem} characters or fewer.` };
  if (actionsTaken.length > LIMITS.actionsTaken) return { ok: false, error: `Actions taken must be ${LIMITS.actionsTaken} characters or fewer.` };
  return { ok: true, value: { reason, problem, actionsTaken } };
}

export type AlertFacts = {
  ref: string; subject: string; priority: string; status: string;
  requesterName: string; requesterEmail: string; company?: string;
  fromName: string; fromLabel: string; toName: string; toLabel: string;
  reason: string; problem: string; actionsTaken?: string;
};

/** The e-mail and in-app alert the receiving person gets. */
export function buildAlert(f: AlertFacts) {
  const title = `Escalation: ${f.ref} (${f.priority.toUpperCase()}) from ${f.fromName}`;
  const lines = [
    `${f.fromName} (${f.fromLabel}) escalated ticket ${f.ref} to you (${f.toLabel}).`,
    "",
    `Ticket: ${f.ref} - ${f.subject}`,
    `Priority: ${f.priority}    Status: ${f.status}`,
    `Requester: ${f.requesterName}${f.requesterEmail ? ` <${f.requesterEmail}>` : ""}${f.company ? ` (${f.company})` : ""}`,
    "",
    `Reason for escalation: ${f.reason}`,
    `Problem: ${f.problem}`,
    ...(f.actionsTaken ? [`Already tried: ${f.actionsTaken}`] : []),
    "",
    "Open Escalations in the app to acknowledge it.",
  ];
  return { subject: `[${f.priority.toUpperCase()}] Escalation ${f.ref}: ${f.subject}`.slice(0, 200), text: lines.join("\n"), title: title.slice(0, 160), body: `${f.subject} - ${f.reason}`.slice(0, 380) };
}

/* ------------------------- unacknowledged reminders ------------------------- */
/** Minutes the receiver has to acknowledge before a reminder, by ticket priority. */
export const ACK_MINUTES: Record<string, number> = { urgent: 10, high: 20, medium: 60, low: 120 };
export const MAX_ACK_REMINDERS = 3;

export type AckState = {
  status?: unknown;
  priority?: unknown;
  createdAt: string | number | Date;
  reminders?: unknown;
  lastRemindedAt?: unknown;
  senderTold?: unknown;
};
export type AckAction = "none" | "remind" | "tell_sender";

export const ackWindowMs = (priority: unknown): number =>
  (ACK_MINUTES[String(priority ?? "").toLowerCase()] ?? ACK_MINUTES.medium) * 60_000;

/**
 * What to do about an escalation nobody has acknowledged yet.
 *  - "remind": nudge the receiver (up to MAX_ACK_REMINDERS times, one window apart)
 *  - "tell_sender": after the last reminder is also ignored, tell the sender once so they can pick someone else
 */
export function ackAction(r: AckState, now: number): AckAction {
  if (String(r.status ?? "open") !== "open") return "none";
  const windowMs = ackWindowMs(r.priority);
  const made = new Date(r.createdAt).getTime();
  if (!Number.isFinite(made)) return "none";
  const count = Math.max(0, Number(r.reminders) || 0);
  const lastTs = r.lastRemindedAt ? new Date(String(r.lastRemindedAt)).getTime() : NaN;
  const since = Number.isFinite(lastTs) ? lastTs : made;
  if (now - since < windowMs) return "none";
  if (count < MAX_ACK_REMINDERS) return "remind";
  return r.senderTold ? "none" : "tell_sender";
}

/** Why the "escalate to" list is empty (or null when it is not). Shown to the person instead of a bare "nobody". */
export function emptyTargetsReason<T extends LadderAgent>(actor: LadderAgent, agents: T[], names?: { levelName?: string }): string | null {
  if (eligibleTargets(actor, agents).length) return null;
  const mine = tierOf(actor);
  if (mine < 0) return "Your account is read-only, so it cannot escalate tickets.";
  if (mine >= 300) return "You are the Cloud Administrator, the top of the ladder: nobody is above you to escalate to.";
  const higher = agents.filter((a) => a.id !== actor.id && tierOf(a) > mine && tierOf(a) > 0);
  if (higher.length) {
    return `${higher.length} account${higher.length === 1 ? " is" : "s are"} above you (${[...new Set(higher.map((a) => ladderLabel(a)))].join(", ")}) but ${higher.length === 1 ? "is" : "are"} inactive, suspended or disabled. Ask the Cloud Administrator to re-activate one in the Cloud Administrator panel.`;
  }
  return `There is nobody above you (${ladderLabel(actor, names?.levelName)}). Ask the Cloud Administrator to add a higher NOC level agent or to promote someone to Admin / Senior Admin.`;
}

/** Management may delete any escalation; everyone else only closed (acknowledged) ones they sent or received. */
export function mayDeleteEscalation(p: { fromId?: unknown; toId?: unknown; status?: unknown }, actorId: number, mgmt: boolean): boolean {
  if (mgmt) return true;
  const mine = Number(p.fromId) === actorId || Number(p.toId) === actorId;
  return mine && String(p.status ?? "") === "acknowledged";
}
