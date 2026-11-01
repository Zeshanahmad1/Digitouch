/**
 * Confidential CEO Bonus Management (Phase 2): pure helpers. No database, no Express, so they can be tested alone.
 *
 * Confidentiality model
 *  - Only the role "ceo" may touch bonus data. There is no grant mechanism: Director Operations, HR, Finance, Cloud Administrator,
 *    Super Admin, Admin and employees get nothing automatically.
 *  - Every data-access helper starts with assertCeo(). The bonus entities below are referenced ONLY by this file and routes/bonus.ts
 *    (a contract test fails the build of the release if any other file mentions them).
 *  - The module never sends notifications, e-mails, realtime events or general activity entries, so nobody else is ever told about a bonus.
 *
 * Integrity model
 *  - Nothing is overwritten. Budgets and rules are versioned (the newest version is current, older ones stay in the history).
 *    Awards are immutable; their life (proposed, approved, rejected, paid, cancelled) is an append-only list of events.
 *  - The system only SUGGESTS from real performance evidence. A person (the CEO) proposes, then approves, in separate steps with a reason.
 *  - Money is stored as whole minor units (cents) so there is no floating-point drift.
 */
export const BONUS_ENTITIES = {
  budget: "bonus-budget",
  rule: "bonus-rule",
  award: "bonus-award",
  event: "bonus-event",
  audit: "bonus-audit",
} as const;

export type Actor = { id: number; name: string; role: string };

export class BonusAccessError extends Error {
  constructor() { super("Not found"); this.name = "BonusAccessError"; }
}
/** The single authorisation rule for bonus data: the CEO, nobody else. */
export function assertCeo(actor: Actor | null | undefined): asserts actor is Actor {
  if (!actor || actor.role !== "ceo" || !Number.isInteger(actor.id) || actor.id <= 0) throw new BonusAccessError();
}

const clean = (v: unknown, max: number) => String(v ?? "").replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim().slice(0, max);
type Res<T> = { ok: true; value: T } | { ok: false; error: string };
const fail = (error: string): { ok: false; error: string } => ({ ok: false, error });

/* ------------------------------ money ------------------------------ */
export const MAX_MINOR = 100_000_000_000; // 1,000,000,000.00
/** Accepts a number or numeric string with at most 2 decimals; returns whole minor units, or null. */
export function toMinor(v: unknown): number | null {
  const n = typeof v === "string" ? Number(v.trim()) : typeof v === "number" ? v : NaN;
  if (!Number.isFinite(n) || n <= 0) return null;
  const minor = Math.round(n * 100);
  if (Math.abs(minor - n * 100) > 1e-6 || minor <= 0 || minor > MAX_MINOR) return null;
  return minor;
}
export const fromMinor = (m: number) => m / 100;
export const fmtMinor = (m: number, currency: string) => `${currency} ${fromMinor(m).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
export const validCurrency = (v: unknown): string | null => { const c = clean(v, 3).toUpperCase(); return /^[A-Z]{3}$/.test(c) ? c : null; };

/* ------------------------------ periods ------------------------------ */
export type Cadence = "monthly" | "annual";
export const cadenceOf = (period: string): Cadence | null => (/^\d{4}-(0[1-9]|1[0-2])$/.test(period) ? "monthly" : /^\d{4}$/.test(period) ? "annual" : null);
export const yearOf = (period: string) => period.slice(0, 4);
export function validPeriod(v: unknown): string | null {
  const p = clean(v, 7); const c = cadenceOf(p);
  if (!c) return null;
  const y = Number(yearOf(p));
  return y >= 2000 && y <= 2100 ? p : null;
}
/** Evidence window for a period: the whole month or year, cut off at `now`. `started` is false for a period that has not begun. */
export function periodWindow(period: string, now: number): { from: number; to: number; started: boolean } {
  const c = cadenceOf(period);
  const y = Number(yearOf(period));
  const from = c === "annual" ? Date.UTC(y, 0, 1) : Date.UTC(y, Number(period.slice(5, 7)) - 1, 1);
  const end = (c === "annual" ? Date.UTC(y + 1, 0, 1) : Date.UTC(y, Number(period.slice(5, 7)), 1)) - 1;
  return { from, to: Math.min(end, now), started: from <= now };
}

export function validatePeriodOnly(body: unknown): Res<{ period: string }> {
  const b = (body && typeof body === "object" ? body : {}) as Record<string, unknown>;
  const period = validPeriod(b.period);
  return period ? { ok: true, value: { period } } : fail("The period must be a month (2026-10) or a year (2026).");
}

/* ------------------------------ budgets ------------------------------ */
export type BudgetIn = { scope: Cadence; period: string; amountMinor: number; currency: string; note: string };
export function validateBudget(body: unknown): Res<BudgetIn> {
  const b = (body && typeof body === "object" ? body : {}) as Record<string, unknown>;
  const period = validPeriod(b.period);
  if (!period) return fail("The budget period must be a month (2026-10) or a year (2026).");
  const amountMinor = toMinor(b.amount);
  if (amountMinor === null) return fail("Enter a budget amount greater than zero, with at most 2 decimals.");
  const currency = validCurrency(b.currency);
  if (!currency) return fail("Enter a 3-letter currency code, like USD.");
  return { ok: true, value: { scope: cadenceOf(period)!, period, amountMinor, currency, note: clean(b.note, 300) } };
}

/* ------------------------------ rules ------------------------------ */
export type Tier = { minScore: number; amountMinor: number };
export type RuleIn = { ruleKey: number | null; name: string; cadence: Cadence; currency: string; tiers: Tier[]; active: boolean; note: string };
export function validateRule(body: unknown): Res<RuleIn> {
  const b = (body && typeof body === "object" ? body : {}) as Record<string, unknown>;
  const name = clean(b.name, 80);
  if (name.length < 2) return fail("Give the rule a name.");
  const cadence = clean(b.cadence, 10);
  if (cadence !== "monthly" && cadence !== "annual") return fail("A rule runs either monthly or annually.");
  const currency = validCurrency(b.currency);
  if (!currency) return fail("Enter a 3-letter currency code, like USD.");
  if (!Array.isArray(b.tiers) || b.tiers.length < 1 || b.tiers.length > 6) return fail("Add between 1 and 6 threshold tiers.");
  const tiers: Tier[] = [];
  for (const t of b.tiers) {
    const o = (t && typeof t === "object" ? t : {}) as Record<string, unknown>;
    const minScore = Number(o.minScore);
    if (!Number.isFinite(minScore) || minScore < 0 || minScore > 100) return fail("Each threshold must be a score from 0 to 100.");
    const amountMinor = toMinor(o.amount);
    if (amountMinor === null) return fail("Each tier needs an amount greater than zero, with at most 2 decimals.");
    tiers.push({ minScore: Math.round(minScore * 100) / 100, amountMinor });
  }
  if (new Set(tiers.map((t) => t.minScore)).size !== tiers.length) return fail("Two tiers cannot have the same threshold.");
  tiers.sort((a, c) => c.minScore - a.minScore);
  const key = b.ruleKey === null || b.ruleKey === undefined || b.ruleKey === "" ? null : Number(b.ruleKey);
  if (key !== null && (!Number.isInteger(key) || key <= 0)) return fail("The rule being changed is not valid.");
  return { ok: true, value: { ruleKey: key, name, cadence, currency, tiers, active: b.active !== false, note: clean(b.note, 300) } };
}
/** Highest tier whose threshold the score reaches (tiers sorted high to low); null below the lowest threshold. */
export const tierFor = (tiers: Tier[], score: number): Tier | null => [...tiers].sort((a, b) => b.minScore - a.minScore).find((t) => score >= t.minScore) ?? null;

/** Versioned records: newest id per chain key is current; older ones stay as history. */
export function markCurrentBy<T extends { id: number }>(list: T[], key: (r: T) => string): Array<T & { current: boolean }> {
  const newest = new Map<string, number>();
  for (const r of list) { const k = key(r); if (r.id > (newest.get(k) ?? 0)) newest.set(k, r.id); }
  return list.map((r) => ({ ...r, current: newest.get(key(r)) === r.id }));
}

/* ------------------------------ awards ------------------------------ */
export type Status = "proposed" | "approved" | "rejected" | "paid" | "cancelled";
export type Action = "approve" | "reject" | "cancel" | "paid";
export const ACTION_TO_STATUS: Record<Action, Status> = { approve: "approved", reject: "rejected", cancel: "cancelled", paid: "paid" };
const FLOW: Record<Action, Status[]> = { approve: ["proposed"], reject: ["proposed"], cancel: ["proposed", "approved"], paid: ["approved"] };
export function nextStatus(current: Status, action: string): Status | null {
  const a = action as Action;
  return FLOW[a] && FLOW[a].includes(current) ? ACTION_TO_STATUS[a] : null;
}
export const ACTIONS = Object.keys(FLOW) as Action[];

export type ManualIn = { employeeId: number; period: string; amountMinor: number; currency: string; justification: string };
export function validateManual(body: unknown): Res<ManualIn> {
  const b = (body && typeof body === "object" ? body : {}) as Record<string, unknown>;
  const employeeId = Number(b.employeeId);
  if (!Number.isInteger(employeeId) || employeeId <= 0) return fail("Choose the employee.");
  const period = validPeriod(b.period);
  if (!period) return fail("The period must be a month (2026-10) or a year (2026).");
  const amountMinor = toMinor(b.amount);
  if (amountMinor === null) return fail("Enter an amount greater than zero, with at most 2 decimals.");
  const currency = validCurrency(b.currency);
  if (!currency) return fail("Enter a 3-letter currency code, like USD.");
  const justification = clean(b.justification, 1500);
  if (justification.length < 20) return fail("Write a justification of at least 20 characters. It is kept with the bonus permanently.");
  return { ok: true, value: { employeeId, period, amountMinor, currency, justification } };
}
export function validateDecision(body: unknown): Res<{ action: Action; note: string }> {
  const b = (body && typeof body === "object" ? body : {}) as Record<string, unknown>;
  const action = clean(b.action, 10) as Action;
  if (!ACTIONS.includes(action)) return fail("Unknown action.");
  const note = clean(b.note, 500);
  if ((action === "reject" || action === "cancel") && note.length < 5) return fail("Give a reason (at least 5 characters).");
  return { ok: true, value: { action, note } };
}

export type AwardLite = { id: number; period: string; amountMinor: number; currency: string; status: Status };
const counted = (a: AwardLite) => a.status === "approved" || a.status === "paid";
/** Money already committed (approved or paid) against one budget. */
export function committed(awards: AwardLite[], scope: Cadence, period: string, currency: string, excludeId = 0): number {
  return awards.filter((a) => counted(a) && a.id !== excludeId && a.currency === currency && (scope === "annual" ? yearOf(a.period) === period : a.period === period))
    .reduce((s, a) => s + a.amountMinor, 0);
}
export function pending(awards: AwardLite[], scope: Cadence, period: string, currency: string): number {
  return awards.filter((a) => a.status === "proposed" && a.currency === currency && (scope === "annual" ? yearOf(a.period) === period : a.period === period))
    .reduce((s, a) => s + a.amountMinor, 0);
}
export type BudgetLite = { scope: Cadence; period: string; amountMinor: number; currency: string };
/** Approval needs at least one budget that covers the award's period, in the same currency, with enough room left. */
export function checkBudget(budgets: BudgetLite[], awards: AwardLite[], award: { id: number; period: string; amountMinor: number; currency: string }): { ok: true } | { ok: false; reason: string } {
  const applicable = budgets.filter((b) => (b.scope === "annual" && b.period === yearOf(award.period)) || (b.scope === "monthly" && b.period === award.period));
  if (!applicable.length) return { ok: false, reason: `No budget covers ${award.period}. Set an annual or monthly budget first.` };
  for (const b of applicable) {
    if (b.currency !== award.currency) return { ok: false, reason: `The ${b.scope} budget for ${b.period} is in ${b.currency}, but this bonus is in ${award.currency}.` };
    const left = b.amountMinor - committed(awards, b.scope, b.period, b.currency, award.id);
    if (award.amountMinor > left) return { ok: false, reason: `This would exceed the ${b.scope} budget for ${b.period}: ${fmtMinor(Math.max(0, left), b.currency)} left.` };
  }
  return { ok: true };
}

/* ------------------------------ suggestions from real evidence ------------------------------ */
export type Candidate = { employeeId: number; name: string; role: string; score: number | null; band: string; coverage: number };
export type Suggestion = Candidate & { amountMinor: number | null; state: "eligible" | "no_score" | "below_threshold" | "already_awarded"; reason: string };
/** Suggestions only. Nothing is created and nothing is approved; the CEO decides each one. */
export function suggest(tiers: Tier[], candidates: Candidate[], taken: Set<number>): Suggestion[] {
  return candidates.map((c) => {
    if (taken.has(c.employeeId)) return { ...c, amountMinor: null, state: "already_awarded" as const, reason: "A bonus for this rule and period already exists (not rejected or cancelled)." };
    if (c.score === null) return { ...c, amountMinor: null, state: "no_score" as const, reason: "Not enough real evidence for a score in this period." };
    const t = tierFor(tiers, c.score);
    if (!t) return { ...c, amountMinor: null, state: "below_threshold" as const, reason: "Score is below the lowest threshold." };
    return { ...c, amountMinor: t.amountMinor, state: "eligible" as const, reason: `Score ${c.score} reaches the ${t.minScore} threshold.` };
  }).sort((a, b) => (b.score ?? -1) - (a.score ?? -1) || a.name.localeCompare(b.name));
}

/* ------------------------------ CSV (formula-injection safe) ------------------------------ */
export function csvCell(v: unknown): string {
  let s = String(v ?? "");
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}
export const csvRow = (cells: unknown[]) => cells.map(csvCell).join(",");
