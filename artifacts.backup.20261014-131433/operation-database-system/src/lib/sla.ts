/**
 * Ticket response targets by priority, measured from when the ticket was received.
 * These are default targets (hours); change them here to match your support policy.
 * Resolved tickets never show a timer.
 */
export const SLA_HOURS: Record<string, number> = { urgent: 1, high: 4, medium: 24, low: 72 };

export type SlaState = { label: string; tone: "overdue" | "soon" | "ok" } | null;

export function slaState(createdAt: string, priority: string, status: string, now = Date.now()): SlaState {
  if (status === "resolved") return null;
  const created = Date.parse(createdAt);
  const hours = SLA_HOURS[priority] ?? SLA_HOURS.medium;
  if (!Number.isFinite(created)) return null;
  const remaining = created + hours * 3_600_000 - now;
  const abs = Math.abs(remaining);
  const minutes = Math.floor(abs / 60_000);
  const text = minutes >= 1440 ? `${Math.floor(minutes / 1440)}d ${Math.floor((minutes % 1440) / 60)}h` : minutes >= 60 ? `${Math.floor(minutes / 60)}h ${minutes % 60}m` : `${minutes}m`;
  if (remaining < 0) return { label: `Overdue ${text}`, tone: "overdue" };
  return { label: `${text} left`, tone: remaining < (hours * 3_600_000) / 4 ? "soon" : "ok" };
}
