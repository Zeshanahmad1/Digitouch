/**
 * Interviews and scorecards (Block D). Pure logic only (no database, no express) so it is unit-tested.
 * Times are stored as UTC; the interview's own time zone is kept so everyone can see it in that zone too.
 */
import { createHmac, timingSafeEqual } from "node:crypto";
import { clean, fail, isDate, type Res } from "./records-util";

export const IV = { interview: "rc-interview", scorecard: "rc-scorecard", criteria: "rc-criteria" } as const;
export const ROUNDS = ["hr_interview", "technical_interview", "management_interview", "other"] as const;
export const MODES = ["in_person", "phone", "online"] as const;
export const PROVIDERS = ["internal", "zoom", "teams", "other_link"] as const;
export const IV_STATUSES = ["scheduled", "completed", "cancelled", "no_show"] as const;
export type Round = (typeof ROUNDS)[number];
export type Mode = (typeof MODES)[number];
export type Provider = (typeof PROVIDERS)[number];
export type IvStatus = (typeof IV_STATUSES)[number];
export const RECOMMENDATIONS = ["strong_yes", "yes", "no", "strong_no"] as const;

export type InterviewData = {
  applicationId: number; candidateId: number; jobId: number; round: Round; mode: Mode; provider: Provider | null; meetingUrl: string; location: string; phoneNote: string;
  startsAt: string; durationMin: number; timeZone: string; interviewerIds: number[]; notes: string; status: IvStatus; sequence: number;
  createdById: number; createdByName: string; reminderSent: boolean; cancelReason?: string; icsUid: string;
};

/* ------------------------------- time zones ------------------------------- */
export const validZone = (tz: string) => { try { new Intl.DateTimeFormat("en-US", { timeZone: tz }); return /^[A-Za-z_]+(\/[A-Za-z0-9_+-]+)*$|^UTC$/.test(tz); } catch { return false; } };
function offsetMs(ts: number, tz: string): number {
  const p = Object.fromEntries(new Intl.DateTimeFormat("en-US", { timeZone: tz, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit" }).formatToParts(new Date(ts)).map((x) => [x.type, x.value]));
  return Date.UTC(Number(p.year), Number(p.month) - 1, Number(p.day), Number(p.hour), Number(p.minute), Number(p.second)) - Math.floor(ts / 1000) * 1000;
}
/** Wall-clock time in a zone to a UTC ISO string. A time that does not exist in that zone (the daylight-saving gap) is refused. */
export function zonedToUtc(date: string, time: string, tz: string): Res<string> {
  if (!isDate(date)) return fail("Choose a valid date.");
  if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(time)) return fail("Choose a valid time.");
  if (!validZone(tz)) return fail("Choose a valid time zone.");
  const [y, mo, d] = date.split("-").map(Number), [h, mi] = time.split(":").map(Number);
  const wall = Date.UTC(y!, mo! - 1, d!, h!, mi!);
  let utc = wall - offsetMs(wall, tz);
  utc = wall - offsetMs(utc, tz);
  const back = offsetMs(utc, tz) + utc;
  if (back !== wall) return fail("That time does not exist in the chosen time zone (clock change). Choose another time.");
  return { ok: true, value: new Date(utc).toISOString() };
}

/* --------------------------------- validate -------------------------------- */
const MEET_HOSTS: Partial<Record<Provider, string[]>> = { zoom: ["zoom.us"], teams: ["teams.microsoft.com", "teams.live.com"] };
export type IvInput = { round: Round; mode: Mode; provider: Provider | null; meetingUrl: string; location: string; phoneNote: string; startsAt: string; durationMin: number; timeZone: string; interviewerIds: number[]; notes: string };

export function validateSchedule(b: Record<string, unknown>, now: number, prev?: InterviewData): Res<IvInput> {
  const g = (k: string, fb: unknown = "") => (b[k] === undefined && prev ? (prev as unknown as Record<string, unknown>)[k] : b[k] ?? fb);
  const round = clean(g("round", "hr_interview"), 30) as Round;
  if (!(ROUNDS as readonly string[]).includes(round)) return fail("Choose the interview round.");
  const mode = clean(g("mode", "online"), 12) as Mode;
  if (!(MODES as readonly string[]).includes(mode)) return fail("Choose in person, telephone or online.");
  let provider: Provider | null = null, meetingUrl = "";
  const location = clean(g("location"), 160), phoneNote = clean(g("phoneNote"), 160);
  if (mode === "in_person" && location.length < 3) return fail("Write where the interview will take place.");
  if (mode === "online") {
    provider = clean(g("provider", "internal"), 12) as Provider;
    if (!(PROVIDERS as readonly string[]).includes(provider)) return fail("Choose the online meeting type.");
    if (provider !== "internal") {
      meetingUrl = clean(g("meetingUrl"), 500);
      let u: URL;
      try { u = new URL(meetingUrl); } catch { return fail("Paste the meeting link."); }
      if (u.protocol !== "https:" || u.username || u.password) return fail("The meeting link must be a secure (https) address.");
      const hosts = MEET_HOSTS[provider];
      if (hosts && !hosts.some((h) => u.hostname === h || u.hostname.endsWith(`.${h}`))) return fail(`That link is not a ${provider === "zoom" ? "Zoom" : "Microsoft Teams"} address. Choose "Other link" for another service.`);
      meetingUrl = u.toString();
    }
  }
  const duration = Number(g("durationMin", 45));
  if (!Number.isInteger(duration) || duration < 15 || duration > 480) return fail("Duration must be between 15 and 480 minutes.");
  const timeZone = clean(g("timeZone", "UTC"), 60);
  let startsAt: string;
  if (b.date !== undefined || b.time !== undefined) {
    const z = zonedToUtc(clean(b.date, 10), clean(b.time, 8), timeZone);
    if (!z.ok) return z;
    startsAt = z.value;
  } else if (prev) startsAt = prev.startsAt;
  else return fail("Choose the date and time.");
  if (Date.parse(startsAt) < now - 5 * 60_000) return fail("The interview time is in the past.");
  if (!validZone(timeZone)) return fail("Choose a valid time zone.");
  const ids = [...new Set((Array.isArray(g("interviewerIds", [])) ? (g("interviewerIds", []) as unknown[]) : []).map(Number).filter((n) => Number.isInteger(n) && n > 0))].slice(0, 8);
  if (!ids.length) return fail("Choose at least one interviewer.");
  return { ok: true, value: { round, mode, provider, meetingUrl, location, phoneNote, startsAt, durationMin: duration, timeZone, interviewerIds: ids, notes: String(g("notes")).replace(/\r/g, "").trim().slice(0, 1000) } };
}
export const overlaps = (aStart: string, aMin: number, bStart: string, bMin: number) => { const a = Date.parse(aStart), b = Date.parse(bStart); return a < b + bMin * 60_000 && b < a + aMin * 60_000; };

/* ------------------------------ ICS (calendar) ------------------------------ */
const icsText = (s: string) => String(s).replace(/\\/g, "\\\\").replace(/;/g, "\\;").replace(/,/g, "\\,").replace(/\r?\n/g, "\\n");
const icsStamp = (iso: string) => new Date(iso).toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");
const fold = (line: string) => { const out: string[] = []; let s = line; while (Buffer.byteLength(s) > 74) { let n = 74; while (Buffer.byteLength(s.slice(0, n)) > 74) n--; out.push(s.slice(0, n)); s = " " + s.slice(n); } out.push(s); return out.join("\r\n"); };
/** A standard calendar invitation file (.ics) for an interview. A cancelled interview produces a CANCEL so calendars remove it. */
export function buildIcs(i: { uid: string; title: string; startsAt: string; durationMin: number; location: string; description: string; url: string; sequence: number; cancelled: boolean; now: number }): string {
  const end = new Date(Date.parse(i.startsAt) + i.durationMin * 60_000).toISOString();
  return [
    "BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Digi-Touch//Recruitment//EN", "CALSCALE:GREGORIAN", `METHOD:${i.cancelled ? "CANCEL" : "REQUEST"}`, "BEGIN:VEVENT",
    `UID:${i.uid}`, `DTSTAMP:${icsStamp(new Date(i.now).toISOString())}`, `DTSTART:${icsStamp(i.startsAt)}`, `DTEND:${icsStamp(end)}`, `SEQUENCE:${i.sequence}`, `STATUS:${i.cancelled ? "CANCELLED" : "CONFIRMED"}`,
    `SUMMARY:${icsText(i.title)}`, ...(i.location ? [`LOCATION:${icsText(i.location)}`] : []), ...(i.url ? [`URL:${i.url}`] : []), `DESCRIPTION:${icsText(i.description)}`,
    ...(i.cancelled ? [] : ["BEGIN:VALARM", "TRIGGER:-PT15M", "ACTION:DISPLAY", "DESCRIPTION:Interview starts in 15 minutes", "END:VALARM"]), "END:VEVENT", "END:VCALENDAR",
  ].map(fold).join("\r\n") + "\r\n";
}

/* -------------------------------- reminders -------------------------------- */
/** Interviews starting within the next `withinMin` minutes that were not reminded yet. */
export function dueReminders<T extends { id: number; payload: { status?: unknown; startsAt?: unknown; reminderSent?: unknown } }>(list: T[], now: number, withinMin = 60): T[] {
  return list.filter((r) => r.payload.status === "scheduled" && r.payload.reminderSent !== true && Date.parse(String(r.payload.startsAt)) > now && Date.parse(String(r.payload.startsAt)) - now <= withinMin * 60_000);
}

/* ------------------------------- scorecards ------------------------------- */
export type Criterion = { key: string; label: string };
export const DEFAULT_CRITERIA: Criterion[] = [
  { key: "technical", label: "Technical skills" }, { key: "problem_solving", label: "Problem solving" }, { key: "communication", label: "Communication" },
  { key: "experience", label: "Relevant experience" }, { key: "culture", label: "Teamwork and culture fit" },
];
export function cleanCriteria(v: unknown): Res<Criterion[]> {
  const list = Array.isArray(v) ? v : [];
  if (list.length < 1 || list.length > 12) return fail("Use between 1 and 12 criteria.");
  const out: Criterion[] = [];
  for (const x of list) {
    const label = clean((x as { label?: unknown })?.label, 60);
    if (label.length < 2) return fail("Every criterion needs a name.");
    const key = label.toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "").slice(0, 30) || "criterion";
    if (out.some((o) => o.key === key)) return fail("Two criteria have the same name.");
    out.push({ key, label });
  }
  return { ok: true, value: out };
}
export type Scorecard = { scores: Record<string, number>; recommendation: (typeof RECOMMENDATIONS)[number]; strengths: string; concerns: string };
export function validateScorecard(b: Record<string, unknown>, criteria: Criterion[]): Res<Scorecard> {
  const scores: Record<string, number> = {};
  const given = (b.scores ?? {}) as Record<string, unknown>;
  for (const c of criteria) {
    const n = Number(given[c.key]);
    if (!Number.isInteger(n) || n < 1 || n > 5) return fail(`Rate "${c.label}" from 1 to 5.`);
    scores[c.key] = n;
  }
  const rec = clean(b.recommendation, 12) as Scorecard["recommendation"];
  if (!(RECOMMENDATIONS as readonly string[]).includes(rec)) return fail("Choose your hiring recommendation.");
  const strengths = String(b.strengths ?? "").replace(/\r/g, "").trim().slice(0, 1500), concerns = String(b.concerns ?? "").replace(/\r/g, "").trim().slice(0, 1500);
  if ((rec === "no" || rec === "strong_no") && concerns.length < 3) return fail("Write your concerns for a negative recommendation.");
  return { ok: true, value: { scores, recommendation: rec, strengths, concerns } };
}
export function summarizeScorecards(cards: Scorecard[]) {
  if (!cards.length) return { count: 0, average: null as number | null, perCriterion: {} as Record<string, number>, recommendations: {} as Record<string, number> };
  const per: Record<string, number[]> = {}, rec: Record<string, number> = {};
  for (const c of cards) { rec[c.recommendation] = (rec[c.recommendation] ?? 0) + 1; for (const [k, v] of Object.entries(c.scores)) (per[k] ??= []).push(v); }
  const avg = (xs: number[]) => Math.round((xs.reduce((a, b) => a + b, 0) / xs.length) * 10) / 10;
  const perCriterion = Object.fromEntries(Object.entries(per).map(([k, v]) => [k, avg(v)]));
  const all = Object.values(per).flat();
  return { count: cards.length, average: avg(all), perCriterion, recommendations: rec };
}

/* ----------------- signed form token for the public apply form ----------------- */
/** The careers page gets a signed token when it loads a vacancy; an application must carry a token that is 4 seconds to 2 hours old. Bots that post straight to the API are refused. */
export function signForm(key: string, slug: string, now: number): string {
  const body = Buffer.from(`${slug}|${now}`).toString("base64url");
  return `${body}.${createHmac("sha256", key).update(body).digest("base64url")}`;
}
export function verifyForm(key: string, token: unknown, slug: string, now: number, minMs = 4000, maxMs = 2 * 3_600_000): Res<true> {
  const [body, sig] = String(token ?? "").split(".");
  if (!body || !sig) return fail("Please reload the page and try again.");
  const expected = createHmac("sha256", key).update(body).digest();
  let given: Buffer;
  try { given = Buffer.from(sig, "base64url"); } catch { return fail("Please reload the page and try again."); }
  if (given.length !== expected.length || !timingSafeEqual(given, expected)) return fail("Please reload the page and try again.");
  const [s, t] = Buffer.from(body, "base64url").toString().split("|");
  const age = now - Number(t);
  if (s !== slug || !Number.isFinite(age)) return fail("Please reload the page and try again.");
  if (age < minMs) return fail("That was too fast. Please check your details and submit again.");
  if (age > maxMs) return fail("This form has expired. Please reload the page and try again.");
  return { ok: true, value: true };
}
