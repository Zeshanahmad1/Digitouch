/**
 * SLA due time for tickets. Tickets never got one before (only complaints did), so SLA warnings, breach counts and the
 * SLA escalation rules saw nothing on them. The hours are the same as the timers the team already sees on the ticket
 * screens (operation-database-system/src/lib/sla.ts); keep the two tables in step if you change one.
 *
 * Optional environment switch:  SLA_HOURS="urgent=1,high=4,medium=24,low=72"   (any subset; bad entries are ignored)
 */
export type SlaHours = Record<"urgent" | "high" | "medium" | "low", number>;

export const TICKET_SLA_HOURS: SlaHours = { urgent: 1, high: 4, medium: 24, low: 72 };

export function slaHoursFromEnv(env: Record<string, string | undefined>): SlaHours {
  const out: SlaHours = { ...TICKET_SLA_HOURS };
  for (const part of String(env.SLA_HOURS ?? "").split(",")) {
    const [k, v] = part.split("=").map((s) => s.trim().toLowerCase());
    const hours = Number(v);
    if ((k === "urgent" || k === "high" || k === "medium" || k === "low") && Number.isFinite(hours) && hours > 0 && hours <= 24 * 365) out[k] = hours;
  }
  return out;
}

/** created + hours for the priority (unknown priority counts as medium). null when the created time is not a valid date. */
export function slaDueFor(createdAtIso: string, priority: string, hours: SlaHours = TICKET_SLA_HOURS): string | null {
  const created = Date.parse(createdAtIso);
  if (!Number.isFinite(created)) return null;
  const h = (hours as Record<string, number>)[priority] ?? hours.medium;
  return new Date(created + h * 3_600_000).toISOString();
}
