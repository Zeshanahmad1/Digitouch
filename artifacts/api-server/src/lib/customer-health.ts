/**
 * Customer Health for the CEO and Director Operations: every customer company gets a score from 0 to 100 and a colour,
 * worked out only from real ticket data (no guessing). Pure: the route gathers the rows, this decides what to say.
 *
 *   100 at the start, then points are taken off:
 *     late tickets          -10 each (at most -35)     urgent or high priority still open   -8 each (at most -20)
 *     escalations           -5 each (at most -15)      busy month: more than 5 tickets in 30 days, -1.5 each extra (at most -15)
 *     customer rating       below 4 out of 5 with at least 2 ratings: -10 per missing point (at most -20)
 *   green 80 and above, amber 60 to 79, red below 60.
 */
const DAY = 86_400_000;
const ms = (iso: unknown): number | null => { const t = Date.parse(String(iso ?? "")); return Number.isFinite(t) ? t : null; };

export type HealthTicket = { company: string; open: boolean; priority: string; dueAt: string | null; createdAt: string; escalationCount: number; score: number | null; ratedAt: string | null };
export type Grade = "green" | "amber" | "red";
export type CustomerHealth = {
  company: string; score: number; grade: Grade; open: number; late: number; urgent: number; escalations: number; last30: number; rating: number | null; ratings: number; reasons: string[];
};

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
export const gradeOf = (score: number): Grade => (score >= 80 ? "green" : score >= 60 ? "amber" : "red");

export function customerHealth(tickets: HealthTicket[], now: number, max = 100): CustomerHealth[] {
  const byCompany = new Map<string, { name: string; rows: HealthTicket[] }>();
  for (const t of tickets) {
    const name = String(t.company ?? "").replace(/\s+/g, " ").trim();
    if (!name) continue;
    const key = name.toLowerCase();
    const g = byCompany.get(key) ?? { name, rows: [] };
    g.rows.push(t);
    byCompany.set(key, g);
  }
  const out: CustomerHealth[] = [];
  for (const { name, rows } of byCompany.values()) {
    const open = rows.filter((t) => t.open);
    const late = open.filter((t) => { const d = ms(t.dueAt); return d !== null && d < now; }).length;
    const urgent = open.filter((t) => t.priority === "urgent" || t.priority === "high").length;
    const escalations = rows.filter((t) => t.open || (ms(t.createdAt) ?? 0) > now - 30 * DAY).reduce((s, t) => s + (t.escalationCount > 0 ? t.escalationCount : 0), 0);
    const last30 = rows.filter((t) => { const c = ms(t.createdAt); return c !== null && c > now - 30 * DAY; }).length;
    const scores = rows.filter((t) => t.score && (ms(t.ratedAt) ?? 0) > now - 30 * DAY).map((t) => t.score as number);
    const rating = scores.length ? Math.round((scores.reduce((s, n) => s + n, 0) / scores.length) * 10) / 10 : null;

    let score = 100;
    const reasons: string[] = [];
    if (late) { score -= Math.min(35, late * 10); reasons.push(`${plural(late, "ticket")} past the promised time`); }
    if (urgent) { score -= Math.min(20, urgent * 8); reasons.push(`${plural(urgent, "urgent or high ticket")} still open`); }
    if (escalations) { score -= Math.min(15, escalations * 5); reasons.push(`${plural(escalations, "escalation")}`); }
    if (last30 > 5) { score -= Math.min(15, (last30 - 5) * 1.5); reasons.push(`${last30} tickets in 30 days`); }
    if (rating !== null && scores.length >= 2 && rating < 4) { score -= Math.min(20, (4 - rating) * 10); reasons.push(`rated us ${rating} out of 5`); }
    score = Math.max(0, Math.round(score));
    out.push({ company: name, score, grade: gradeOf(score), open: open.length, late, urgent, escalations, last30, rating, ratings: scores.length, reasons });
  }
  const rank: Record<Grade, number> = { red: 0, amber: 1, green: 2 };
  return out.sort((a, b) => rank[a.grade] - rank[b.grade] || a.score - b.score || b.open - a.open || a.company.localeCompare(b.company)).slice(0, max);
}
