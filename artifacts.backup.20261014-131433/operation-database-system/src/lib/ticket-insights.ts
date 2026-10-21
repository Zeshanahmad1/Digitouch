/** Smart views and statistics for the ticket queue. Pure and import-free (the caller supplies the SLA test). */
export type TicketLike = { id: number; status?: string | null; priority?: string | null; createdAt: string };
export type SmartView = "all" | "overdue" | "urgent" | "stale" | "today";

const HOUR = 3_600_000;
const age = (t: TicketLike, now: number) => { const c = Date.parse(t.createdAt); return Number.isFinite(c) ? now - c : NaN; };
const isOpen = (t: TicketLike) => String(t.status ?? "open") !== "resolved";

export function matchView(t: TicketLike, view: SmartView, isOverdue: (t: TicketLike) => boolean, now = Date.now()): boolean {
  switch (view) {
    case "all": return true;
    case "overdue": return isOpen(t) && isOverdue(t);
    case "urgent": return isOpen(t) && t.priority === "urgent";
    case "stale": return isOpen(t) && age(t, now) > 72 * HOUR;
    case "today": return age(t, now) < 24 * HOUR && age(t, now) >= 0;
  }
}

export function viewCounts<T extends TicketLike>(tickets: T[], isOverdue: (t: TicketLike) => boolean, now = Date.now()): Record<SmartView, number> {
  const out: Record<SmartView, number> = { all: tickets.length, overdue: 0, urgent: 0, stale: 0, today: 0 };
  for (const t of tickets) for (const v of ["overdue", "urgent", "stale", "today"] as const) if (matchView(t, v, isOverdue, now)) out[v] += 1;
  return out;
}

export function ticketStats(tickets: TicketLike[], now = Date.now()) {
  const open = tickets.filter(isOpen);
  const ages = open.map((t) => age(t, now)).filter((n) => Number.isFinite(n) && n >= 0);
  return {
    open: open.length,
    avgOpenAgeHours: ages.length ? Math.round(ages.reduce((a, b) => a + b, 0) / ages.length / HOUR) : 0,
    oldestOpenAgeHours: ages.length ? Math.round(Math.max(...ages) / HOUR) : 0,
    createdLast24h: tickets.filter((t) => age(t, now) >= 0 && age(t, now) < 24 * HOUR).length,
    resolved: tickets.length - open.length,
  };
}

/** "3h", "2d 4h" */
export function formatHours(h: number): string {
  if (h < 24) return `${h}h`;
  return `${Math.floor(h / 24)}d ${h % 24}h`;
}
