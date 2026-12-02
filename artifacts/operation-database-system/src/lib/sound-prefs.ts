export type MusicSource = "built-in" | "library" | "mine";

export type SoundPrefs = {
  source: MusicSource;
  mood: string;
  libraryFolder: string;
  libraryTrack: string;
  trackId: string;
  musicVolume: number;
  alertVolume: number;
  muted: Record<string, boolean>;
};

const STORAGE_KEY = "ops-sound-prefs-v1";

const DEFAULTS: SoundPrefs = {
  source: "built-in",
  mood: "focus",
  libraryFolder: "",
  libraryTrack: "",
  trackId: "",
  musicVolume: 0.35,
  alertVolume: 0.75,
  muted: {},
};

const clamp01 = (v: unknown, fallback: number): number => {
  const n = Number(v);
  return Number.isFinite(n) ? Math.max(0, Math.min(1, n)) : fallback;
};

function loadInitial(): SoundPrefs {
  if (typeof window === "undefined") return DEFAULTS;
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return DEFAULTS;
    const parsed = JSON.parse(raw) as Partial<SoundPrefs>;
    const source: MusicSource =
      parsed.source === "library" || parsed.source === "mine" || parsed.source === "built-in"
        ? parsed.source
        : DEFAULTS.source;
    return {
      source,
      mood: typeof parsed.mood === "string" && parsed.mood ? parsed.mood : DEFAULTS.mood,
      libraryFolder: typeof parsed.libraryFolder === "string" ? parsed.libraryFolder : "",
      libraryTrack: typeof parsed.libraryTrack === "string" ? parsed.libraryTrack : "",
      trackId: typeof parsed.trackId === "string" ? parsed.trackId : "",
      musicVolume: clamp01(parsed.musicVolume, DEFAULTS.musicVolume),
      alertVolume: clamp01(parsed.alertVolume, DEFAULTS.alertVolume),
      muted: parsed.muted && typeof parsed.muted === "object" ? { ...parsed.muted } : {},
    };
  } catch {
    return DEFAULTS;
  }
}

let cachedPrefs: SoundPrefs = loadInitial();
const listeners = new Set<() => void>();
const alertDuckListeners = new Set<() => void>();

export function isSoundEnabled(): boolean {
  return cachedPrefs.alertVolume > 0;
}

export function getPrefs(): SoundPrefs {
  return cachedPrefs;
}

export function setPrefs(patch: Partial<SoundPrefs>): SoundPrefs {
  cachedPrefs = {
    ...cachedPrefs,
    ...patch,
    musicVolume: patch.musicVolume !== undefined ? clamp01(patch.musicVolume, cachedPrefs.musicVolume) : cachedPrefs.musicVolume,
    alertVolume: patch.alertVolume !== undefined ? clamp01(patch.alertVolume, cachedPrefs.alertVolume) : cachedPrefs.alertVolume,
    muted: patch.muted ? { ...patch.muted } : cachedPrefs.muted,
  };
  if (typeof window !== "undefined") {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(cachedPrefs));
    } catch {
      /* ignore storage errors */
    }
  }
  for (const fn of listeners) fn();
  return cachedPrefs;
}

export function subscribePrefs(fn: () => void): () => void {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}

export function alertGain(): number {
  return cachedPrefs.alertVolume;
}

export function announceAlert(): void {
  for (const fn of alertDuckListeners) fn();
}

export function onAlertDuck(fn: () => void): () => void {
  alertDuckListeners.add(fn);
  return () => {
    alertDuckListeners.delete(fn);
  };
}
