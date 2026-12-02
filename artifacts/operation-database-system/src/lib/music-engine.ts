import { MOODS } from "@/lib/music-theory";
import { getSharedAudioContext } from "@/lib/notification-sound";
import { getPrefs, onAlertDuck, setPrefs, subscribePrefs, type MusicSource } from "@/lib/sound-prefs";

export type LibraryTrack = { title: string; src: string };
export type LibraryFolder = { id: string; label: string; hint: string; tracks: LibraryTrack[] };
export type LocalTrack = { id: string; name: string; size: number };

export type MusicState = {
  playing: boolean;
  nowPlaying: string;
  library: LibraryFolder[];
  tracks: LocalTrack[];
  error: string | null;
};

const DB_NAME = "ops-local-music-v1";
const STORE_NAME = "tracks";
const MAX_TRACKS = 12;
const MAX_BYTES = 30 * 1024 * 1024;

type StoredTrack = LocalTrack & { blob: Blob; addedAt: number };

let state: MusicState = {
  playing: false,
  nowPlaying: "",
  library: [],
  tracks: [],
  error: null,
};

const listeners = new Set<() => void>();
const notify = () => {
  for (const fn of listeners) fn();
};
const setState = (patch: Partial<MusicState>) => {
  state = { ...state, ...patch };
  notify();
};

let wired = false;
let synthTimer: number | null = null;
let synthStep = 0;
let audioEl: HTMLAudioElement | null = null;
let objectUrl: string | null = null;
let duckUntil = 0;

function duckFactor(): number {
  return Date.now() < duckUntil ? 0.25 : 1;
}

function effectiveMusicGain(): number {
  return Math.max(0, Math.min(1, getPrefs().musicVolume * duckFactor()));
}

function stopSynth() {
  if (synthTimer !== null) {
    window.clearInterval(synthTimer);
    synthTimer = null;
  }
}

function stopAudioEl() {
  if (audioEl) {
    audioEl.pause();
    audioEl.removeAttribute("src");
    audioEl.load();
  }
  if (objectUrl) {
    URL.revokeObjectURL(objectUrl);
    objectUrl = null;
  }
}

function playMoodNote() {
  const prefs = getPrefs();
  if (!state.playing || prefs.source !== "built-in") return;
  const ctx = getSharedAudioContext();
  if (!ctx) return;
  const mood = MOODS[prefs.mood] ?? MOODS.focus;
  const vol = effectiveMusicGain();
  if (vol <= 0.005) return;

  const pattern = [0, 2, 4, 3, 1, 5, 2, 4];
  const freq = mood.scale[pattern[synthStep % pattern.length] % mood.scale.length];
  synthStep += 1;

  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = mood.waveform;
  osc.frequency.value = freq;

  const now = ctx.currentTime;
  const dur = Math.max(0.8, 60 / mood.bpm);
  gain.gain.setValueAtTime(0.0001, now);
  gain.gain.linearRampToValueAtTime(0.08 * vol, now + 0.08);
  gain.gain.exponentialRampToValueAtTime(0.0001, now + dur * 0.95);

  osc.connect(gain);
  gain.connect(ctx.destination);
  osc.start(now);
  osc.stop(now + dur);
}

function startSynth() {
  stopAudioEl();
  stopSynth();
  const mood = MOODS[getPrefs().mood] ?? MOODS.focus;
  const intervalMs = Math.max(350, Math.round((60_000 / mood.bpm)));
  setState({ playing: true, nowPlaying: `${mood.label} · ${mood.bpm} BPM`, error: null });
  playMoodNote();
  synthTimer = window.setInterval(playMoodNote, intervalMs);
}

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === "undefined") {
      reject(new Error("Browser storage is unavailable."));
      return;
    }
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME, { keyPath: "id" });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error("Could not open audio database."));
  });
}

async function listLocalTracks(): Promise<StoredTrack[]> {
  try {
    const db = await openDb();
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, "readonly");
      const req = tx.objectStore(STORE_NAME).getAll();
      req.onsuccess = () => {
        const items = ((req.result as StoredTrack[]) ?? []).sort((a, b) => a.addedAt - b.addedAt);
        resolve(items);
      };
      req.onerror = () => reject(req.error);
    });
  } catch {
    return [];
  }
}

async function getLocalTrackBlob(id: string): Promise<StoredTrack | null> {
  try {
    const db = await openDb();
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, "readonly");
      const req = tx.objectStore(STORE_NAME).get(id);
      req.onsuccess = () => resolve((req.result as StoredTrack) ?? null);
      req.onerror = () => reject(req.error);
    });
  } catch {
    return null;
  }
}

function ensureAudioEl(): HTMLAudioElement {
  if (!audioEl) {
    audioEl = new Audio();
    audioEl.preload = "auto";
    audioEl.addEventListener("ended", () => {
      void nextTrack();
    });
    audioEl.addEventListener("error", () => {
      setState({ playing: false, error: "Could not play the selected audio track." });
    });
  }
  audioEl.volume = effectiveMusicGain();
  return audioEl;
}

async function playLocalById(id: string): Promise<void> {
  stopSynth();
  stopAudioEl();
  const track = await getLocalTrackBlob(id);
  if (!track) {
    setState({ playing: false, error: "Select or add a track under My music first." });
    return;
  }
  const el = ensureAudioEl();
  objectUrl = URL.createObjectURL(track.blob);
  el.src = objectUrl;
  el.volume = effectiveMusicGain();
  try {
    await el.play();
    setState({ playing: true, nowPlaying: track.name, error: null });
  } catch {
    setState({ playing: false, error: "Click Play again to start audio playback." });
  }
}

async function startActiveSource(): Promise<void> {
  const prefs = getPrefs();
  if (prefs.source === "built-in") {
    startSynth();
    return;
  }
  if (prefs.source === "library") {
    const folder = state.library.find((f) => f.id === prefs.libraryFolder) ?? state.library[0];
    const src = prefs.libraryTrack || folder?.tracks[0]?.src;
    if (!folder || !src) {
      setState({ playing: false, error: "No built-in library files are bundled in this build." });
      return;
    }
    stopSynth();
    stopAudioEl();
    const el = ensureAudioEl();
    el.src = src;
    try {
      await el.play();
      const title = folder.tracks.find((t) => t.src === src)?.title ?? "Library track";
      setState({ playing: true, nowPlaying: title, error: null });
    } catch {
      setState({ playing: false, error: "Could not play that library file." });
    }
    return;
  }
  const targetId = prefs.trackId || state.tracks[0]?.id;
  if (!targetId) {
    setState({ playing: false, error: "Add an audio file from your device first." });
    return;
  }
  if (!prefs.trackId) setPrefs({ trackId: targetId });
  await playLocalById(targetId);
}

export function getMusicState(): MusicState {
  return state;
}

export function subscribeMusic(fn: () => void): () => void {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}

export function wireMusic(): void {
  if (wired || typeof window === "undefined") return;
  wired = true;

  void listLocalTracks().then((rows) => {
    setState({
      tracks: rows.map(({ id, name, size }) => ({ id, name, size })),
    });
  });

  subscribePrefs(() => {
    if (audioEl) audioEl.volume = effectiveMusicGain();
  });

  onAlertDuck(() => {
    duckUntil = Date.now() + 1800;
    if (audioEl) audioEl.volume = effectiveMusicGain();
    window.setTimeout(() => {
      if (audioEl) audioEl.volume = effectiveMusicGain();
    }, 1850);
  });
}

export function musicToggle(): void {
  if (state.playing) {
    stopSynth();
    stopAudioEl();
    setState({ playing: false, error: null });
  } else {
    void startActiveSource();
  }
}

export function setSource(source: MusicSource): void {
  const wasPlaying = state.playing;
  stopSynth();
  stopAudioEl();
  setPrefs({ source });
  setState({ playing: false, error: null });
  if (wasPlaying) void startActiveSource();
}

export function setMood(mood: string): void {
  setPrefs({ mood, source: "built-in" });
  if (state.playing) startSynth();
  else {
    const def = MOODS[mood] ?? MOODS.focus;
    setState({ nowPlaying: `${def.label} · ${def.bpm} BPM`, error: null });
  }
}

export function pickLibraryTrack(folderId: string, src: string): void {
  setPrefs({ source: "library", libraryFolder: folderId, libraryTrack: src });
  void startActiveSource();
}

export async function nextTrack(): Promise<void> {
  const prefs = getPrefs();
  if (prefs.source === "library") {
    const folder = state.library.find((f) => f.id === prefs.libraryFolder) ?? state.library[0];
    if (!folder?.tracks.length) return;
    const idx = folder.tracks.findIndex((t) => t.src === prefs.libraryTrack);
    const next = folder.tracks[(idx + 1) % folder.tracks.length];
    pickLibraryTrack(folder.id, next.src);
    return;
  }
  if (prefs.source === "mine" && state.tracks.length) {
    const idx = state.tracks.findIndex((t) => t.id === prefs.trackId);
    const next = state.tracks[(idx + 1) % state.tracks.length];
    setPrefs({ trackId: next.id });
    if (state.playing) await playLocalById(next.id);
  }
}

export async function addTracks(files: FileList): Promise<void> {
  const existing = await listLocalTracks();
  if (existing.length >= MAX_TRACKS) {
    setState({ error: `Limit of ${MAX_TRACKS} local tracks reached. Remove one first.` });
    return;
  }
  const db = await openDb();
  let count = existing.length;
  for (const f of Array.from(files)) {
    if (count >= MAX_TRACKS) break;
    if (f.size > MAX_BYTES) {
      setState({ error: `${f.name} exceeds 30 MB limit.` });
      continue;
    }
    const item: StoredTrack = {
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      name: f.name.replace(/\.[^.]+$/, ""),
      size: f.size,
      blob: f,
      addedAt: Date.now(),
    };
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, "readwrite");
      tx.objectStore(STORE_NAME).put(item);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    count += 1;
    if (!getPrefs().trackId) setPrefs({ trackId: item.id });
  }
  const rows = await listLocalTracks();
  setState({
    tracks: rows.map(({ id, name, size }) => ({ id, name, size })),
    error: null,
  });
}

export async function removeTrack(id: string): Promise<void> {
  const db = await openDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, "readwrite");
    tx.objectStore(STORE_NAME).delete(id);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
  if (getPrefs().trackId === id) {
    if (state.playing && getPrefs().source === "mine") {
      stopAudioEl();
      setState({ playing: false, nowPlaying: "" });
    }
    setPrefs({ trackId: "" });
  }
  const rows = await listLocalTracks();
  setState({ tracks: rows.map(({ id: tid, name, size }) => ({ id: tid, name, size })) });
}
