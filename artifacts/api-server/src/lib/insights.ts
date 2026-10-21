/** Period-over-period ticket insights. Pure: takes plain ticket facts, returns numbers for the Insights page. */
export type InsightTicket = { createdAt: string; priority: string; category: string; requester: string; open: boolean; dueAt: string | null; kind: string };

export type Counted = { name: string; count: number };
export type Insights = {
  days: number;
  current: { created: number; urgent: number; stillOpen: number; overdue: number };
  previous: { created: number; urgent: number };
  change: { created: number | null; urgent: number | null };
  daily: Array<{ day: string; count: number }>;
  topCategories: Counted[];
  repeatRequesters: Counted[];
};

const DAY = 86_400_000;
const isUrgent = (p: string) => ["urgent", "high"].includes(String(p).toLowerCase());

/** Percent change, or null when there is no earlier figure to compare with. */
export function pctChange(now: number, before: number): number | null {
  if (before <= 0) return null;
  return Math.round(((now - before) / before) * 100);
}

function top(map: Map<string, number>, limit: number, min = 1): Counted[] {
  return [...map.entries()].filter(([, c]) => c >= min).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, limit).map(([name, count]) => ({ name, count }));
}

export function buildInsights(tickets: InsightTicket[], days: number, now: number): Insights {
  const d = Math.min(90, Math.max(1, Math.round(days) || 7));
  const from = now - d * DAY;
  const prevFrom = from - d * DAY;
  const cur = tickets.filter((t) => { const x = Date.parse(t.createdAt); return x >= from && x <= now; });
  const prev = tickets.filter((t) => { const x = Date.parse(t.createdAt); return x >= prevFrom && x < from; });
  const cats = new Map<string, number>();
  const who = new Map<string, number>();
  const perDay = new Map<string, number>();
  for (let i = d - 1; i >= 0; i--) perDay.set(new Date(now - i * DAY).toISOString().slice(0, 10), 0);
  for (const t of cur) {
    const c = (t.category || "Uncategorised").trim() || "Uncategorised";
    cats.set(c, (cats.get(c) ?? 0) + 1);
    const r = (t.requester || "").trim();
    if (r) who.set(r, (who.get(r) ?? 0) + 1);
    const k = new Date(t.createdAt).toISOString().slice(0, 10);
    if (perDay.has(k)) perDay.set(k, (perDay.get(k) ?? 0) + 1);
  }
  const created = cur.length;
  const urgent = cur.filter((t) => isUrgent(t.priority)).length;
  return {
    days: d,
    current: { created, urgent, stillOpen: cur.filter((t) => t.open).length, overdue: tickets.filter((t) => t.open && t.dueAt && Date.parse(t.dueAt) < now).length },
    previous: { created: prev.length, urgent: prev.filter((t) => isUrgent(t.priority)).length },
    change: { created: pctChange(created, prev.length), urgent: pctChange(urgent, prev.filter((t) => isUrgent(t.priority)).length) },
    daily: [...perDay.entries()].map(([day, count]) => ({ day, count })),
    topCategories: top(cats, 6),
    repeatRequesters: top(who, 6, 3),
  };
}
