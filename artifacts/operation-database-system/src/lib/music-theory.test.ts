import assert from "node:assert/strict";
import test from "node:test";
import { BEATS_PER_BAR, C_MAJOR, C_PENTATONIC, MOODS, barSeconds, createComposer, midiToHz, type Mood, type NoteEvent } from "./music-theory.ts";

const moods = Object.keys(MOODS) as Mood[];
const bars = (mood: Mood, seed: number, n = 16): NoteEvent[][] => {
  const c = createComposer(mood, seed);
  return Array.from({ length: n }, () => c.next());
};

test("tempo rises from relax to energy and stays in a comfortable range", () => {
  assert.ok(MOODS.relax.bpm < MOODS.balance.bpm && MOODS.balance.bpm < MOODS.energy.bpm);
  for (const m of moods) assert.ok(MOODS[m].bpm >= 60 && MOODS[m].bpm <= 110, m);
  assert.ok(Math.abs(barSeconds("relax") - 3.75) < 1e-9);
});

test("the same seed writes the same music, another seed writes different music", () => {
  assert.deepEqual(bars("balance", 7), bars("balance", 7));
  assert.notDeepEqual(bars("balance", 7), bars("balance", 8));
});

test("every note is well formed and bars are not overloaded", () => {
  for (const m of moods) for (const bar of bars(m, 3)) {
    assert.ok(bar.length > 0 && bar.length <= 60, `${m}: ${bar.length} events`);
    for (const e of bar) {
      assert.ok(e.beat >= 0 && e.beat < BEATS_PER_BAR, `${m} beat ${e.beat}`);
      assert.ok(e.dur > 0 && e.vel > 0 && e.vel <= 1, `${m} dur/vel`);
    }
  }
});

test("only notes of C major are used, and the melody only uses the pentatonic scale", () => {
  for (const m of moods) for (const bar of bars(m, 11, 32)) for (const e of bar) {
    if (e.voice === "kick" || e.voice === "hat") continue;
    assert.ok(C_MAJOR.includes(e.midi % 12), `${m} ${e.voice} ${e.midi}`);
    if (e.voice === "lead") {
      assert.ok(C_PENTATONIC.includes(e.midi % 12), `${m} lead ${e.midi}`);
      assert.ok(e.midi >= MOODS[m].leadRange[0] && e.midi <= MOODS[m].leadRange[1], `${m} lead range ${e.midi}`);
    }
  }
});

test("every fourth bar ends the phrase on C or G", () => {
  for (const m of moods) {
    const all = bars(m, 5, 24);
    for (let i = 3; i < all.length; i += 4) {
      const leads = all[i].filter((e) => e.voice === "lead");
      if (!leads.length) continue;
      assert.ok([0, 7].includes(leads[leads.length - 1].midi % 12), `${m} bar ${i}`);
    }
  }
});

test("relax has no beat, balance a soft shaker, energy a pulse on every beat", () => {
  const count = (mood: Mood, v: string) => bars(mood, 2, 4)[0].filter((e) => e.voice === v).length;
  assert.equal(count("relax", "kick") + count("relax", "hat"), 0);
  assert.equal(count("balance", "kick"), 0);
  assert.ok(count("balance", "hat") > 0);
  assert.equal(count("energy", "kick"), 4);
});

test("note frequencies are right", () => {
  assert.equal(midiToHz(69), 440);
  assert.ok(Math.abs(midiToHz(60) - 261.6256) < 0.001);
});

test("the new melodies exist, are calm to bright in order of tempo, and the beat-free ones have no kick or hat", () => {
  for (const m of ["focus", "night", "sunrise"] as Mood[]) assert.ok(MOODS[m], m);
  assert.ok(MOODS.night.bpm <= MOODS.relax.bpm && MOODS.focus.bpm < MOODS.balance.bpm && MOODS.sunrise.bpm > MOODS.balance.bpm && MOODS.sunrise.bpm < MOODS.energy.bpm);
  const count = (mood: Mood, v: string) => bars(mood, 2, 4)[0].filter((e) => e.voice === v).length;
  assert.equal(count("night", "kick") + count("night", "hat") + count("focus", "kick") + count("focus", "hat") + count("sunrise", "kick"), 0);
  assert.ok(count("sunrise", "hat") > 0);
});
