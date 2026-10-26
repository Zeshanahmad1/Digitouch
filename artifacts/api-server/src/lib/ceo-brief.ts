/** Plain-language daily brief for the CEO. Pure: the route gathers the numbers, this decides what to say. */
const DAY = 86_400_000;
const ms = (iso: unknown): number | null => { const t = Date.parse(String(iso ?? "")); return Number.isFinite(t) ? t : null; };

export type BriefTicket = { open: boolean; priority: string; dueAt: string | null; createdAt: string; resolvedAt: string | null; assigned: boolean; score: number | null; ratedAt: string | null };
export type BriefInput = {
  tickets: BriefTicket[];
  firingP1: number; firingP2: number;
  nodesDown: number; nodesDegraded: number;
  poorRoutes: string[];
  onDuty: number;
  pending: { appRequests: number; shares: number; escalations: number };
};
export type Level = "good" | "watch" | "problem";
export type Brief = {
  verdict: Level; headline: string;
  cards: Array<{ key: string; label: string; value: string; note: string; level: Level }>;
  attention: Array<{ level: Level; text: string }>;
  decisions: BriefInput["pending"];
  week: { created: number; createdPrev: number; resolved: number; resolvedPrev: number; rating: number | null; ratingPrev: number | null; ratings: number };
};

const avg = (xs: number[]) => (xs.length ? Math.round((xs.reduce((s, n) => s + n, 0) / xs.length) * 10) / 10 : null);
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

export function buildBrief(input: BriefInput, now: number): Brief {
  const open = input.tickets.filter((t) => t.open);
  const overdue = open.filter((t) => { const d = ms(t.dueAt); return d !== null && d < now; });
  const urgent = open.filter((t) => t.priority === "urgent" || t.priority === "high");
  const unassigned = open.filter((t) => !t.assigned);
  const oldDays = open.filter((t) => { const c = ms(t.createdAt); return c !== null && now - c > 2 * DAY; }).length;
  const inWin = (iso: string | null, from: number, to: number) => { const t = ms(iso); return t !== null && t >= from && t < to; };
  const w0 = now - 7 * DAY, w1 = now - 14 * DAY;
  const created = input.tickets.filter((t) => inWin(t.createdAt, w0, now + 1)).length;
  const createdPrev = input.tickets.filter((t) => inWin(t.createdAt, w1, w0)).length;
  const resolved = input.tickets.filter((t) => !t.open && inWin(t.resolvedAt, w0, now + 1)).length;
  const resolvedPrev = input.tickets.filter((t) => !t.open && inWin(t.resolvedAt, w1, w0)).length;
  const rate = (from: number, to: number) => input.tickets.filter((t) => t.score && inWin(t.ratedAt, from, to)).map((t) => t.score as number);
  const cur = rate(w0, now + 1), prev = rate(w1, w0);
  const rating = avg(cur);

  const attention: Brief["attention"] = [];
  if (input.firingP1) attention.push({ level: "problem", text: `${plural(input.firingP1, "critical alarm")} firing right now (P1).` });
  if (input.nodesDown) attention.push({ level: "problem", text: `${plural(input.nodesDown, "gateway or device")} down.` });
  for (const r of input.poorRoutes.slice(0, 3)) attention.push({ level: "watch", text: `Route ${r} has had repeated problems this week.` });
  if (overdue.length) attention.push({ level: overdue.length >= 5 ? "problem" : "watch", text: `${plural(overdue.length, "ticket")} past the promised time.` });
  if (input.firingP2) attention.push({ level: "watch", text: `${plural(input.firingP2, "major alarm")} firing (P2).` });
  if (input.nodesDegraded) attention.push({ level: "watch", text: `${plural(input.nodesDegraded, "gateway or device")} slow or unstable.` });
  if (unassigned.length) attention.push({ level: "watch", text: `${plural(unassigned.length, "open ticket")} with no owner.` });
  if (oldDays) attention.push({ level: "watch", text: `${plural(oldDays, "ticket")} open for more than 2 days.` });
  if (rating !== null && cur.length >= 3 && rating < 4) attention.push({ level: "watch", text: `Customers rated us ${rating} out of 5 this week (${cur.length} ratings).` });
  if (input.onDuty === 0) attention.push({ level: "problem", text: "Nobody is on duty right now." });
  attention.sort((a, b) => Number(b.level === "problem") - Number(a.level === "problem"));

  const verdict: Level = attention.some((a) => a.level === "problem") ? "problem" : attention.length ? "watch" : "good";
  const headline = verdict === "good" ? "All good. Nothing needs your attention right now." : verdict === "watch" ? "Mostly fine. A few things need watching." : "Needs attention now.";
  const lvl = (bad: boolean, warn: boolean): Level => (bad ? "problem" : warn ? "watch" : "good");
  const cards: Brief["cards"] = [
    { key: "service", label: "Service", value: input.firingP1 || input.nodesDown ? "Problem" : input.firingP2 || input.nodesDegraded ? "Watch" : "Healthy", note: `${input.firingP1} critical · ${input.firingP2} major alarms`, level: lvl(Boolean(input.firingP1 || input.nodesDown), Boolean(input.firingP2 || input.nodesDegraded)) },
    { key: "tickets", label: "Open tickets", value: String(open.length), note: `${urgent.length} urgent or high · ${overdue.length} late`, level: lvl(overdue.length >= 5, overdue.length > 0) },
    { key: "team", label: "On duty now", value: String(input.onDuty), note: `${unassigned.length} tickets without an owner`, level: lvl(input.onDuty === 0, unassigned.length > 0) },
    { key: "customers", label: "Customer rating (7 days)", value: rating === null ? "—" : `${rating} / 5`, note: cur.length ? `${plural(cur.length, "rating")}` : "No ratings yet", level: lvl(false, rating !== null && cur.length >= 3 && rating < 4) },
  ];
  return { verdict, headline, cards, attention: attention.slice(0, 8), decisions: input.pending, week: { created, createdPrev, resolved, resolvedPrev, rating, ratingPrev: avg(prev), ratings: cur.length } };
}
