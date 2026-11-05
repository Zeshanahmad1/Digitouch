/**
 * SLA and operations calculators. Works on real timestamps; business hours use an IANA time zone, so daylight saving is handled by the platform.
 * A business calendar is passed in (days, hours, holidays). Where the app has no stored calendar the page lets the person set one and says so.
 */
import { dec, div, fixed, int, mul, sub, trimmed } from "./util-decimal.ts";

export const fmtDuration = (ms: number): string => {
  if (!Number.isFinite(ms)) return "—";
  const neg = ms < 0; let s = Math.floor(Math.abs(ms) / 1000);
  const d = Math.floor(s / 86400); s -= d * 86400; const h = Math.floor(s / 3600); s -= h * 3600; const m = Math.floor(s / 60); s -= m * 60;
  const out = [d && `${d}d`, (d || h) && `${h}h`, `${m}m`, !d && !h && `${s}s`].filter(Boolean).join(" ");
  return `${neg ? "-" : ""}${out}`;
};

export const parseWhen = (v: string): number | null => { const t = Date.parse(v); return Number.isFinite(t) ? t : null; };

/** Plain elapsed time between two timestamps (incident duration, downtime, shift length, time difference). */
export function between(from: string, to: string) {
  const a = parseWhen(from), b = parseWhen(to);
  if (a === null || b === null) return { error: "Enter both date-times." } as const;
  const ms = b - a;
  return { ms, text: fmtDuration(ms), minutes: Math.round(ms / 60000), hours: trimmed(div(int(ms), int(3_600_000)), 2), negative: ms < 0 } as const;
}

/** Availability for a period, e.g. 43 minutes of downtime in 30 days = 99.9; also the allowance for common targets. */
export function availability(downMinutes: string, periodMinutes: string) {
  const d = dec(downMinutes), p = dec(periodMinutes);
  if (!d || !p || p.n <= 0n || d.n < 0n || d.n > p.n) return { error: "Downtime must be between 0 and the period length." } as const;
  return { availabilityPct: trimmed(mul(sub(int(1), div(d, p)), int(100)), 4) } as const;
}
export const allowedDowntime = (targetPct: string, periodMinutes: string): string | null => {
  const t = dec(targetPct), p = dec(periodMinutes);
  if (!t || !p || t.n < 0n || t.n > 100n * t.d || p.n <= 0n) return null;
  return trimmed(mul(p, sub(int(1), div(t, int(100)))), 2);
};

/* ------------------------------ business calendar ------------------------------ */
export type Calendar = { timeZone: string; days: number[]; start: string; end: string; holidays: string[] }; // days: 0=Sun..6=Sat, start/end "HH:MM", holidays "YYYY-MM-DD"
export const DEFAULT_CALENDAR: Calendar = { timeZone: "Asia/Karachi", days: [1, 2, 3, 4, 5], start: "09:00", end: "18:00", holidays: [] };

const fmtCache = new Map<string, Intl.DateTimeFormat>();
function parts(ms: number, tz: string) {
  let f = fmtCache.get(tz);
  if (!f) { f = new Intl.DateTimeFormat("en-GB", { timeZone: tz, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit", weekday: "short" }); fmtCache.set(tz, f); }
  const o: Record<string, string> = {};
  for (const p of f.formatToParts(new Date(ms))) o[p.type] = p.value;
  const wd = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].indexOf(o.weekday);
  return { date: `${o.year}-${o.month}-${o.day}`, minutes: Number(o.hour) * 60 + Number(o.minute), weekday: wd, seconds: Number(o.second) };
}
export const isValidZone = (tz: string): boolean => { try { new Intl.DateTimeFormat("en", { timeZone: tz }); return true; } catch { return false; } };
const toMin = (hhmm: string) => { const m = /^(\d{1,2}):(\d{2})$/.exec(hhmm); return m ? Number(m[1]) * 60 + Number(m[2]) : NaN; };

/** True when the instant falls inside business hours of the calendar. */
export function isBusinessTime(ms: number, cal: Calendar): boolean {
  const p = parts(ms, cal.timeZone);
  return cal.days.includes(p.weekday) && !cal.holidays.includes(p.date) && p.minutes >= toMin(cal.start) && p.minutes < toMin(cal.end);
}

/**
 * Business time between two instants, in minutes. Steps minute by minute in chunks (fast enough for spans of weeks) and is exact to the minute.
 * Capped at 400 days to keep the page responsive.
 */
export function businessMinutes(fromMs: number, toMs: number, cal: Calendar): number | { error: string } {
  if (!isValidZone(cal.timeZone)) return { error: "Unknown time zone." };
  const s = toMin(cal.start), e = toMin(cal.end);
  if (!(s >= 0 && e > s && e <= 1440)) return { error: "Business hours must start before they end (HH:MM)." };
  if (toMs < fromMs) return { error: "The end must not be before the start." };
  if (toMs - fromMs > 400 * 86_400_000) return { error: "That span is longer than 400 days." };
  let n = 0;
  for (let t = Math.floor(fromMs / 60000) * 60000; t < toMs; t += 60000) if (isBusinessTime(t, cal)) n += Math.min(60000, toMs - t) >= 30000 ? 1 : 0;
  return n;
}

/** The instant when `targetMinutes` of business time have passed since `startMs` (SLA deadline). Searches up to 400 days ahead. */
export function businessDeadline(startMs: number, targetMinutes: number, cal: Calendar): number | { error: string } {
  if (!isValidZone(cal.timeZone)) return { error: "Unknown time zone." };
  if (!(toMin(cal.end) > toMin(cal.start))) return { error: "Business hours must start before they end (HH:MM)." };
  if (!(targetMinutes >= 0)) return { error: "The SLA target must be zero or more minutes." };
  let left = Math.round(targetMinutes), t = Math.ceil(startMs / 60000) * 60000;
  const limit = startMs + 400 * 86_400_000;
  while (left > 0 && t < limit) { if (isBusinessTime(t, cal)) left--; t += 60000; }
  return left > 0 ? { error: "No business time found within 400 days." } : t;
}

export type SlaInput = { start: string; targetHours: string; mode: "calendar" | "business"; now?: string; resolved?: string; calendar: Calendar };
/** Deadline, time left / overdue, and for a resolved item whether the target was met. `now` is explicit so the result is testable. */
export function slaStatus(i: SlaInput) {
  const start = parseWhen(i.start), now = parseWhen(i.now ?? new Date().toISOString()), hours = dec(i.targetHours);
  if (start === null || now === null || !hours || hours.n < 0n) return { error: "Enter a start time and a target in hours." } as const;
  const targetMin = Math.round(Number(trimmed(mul(hours, int(60)), 0)));
  const deadline = i.mode === "calendar" ? start + targetMin * 60000 : businessDeadline(start, targetMin, i.calendar);
  if (typeof deadline !== "number") return deadline;
  const end = i.resolved ? parseWhen(i.resolved) : now;
  if (end === null) return { error: "The resolved time is not valid." } as const;
  const remaining = deadline - end;
  const pctUsed = (() => {
    const total = deadline - start; if (total <= 0) return null;
    return Math.min(999, Math.round(((end - start) / total) * 100));
  })();
  return {
    deadline: new Date(deadline).toISOString(), remainingMs: remaining, remainingText: fmtDuration(remaining), breached: remaining < 0, resolved: Boolean(i.resolved), pctUsed,
    verdict: i.resolved ? (remaining >= 0 ? "Met" : "Breached") : remaining < 0 ? "Breached (still open)" : pctUsed !== null && pctUsed >= 80 ? "At risk (80% used)" : "Within target",
  } as const;
}

/** Shift length across midnight, minus an unpaid break. */
export function shiftLength(start: string, end: string, breakMin = "0") {
  const a = toMin(start), b = toMin(end), br = dec(breakMin);
  if (!(a >= 0) || !(b >= 0) || !br || br.n < 0n) return { error: "Enter start and end as HH:MM." } as const;
  let mins = b - a; if (mins <= 0) mins += 1440;
  const net = mins - Number(trimmed(br, 0));
  return net < 0 ? ({ error: "The break is longer than the shift." } as const) : ({ gross: fmtDuration(mins * 60000), net: fmtDuration(net * 60000), netHours: fixed(div(int(net), int(60)), 2), crossesMidnight: b <= a } as const);
}

/** Revenue, cost -> profit, margin % (on revenue) and markup % (on cost). */
export function margin(revenue: string, cost: string) {
  const r = dec(revenue), c = dec(cost);
  if (!r || !c) return { error: "Enter revenue and cost." } as const;
  const profit = sub(r, c);
  return { profit: fixed(profit, 2), marginPct: r.n === 0n ? null : trimmed(mul(div(profit, r), int(100)), 2), markupPct: c.n === 0n ? null : trimmed(mul(div(profit, c), int(100)), 2) } as const;
}
