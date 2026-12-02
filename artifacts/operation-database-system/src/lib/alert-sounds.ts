import { announce } from "@/lib/alert-overlay";
import { notificationSoundsOn, playTones, type Tone } from "@/lib/notification-sound";
import { getPrefs } from "@/lib/sound-prefs";

export type SoundGroup = "Alarms" | "Tickets" | "Team";

export type SoundDef = {
  group: SoundGroup;
  label: string;
  hint: string;
  tones: Tone[];
  overlayTone: "info" | "warn" | "error" | "ok";
};

export const SOUNDS: Record<string, SoundDef> = {
  alarm_p1: {
    group: "Alarms",
    label: "P1 Critical alarm",
    hint: "Urgent two-step chime for service-down incidents",
    overlayTone: "error",
    tones: [
      { frequency: 880, start: 0, duration: 0.14, type: "triangle" },
      { frequency: 1174.66, start: 0.14, duration: 0.16, type: "triangle" },
      { frequency: 880, start: 0.32, duration: 0.14, type: "triangle" },
      { frequency: 1174.66, start: 0.46, duration: 0.22, type: "triangle" },
    ],
  },
  alarm_p2: {
    group: "Alarms",
    label: "P2 Major alarm",
    hint: "Firm double pulse for degraded routing or high error rate",
    overlayTone: "warn",
    tones: [
      { frequency: 659.25, start: 0, duration: 0.14, type: "triangle" },
      { frequency: 880, start: 0.15, duration: 0.22, type: "triangle" },
    ],
  },
  alarm_p3: {
    group: "Alarms",
    label: "P3 Minor alarm",
    hint: "Single clear chime for minor threshold warnings",
    overlayTone: "warn",
    tones: [
      { frequency: 587.33, start: 0, duration: 0.12 },
      { frequency: 739.99, start: 0.11, duration: 0.18 },
    ],
  },
  alarm_p4: {
    group: "Alarms",
    label: "P4 Notice alarm",
    hint: "Soft ping for informational monitoring notices",
    overlayTone: "info",
    tones: [{ frequency: 523.25, start: 0, duration: 0.2 }],
  },
  ticket_new: {
    group: "Tickets",
    label: "New customer ticket",
    hint: "Bright rising interval when a ticket enters the queue",
    overlayTone: "info",
    tones: [
      { frequency: 587.33, start: 0, duration: 0.1 },
      { frequency: 880, start: 0.09, duration: 0.18 },
    ],
  },
  followup: {
    group: "Tickets",
    label: "Customer reply",
    hint: "Two-note notification for inbound ticket replies",
    overlayTone: "info",
    tones: [
      { frequency: 659.25, start: 0, duration: 0.1 },
      { frequency: 783.99, start: 0.09, duration: 0.16 },
    ],
  },
  sla_warn: {
    group: "Tickets",
    label: "SLA breach / warning",
    hint: "Attention chime when an SLA target approaches breach",
    overlayTone: "warn",
    tones: [
      { frequency: 783.99, start: 0, duration: 0.12, type: "triangle" },
      { frequency: 659.25, start: 0.13, duration: 0.14, type: "triangle" },
      { frequency: 783.99, start: 0.28, duration: 0.18, type: "triangle" },
    ],
  },
  escalation: {
    group: "Tickets",
    label: "Ticket escalation",
    hint: "Stepped triple tone when a ticket is escalated",
    overlayTone: "error",
    tones: [
      { frequency: 523.25, start: 0, duration: 0.1, type: "triangle" },
      { frequency: 659.25, start: 0.1, duration: 0.1, type: "triangle" },
      { frequency: 987.77, start: 0.2, duration: 0.24, type: "triangle" },
    ],
  },
  assignment: {
    group: "Team",
    label: "Assigned to you",
    hint: "Soft bell when a ticket, task, or incident is assigned",
    overlayTone: "info",
    tones: [
      { frequency: 523.25, start: 0, duration: 0.11 },
      { frequency: 659.25, start: 0.1, duration: 0.18 },
    ],
  },
  notice: {
    group: "Team",
    label: "Notice board",
    hint: "Gentle chime for company announcements and handovers",
    overlayTone: "info",
    tones: [{ frequency: 587.33, start: 0, duration: 0.26, type: "triangle" }],
  },
  meeting: {
    group: "Team",
    label: "Meeting alert",
    hint: "Three-note rise for meeting invites and starts",
    overlayTone: "info",
    tones: [
      { frequency: 523.25, start: 0, duration: 0.1 },
      { frequency: 659.25, start: 0.1, duration: 0.1 },
      { frequency: 880, start: 0.2, duration: 0.22 },
    ],
  },
};

export const SOUND_IDS = Object.keys(SOUNDS);

export function playSound(
  id: string,
  opts?: { force?: boolean; detail?: string; href?: string },
): void {
  const def = SOUNDS[id];
  if (!def) return;
  if (opts?.detail) {
    announce({
      title: def.label,
      detail: opts.detail,
      tone: def.overlayTone,
      href: opts.href,
    });
  }
  const prefs = getPrefs();
  if (!opts?.force && (!notificationSoundsOn() || prefs.muted[id])) return;
  playTones(def.tones);
}

export function soundForTicketEvent(reason: string, severity?: string): string | null {
  const r = reason.toLowerCase();
  const s = String(severity ?? "").toUpperCase();
  if (r === "alarm" || r.includes("alarm")) {
    if (s === "P1" || s === "CRITICAL") return "alarm_p1";
    if (s === "P2" || s === "HIGH" || s === "MAJOR") return "alarm_p2";
    if (s === "P3" || s === "MEDIUM" || s === "MINOR") return "alarm_p3";
    return "alarm_p4";
  }
  if (r.includes("sla") || r.includes("breach")) return "sla_warn";
  if (r.includes("escalat")) return "escalation";
  if (r.includes("assign")) return "assignment";
  if (r.includes("reply") || r.includes("followup") || r.includes("inbound")) return "followup";
  if (r.includes("create") || r.includes("new") || r.includes("ticket")) return "ticket_new";
  return null;
}

export function soundForNotification(title: string): string {
  const t = title.toLowerCase();
  if (t.includes("p1") || t.includes("critical")) return "alarm_p1";
  if (t.includes("alarm") || t.includes("outage")) return "alarm_p2";
  if (t.includes("escalat")) return "escalation";
  if (t.includes("sla") || t.includes("breach")) return "sla_warn";
  if (t.includes("meeting") || t.includes("call")) return "meeting";
  if (t.includes("assign")) return "assignment";
  if (t.includes("reply") || t.includes("follow")) return "followup";
  if (t.includes("notice") || t.includes("handover")) return "notice";
  return "ticket_new";
}
