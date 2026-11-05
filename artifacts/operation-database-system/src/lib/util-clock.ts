/** World clock helpers. IANA zone ids only; offsets and daylight saving come from the platform's Intl database, never from a hard-coded table. */
export const PINNED = { id: "Asia/Karachi", label: "Pakistan (Karachi / Islamabad)" };
export const DEFAULT_CITIES: { id: string; label: string }[] = [
  { id: "Asia/Karachi", label: "Islamabad" }, { id: "Asia/Dubai", label: "Dubai" }, { id: "Europe/London", label: "London" }, { id: "America/New_York", label: "New York" },
  { id: "America/New_York", label: "Washington DC" }, { id: "America/Toronto", label: "Toronto" }, { id: "Asia/Singapore", label: "Singapore" }, { id: "Asia/Tokyo", label: "Tokyo" },
  { id: "Australia/Sydney", label: "Sydney" }, { id: "Europe/Berlin", label: "Frankfurt" }, { id: "Asia/Riyadh", label: "Riyadh" }, { id: "Asia/Hong_Kong", label: "Hong Kong" },
];
export const isZone = (tz: string): boolean => { try { new Intl.DateTimeFormat("en", { timeZone: tz }); return true; } catch { return false; } };
export function allZones(): string[] { try { const f = (Intl as unknown as { supportedValuesOf?: (k: string) => string[] }).supportedValuesOf; const z = f ? f("timeZone") : []; return z.length ? z : DEFAULT_CITIES.map((c) => c.id); } catch { return DEFAULT_CITIES.map((c) => c.id); } }
export const searchZones = (q: string, limit = 20): string[] => { const w = q.trim().toLowerCase().replace(/\s+/g, "_"); return w ? allZones().filter((z) => z.toLowerCase().includes(w)).slice(0, limit) : []; };

/** Offset of a zone from UTC at an instant, in minutes (includes daylight saving). */
export function offsetMinutes(ms: number, tz: string): number {
  const f = new Intl.DateTimeFormat("en-US", { timeZone: tz, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit" });
  const o: Record<string, number> = {};
  for (const p of f.formatToParts(new Date(ms))) if (p.type !== "literal") o[p.type] = Number(p.value);
  const asUtc = Date.UTC(o.year, o.month - 1, o.day, o.hour, o.minute, o.second);
  return Math.round((asUtc - Math.floor(ms / 1000) * 1000) / 60000);
}
export const offsetLabel = (min: number): string => `UTC${min < 0 ? "-" : "+"}${String(Math.floor(Math.abs(min) / 60)).padStart(2, "0")}:${String(Math.abs(min) % 60).padStart(2, "0")}`;
export const timeIn = (ms: number, tz: string, seconds = false) => new Intl.DateTimeFormat([], { timeZone: tz, hour: "2-digit", minute: "2-digit", ...(seconds ? { second: "2-digit" } : {}), hourCycle: "h23" }).format(new Date(ms));
export const dateIn = (ms: number, tz: string) => new Intl.DateTimeFormat([], { timeZone: tz, weekday: "short", day: "2-digit", month: "short", year: "numeric" }).format(new Date(ms));
export function hourIn(ms: number, tz: string): number { return Number(new Intl.DateTimeFormat("en-GB", { timeZone: tz, hour: "2-digit", hourCycle: "h23" }).format(new Date(ms))); }
export function weekdayIn(ms: number, tz: string): number { return ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].indexOf(new Intl.DateTimeFormat("en-US", { timeZone: tz, weekday: "short" }).format(new Date(ms))); }
export const isDay = (ms: number, tz: string): boolean => { const h = hourIn(ms, tz); return h >= 6 && h < 18; }; // simple day/night; not sunrise-accurate

/** Typical office hours 09:00-18:00, Monday to Friday, in that zone. Weekend rules differ in some countries (e.g. Fri-Sat); the page says "typical". */
export function businessState(ms: number, tz: string): "open" | "closed" | "weekend" {
  const wd = weekdayIn(ms, tz); if (wd === 0 || wd === 6) return "weekend";
  const h = hourIn(ms, tz); return h >= 9 && h < 18 ? "open" : "closed";
}

/** Converts a wall-clock time in `fromTz` ("2026-11-05", "15:30") to the real instant. Handles daylight saving; nonexistent times shift forward. */
export function zonedToInstant(date: string, time: string, tz: string): number | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date), t = /^(\d{1,2}):(\d{2})$/.exec(time);
  if (!m || !t || !isZone(tz)) return null;
  const guess = Date.UTC(+m[1], +m[2] - 1, +m[3], +t[1], +t[2]);
  const chk = new Date(guess);
  if (chk.getUTCFullYear() !== +m[1] || chk.getUTCMonth() !== +m[2] - 1 || chk.getUTCDate() !== +m[3] || +t[1] > 23 || +t[2] > 59) return null; // rejects 2026-13-40 and 25:00
  let ms = guess - offsetMinutes(guess, tz) * 60000;
  ms = guess - offsetMinutes(ms, tz) * 60000; // second pass settles the DST edge
  return ms;
}
/** Hour-by-hour overlap of office hours across zones for a given date (for finding a shared meeting slot). */
export function overlapHours(date: string, zones: string[]): number[] {
  const out: number[] = [];
  for (let h = 0; h < 24; h++) { const ms = zonedToInstant(date, `${h}:00`, zones[0]); if (ms !== null && zones.every((z) => businessState(ms, z) === "open")) out.push(h); }
  return out;
}
