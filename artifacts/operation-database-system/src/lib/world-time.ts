/**
 * World clock engine — IANA time zone maths on top of the platform Intl APIs.
 *
 * Rules from the Global Operations Panel spec:
 *  - Asia/Karachi (Pakistan) is the primary reference and is always present.
 *  - Never hardcode a UTC offset: DST is resolved through Intl.DateTimeFormat
 *    with a timeZone each time a value is rendered.
 *  - Business hours ("OPEN"/"CLOSED"/"WEEKEND") are clearly ESTIMATED from a
 *    configurable Mon–Fri 09:00–17:00 local schedule; they are never claimed to
 *    be verified opening status.
 *  - The time converter must handle date rollover and DST transitions.
 */

/** Primary reference used across the whole app. */
export const PK_TZ = "Asia/Karachi";

export type ClockCity = {
  /** City label, e.g. "Islamabad". */
  city: string;
  /** Country label, e.g. "Pakistan". */
  country: string;
  /** IANA zone id. */
  tz: string;
  /** Pakistan stays pinned; user-added cities are removable. */
  pinned?: boolean;
};

/** Default wall — Pakistan first, per the approved order. */
export const DEFAULT_CITIES: ClockCity[] = [
  { city: "Islamabad", country: "Pakistan", tz: "Asia/Karachi", pinned: true },
  { city: "Dubai", country: "UAE", tz: "Asia/Dubai" },
  { city: "London", country: "UK", tz: "Europe/London" },
  { city: "New York", country: "USA", tz: "America/New_York" },
  { city: "Washington DC", country: "USA", tz: "America/New_York" },
  { city: "Toronto", country: "Canada", tz: "America/Toronto" },
  { city: "Singapore", country: "Singapore", tz: "Asia/Singapore" },
  { city: "Tokyo", country: "Japan", tz: "Asia/Tokyo" },
  { city: "Sydney", country: "Australia", tz: "Australia/Sydney" },
  { city: "Frankfurt", country: "Germany", tz: "Europe/Berlin" },
  { city: "Riyadh", country: "Saudi Arabia", tz: "Asia/Riyadh" },
  { city: "Hong Kong", country: "Hong Kong", tz: "Asia/Hong_Kong" },
];

/** Narrowed list of IANA zones offered in the add-city search (major zones — enough coverage without shipping a full tz database). */
export const SEARCHABLE_ZONES: ClockCity[] = [
  { city: "Islamabad", country: "Pakistan", tz: "Asia/Karachi", pinned: true },
  { city: "Karachi", country: "Pakistan", tz: "Asia/Karachi" },
  { city: "Lahore", country: "Pakistan", tz: "Asia/Karachi" },
  { city: "Dubai", country: "UAE", tz: "Asia/Dubai" },
  { city: "Abu Dhabi", country: "UAE", tz: "Asia/Dubai" },
  { city: "London", country: "UK", tz: "Europe/London" },
  { city: "Manchester", country: "UK", tz: "Europe/London" },
  { city: "New York", country: "USA", tz: "America/New_York" },
  { city: "Washington DC", country: "USA", tz: "America/New_York" },
  { city: "Chicago", country: "USA", tz: "America/Chicago" },
  { city: "Los Angeles", country: "USA", tz: "America/Los_Angeles" },
  { city: "Toronto", country: "Canada", tz: "America/Toronto" },
  { city: "Vancouver", country: "Canada", tz: "America/Vancouver" },
  { city: "Singapore", country: "Singapore", tz: "Asia/Singapore" },
  { city: "Tokyo", country: "Japan", tz: "Asia/Tokyo" },
  { city: "Seoul", country: "South Korea", tz: "Asia/Seoul" },
  { city: "Sydney", country: "Australia", tz: "Australia/Sydney" },
  { city: "Melbourne", country: "Australia", tz: "Australia/Melbourne" },
  { city: "Auckland", country: "New Zealand", tz: "Pacific/Auckland" },
  { city: "Frankfurt", country: "Germany", tz: "Europe/Berlin" },
  { city: "Berlin", country: "Germany", tz: "Europe/Berlin" },
  { city: "Paris", country: "France", tz: "Europe/Paris" },
  { city: "Amsterdam", country: "Netherlands", tz: "Europe/Amsterdam" },
  { city: "Zurich", country: "Switzerland", tz: "Europe/Zurich" },
  { city: "Riyadh", country: "Saudi Arabia", tz: "Asia/Riyadh" },
  { city: "Jeddah", country: "Saudi Arabia", tz: "Asia/Riyadh" },
  { city: "Hong Kong", country: "Hong Kong", tz: "Asia/Hong_Kong" },
  { city: "Kuala Lumpur", country: "Malaysia", tz: "Asia/Kuala_Lumpur" },
  { city: "Jakarta", country: "Indonesia", tz: "Asia/Jakarta" },
  { city: "Bangkok", country: "Thailand", tz: "Asia/Bangkok" },
  { city: "Delhi", country: "India", tz: "Asia/Kolkata" },
  { city: "Mumbai", country: "India", tz: "Asia/Kolkata" },
  { city: "Dhaka", country: "Bangladesh", tz: "Asia/Dhaka" },
  { city: "Istanbul", country: "Türkiye", tz: "Europe/Istanbul" },
  { city: "Nairobi", country: "Kenya", tz: "Africa/Nairobi" },
  { city: "Lagos", country: "Nigeria", tz: "Africa/Lagos" },
  { city: "Johannesburg", country: "South Africa", tz: "Africa/Johannesburg" },
  { city: "São Paulo", country: "Brazil", tz: "America/Sao_Paulo" },
  { city: "Mexico City", country: "Mexico", tz: "America/Mexico_City" },
  { city: "UTC", country: "Reference", tz: "UTC" },
];

/** All rendered pieces of one city's "now", resolved through Intl (DST-safe). */
export type ZonedClock = {
  /** 24h "HH:MM:SS" + 12h rendering. */
  time24: string;
  time12: string;
  /** e.g. "Wed" */
  weekdayShort: string;
  /** e.g. "04 Nov 2026" */
  dateShort: string;
  /** e.g. "PKT", "GMT+5", "EDT" — from Intl, never hardcoded. */
  zoneAbbr: string;
  /** e.g. "GMT+05:00" */
  zoneOffset: string;
};

/** Parse a long-short offset like "GMT+05:00" / "GMT+5:45" / "GMT-04:00" into minutes. */
export function parseOffsetMinutes(longOffset: string): number | null {
  // A zone exactly on UTC (London in winter, Reykjavik) is reported as a bare "GMT" with no number.
  if (/^(GMT|UTC)$/.test(longOffset.trim())) return 0;
  const m = /^GMT([+\-\u2212])(\d{1,2}):?(\d{2})?/.exec(longOffset);
  if (!m) return null;
  const sign = m[1] === "+" ? 1 : -1;
  return sign * (Number(m[2]) * 60 + Number(m[3] ?? "00"));
}

function formatIn(tz: string, when: Date, opts: Intl.DateTimeFormatOptions): string {
  try {
    return new Intl.DateTimeFormat("en-GB", { timeZone: tz, ...opts }).format(when);
  } catch {
    return "";
  }
}

/** Full clock for one zone at one instant. Unknown/typo zones render as null. */
export function zonedClock(tz: string, when = new Date()): ZonedClock | null {
  const offsetName = zoneOffsetName(tz, when);
  if (!offsetName) return null;
  return {
    time24: new Intl.DateTimeFormat("en-GB", { timeZone: tz, hour: "2-digit", minute: "2-digit", second: "2-digit", hour12: false }).format(when),
    time12: new Intl.DateTimeFormat("en-GB", { timeZone: tz, hour: "2-digit", minute: "2-digit", second: "2-digit", hour12: true, hourCycle: "h12" }).format(when),
    weekdayShort: simple(tz, when, "weekday", "short"),
    dateShort: simple(tz, when, "day") + " " + simple(tz, when, "month", "short") + " " + simple(tz, when, "year", "numeric"),
    zoneAbbr: zoneShortName(tz, when) || offsetName.replace(/^GMT/, "UTC"),
    zoneOffset: offsetName,
  };
}

function zoneOffsetName(tz: string, when: Date): string {
  try {
    return new Intl.DateTimeFormat("en-GB", { timeZone: tz, timeZoneName: "longOffset" })
      .formatToParts(when).find((p) => p.type === "timeZoneName")?.value ?? "";
  } catch {
    return "";
  }
}

/** True only when the IANA zone id is real (never a typo like "Asia/Lahoree"). */
export function isValidZone(tz: string): boolean {
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: tz, timeZoneName: "short" }).format(new Date());
    return true;
  } catch {
    return false;
  }
}

/** "PKT", "EDT", "GMT+5" — whatever Intl can prove; empty fallback otherwise. */
function zoneShortName(tz: string, when: Date): string {
  const tries: Array<"short" | "shortGeneric"> = ["short", "shortGeneric"];
  for (const style of tries) {
    try {
      const value = new Intl.DateTimeFormat("en-GB", { timeZone: tz, timeZoneName: style })
        .formatToParts(when).find((p) => p.type === "timeZoneName")?.value ?? "";
      if (value && !/^[+-]/.test(value) && (!/GMT|UTC/.test(value) || style === "short" && value !== "")) return value;
    } catch { /* next style */ }
  }
  return "";
}

function simple(tz: string, when: Date, type: string, style?: string): string {
  const p = new Intl.DateTimeFormat("en-GB", style ? { timeZone: tz, [type]: style } : { timeZone: tz, [type]: "numeric" }).formatToParts(when);
  return p.find((x) => x.type === type)?.value ?? "";
}

/** Offset of `tz` vs UTC at `when`, in minutes (positive east of Greenwich). */
export function zoneOffsetMinutes(tz: string, when = new Date()): number | null {
  return parseOffsetMinutes(zoneOffsetName(tz, when));
}

/** Signed wall-clock difference of `tz` versus Pakistan, minutes. */
export function minutesFromPk(tz: string, when = new Date()): number | null {
  const a = zoneOffsetMinutes(tz, when);
  const b = zoneOffsetMinutes(PK_TZ, when);
  if (a === null || b === null) return null;
  return a - b;
}

export type BusinessStatus = "OPEN" | "CLOSED" | "WEEKEND";

export type BusinessSchedule = {
  /** 0=Sunday … 6=Saturday, which days count as working days. */
  workDays: number[];
  /** Local start/end minutes from midnight. */
  startMin: number;
  endMin: number;
};

export const DEFAULT_BUSINESS_SCHEDULE: BusinessSchedule = {
  workDays: [1, 2, 3, 4, 5],
  startMin: 9 * 60,
  endMin: 17 * 60,
};

/**
 * ESTIMATED business hours from the schedule. The spec explicitly says this is
 * an estimate ("OPEN/CLOSED/WEEKEND"), distinct from any verified opening status,
 * so the label always carries that meaning in the UI.
 */
export function businessStatus(tz: string, when = new Date(), schedule = DEFAULT_BUSINESS_SCHEDULE): BusinessStatus {
  const offsets = safeGetDayHour(tz, when);
  if (!offsets) return "CLOSED";
  if (!schedule.workDays.includes(offsets.day)) return "WEEKEND";
  const min = offsets.hour * 60 + offsets.minute;
  return min >= schedule.startMin && min < schedule.endMin ? "OPEN" : "CLOSED";
}

/** Local day-of-week (0–6) and hour/minute in a zone. */
export function zonedParts(tz: string, when = new Date()): { day: number; hour: number; minute: number; second: number } | null {
  const p = new Intl.DateTimeFormat("en-US", {
    timeZone: tz,
    weekday: "short",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: false,
  }).formatToParts(when);
  const get = (t: string) => p.find((x) => x.type === t)?.value ?? "";
  const hour = Number(get("hour")) % 24;
  const minute = Number(get("minute"));
  const second = Number(get("second"));
  const map: Record<string, number> = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };
  const day = map[get("weekday").slice(0, 3)];
  if (Number.isNaN(hour) || Number.isNaN(minute) || Number.isNaN(second) || day === undefined) return null;
  return { day, hour, minute, second };
}

function safeGetDayHour(tz: string, when: Date) {
  try {
    return zonedParts(tz, when);
  } catch {
    return null;
  }
}

/**
 * Convert a wall-clock (date, hh:mm) in `fromTz` into the same instant shown in
 * `toTz`. Iterates the zone offset twice so dates that straddle a DST change
 * resolve to the correct instant.
 */
export function convertTime(fromTz: string, dateISO: string, hh: number, mm: number, toTz: string): { date: string; time: string; offsetFrom: number; offsetTo: number } | null {
  if (!isValidZone(fromTz) || !isValidZone(toTz)) return null;
  const d = new Date(`${dateISO}T00:00:00Z`);
  if (Number.isNaN(d.getTime()) || !Number.isFinite(hh) || !Number.isFinite(mm) || hh < 0 || hh > 23 || mm < 0 || mm > 59) return null;
  let instant = d.getTime() - 0;
  let off = zoneOffsetMinutes(fromTz, new Date(instant)) ?? 0;
  instant = d.getTime() + (hh * 60 + mm) * 60_000 - off * 60_000;
  const off2 = zoneOffsetMinutes(fromTz, new Date(instant));
  if (off2 !== null && off2 !== off) {
    off = off2;
    instant = d.getTime() + (hh * 60 + mm) * 60_000 - off * 60_000;
  }
  const when = new Date(instant);
  const targetFmt = new Intl.DateTimeFormat("en-GB", { timeZone: toTz, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hour12: false });
  const parts = targetFmt.formatToParts(when);
  const at = (t: string) => parts.find((p) => p.type === t)?.value ?? "";
  return {
    date: `${at("year")}-${at("month")}-${at("day")}`,
    time: `${at("hour").slice(-2)}:${at("minute")}`,
    offsetFrom: zoneOffsetMinutes(fromTz, when) ?? off,
    offsetTo: zoneOffsetMinutes(toTz, when) ?? 0,
  };
}

/** "3h 30m ahead of Pakistan" style label used on every card. */
export function diffLabel(minutes: number): string {
  if (minutes === 0) return "Same as Pakistan";
  const sign = minutes > 0 ? "ahead of" : "behind";
  const abs = Math.abs(minutes);
  const h = Math.trunc(abs / 60);
  const m = abs % 60;
  const parts = [h ? `${h}h` : "", m ? `${m}m` : ""].filter(Boolean).join(" ");
  return `${parts} ${sign} Pakistan`;
}

/** Day or night, purely from local hour. */
export function dayOrNight(tz: string, when = new Date()): "day" | "night" | null {
  const p = zonedParts(tz, when);
  if (!p) return null;
  const sunrise = 6 * 60;
  const sunset = 18 * 60;
  const min = p.hour * 60 + p.minute;
  return min >= sunrise && min < sunset ? "day" : "night";
}
