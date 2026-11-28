/**
 * Background music for the workspace: the built-in melody (written by music-theory.ts, played here with Web Audio)
 * or the person's own audio files (kept in this browser, IndexedDB). Play / pause, next, mood and volume.
 *
 * Browsers only allow sound after a click: the Play button is that click, and a switched-on player restarts itself
 * on the first click or key press after a page reload. Music lowers itself while an alert sound plays.
 * Nothing here ever throws into the page; problems show up as a message in the player.
 */
import { getSharedAudioContext } from "./notification-sound.ts";
import { MOODS, barSeconds, createComposer, midiToHz, type Mood, type NoteEvent } from "./music-theory.ts";
import { getPrefs, musicGainFor, setAlertListener, setPrefs, subscribePrefs } from "./sound-prefs.ts";

export type TrackInfo = { id: number; name: string; size: number };
export type LibraryTrack = { title: string; src: string };
export type LibraryFolder = { id: string; label: string; hint: string; tracks: LibraryTrack[] };
export type MusicState = { playing: boolean; tracks: TrackInfo[]; error: string; nowPlaying: string; library: LibraryFolder[] };

const MAX_TRACKS = 12;
const MAX_BYTES = 30 * 1024 * 1024;

let state: MusicState = { playing: false, tracks: [], error: "", nowPlaying: "", library: [] };
const listeners = new Set<() => void>();
const emit = (patch: Partial<MusicState>): void => { state = { ...state, ...patch }; listeners.forEach((l) => l()); };
export const getMusicState = (): MusicState => state;
export const subscribeMusic = (fn: () => void): (() => void) => { listeners.add(fn); return () => { listeners.delete(fn); }; };

/* ------------------------------ saved tracks (IndexedDB) ------------------------------ */
const DB_NAME = "ops-sound", STORE = "tracks";
const openDb = (): Promise<IDBDatabase> => new Promise((resolve, reject) => {
  const req = indexedDB.open(DB_NAME, 1);
  req.onupgradeneeded = () => { req.result.createObjectStore(STORE, { keyPath: "id", autoIncrement: true }); };
  req.onsuccess = () => resolve(req.result);
  req.onerror = () => reject(req.error);
});
async function run<T>(mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await openDb();
  return new Promise<T>((resolve, reject) => {
    const tx = db.transaction(STORE, mode);
    const req = fn(tx.objectStore(STORE));
    tx.oncomplete = () => { db.close(); resolve(req.result); };
    tx.onerror = () => { db.close(); reject(tx.error); };
  });
}

export async function loadTracks(): Promise<void> {
  try {
    const all = await run("readonly", (s) => s.getAll() as IDBRequest<Array<{ id: number; name: string; size: number }>>);
    emit({ tracks: all.map((t) => ({ id: t.id, name: t.name, size: t.size })) });
  } catch {
    emit({ tracks: [], error: "Your browser cannot keep music files (private window?). The built-in melody still works." });
  }
}

export async function addTracks(files: FileList | File[]): Promise<void> {
  const list = Array.from(files);
  let room = MAX_TRACKS - state.tracks.length;
  const problems: string[] = [];
  for (const f of list) {
    if (!/^audio\//.test(f.type) && !/\.(mp3|m4a|aac|wav|ogg|opus|flac)$/i.test(f.name)) { problems.push(`${f.name}: not an audio file`); continue; }
    if (f.size > MAX_BYTES) { problems.push(`${f.name}: bigger than 30 MB`); continue; }
    if (room <= 0) { problems.push(`${f.name}: the list is full (${MAX_TRACKS} tracks)`); continue; }
    try {
      await run("readwrite", (s) => s.add({ name: f.name.replace(/\.[^.]+$/, "").slice(0, 80), type: f.type, size: f.size, blob: f, addedAt: Date.now() }));
      room -= 1;
    } catch {
      problems.push(`${f.name}: could not be saved`);
    }
  }
  await loadTracks();
  emit({ error: problems.join(" · ") });
}

export async function removeTrack(id: number): Promise<void> {
  try { await run("readwrite", (s) => s.delete(id)); } catch { /* list refresh below shows the truth */ }
  if (getPrefs().trackId === id) { setPrefs({ trackId: null }); if (state.playing && getPrefs().source === "mine") restart(); }
  await loadTracks();
}


/* ------------------------------ music library (bundled into the app: src/assets/music/<folder>/*.mp3) ------------------------------ */
/** The mp3 files are part of the build itself, so they can never be "not found" on the server. */
const FILES = import.meta.glob("../assets/music/**/*.mp3", { eager: true, query: "?url", import: "default" }) as Record<string, string>;
const FOLDER_INFO: Record<string, { label: string; hint: string; order: number }> = {
  "vita-mahjong": { label: "Vita Style", hint: "Soft acoustic guitar, calm puzzle-game feel", order: 0 },
  "pressure-relief": { label: "Pressure relief", hint: "Very slow guitar for stressful moments, 50-56 BPM", order: 1 },
  serotonin: { label: "Serotonin", hint: "Warm and calm, 56-64 BPM", order: 2 },
};
const titleOf = (file: string): string => file.replace(/\.mp3$/i, "").replace(/[-_]+/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());

function buildLibrary(): LibraryFolder[] {
  const byFolder = new Map<string, LibraryTrack[]>();
  for (const [path, src] of Object.entries(FILES)) {
    const m = path.match(/music\/([^/]+)\/([^/]+)$/);
    if (!m) continue;
    byFolder.set(m[1], [...(byFolder.get(m[1]) ?? []), { title: titleOf(m[2]), src }]);
  }
  return [...byFolder.entries()]
    .map(([id, tracks]) => ({ id, label: FOLDER_INFO[id]?.label ?? titleOf(id), hint: FOLDER_INFO[id]?.hint ?? "", tracks: tracks.sort((x, y) => x.title.localeCompare(y.title)) }))
    .sort((x, y) => (FOLDER_INFO[x.id]?.order ?? 9) - (FOLDER_INFO[y.id]?.order ?? 9));
}

// FILES is defined above, so the list can be built safely here (not in the `state` initialiser, which runs earlier).
state = { ...state, library: buildLibrary() };

const libraryQueue = (): LibraryTrack[] => {
  const p = getPrefs();
  return (state.library.find((f) => f.id === p.libraryFolder) ?? state.library[0])?.tracks ?? [];
};

let libFails = 0;
/** Warm the browser cache with the next track so the skip is instant. */
function prefetchNext(current: string): void {
  const q = libraryQueue();
  const i = q.findIndex((t) => t.src === current);
  const nx = q[(i + 1) % q.length];
  if (nx && nx.src !== current) warm(nx.src);
}

const warmed = new Set<string>();
/** Fetches a track's bytes into the browser's HTTP cache ahead of time, so pressing Play (or switching tracks) starts sound immediately instead of waiting for the file to download. Safe to call often; each URL is only fetched once. */
function warm(src: string): void {
  if (!src || warmed.has(src)) return;
  warmed.add(src);
  void fetch(src).catch(() => { warmed.delete(src); });
}
/** Call as soon as the sound panel opens (or the selected library track changes) while nothing is playing yet, so the first Play is instant. */
export function prewarmLibrary(): void {
  const track = libraryQueue().find((t) => t.src === getPrefs().libraryTrack) ?? libraryQueue()[0];
  if (track) warm(track.src);
}

async function startLibrary(gr: Graph): Promise<boolean> {
  const queue = libraryQueue();
  if (!queue.length) { emit({ error: "No library music is built into this app. Rebuild the app so the music files are included." }); return false; }
  const prefs = getPrefs();
  const track = queue.find((t) => t.src === prefs.libraryTrack) ?? queue[0];
  const el = new Audio();
  el.preload = "auto";
  el.src = track.src;
  audioEl = el;
  el.onended = () => { libFails = 0; void nextTrack(); };
  el.onerror = () => {
    libFails += 1;
    emit({ error: `"${track.title}" could not be loaded.` });
    if (libFails < queue.length) void nextTrack(); else { libFails = 0; musicStop(); }
  };
  gr.ctx.createMediaElementSource(el).connect(gr.dry);
  setPrefs({ libraryFolder: (state.library.find((f) => f.tracks.includes(track)) ?? state.library[0]).id, libraryTrack: track.src });
  emit({ nowPlaying: track.title });
  await el.play();
  prefetchNext(track.src);
  return true;
}

export function pickLibraryTrack(folderId: string, src: string): void {
  setPrefs({ source: "library", libraryFolder: folderId, libraryTrack: src });
  void musicStart();
}

/* ------------------------------ audio graph ------------------------------ */
type Graph = { ctx: AudioContext; session: GainNode; duck: GainNode; volume: GainNode; dry: GainNode; send: GainNode; leadBus: GainNode };
let graph: Graph | null = null;
let timer: number | null = null;
let composer: ReturnType<typeof createComposer> | null = null;
let nextBarAt = 0;
let audioEl: HTMLAudioElement | null = null;
let audioUrl = "";
let starting = false;

function impulse(ctx: AudioContext, seconds = 2.2): AudioBuffer {
  const len = Math.floor(ctx.sampleRate * seconds);
  const buf = ctx.createBuffer(2, len, ctx.sampleRate);
  for (let c = 0; c < 2; c++) {
    const d = buf.getChannelData(c);
    for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / len) ** 2.6;
  }
  return buf;
}

/** One playing session = one graph. Stopping fades it out and throws it away, so nothing already scheduled can leak out. */
function buildGraph(ctx: AudioContext): Graph {
  const volume = ctx.createGain();
  volume.gain.value = musicGainFor(getPrefs().musicVolume);
  const comp = ctx.createDynamicsCompressor();
  comp.threshold.value = -18; comp.ratio.value = 4;
  volume.connect(comp); comp.connect(ctx.destination);
  const duck = ctx.createGain();
  duck.connect(volume);
  const session = ctx.createGain();
  session.gain.value = 0;
  session.connect(duck);
  const dry = ctx.createGain();
  dry.connect(session);
  const send = ctx.createGain();
  send.gain.value = 0.28;
  const verb = ctx.createConvolver();
  verb.buffer = impulse(ctx);
  send.connect(verb); verb.connect(session);
  const leadBus = ctx.createGain();
  const delay = ctx.createDelay(1);
  delay.delayTime.value = 0.36;
  const fb = ctx.createGain();
  fb.gain.value = 0.3;
  leadBus.connect(dry); leadBus.connect(send); leadBus.connect(delay);
  delay.connect(fb); fb.connect(delay); delay.connect(dry); delay.connect(send);
  return { ctx, session, duck, volume, dry, send, leadBus };
}

function env(g: GainNode, t: number, peak: number, attack: number, hold: number, release: number): void {
  g.gain.setValueAtTime(0.0001, t);
  g.gain.linearRampToValueAtTime(peak, t + attack);
  g.gain.setValueAtTime(peak, t + attack + hold);
  g.gain.exponentialRampToValueAtTime(0.0001, t + attack + hold + release);
}

function osc(gr: Graph, type: OscillatorType, hz: number, t: number, stop: number, detune = 0): OscillatorNode {
  const o = gr.ctx.createOscillator();
  o.type = type; o.frequency.value = hz; o.detune.value = detune;
  o.start(t); o.stop(stop);
  return o;
}

function voice(gr: Graph, e: NoteEvent, t: number, spb: number): void {
  const { ctx } = gr;
  const dur = Math.max(0.05, e.dur * spb);
  if (e.voice === "pad") {
    const g = ctx.createGain(), f = ctx.createBiquadFilter();
    f.type = "lowpass"; f.frequency.value = 1300;
    env(g, t, 0.07 * e.vel, 0.7, Math.max(0, dur - 1.5), 1.3);
    for (const d of [-5, 5]) osc(gr, "triangle", midiToHz(e.midi), t, t + dur + 1.4, d).connect(g);
    g.connect(f); f.connect(gr.dry); f.connect(gr.send);
  } else if (e.voice === "bass") {
    const g = ctx.createGain();
    env(g, t, 0.16 * e.vel, 0.02, 0.05, Math.min(dur, 0.9));
    osc(gr, "sine", midiToHz(e.midi), t, t + dur + 0.2).connect(g);
    g.connect(gr.dry);
  } else if (e.voice === "pluck") {
    const g = ctx.createGain();
    env(g, t, 0.12 * e.vel, 0.005, 0, 0.32);
    osc(gr, "triangle", midiToHz(e.midi), t, t + 0.5).connect(g);
    g.connect(gr.dry); g.connect(gr.send);
  } else if (e.voice === "lead") {
    const g = ctx.createGain();
    env(g, t, 0.14 * e.vel, 0.01, 0.02, Math.max(0.5, dur * 1.2));
    osc(gr, "sine", midiToHz(e.midi), t, t + dur * 1.2 + 0.7).connect(g);
    osc(gr, "triangle", midiToHz(e.midi) * 2, t, t + dur * 1.2 + 0.7).connect(g);
    g.connect(gr.leadBus);
  } else if (e.voice === "kick") {
    const g = ctx.createGain(), o = osc(gr, "sine", 130, t, t + 0.25);
    o.frequency.exponentialRampToValueAtTime(42, t + 0.12);
    env(g, t, 0.35 * e.vel, 0.003, 0.02, 0.16);
    o.connect(g); g.connect(gr.dry);
  } else if (e.voice === "hat") {
    const len = Math.floor(ctx.sampleRate * 0.06), buf = ctx.createBuffer(1, len, ctx.sampleRate), d = buf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / len);
    const s = ctx.createBufferSource(), hp = ctx.createBiquadFilter(), g = ctx.createGain();
    s.buffer = buf; hp.type = "highpass"; hp.frequency.value = 7000;
    g.gain.value = 0.18 * e.vel;
    s.connect(hp); hp.connect(g); g.connect(gr.dry);
    s.start(t);
  }
}

const offlineNow = (): boolean => typeof navigator !== "undefined" && navigator.onLine === false;
const OFFLINE_MSG = "No internet connection, so the music was stopped. Press Play when you are back online.";

function pump(): void {
  if (!graph || !composer) return;
  if (offlineNow()) { stopForOffline(); return; } // a missed "offline" event can never leave the music running
  const spb = 60 / MOODS[composer.mood].bpm;
  while (nextBarAt < graph.ctx.currentTime + 1.2) {
    for (const e of composer.next()) voice(graph, e, nextBarAt + e.beat * spb, spb);
    nextBarAt += barSeconds(composer.mood);
  }
}

/* ------------------------------ playing ------------------------------ */
function teardown(fadeSeconds = 0.6): void {
  if (timer !== null) { window.clearInterval(timer); timer = null; }
  composer = null;
  if (audioEl) { audioEl.onended = null; audioEl.pause(); audioEl = null; }
  if (audioUrl) { URL.revokeObjectURL(audioUrl); audioUrl = ""; }
  const g = graph;
  graph = null;
  if (g) {
    const t = g.ctx.currentTime;
    g.session.gain.cancelScheduledValues(t);
    g.session.gain.setValueAtTime(g.session.gain.value, t);
    g.session.gain.linearRampToValueAtTime(0, t + fadeSeconds);
    window.setTimeout(() => { try { g.session.disconnect(); } catch { /* already gone */ } }, fadeSeconds * 1000 + 200);
  }
}

async function startMine(gr: Graph): Promise<boolean> {
  if (!state.tracks.length) await loadTracks();
  const tracks = state.tracks;
  if (!tracks.length) { emit({ error: "Add your own music first, or switch to the built-in melody." }); return false; }
  const prefId = getPrefs().trackId;
  const track = tracks.find((t) => t.id === prefId) ?? tracks[0];
  const row = await run("readonly", (s) => s.get(track.id) as IDBRequest<{ blob: Blob } | undefined>);
  if (!row?.blob) { emit({ error: `${track.name} could not be opened.` }); return false; }
  if (audioUrl) URL.revokeObjectURL(audioUrl);
  audioUrl = URL.createObjectURL(row.blob);
  const el = new Audio(audioUrl);
  audioEl = el;
  el.onended = () => { void nextTrack(); };
  el.onerror = () => emit({ error: `${track.name} cannot be played by this browser.` });
  gr.ctx.createMediaElementSource(el).connect(gr.dry);
  setPrefs({ trackId: track.id });
  await el.play();
  emit({ nowPlaying: track.name });
  return true;
}

let startAgain = false;
export async function musicStart(): Promise<void> {
  if (starting) { startAgain = true; return; }
  if (offlineNow()) { emit({ playing: false, error: OFFLINE_MSG }); return; }
  starting = true;
  try {
    const ctx = getSharedAudioContext();
    if (!ctx) { emit({ error: "This browser has no audio support." }); return; }
    await ctx.resume();
    teardown(0.1);
    const gr = buildGraph(ctx);
    graph = gr;
    const prefs = getPrefs();
    let ok = true;
    if (prefs.source === "mine") ok = await startMine(gr);
    else if (prefs.source === "library") ok = await startLibrary(gr);
    else {
      composer = createComposer(prefs.mood, Date.now() % 100000);
      nextBarAt = ctx.currentTime + 0.15;
      timer = window.setInterval(pump, 120);
      pump();
      emit({ nowPlaying: `Built-in melody · ${MOODS[prefs.mood].label}` });
    }
    if (!ok) { teardown(0.05); setPrefs({ musicOn: false }); emit({ playing: false }); return; }
    gr.session.gain.setValueAtTime(0, ctx.currentTime);
    gr.session.gain.linearRampToValueAtTime(1, ctx.currentTime + (prefs.source === "built-in" ? 1.5 : 0.35));
    setPrefs({ musicOn: true });
    emit({ playing: true, error: "" });
  } catch (err) {
    teardown(0.05);
    emit({ playing: false, error: err instanceof Error && err.name === "NotAllowedError" ? "The browser blocked the sound. Press Play again." : "The music could not start." });
  } finally {
    starting = false;
    if (startAgain) { startAgain = false; void musicStart(); }
  }
}

export function musicStop(): void {
  teardown();
  setPrefs({ musicOn: false });
  emit({ playing: false, nowPlaying: "" });
}

/** Offline: silence at once and stay stopped (it does not restart by itself when the connection returns). */
function stopForOffline(): void {
  if (!graph && !state.playing) return;
  teardown(0.05);
  setPrefs({ musicOn: false });
  emit({ playing: false, nowPlaying: "", error: OFFLINE_MSG });
}

/** The page is closing (tab or app closed, or it is leaving the screen for good): silence at once and do not auto-start next time. */
function stopForClose(): void {
  if (graph || state.playing) teardown(0);
  if (getPrefs().musicOn) setPrefs({ musicOn: false });
  state = { ...state, playing: false, nowPlaying: "" };
}

export function musicToggle(): void { if (state.playing) musicStop(); else void musicStart(); }

function restart(): void { if (state.playing) void musicStart(); }

export async function nextTrack(): Promise<void> {
  if (getPrefs().source === "library") {
    const q = libraryQueue();
    if (!q.length) return;
    const i = q.findIndex((t) => t.src === getPrefs().libraryTrack);
    setPrefs({ libraryTrack: q[(i + 1) % q.length].src });
    if (state.playing) await musicStart();
    return;
  }
  const tracks = state.tracks;
  if (!tracks.length) return;
  const i = tracks.findIndex((t) => t.id === getPrefs().trackId);
  setPrefs({ trackId: tracks[(i + 1) % tracks.length].id });
  if (state.playing && getPrefs().source === "mine") await musicStart();
}

export function setMood(mood: Mood): void {
  setPrefs({ mood });
  if (state.playing && getPrefs().source === "built-in" && graph) {
    composer = createComposer(mood, Date.now() % 100000); // the next bar already follows the new mood
    emit({ nowPlaying: `Built-in melody · ${MOODS[mood].label}` });
  }
}

export function setSource(source: "built-in" | "mine" | "library"): void {
  setPrefs({ source });
  if (source === "library" && !state.playing) prewarmLibrary();
  restart();
}

/** Lowers the music for a moment so an alert can be heard, then brings it back. */
function duckForAlert(): void {
  const g = graph;
  if (!g) return;
  const t = g.ctx.currentTime;
  g.duck.gain.cancelScheduledValues(t);
  g.duck.gain.setValueAtTime(g.duck.gain.value, t);
  g.duck.gain.linearRampToValueAtTime(0.25, t + 0.08);
  g.duck.gain.setValueAtTime(0.25, t + 2.2);
  g.duck.gain.linearRampToValueAtTime(1, t + 3.2);
}

/** Call once when the player screen starts: follows the volume setting, ducks for alerts, and resumes after a reload. */
let wired = false;
export function wireMusic(): void {
  if (wired || typeof window === "undefined") return;
  wired = true;
  setAlertListener(duckForAlert);
  subscribePrefs(() => {
    if (graph) graph.volume.gain.setTargetAtTime(musicGainFor(getPrefs().musicVolume), graph.ctx.currentTime, 0.05);
  });
  void loadTracks();
  if (getPrefs().source === "library") prewarmLibrary();
  window.addEventListener("offline", stopForOffline);
  window.addEventListener("pagehide", stopForClose);
  if (offlineNow()) setPrefs({ musicOn: false });
  if (getPrefs().musicOn) {
    const resume = () => { window.removeEventListener("pointerdown", resume); window.removeEventListener("keydown", resume); if (!state.playing) void musicStart(); };
    window.addEventListener("pointerdown", resume);
    window.addEventListener("keydown", resume);
  }
}

