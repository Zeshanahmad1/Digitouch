/**
 * Operational profile, self-service. Every signed-in person edits THEIR OWN work details here.
 * What a person may set: designation (free text, only while no designation was assigned by an administrator), skills, languages,
 * working hours (HH:MM), time zone, work notes, availability and the e-mail notification switch.
 * What stays with administrators (never accepted here): role, NOC level, teams, manager, account status, portal access.
 */
const clean = (v: unknown) => String(v ?? "").replace(/[\u0000-\u001f]/g, " ").replace(/\s+/g, " ").trim();

export const AVAILABILITY_VALUES = ["available", "busy", "away", "offline", "on_leave", "dnd"] as const;
export const SELF_LIMITS = { designation: 80, skills: 30, skillLen: 40, languages: 10, languageLen: 30, notes: 300 } as const;

export type SelfStored = Record<string, unknown>;
export type SelfResult = { ok: true; next: SelfStored; changed: string[] } | { ok: false; error: string };

/** A list sent as an array or as "a, b, c"; trimmed, de-duplicated (case-insensitive), bounded. */
export function toList(v: unknown, maxItems: number, maxLen: number): string[] | null {
  const raw = Array.isArray(v) ? v : typeof v === "string" ? v.split(/[,\n;]+/) : null;
  if (!raw) return null;
  const seen = new Set<string>(); const out: string[] = [];
  for (const item of raw) {
    const t = clean(item); if (!t) continue;
    const k = t.toLowerCase(); if (seen.has(k)) continue;
    seen.add(k); out.push(t.slice(0, maxLen));
    if (out.length >= maxItems) break;
  }
  return out;
}

export const validTime = (v: string) => /^([01]\d|2[0-3]):[0-5]\d$/.test(v);
export function validZone(tz: string): boolean {
  try { new Intl.DateTimeFormat("en", { timeZone: tz }); return true; } catch { return false; }
}

export function applySelfProfile(stored: SelfStored, body: Record<string, unknown>): SelfResult {
  const next: SelfStored = { ...stored };
  const changed: string[] = [];
  const set = (key: string, value: unknown) => {
    if (JSON.stringify(stored[key] ?? (Array.isArray(value) ? [] : "")) !== JSON.stringify(value)) changed.push(key);
    next[key] = value;
  };

  if (body.designation !== undefined) {
    const d = clean(body.designation);
    if (d.length > SELF_LIMITS.designation) return { ok: false, error: `Designation must be ${SELF_LIMITS.designation} characters or fewer.` };
    const assigned = stored.designationId != null && stored.designationId !== "";
    if (assigned && d !== clean(stored.designation)) { /* an administrator-assigned designation wins; ignore silently */ }
    else set("designation", d);
  }
  if (body.skills !== undefined) {
    const l = toList(body.skills, SELF_LIMITS.skills, SELF_LIMITS.skillLen);
    if (!l) return { ok: false, error: "Skills must be a list." };
    set("skills", l);
  }
  if (body.languages !== undefined) {
    const l = toList(body.languages, SELF_LIMITS.languages, SELF_LIMITS.languageLen);
    if (!l) return { ok: false, error: "Languages must be a list." };
    set("languages", l);
  }
  if (body.shiftStart !== undefined || body.shiftEnd !== undefined) {
    const s = body.shiftStart !== undefined ? clean(body.shiftStart) : clean(stored.shiftStart);
    const e = body.shiftEnd !== undefined ? clean(body.shiftEnd) : clean(stored.shiftEnd);
    if ((s && !validTime(s)) || (e && !validTime(e))) return { ok: false, error: "Working hours use HH:MM (for example 09:00)." };
    if (Boolean(s) !== Boolean(e)) return { ok: false, error: "Set both the start and the end of your working hours, or clear both." };
    set("shiftStart", s); set("shiftEnd", e);
  }
  if (body.timezone !== undefined) {
    const tz = clean(body.timezone);
    if (tz && !validZone(tz)) return { ok: false, error: "Choose a valid time zone (for example Asia/Karachi)." };
    set("timezone", tz);
  }
  if (body.workNotes !== undefined) {
    const n = String(body.workNotes ?? "").replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, "").trim();
    if (n.length > SELF_LIMITS.notes) return { ok: false, error: `Work notes must be ${SELF_LIMITS.notes} characters or fewer.` };
    set("workNotes", n);
  }
  if (body.availability !== undefined) {
    const a = clean(body.availability);
    if (!(AVAILABILITY_VALUES as readonly string[]).includes(a)) return { ok: false, error: "Invalid availability." };
    set("availability", a);
  }
  if (body.notifyEmail !== undefined) set("notifyEmail", body.notifyEmail === true);
  return { ok: true, next, changed };
}
