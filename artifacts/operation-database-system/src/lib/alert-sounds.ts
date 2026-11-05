/**
 * Alert sounds for everything that happens in the NOC. All are made from simple tones in the browser (no files),
 * in the high, bright range so they cut through, with the most urgent ones the most distinct.
 */
import { playTones, type Tone } from "./notification-sound.ts";
import { getPrefs } from "./sound-prefs.ts";
import { announce, type AlertTone } from "./alert-overlay.ts";

export type SoundId =
  | "ticket-new" | "ticket-assigned" | "followup" | "alarm-p1" | "alarm-p2" | "alarm-low"
  | "escalation" | "sla-warning" | "sla-breach" | "reminder" | "notify" | "success";

type Def = { label: string; hint: string; group: "Alarms" | "Tickets" | "Team"; tones: Tone[]; cooldownMs: number };

export const SOUNDS: Record<SoundId, Def> = {
  "alarm-p1": { label: "Critical alarm (P1)", hint: "fast two-tone siren", group: "Alarms", cooldownMs: 8000,
    tones: [0, 0.2, 0.4, 0.6, 0.8, 1.0].map((s, i) => ({ frequency: i % 2 ? 1175 : 1568, start: s, duration: 0.19, gain: 0.5, type: "sawtooth" as const })) },
  "alarm-p2": { label: "Major alarm (P2)", hint: "three sharp beeps", group: "Alarms", cooldownMs: 6000,
    tones: [0, 0.22, 0.44].map((s) => ({ frequency: 1397, start: s, duration: 0.13, gain: 0.7, type: "triangle" as const })) },
  "alarm-low": { label: "Minor alarm", hint: "one soft bell", group: "Alarms", cooldownMs: 6000,
    tones: [{ frequency: 1047, start: 0, duration: 0.3, gain: 0.6, type: "triangle" }] },
  "sla-breach": { label: "SLA breached", hint: "high alternating alert", group: "Tickets", cooldownMs: 5000,
    tones: [{ frequency: 1976, start: 0, duration: 0.14, gain: 0.5, type: "square" }, { frequency: 1480, start: 0.15, duration: 0.14, gain: 0.5, type: "square" }, { frequency: 1976, start: 0.3, duration: 0.14, gain: 0.5, type: "square" }, { frequency: 1480, start: 0.45, duration: 0.2, gain: 0.5, type: "square" }] },
  escalation: { label: "Escalation", hint: "two rising pairs", group: "Tickets", cooldownMs: 3000,
    tones: [{ frequency: 880, start: 0, duration: 0.12, type: "triangle" }, { frequency: 1175, start: 0.12, duration: 0.18, type: "triangle" }, { frequency: 988, start: 0.36, duration: 0.12, type: "triangle" }, { frequency: 1319, start: 0.48, duration: 0.22, type: "triangle" }] },
  "sla-warning": { label: "SLA warning", hint: "double chime", group: "Tickets", cooldownMs: 4000,
    tones: [{ frequency: 1568, start: 0, duration: 0.14 }, { frequency: 1568, start: 0.2, duration: 0.2 }] },
  "ticket-new": { label: "New ticket", hint: "bright ding", group: "Tickets", cooldownMs: 2500,
    tones: [{ frequency: 1319, start: 0, duration: 0.09 }, { frequency: 1760, start: 0.09, duration: 0.2 }] },
  "ticket-assigned": { label: "Ticket assigned to me", hint: "rising chime", group: "Tickets", cooldownMs: 2500,
    tones: [{ frequency: 988, start: 0, duration: 0.1 }, { frequency: 1319, start: 0.1, duration: 0.1 }, { frequency: 1568, start: 0.2, duration: 0.22 }] },
  followup: { label: "Customer replied", hint: "quick sparkle", group: "Tickets", cooldownMs: 2500,
    tones: [{ frequency: 1047, start: 0, duration: 0.09 }, { frequency: 1319, start: 0.09, duration: 0.09 }, { frequency: 1568, start: 0.18, duration: 0.09 }, { frequency: 2093, start: 0.27, duration: 0.2 }] },
  reminder: { label: "Reminder", hint: "two falling notes", group: "Team", cooldownMs: 3000,
    tones: [{ frequency: 1319, start: 0, duration: 0.12 }, { frequency: 1047, start: 0.15, duration: 0.2 }] },
  notify: { label: "Other notification", hint: "soft ping", group: "Team", cooldownMs: 1500,
    tones: [{ frequency: 1568, start: 0, duration: 0.18, type: "triangle" }] },
  success: { label: "Done / success", hint: "short sparkle", group: "Team", cooldownMs: 800,
    tones: [{ frequency: 1047, start: 0, duration: 0.08 }, { frequency: 1568, start: 0.09, duration: 0.08 }, { frequency: 2093, start: 0.18, duration: 0.18 }] },
};

export const SOUND_IDS = Object.keys(SOUNDS) as SoundId[];

const lastPlayed = new Map<SoundId, number>();

/**
 * Plays one alert sound. It stays quiet when that sound is switched off, or when the same sound just played
 * (a burst of events must not become a burst of noise). `force` is for the Test buttons.
 * Returns true when the sound was played (or would have been, if the browser has audio).
 */
const TONE: Record<SoundId, AlertTone> = {
  "alarm-p1": "critical", "alarm-p2": "critical", "alarm-low": "warn", "sla-breach": "critical", escalation: "warn", "sla-warning": "warn",
  "ticket-new": "info", "ticket-assigned": "info", followup: "info", reminder: "info", notify: "info", success: "ok",
};
const PAGE: Partial<Record<SoundId, string>> = {
  "alarm-p1": "/alarms", "alarm-p2": "/alarms", "alarm-low": "/alarms", "sla-breach": "/tickets", "sla-warning": "/tickets", escalation: "/escalations",
  "ticket-new": "/tickets", "ticket-assigned": "/tickets", followup: "/tickets", reminder: "/tasks",
};

/**
 * Plays one alert sound AND shows a 5-second card saying what it is. The card appears even if that sound is switched off
 * (a muted sound is still news); it stays quiet only when the same alert just fired (a burst must not become a burst of noise).
 * `detail` / `href` add the specifics (which ticket, who). `force` is for the Test buttons.
 * Returns true when the sound was played (or would have been, if the browser has audio).
 */
export function playSound(id: SoundId, opts: { force?: boolean; now?: number; detail?: string; href?: string } = {}): boolean {
  const def = SOUNDS[id];
  if (!def) return false;
  const now = opts.now ?? Date.now();
  if (!opts.force) {
    const last = lastPlayed.get(id);
    if (last !== undefined && now - last < def.cooldownMs) return false;
  }
  lastPlayed.set(id, now);
  announce({ title: def.label, detail: opts.detail, tone: TONE[id], href: opts.href ?? PAGE[id] });
  if (!opts.force && getPrefs().muted[id]) return false;
  playTones(def.tones);
  return true;
}

/** Which sound a "tickets-changed" live event should make (alarms by severity, new customer tickets), or null for none. */
export function soundForTicketEvent(reason: string, severity?: string): SoundId | null {
  const r = String(reason ?? "").toLowerCase();
  if (r === "alarm") {
    const s = String(severity ?? "").toUpperCase();
    return s === "P1" ? "alarm-p1" : s === "P2" ? "alarm-p2" : "alarm-low";
  }
  return r === "inbound" || r === "live-chat" ? "ticket-new" : null;
}

/** Which sound a personal notification makes, judged from its title. */
export function soundForNotification(title: string): SoundId {
  const t = String(title ?? "").toLowerCase();
  if (/sla.*(breach|overdue|missed)|breached/.test(t)) return "sla-breach";
  if (/sla|due soon|about to/.test(t)) return "sla-warning";
  if (/escalat/.test(t)) return "escalation";
  if (/assign/.test(t)) return "ticket-assigned";
  if (/repl|follow/.test(t)) return "followup";
  if (/completed on time/.test(t)) return "success";
  if (/remind/.test(t)) return "reminder";
  return "notify";
}
