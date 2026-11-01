/**
 * Employee Performance Intelligence (Phase 1): pure scoring helpers. No database, no Express, so they can be tested alone.
 *
 * Principles
 *  - Every number comes from a real record (tickets, complaints, tasks, customer ratings). Nothing is estimated or invented.
 *  - A KPI needs a minimum number of real records. Below that it is "insufficient evidence": no score, and it is left out of the total.
 *  - The overall score exists only when the KPIs that have enough evidence cover at least half of the track's weight. Otherwise it is null.
 *  - Scoring is role-specific: NOC agents are compared inside their own level; managers are scored on their team's outcomes.
 *  - Scores are computed on demand and never stored; a saved review keeps its own evidence snapshot (see routes/performance.ts).
 */

export type TicketEv = {
  ref: string;
  assigneeId: number | null;
  resolvedById: number | null;
  open: boolean;
  createdAt: string;
  dueAt: string | null;
  resolvedAt: string | null;
  escalationCount: number;
  csat: number | null;
};
export type TaskEv = { id: number; ownerId: number | null; status: string; dueAt: string | null; completedAt: string | null; createdAt: string };
export type Person = { id: number; name: string; role: string; levelKey: string | null; managerId: number | null; designation: string; active: boolean };

export type Track = "noc_agent" | "manager" | "unscored";
export type KpiKey = "sla" | "quality" | "throughput" | "tasks" | "escalation" | "team_sla" | "team_quality" | "team_backlog";
export type Kpi = {
  key: KpiKey; label: string; weight: number;
  value: number | null; unit: string; score: number | null;
  sample: number; minSample: number; how: string; note: string;
};
export type Band = "strong" | "on_track" | "needs_support" | "insufficient_evidence" | "not_scored";
export type Scorecard = {
  track: Track; score: number | null; band: Band; coverage: number; kpis: Kpi[];
  resolved: number; openAssigned: number; openOverdue: number;
};

const HOUR = 3_600_000;
const t = (v: string | null | undefined) => (v ? Date.parse(v) : NaN);
const round = (n: number, d = 0) => { const f = 10 ** d; return Math.round(n * f) / f; };
const clamp = (n: number) => Math.max(0, Math.min(100, n));

/** Roles that get a computed score. CEO, Director Operations, Cloud Administrator and read-only members are never auto-scored. */
export const trackFor = (role: string): Track => (role === "member" ? "noc_agent" : role === "admin" || role === "super_admin" ? "manager" : "unscored");

export const MIN = { sla: 5, quality: 3, throughput: 3 /* cohort size */, tasks: 3, escalation: 5, teamSla: 5, teamQuality: 3, teamBacklog: 5 } as const;
export const WEIGHTS: Record<Exclude<Track, "unscored">, Partial<Record<KpiKey, number>>> = {
  noc_agent: { sla: 35, quality: 25, throughput: 20, tasks: 10, escalation: 10 },
  manager: { team_sla: 35, team_quality: 20, team_backlog: 25, tasks: 20 },
};

/* ------------------------------ windows ------------------------------ */
/** "YYYY-MM" keys for the last `n` calendar months (UTC), oldest first, ending with the month of `now`. */
export function monthKeys(n: number, now: number): string[] {
  const d = new Date(now);
  const out: string[] = [];
  for (let i = n - 1; i >= 0; i--) {
    const m = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() - i, 1));
    out.push(`${m.getUTCFullYear()}-${String(m.getUTCMonth() + 1).padStart(2, "0")}`);
  }
  return out;
}
export const monthOf = (iso: string | null | undefined): string => { const ms = t(iso); return Number.isFinite(ms) ? new Date(ms).toISOString().slice(0, 7) : ""; };
export const windowStart = (months: string[]) => Date.parse(`${months[0]}-01T00:00:00Z`);
export const clampMonths = (v: unknown): number => { const n = Math.floor(Number(v)); return Number.isFinite(n) ? Math.max(1, Math.min(12, n)) : 12; };

/* ------------------------------ raw tallies ------------------------------ */
const owner = (x: TicketEv) => x.resolvedById ?? x.assigneeId;

/** Tickets a person closed in the window (credited to whoever resolved it, else the assignee). */
export const resolvedBy = (tickets: TicketEv[], ids: Set<number>, from: number, to: number) =>
  tickets.filter((x) => !x.open && x.resolvedAt && owner(x) !== null && ids.has(owner(x)!) && t(x.resolvedAt) >= from && t(x.resolvedAt) <= to);

export function slaTally(list: TicketEv[]) {
  const due = list.filter((x) => x.dueAt && Number.isFinite(t(x.dueAt)));
  const onTime = due.filter((x) => t(x.resolvedAt) <= t(x.dueAt)).length;
  return { total: due.length, onTime };
}
export function csatTally(list: TicketEv[]) {
  const rated = list.filter((x) => x.csat !== null && x.csat >= 1 && x.csat <= 5);
  const avg = rated.length ? rated.reduce((a, b) => a + (b.csat as number), 0) / rated.length : null;
  return { count: rated.length, avg: avg === null ? null : round(avg, 2) };
}
export function taskTally(list: TaskEv[], from: number, to: number, now: number) {
  let done = 0, onTime = 0, overdueOpen = 0, withDue = 0;
  for (const k of list) {
    const due = t(k.dueAt);
    if (k.status === "done" && k.completedAt) {
      const c = t(k.completedAt);
      if (!(c >= from && c <= to)) continue;
      done += 1;
      if (Number.isFinite(due)) { withDue += 1; if (c <= due) onTime += 1; }
    } else if (k.status !== "done" && Number.isFinite(due) && due < now && due >= from) {
      overdueOpen += 1; withDue += 1;
    }
  }
  return { done, onTime, overdueOpen, withDue };
}

const kpi = (key: KpiKey, label: string, weight: number, minSample: number, how: string): Kpi =>
  ({ key, label, weight, value: null, unit: "", score: null, sample: 0, minSample, how, note: "" });
const settle = (k: Kpi, sample: number, value: number | null, score: number | null, unit: string, note = ""): Kpi => {
  const enough = sample >= k.minSample && value !== null && score !== null;
  return { ...k, sample, value: value === null ? null : round(value, 2), unit, score: enough ? round(clamp(score as number)) : null, note: enough ? note : `Insufficient evidence: ${sample} of ${k.minSample} records needed.` };
};

/** Median of a list of numbers; null when empty. */
export const median = (xs: number[]): number | null => {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b); const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m]! : (s[m - 1]! + s[m]!) / 2;
};

export type Cohort = { key: string; resolvedCounts: number[] };

export type ScoreInput = {
  person: Person; people: Person[]; tickets: TicketEv[]; tasks: TaskEv[];
  from: number; to: number; now: number; cohort: Cohort;
};

/** Open tickets assigned to a set of people that are already past their SLA due time. */
const openOverdue = (tickets: TicketEv[], ids: Set<number>, now: number) =>
  tickets.filter((x) => x.open && x.assigneeId !== null && ids.has(x.assigneeId) && x.dueAt && t(x.dueAt) < now);

export function scorecard(i: ScoreInput): Scorecard {
  const { person, tickets, tasks, from, to, now } = i;
  const track = trackFor(person.role);
  const selfIds = new Set([person.id]);
  const mine = resolvedBy(tickets, selfIds, from, to);
  const myOpen = tickets.filter((x) => x.open && x.assigneeId === person.id);
  const myOverdue = openOverdue(tickets, selfIds, now);
  const base = { resolved: mine.length, openAssigned: myOpen.length, openOverdue: myOverdue.length };
  if (track === "unscored") return { track, score: null, band: "not_scored", coverage: 0, kpis: [], ...base };

  const myTasks = taskTally(tasks.filter((k) => k.ownerId === person.id), from, to, now);
  const taskKpi = (() => {
    const k = kpi("tasks", "Task discipline", WEIGHTS[track].tasks ?? 0, MIN.tasks, "Tasks finished by their due date ÷ tasks that had a due date (finished in the window, or still open and overdue).");
    return settle(k, myTasks.withDue, myTasks.withDue ? (myTasks.onTime / myTasks.withDue) * 100 : null, myTasks.withDue ? (myTasks.onTime / myTasks.withDue) * 100 : null, "%",
      `${myTasks.onTime} on time, ${myTasks.done} done, ${myTasks.overdueOpen} still overdue.`);
  })();

  let kpis: Kpi[];
  if (track === "noc_agent") {
    const sla = slaTally(mine); const cs = csatTally(mine);
    const med = median(i.cohort.resolvedCounts);
    const esc = mine.filter((x) => x.escalationCount > 0).length;
    kpis = [
      settle(kpi("sla", "SLA compliance", WEIGHTS.noc_agent.sla!, MIN.sla, "Tickets resolved on or before their SLA due time ÷ resolved tickets that have a due time. Score = the percentage."),
        sla.total, sla.total ? (sla.onTime / sla.total) * 100 : null, sla.total ? (sla.onTime / sla.total) * 100 : null, "%", `${sla.onTime} of ${sla.total} on time.`),
      settle(kpi("quality", "Customer rating", WEIGHTS.noc_agent.quality!, MIN.quality, "Average customer rating (1–5) on tickets they resolved. Score = (average − 1) ÷ 4 × 100."),
        cs.count, cs.avg, cs.avg === null ? null : ((cs.avg - 1) / 4) * 100, " / 5", `${cs.count} customer ratings.`),
      settle(kpi("throughput", "Resolved volume (vs. same level)", WEIGHTS.noc_agent.throughput!, MIN.throughput, "Tickets resolved compared with the median of the same NOC level. Matching the median scores 80; 125% of it or more scores 100."),
        i.cohort.resolvedCounts.length, mine.length, med && med > 0 ? (mine.length / med) * 80 : null, " tickets",
        med === null ? "" : `Level median: ${round(med, 1)}; cohort of ${i.cohort.resolvedCounts.length}.`),
      taskKpi,
      settle(kpi("escalation", "Escalation rate", WEIGHTS.noc_agent.escalation!, MIN.escalation, "Share of resolved tickets that were escalated at least once. Score = 100 − rate. Low weight: escalating correctly is part of the job."),
        mine.length, mine.length ? (esc / mine.length) * 100 : null, mine.length ? 100 - (esc / mine.length) * 100 : null, "%", `${esc} of ${mine.length} escalated.`),
    ];
  } else {
    const team = i.people.filter((p) => p.managerId === person.id && trackFor(p.role) !== "unscored");
    const ids = new Set(team.map((p) => p.id));
    const teamRes = ids.size ? resolvedBy(tickets, ids, from, to) : [];
    const sla = slaTally(teamRes); const cs = csatTally(teamRes);
    const teamOpen = tickets.filter((x) => x.open && x.assigneeId !== null && ids.has(x.assigneeId));
    const teamOver = ids.size ? openOverdue(tickets, ids, now) : [];
    const noTeam = ids.size === 0 ? "No direct reports are assigned to this manager." : "";
    kpis = [
      settle(kpi("team_sla", "Team SLA compliance", WEIGHTS.manager.team_sla!, MIN.teamSla, "Team tickets resolved on or before their SLA due time ÷ team resolved tickets that have a due time."),
        sla.total, sla.total ? (sla.onTime / sla.total) * 100 : null, sla.total ? (sla.onTime / sla.total) * 100 : null, "%", noTeam || `${sla.onTime} of ${sla.total} on time across ${ids.size} direct reports.`),
      settle(kpi("team_quality", "Team customer rating", WEIGHTS.manager.team_quality!, MIN.teamQuality, "Average customer rating (1–5) on tickets their direct reports resolved. Score = (average − 1) ÷ 4 × 100."),
        cs.count, cs.avg, cs.avg === null ? null : ((cs.avg - 1) / 4) * 100, " / 5", noTeam || `${cs.count} customer ratings.`),
      settle(kpi("team_backlog", "Team backlog health", WEIGHTS.manager.team_backlog!, MIN.teamBacklog, "Share of the team's open tickets that are NOT past their SLA due time. Needs at least 5 open team tickets."),
        teamOpen.length, teamOpen.length ? ((teamOpen.length - teamOver.length) / teamOpen.length) * 100 : null, teamOpen.length ? ((teamOpen.length - teamOver.length) / teamOpen.length) * 100 : null, "%",
        noTeam || `${teamOver.length} of ${teamOpen.length} open team tickets are overdue.`),
      taskKpi,
    ];
  }

  const total = kpis.reduce((a, k) => a + k.weight, 0);
  const have = kpis.filter((k) => k.score !== null);
  const covered = have.reduce((a, k) => a + k.weight, 0);
  const coverage = total ? round((covered / total) * 100) : 0;
  const score = coverage >= 50 ? round(have.reduce((a, k) => a + (k.score as number) * k.weight, 0) / covered) : null;
  const band: Band = score === null ? "insufficient_evidence" : score >= 85 ? "strong" : score >= 70 ? "on_track" : "needs_support";
  return { track, score, band, coverage, kpis, ...base };
}

/** Cohort key: people are compared inside the same NOC level (or the same role when they have no level). */
export const cohortKey = (p: Person) => (trackFor(p.role) === "manager" ? `role:${p.role}` : `level:${p.levelKey ?? "none"}`);

export function buildCohorts(people: Person[], tickets: TicketEv[], from: number, to: number): Map<string, Cohort> {
  const map = new Map<string, Cohort>();
  for (const p of people) {
    if (trackFor(p.role) !== "noc_agent") continue;
    const key = cohortKey(p);
    const c = map.get(key) ?? { key, resolvedCounts: [] };
    // Only people who are active or who actually resolved something count toward the peer median.
    const n = resolvedBy(tickets, new Set([p.id]), from, to).length;
    if (p.active || n > 0) c.resolvedCounts.push(n);
    map.set(key, c);
  }
  return map;
}

/* ------------------------------ monthly trend ------------------------------ */
export type MonthPoint = { month: string; resolved: number; slaPct: number | null; slaSample: number; csatAvg: number | null; csatCount: number; tasksDone: number };

/** Month-by-month real figures for one person (NOC agents: own tickets; managers: their team's tickets). Months without evidence stay null, never 0. */
export function monthly(person: Person, people: Person[], tickets: TicketEv[], tasks: TaskEv[], months: string[]): MonthPoint[] {
  const ids = trackFor(person.role) === "manager"
    ? new Set(people.filter((p) => p.managerId === person.id).map((p) => p.id))
    : new Set([person.id]);
  return months.map((m) => {
    const from = Date.parse(`${m}-01T00:00:00Z`);
    const next = new Date(from); next.setUTCMonth(next.getUTCMonth() + 1);
    const res = ids.size ? resolvedBy(tickets, ids, from, next.getTime() - 1) : [];
    const sla = slaTally(res); const cs = csatTally(res);
    const done = tasks.filter((k) => k.ownerId === person.id && k.status === "done" && k.completedAt && monthOf(k.completedAt) === m).length;
    return { month: m, resolved: res.length, slaPct: sla.total ? round((sla.onTime / sla.total) * 100) : null, slaSample: sla.total, csatAvg: cs.avg, csatCount: cs.count, tasksDone: done };
  });
}

/* ------------------------------ reviews ------------------------------ */
export type ReviewInput = { employeeId: number; period: string; rating: number; summary: string; strengths: string; improvements: string; supersedes: number | null; reason: string };
const clean = (v: unknown, max: number) => String(v ?? "").replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim().slice(0, max);

export function validateReview(body: unknown): { ok: true; value: ReviewInput } | { ok: false; error: string } {
  const b = (body && typeof body === "object" ? body : {}) as Record<string, unknown>;
  const employeeId = Number(b.employeeId);
  if (!Number.isInteger(employeeId) || employeeId <= 0) return { ok: false, error: "Choose the employee being reviewed." };
  const period = clean(b.period, 7);
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(period)) return { ok: false, error: "The review period must be a month, like 2026-10." };
  const rating = Number(b.rating);
  if (!Number.isInteger(rating) || rating < 1 || rating > 5) return { ok: false, error: "The rating must be a whole number from 1 to 5." };
  const summary = clean(b.summary, 2000);
  if (summary.length < 10) return { ok: false, error: "Write a short summary of at least 10 characters that explains the rating." };
  const sup = b.supersedes === null || b.supersedes === undefined || b.supersedes === "" ? null : Number(b.supersedes);
  if (sup !== null && (!Number.isInteger(sup) || sup <= 0)) return { ok: false, error: "The review being replaced is not valid." };
  const reason = clean(b.reason, 500);
  if (sup !== null && reason.length < 5) return { ok: false, error: "Explain why this replaces the earlier review. The earlier review stays in the history." };
  return { ok: true, value: { employeeId, period, rating, summary, strengths: clean(b.strengths, 1000), improvements: clean(b.improvements, 1000), supersedes: sup, reason } };
}

/** Who may write a review about whom. Nobody reviews themselves; the Director and the HR Manager cannot review the CEO, a Director or the Cloud Administrator. */
export function mayReview(reviewerRole: string, reviewerId: number, subjectRole: string, subjectId: number): { ok: true } | { ok: false; reason: string } {
  if (reviewerRole !== "ceo" && reviewerRole !== "director" && reviewerRole !== "hr_manager") return { ok: false, reason: "Only the CEO, Director Operations and HR Manager can record performance reviews." };
  if (reviewerId === subjectId) return { ok: false, reason: "You cannot review yourself." };
  if (reviewerRole !== "ceo" && (subjectRole === "ceo" || subjectRole === "superadmin" || subjectRole === "director")) return { ok: false, reason: "Only the CEO can review the CEO, a Director or the Cloud Administrator." };
  if (subjectRole === "superadmin" || subjectRole === "read_only_member") return { ok: false, reason: "This account type is not part of performance reviews." };
  return { ok: true };
}

export type ReviewRow = { id: number; supersedes: number | null; createdAt: string };
/** The current version of each chain is the one nobody has replaced. Old versions are never changed or deleted. */
export function markCurrent<T extends ReviewRow>(list: T[]): Array<T & { current: boolean; version: number }> {
  const replaced = new Set(list.map((r) => r.supersedes).filter((x): x is number => x !== null));
  const byId = new Map(list.map((r) => [r.id, r]));
  const depth = (r: ReviewRow): number => { let n = 1, cur = r, guard = 0; while (cur.supersedes !== null && byId.has(cur.supersedes) && guard++ < 100) { cur = byId.get(cur.supersedes)!; n++; } return n; };
  return list.map((r) => ({ ...r, current: !replaced.has(r.id), version: depth(r) }));
}
