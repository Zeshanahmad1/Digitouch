/**
 * Customer follow-up automation ("chaser"), pure code so every rule can be tested.
 *
 * A ticket that is Pending with the reason "Waiting for Customer" gets:
 *   reminder 1 after `firstHours`, reminder 2 after `secondHours`, and is closed after `closeHours`
 * (hours counted from the moment it became Pending). It is closed only after the customer was reminded at least twice.
 * Safety rules:
 *   - off unless an admin switches it on (settings.autoChase)
 *   - the customer answering stops everything (their turn is over, the agent's turn starts)
 *   - at least `gapHours` between two steps, so an old ticket never gets three e-mails in three minutes
 *   - tickets pending longer than `maxAgeDays` are left to people
 *   - only real customer e-mail addresses; never alarms, internal or monitoring tickets
 *   - a failed send is retried after 30 minutes, not every minute
 */
export type ChaseAction = "none" | "remind1" | "remind2" | "close";
export type ChasePolicy = { enabled: boolean; firstHours: number; secondHours: number; closeHours: number; gapHours: number; maxAgeDays: number };
export type ChaseFacts = {
  open: boolean;
  managementStatus: string;
  pendingReason: string;
  pendingSince: string | null;
  lastCustomerReplyAt: string | null;
  /** The pendingSince the counters below belong to; a new waiting period starts again from zero. */
  chaseFor: string | null;
  chaseCount: number;
  lastChaseAt: string | null;
  lastFailAt: string | null;
  requesterEmail: string;
  source: string;
};

const HOUR = 3_600_000;
const ms = (s: string | null | undefined): number | null => {
  const t = s ? Date.parse(s) : NaN;
  return Number.isFinite(t) ? t : null;
};
const hours = (v: unknown, fallback: number): number => {
  const n = Number(v);
  return Number.isFinite(n) && n >= 1 ? Math.min(2160, Math.round(n)) : fallback;
};

/** Reads the policy from the NOC settings row; the three times are forced into the order first < second < close. */
export function chasePolicy(settings: Record<string, unknown> | null | undefined): ChasePolicy {
  const s = settings ?? {};
  const firstHours = hours(s.chaseFirstHours, 48);
  const secondHours = Math.max(hours(s.chaseSecondHours, 96), firstHours + 1);
  const closeHours = Math.max(hours(s.chaseCloseHours, 168), secondHours + 1);
  return { enabled: s.autoChase === true, firstHours, secondHours, closeHours, gapHours: 24, maxAgeDays: 30 };
}

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const NOT_CUSTOMERS = new Set(["alarm", "internal", "monitoring", "vendor"]);

export function chaseAction(f: ChaseFacts, policy: ChasePolicy, now: number): ChaseAction {
  if (!policy.enabled || !f.open) return "none";
  if (f.managementStatus !== "Pending" || !/waiting for customer/i.test(f.pendingReason)) return "none";
  if (!EMAIL.test(f.requesterEmail) || NOT_CUSTOMERS.has(f.source.toLowerCase())) return "none";
  const since = ms(f.pendingSince);
  if (since === null) return "none";
  const replied = ms(f.lastCustomerReplyAt);
  if (replied !== null && replied >= since) return "none";
  const waited = (now - since) / HOUR;
  if (waited > policy.maxAgeDays * 24) return "none";
  const sameRound = f.chaseFor === f.pendingSince;
  const count = sameRound ? Math.max(0, Math.floor(f.chaseCount) || 0) : 0;
  const lastChase = sameRound ? ms(f.lastChaseAt) : null;
  if (lastChase !== null && now - lastChase < policy.gapHours * HOUR) return "none";
  const failed = ms(f.lastFailAt);
  if (failed !== null && now - failed < 30 * 60_000) return "none";
  if (count === 0) return waited >= policy.firstHours ? "remind1" : "none";
  if (count === 1) return waited >= policy.secondHours ? "remind2" : "none";
  return waited >= policy.closeHours ? "close" : "none";
}

export type ChaseContext = { name: string; ref: string; subject: string; daysLeft: number };

/** The customer e-mail for a step. Plain text; the caller escapes it for HTML. */
export function chaseMessage(action: Exclude<ChaseAction, "none">, c: ChaseContext): { subject: string; body: string } {
  const hello = `Hello ${c.name || "there"},\n\n`;
  const sign = "\n\nThank you,\nSupport team";
  const days = `${Math.max(1, Math.round(c.daysLeft))} day${Math.max(1, Math.round(c.daysLeft)) === 1 ? "" : "s"}`;
  if (action === "remind1")
    return { subject: `Reminder: we are waiting for your reply (${c.ref})`, body: `${hello}We are still waiting for your reply about "${c.subject}" (${c.ref}).\nPlease answer this e-mail with the details we asked for and we will continue straight away.\n\nIf we do not hear from you we will close the request automatically in about ${days}. You can always reply later to reopen it.${sign}` };
  if (action === "remind2")
    return { subject: `Final reminder: ${c.ref} will be closed soon`, body: `${hello}We have not received a reply about "${c.subject}" (${c.ref}) yet.\nWithout an answer we will close it automatically in about ${days}. Replying to this e-mail keeps it open.${sign}` };
  return { subject: `Closed: ${c.ref} (no reply received)`, body: `${hello}We closed "${c.subject}" (${c.ref}) because we did not receive a reply.\nIf you still need help, just reply to this e-mail and the request will be reopened.${sign}` };
}
