/**
 * HR Plus (Phase 8), pure helpers: appraisal cycles with employee self-assessment, and attendance against the duty roster.
 * No database, no Express. Appraisal REVIEWS stay where they already are (Performance); a cycle only tracks who has done what.
 * Nothing is edited or deleted. Absence is never inferred: "no clock-in recorded" is shown as exactly that.
 */
import { clean, fail, isDate, type Res } from "./records-util";

export const HP = { cycle: "hr-appraisal-cycle", self: "hr-appraisal-self", event: "hr-appraisal-event" } as const;

/* ------------------------------ appraisal cycles ------------------------------ */
export type CycleIn = { name: string; periodFrom: string; periodTo: string; selfDue: string; reviewDue: string; participantIds: number[] | null };
const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/;
const monthSpan = (a: string, b: string) => (Number(b.slice(0, 4)) - Number(a.slice(0, 4))) * 12 + Number(b.slice(5, 7)) - Number(a.slice(5, 7)) + 1;
export function validateCycle(body: unknown): Res<CycleIn> {
  const b = (body && typeof body === "object" ? body : {}) as Record<string, unknown>;
  const name = clean(b.name, 60);
  if (name.length < 3) return fail("Name the appraisal cycle (at least 3 characters).");
  const periodFrom = clean(b.periodFrom, 7), periodTo = clean(b.periodTo, 7);
  if (!MONTH.test(periodFrom) || !MONTH.test(periodTo)) return fail("Choose the first and last month of the period, like 2026-07 and 2026-12.");
  if (periodTo < periodFrom) return fail("The last month cannot be before the first month.");
  if (monthSpan(periodFrom, periodTo) > 12) return fail("A cycle covers at most 12 months.");
  const selfDue = clean(b.selfDue, 10), reviewDue = clean(b.reviewDue, 10);
  if (!isDate(selfDue) || !isDate(reviewDue)) return fail("Enter the self-assessment deadline and the review deadline as YYYY-MM-DD.");
  if (reviewDue < selfDue) return fail("The review deadline cannot be before the self-assessment deadline.");
  let participantIds: number[] | null = null;
  if (Array.isArray(b.participantIds)) {
    participantIds = [...new Set(b.participantIds.map(Number).filter((n) => Number.isInteger(n) && n > 0))];
    if (participantIds.length === 0) return fail("Choose at least one employee, or leave the list empty to include everyone.");
    if (participantIds.length > 500) return fail("At most 500 employees per cycle.");
  }
  return { ok: true, value: { name, periodFrom, periodTo, selfDue, reviewDue, participantIds } };
}
export type SelfIn = { rating: number; achievements: string; challenges: string; goals: string };
export function validateSelf(body: unknown): Res<SelfIn> {
  const b = (body && typeof body === "object" ? body : {}) as Record<string, unknown>;
  const rating = Number(b.rating);
  if (!Number.isInteger(rating) || rating < 1 || rating > 5) return fail("Rate yourself from 1 to 5.");
  const achievements = clean(b.achievements, 1500);
  if (achievements.length < 10) return fail("Describe what you achieved in this period (at least 10 characters).");
  return { ok: true, value: { rating, achievements, challenges: clean(b.challenges, 1000), goals: clean(b.goals, 1000) } };
}
export type CycleRow = { id: number; name: string; periodFrom: string; periodTo: string; selfDue: string; reviewDue: string; participants: Array<{ id: number; name: string }>; closed: boolean };
export type ReviewLite = { id: number; employeeId: number; period: string; rating: number; supersedes: number | null };
export type SelfLite = { cycleId: number; employeeId: number; rating: number; at: string };
export type Progress = { employeeId: number; name: string; selfDone: boolean; selfRating: number | null; reviewDone: boolean; reviewRating: number | null; state: "waiting_self" | "waiting_review" | "complete"; selfOverdue: boolean; reviewOverdue: boolean };
/** A review counts when it covers a month inside the cycle and has not been replaced by a newer version. */
export function cycleProgress(c: CycleRow, selfs: SelfLite[], reviews: ReviewLite[], todayIso: string): Progress[] {
  const replaced = new Set(reviews.map((r) => r.supersedes).filter((x): x is number => typeof x === "number"));
  return c.participants.map((p) => {
    const s = selfs.find((x) => x.cycleId === c.id && x.employeeId === p.id);
    const r = reviews.filter((x) => x.employeeId === p.id && x.period >= c.periodFrom && x.period <= c.periodTo && !replaced.has(x.id)).sort((a, b) => b.id - a.id)[0];
    const selfDone = !!s, reviewDone = !!r;
    const state: Progress["state"] = reviewDone && selfDone ? "complete" : selfDone ? "waiting_review" : "waiting_self";
    return { employeeId: p.id, name: p.name, selfDone, selfRating: s?.rating ?? null, reviewDone, reviewRating: r?.rating ?? null, state,
      selfOverdue: !selfDone && !c.closed && todayIso > c.selfDue, reviewOverdue: !reviewDone && !c.closed && todayIso > c.reviewDue };
  }).sort((a, b) => a.name.localeCompare(b.name));
}
export const cycleSummary = (rows: Progress[]) => ({ total: rows.length, selfDone: rows.filter((r) => r.selfDone).length, reviewDone: rows.filter((r) => r.reviewDone).length, complete: rows.filter((r) => r.state === "complete").length, overdue: rows.filter((r) => r.selfOverdue || r.reviewOverdue).length });

/* ------------------------------ attendance against the duty roster ------------------------------ */
export type Occurrence = { shiftId: number; memberId: number; date: string; startMs: number; endMs: number };
export type SessionLite = { employeeId: number; inMs: number };
export type Adherence = { shiftId: number; memberId: number; date: string; startMs: number; endMs: number; state: "on_time" | "late" | "no_clock_in" | "upcoming" | "in_progress"; clockInMs: number | null; lateMinutes: number };
export const GRACE_MIN = 15, EARLY_WINDOW_MIN = 120;
/** Compares each rostered shift with the first clock-in from two hours before the start to the end of the shift. */
export function adherence(occ: Occurrence[], sessions: SessionLite[], now: number, graceMin = GRACE_MIN): Adherence[] {
  return occ.map((o) => {
    const ins = sessions.filter((s) => s.employeeId === o.memberId && s.inMs >= o.startMs - EARLY_WINDOW_MIN * 60_000 && s.inMs <= o.endMs).map((s) => s.inMs).sort((a, b) => a - b);
    const clockInMs = ins[0] ?? null;
    if (clockInMs !== null) {
      const late = Math.max(0, Math.round((clockInMs - o.startMs) / 60_000));
      return { ...o, state: late <= graceMin ? "on_time" : "late", clockInMs, lateMinutes: late <= graceMin ? 0 : late } as Adherence;
    }
    if (now < o.startMs) return { ...o, state: "upcoming", clockInMs: null, lateMinutes: 0 } as Adherence;
    if (now <= o.startMs + graceMin * 60_000 && now < o.endMs) return { ...o, state: "in_progress", clockInMs: null, lateMinutes: 0 } as Adherence;
    return { ...o, state: "no_clock_in", clockInMs: null, lateMinutes: 0 } as Adherence;
  }).sort((a, b) => b.startMs - a.startMs);
}
export function adherenceByPerson(rows: Adherence[], names: Map<number, string>) {
  const by = new Map<number, { memberId: number; name: string; shifts: number; onTime: number; late: number; noClockIn: number; lateMinutes: number }>();
  for (const r of rows) {
    if (r.state === "upcoming" || r.state === "in_progress") continue;
    const e = by.get(r.memberId) ?? { memberId: r.memberId, name: names.get(r.memberId) ?? `Member ${r.memberId}`, shifts: 0, onTime: 0, late: 0, noClockIn: 0, lateMinutes: 0 };
    e.shifts += 1; if (r.state === "on_time") e.onTime += 1; if (r.state === "late") { e.late += 1; e.lateMinutes += r.lateMinutes; } if (r.state === "no_clock_in") e.noClockIn += 1;
    by.set(r.memberId, e);
  }
  return [...by.values()].sort((a, b) => b.noClockIn - a.noClockIn || b.late - a.late || a.name.localeCompare(b.name));
}
