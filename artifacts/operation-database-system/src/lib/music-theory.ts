/**
 * The "music score" for the built-in melody, as plain data. No audio here, so it can be tested.
 * Always C major, always consonant: pads and bass use chord tones, the lead walks the C major pentatonic scale
 * (C D E G A), which has no clashing notes, and every 4th bar ends on C or G so the phrase feels finished.
 *
 *   relax    64 BPM   slow pads, a sparse bell melody, no beat
 *   balance  84 BPM   I-V-vi-IV, gentle plucked arpeggio, a soft shaker
 *   energy  104 BPM   I-vi-IV-V, brighter melody, a soft pulse on every beat
 *   focus    72 BPM   steady, quiet plucks and a sparse melody, for deep work
 *   night    60 BPM   very slow, soft, warm seventh chords, for quiet night shifts
 *   sunrise  96 BPM   bright and hopeful, a light shaker, for the start of a shift
 * (Tempo is the part of music most linked to how calm or lively it feels; 60-80 BPM is usually called relaxing,
 *  90-110 BPM lively. This is a mood helper, not a medical device.)
 */
export type Mood = "relax" | "balance" | "energy" | "focus" | "night" | "sunrise";
export type Voice = "pad" | "bass" | "pluck" | "lead" | "kick" | "hat";
export type NoteEvent = { beat: number; dur: number; midi: number; vel: number; voice: Voice };

export const BEATS_PER_BAR = 4;
export const C_MAJOR = [0, 2, 4, 5, 7, 9, 11];
export const C_PENTATONIC = [0, 2, 4, 7, 9];

type Spec = {
  label: string;
  hint: string;
  bpm: number;
  chords: number[][];
  leadRange: [number, number];
  leadPatterns: number[][];
  leadDur: number;
  pluck: "none" | "eighth" | "sixteenth";
  hat: number[];
  kick: boolean;
};

export const MOODS: Record<Mood, Spec> = {
  relax: {
    label: "Relax", hint: "slow, warm and spacious", bpm: 64,
    chords: [[48, 55, 59, 64], [45, 52, 55, 60], [41, 48, 52, 57], [43, 50, 55, 59]],
    leadRange: [64, 76], leadPatterns: [[0.5, 2.5], [1, 3], [0, 2]], leadDur: 2.2,
    pluck: "none", hat: [], kick: false,
  },
  balance: {
    label: "Balance", hint: "calm but bright, for steady work", bpm: 84,
    chords: [[48, 55, 60, 64], [43, 50, 55, 62], [45, 52, 57, 64], [41, 48, 53, 60]],
    leadRange: [67, 79], leadPatterns: [[0, 1.5, 2, 3], [0.5, 1, 2.5, 3.5], [0, 1, 2, 3]], leadDur: 1,
    pluck: "eighth", hat: [1, 3], kick: false,
  },
  energy: {
    label: "Energy", hint: "light, upbeat and moving", bpm: 104,
    chords: [[48, 55, 60, 64], [45, 52, 57, 60], [41, 48, 53, 57], [43, 50, 55, 59]],
    leadRange: [72, 84], leadPatterns: [[0, 0.5, 1, 1.5, 2, 3], [0, 1, 1.5, 2, 2.5, 3.5], [0, 0.5, 1.5, 2, 3, 3.5]], leadDur: 0.6,
    pluck: "sixteenth", hat: [0.5, 1.5, 2.5, 3.5], kick: true,
  },
  focus: {
    label: "Focus", hint: "steady and quiet, for deep work", bpm: 72,
    chords: [[48, 55, 60, 64], [52, 59, 64, 67], [45, 52, 57, 64], [41, 48, 53, 60]],
    leadRange: [64, 76], leadPatterns: [[0, 2], [1, 3], [0.5, 2.5]], leadDur: 1.5,
    pluck: "eighth", hat: [], kick: false,
  },
  night: {
    label: "Night", hint: "very slow and soft, for quiet shifts", bpm: 60,
    chords: [[48, 55, 59, 64], [41, 48, 52, 57], [45, 52, 55, 60], [43, 50, 55, 59]],
    leadRange: [60, 72], leadPatterns: [[1, 3], [0.5, 2.5], [0, 2]], leadDur: 2.6,
    pluck: "none", hat: [], kick: false,
  },
  sunrise: {
    label: "Sunrise", hint: "bright and hopeful, for the start of a shift", bpm: 96,
    chords: [[48, 55, 60, 64], [43, 50, 55, 62], [45, 52, 57, 60], [41, 48, 53, 57]],
    leadRange: [69, 81], leadPatterns: [[0, 1, 2, 3], [0, 1.5, 2, 3.5], [0.5, 1, 2.5, 3]], leadDur: 0.8,
    pluck: "eighth", hat: [1, 3], kick: false,
  },
};

/** Moods with no beat and a soft, wide sound: pads are a little louder, there is one bass note per bar, and the melody leaves gaps. */
const isCalm = (m: Mood): boolean => m === "relax" || m === "night";

export const midiToHz = (m: number): number => 440 * 2 ** ((m - 69) / 12);
export const barSeconds = (mood: Mood): number => (60 / MOODS[mood].bpm) * BEATS_PER_BAR;

/** Small seeded random generator so a melody can be repeated in tests. */
export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const scaleNotes = (lo: number, hi: number): number[] => {
  const out: number[] = [];
  for (let m = lo; m <= hi; m++) if (C_PENTATONIC.includes(m % 12)) out.push(m);
  return out;
};

/** Writes the music bar by bar. The melody keeps its place from one bar to the next. */
export function createComposer(mood: Mood, seed: number): { mood: Mood; next: () => NoteEvent[] } {
  const spec = MOODS[mood];
  const rand = mulberry32(seed);
  const scale = scaleNotes(spec.leadRange[0], spec.leadRange[1]);
  let pos = Math.floor(scale.length / 2);
  let bar = 0;

  const stepLead = (): number => {
    const steps = [-2, -1, -1, 0, 1, 1, 2];
    let s = steps[Math.floor(rand() * steps.length)];
    if (pos <= 1 && s < 0) s = Math.abs(s);
    if (pos >= scale.length - 2 && s > 0) s = -Math.abs(s);
    pos = Math.max(0, Math.min(scale.length - 1, pos + s));
    return scale[pos];
  };

  return {
    mood,
    next(): NoteEvent[] {
      const chord = spec.chords[bar % spec.chords.length];
      const ev: NoteEvent[] = [];
      for (const m of chord) ev.push({ beat: 0, dur: BEATS_PER_BAR, midi: m, vel: isCalm(mood) ? 0.55 : 0.45, voice: "pad" });
      ev.push({ beat: 0, dur: 1.5, midi: chord[0], vel: 0.6, voice: "bass" });
      if (!isCalm(mood)) ev.push({ beat: 2, dur: 1, midi: chord[0], vel: 0.5, voice: "bass" });

      if (spec.pluck !== "none") {
        const n = spec.pluck === "eighth" ? 8 : 16, len = BEATS_PER_BAR / n;
        for (let i = 0; i < n; i++) {
          if (spec.pluck === "eighth" && rand() < 0.25) continue; // a little air, so it does not sound mechanical
          const accent = spec.pluck === "sixteenth" && i % 4 === 0 ? 0.06 : 0;
          ev.push({ beat: i * len, dur: len * 1.6, midi: chord[1 + (i % 3)] + 12, vel: (spec.pluck === "eighth" ? 0.26 : 0.2) + accent, voice: "pluck" });
        }
      }

      const pattern = spec.leadPatterns[Math.floor(rand() * spec.leadPatterns.length)];
      const lead: NoteEvent[] = [];
      for (const beat of pattern) {
        if (isCalm(mood) && rand() < 0.15) continue;
        lead.push({ beat, dur: spec.leadDur, midi: stepLead(), vel: 0.5 + rand() * 0.15, voice: "lead" });
      }
      if (bar % 4 === 3 && lead.length) {
        const last = lead[lead.length - 1];
        const home = scale.filter((m) => m % 12 === 0 || m % 12 === 7);
        last.midi = home.reduce((best, m) => (Math.abs(m - last.midi) < Math.abs(best - last.midi) ? m : best), home[0]);
        pos = scale.indexOf(last.midi);
      }
      ev.push(...lead);

      if (spec.kick) for (let b = 0; b < BEATS_PER_BAR; b++) ev.push({ beat: b, dur: 0.2, midi: 36, vel: 0.45, voice: "kick" });
      for (const b of spec.hat) ev.push({ beat: b, dur: 0.08, midi: 100, vel: mood === "energy" ? 0.14 : 0.12, voice: "hat" });

      bar += 1;
      return ev.sort((a, b) => a.beat - b.beat);
    },
  };
}
