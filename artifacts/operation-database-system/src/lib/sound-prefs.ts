/**
 * Saved sound settings (volumes, mood, which sounds are muted). Kept in this browser only.
 * Plain data and a tiny store, so the screen can follow changes and the audio code can read them.
 */
import { MOODS, type Mood } from "./music-theory.ts";

export type SoundPrefs = {
  alertVolume: number; // 0..1  all alert sounds
  musicVolume: number; // 0..1  background music
  musicOn: boolean;
  mood: Mood;
  source: "built-in" | "mine" | "library";
  trackId: number | null;
  libraryFolder: string; // folder id from public/music/manifest.json (vita-mahjong, pressure-relief, serotonin)
  libraryTrack: string; // track src inside that folder
  muted: Record<string, boolean>; // alert sound id -> true when switched off
};

export const DEFAULT_PREFS: SoundPrefs = { alertVolume: 0.8, musicVolume: 0.5, musicOn: false, mood: "balance", source: "built-in", trackId: null, libraryFolder: "vita-mahjong", libraryTrack: "", muted: {} };
const KEY = "ops-sound-v1";

const unit = (v: unknown, fallback: number): number => {
  const n = Number(v);
  return Number.isFinite(n) ? Math.max(0, Math.min(1, n)) : fallback;
};

export function normalizePrefs(raw: unknown): SoundPrefs {
  const o = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const muted: Record<string, boolean> = {};
  if (o.muted && typeof o.muted === "object") {
    for (const [k, v] of Object.entries(o.muted as Record<string, unknown>).slice(0, 50)) if (v === true) muted[k.slice(0, 40)] = true;
  }
  const id = Number(o.trackId);
  return {
    alertVolume: unit(o.alertVolume, DEFAULT_PREFS.alertVolume),
    musicVolume: unit(o.musicVolume, DEFAULT_PREFS.musicVolume),
    musicOn: o.musicOn === true,
    mood: typeof o.mood === "string" && Object.prototype.hasOwnProperty.call(MOODS, o.mood) ? (o.mood as Mood) : DEFAULT_PREFS.mood,
    source: o.source === "mine" ? "mine" : o.source === "library" ? "library" : "built-in",
    trackId: Number.isInteger(id) && id > 0 ? id : null,
    libraryFolder: typeof o.libraryFolder === "string" ? o.libraryFolder.slice(0, 60) : DEFAULT_PREFS.libraryFolder,
    libraryTrack: typeof o.libraryTrack === "string" ? o.libraryTrack.slice(0, 200) : "",
    muted,
  };
}

/** Volume curve for alert sounds: 80% = the loudness the app always had, 100% = about 4 dB louder, 0% = silent. */
export const alertGainFor = (v: number): number => 1.6 * unit(v, 0) ** 2;
/** Volume curve for music (the music bus is already quiet and compressed). */
export const musicGainFor = (v: number): number => 0.55 * unit(v, 0) ** 1.5;

function read(): SoundPrefs {
  try {
    return normalizePrefs(JSON.parse(localStorage.getItem(KEY) || "{}"));
  } catch {
    return { ...DEFAULT_PREFS };
  }
}

let current: SoundPrefs = read();
const listeners = new Set<() => void>();

export const getPrefs = (): SoundPrefs => current;
export const alertGain = (): number => alertGainFor(current.alertVolume);

export function setPrefs(patch: Partial<SoundPrefs>): void {
  current = normalizePrefs({ ...current, ...patch });
  try { localStorage.setItem(KEY, JSON.stringify(current)); } catch { /* private mode: keep working without saving */ }
  listeners.forEach((l) => l());
}

export function subscribePrefs(fn: () => void): () => void {
  listeners.add(fn);
  return () => { listeners.delete(fn); };
}

/** The music lowers itself while an alert plays. The music code registers here; the alert code calls announceAlert(). */
let alertListener: (() => void) | null = null;
export const setAlertListener = (fn: (() => void) | null): void => { alertListener = fn; };
export const announceAlert = (): void => { try { alertListener?.(); } catch { /* never block a sound */ } };
