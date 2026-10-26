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
export type MusicState = { playing: boolean; tracks: TrackInfo[]; error: string; nowPlaying: string };

const MAX_TRACKS = 12;
const MAX_BYTES = 30 * 1024 * 1024;

let state: MusicState = { playing: false, tracks: [], error: "", nowPlaying: "" };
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

export async function musicStart(): Promise<void> {
  if (starting) return;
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
    else {
      composer = createComposer(prefs.mood, Date.now() % 100000);
      nextBarAt = ctx.currentTime + 0.15;
      timer = window.setInterval(pump, 120);
      pump();
      emit({ nowPlaying: `Built-in melody · ${MOODS[prefs.mood].label}` });
    }
    if (!ok) { teardown(0.05); setPrefs({ musicOn: false }); emit({ playing: false }); return; }
    gr.session.gain.setValueAtTime(0, ctx.currentTime);
    gr.session.gain.linearRampToValueAtTime(1, ctx.currentTime + 1.5);
    setPrefs({ musicOn: true });
    emit({ playing: true, error: "" });
  } catch (err) {
    teardown(0.05);
    emit({ playing: false, error: err instanceof Error && err.name === "NotAllowedError" ? "The browser blocked the sound. Press Play again." : "The music could not start." });
  } finally {
    starting = false;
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

export function setSource(source: "built-in" | "mine"): void {
  setPrefs({ source });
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
  window.addEventListener("offline", stopForOffline);
  window.addEventListener("pagehide", stopForClose);
  if (offlineNow()) setPrefs({ musicOn: false });
  if (getPrefs().musicOn) {
    const resume = () => { window.removeEventListener("pointerdown", resume); window.removeEventListener("keydown", resume); if (!state.playing) void musicStart(); };
    window.addEventListener("pointerdown", resume);
    window.addEventListener("keydown", resume);
  }
}

