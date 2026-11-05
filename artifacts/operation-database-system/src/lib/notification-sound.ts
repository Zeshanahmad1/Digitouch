/**
 * Lightweight, dependency-free notification sounds generated with the Web
 * Audio API. No binary asset is shipped — every tone is synthesized at
 * playback time, so there is nothing to download and nothing that can 404.
 */

import { alertGain, announceAlert } from "./sound-prefs.ts";

let sharedContext: AudioContext | null = null;
let notificationSoundsEnabled = true;

export function setNotificationSoundsEnabled(enabled: boolean) {
  notificationSoundsEnabled = enabled;
}

function getContext(): AudioContext | null {
  if (typeof window === "undefined") return null;
  const Ctor =
    window.AudioContext ??
    (window as unknown as { webkitAudioContext?: typeof AudioContext })
      .webkitAudioContext;
  if (!Ctor) return null;
  if (!sharedContext) {
    sharedContext = new Ctor();
  }
  if (sharedContext.state === "suspended") {
    void sharedContext.resume();
  }
  return sharedContext;
}

export type Tone = {
  frequency: number;
  start: number;
  duration: number;
  gain?: number;
  type?: OscillatorType;
};

export function playTones(tones: Tone[]) {
  if (!notificationSoundsEnabled) return;
  const ctx = getContext();
  if (!ctx) return;
  const master = ctx.createGain();
  master.gain.value = 0.22 * alertGain();
  announceAlert();
  master.connect(ctx.destination);
  const now = ctx.currentTime;
  for (const tone of tones) {
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = tone.type ?? "sine";
    osc.frequency.value = tone.frequency;
    const startAt = now + tone.start;
    const endAt = startAt + tone.duration;
    gain.gain.setValueAtTime(0, startAt);
    gain.gain.linearRampToValueAtTime(tone.gain ?? 0.9, startAt + 0.015);
    gain.gain.exponentialRampToValueAtTime(0.001, endAt);
    osc.connect(gain);
    gain.connect(master);
    osc.start(startAt);
    osc.stop(endAt + 0.02);
  }
}

/** A short two-note chime for a new chat message. */
export function playMessageAlert() {
  playTones([
    { frequency: 740, start: 0, duration: 0.11 },
    { frequency: 988, start: 0.09, duration: 0.16 },
  ]);
}

/** A brighter three-note rise for a meeting invite. */
export function playMeetingAlert() {
  playTones([
    { frequency: 523, start: 0, duration: 0.1 },
    { frequency: 659, start: 0.1, duration: 0.1 },
    { frequency: 880, start: 0.2, duration: 0.22 },
  ]);
}

/** A single soft tone for a notice board announcement. */
export function playNoticeAlert() {
  playTones([{ frequency: 587, start: 0, duration: 0.28, type: "triangle" }]);
}

/**
 * Browsers block audio until the user has interacted with the page at least
 * once. Call this from any click handler early in the session (e.g. the
 * sidebar) to warm up the shared AudioContext ahead of the first real alert.
 */
export function primeNotificationSounds() {
  getContext();
}

/** For the music player, which shares the same audio context. */
export const getSharedAudioContext = (): AudioContext | null => getContext();

/** False when "Notification sounds" is switched off in Settings. */
export const notificationSoundsOn = (): boolean => notificationSoundsEnabled;

/**
 * Browsers keep audio locked until the person touches the page once. Unlock (and re-unlock after the tab sleeps) on the
 * first tap, click or key press anywhere, so the first real alert is never silent.
 */
if (typeof window !== "undefined") {
  const unlock = () => { try { getContext(); } catch { /* audio unavailable */ } };
  for (const ev of ["pointerdown", "keydown", "touchstart"]) window.addEventListener(ev, unlock, { passive: true });
  document.addEventListener("visibilitychange", () => { if (!document.hidden) unlock(); });
}
