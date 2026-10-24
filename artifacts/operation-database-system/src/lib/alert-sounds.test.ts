import assert from "node:assert/strict";
import test from "node:test";
import { SOUNDS, SOUND_IDS, playSound, soundForNotification, soundForTicketEvent } from "./alert-sounds.ts";
import { DEFAULT_PREFS, alertGainFor, musicGainFor, normalizePrefs, setPrefs } from "./sound-prefs.ts";

test("every sound is complete and safe to play", () => {
  assert.equal(SOUND_IDS.length, 12);
  for (const id of SOUND_IDS) {
    const d = SOUNDS[id];
    assert.ok(d.label && d.hint && d.cooldownMs >= 500, id);
    assert.ok(d.tones.length > 0, id);
    let end = 0;
    for (const t of d.tones) {
      assert.ok(t.frequency >= 800 && t.frequency <= 2400, `${id} frequency ${t.frequency} (bright range)`);
      assert.ok(t.start >= 0 && t.duration >= 0.05 && t.duration <= 0.6, `${id} timing`);
      assert.ok((t.gain ?? 0.9) > 0 && (t.gain ?? 0.9) <= 1, `${id} gain`);
      end = Math.max(end, t.start + t.duration);
    }
    assert.ok(end <= 1.5, `${id} lasts ${end}s`);
  }
});

test("the most urgent sounds are the most distinct: P1 is the longest, and no two sounds share a tone sequence", () => {
  const len = (id: keyof typeof SOUNDS) => Math.max(...SOUNDS[id].tones.map((t) => t.start + t.duration));
  assert.ok(len("alarm-p1") > len("alarm-p2") && len("alarm-p1") > len("ticket-new"));
  const shapes = SOUND_IDS.map((id) => JSON.stringify(SOUNDS[id].tones.map((t) => [t.frequency, t.start])));
  assert.equal(new Set(shapes).size, SOUND_IDS.length);
});

test("alarm severity decides the alarm sound; only customer tickets make the new-ticket sound", () => {
  assert.equal(soundForTicketEvent("alarm", "P1"), "alarm-p1");
  assert.equal(soundForTicketEvent("alarm", "P2"), "alarm-p2");
  assert.equal(soundForTicketEvent("alarm", "P4"), "alarm-low");
  assert.equal(soundForTicketEvent("alarm"), "alarm-low");
  assert.equal(soundForTicketEvent("inbound"), "ticket-new");
  assert.equal(soundForTicketEvent("live-chat"), "ticket-new");
  for (const r of ["follow-up", "reply", "assistant", "register-edit", "ticket-deleted", ""]) assert.equal(soundForTicketEvent(r), null, r);
});

test("notification titles pick the right sound", () => {
  assert.equal(soundForNotification("SLA breached: DT-0042"), "sla-breach");
  assert.equal(soundForNotification("SLA warning: DT-0042 is due soon"), "sla-warning");
  assert.equal(soundForNotification("Ticket escalated to you"), "escalation");
  assert.equal(soundForNotification("New ticket assigned to you"), "ticket-assigned");
  assert.equal(soundForNotification("Customer replied on DT-0042"), "followup");
  assert.equal(soundForNotification("Reminder: acknowledge the escalation"), "escalation");
  assert.equal(soundForNotification("Something else"), "notify");
});

test("a muted sound stays quiet, and the same sound is not repeated inside its cooldown", () => {
  const t0 = 1_000_000;
  assert.equal(playSound("ticket-new", { now: t0 }), true);
  assert.equal(playSound("ticket-new", { now: t0 + 500 }), false);
  assert.equal(playSound("ticket-new", { now: t0 + 2600 }), true);
  setPrefs({ muted: { followup: true } });
  assert.equal(playSound("followup", { now: t0 }), false);
  assert.equal(playSound("followup", { now: t0, force: true }), true); // the Test button still works
  setPrefs({ muted: {} });
});

test("saved settings are cleaned and volumes follow a gentle curve", () => {
  assert.deepEqual(normalizePrefs(null), DEFAULT_PREFS);
  const p = normalizePrefs({ alertVolume: 5, musicVolume: -1, mood: "disco", source: "x", trackId: 3.5, musicOn: "yes", muted: { a: true, b: false, c: "yes" } });
  assert.deepEqual([p.alertVolume, p.musicVolume, p.mood, p.source, p.trackId, p.musicOn, p.muted], [1, 0, "balance", "built-in", null, false, { a: true }]);
  assert.ok(Math.abs(alertGainFor(0.8) - 1.024) < 1e-9); // 80 % = the loudness the app always had
  assert.equal(alertGainFor(0), 0);
  assert.ok(alertGainFor(1) > alertGainFor(0.8) && musicGainFor(1) > musicGainFor(0.5) && musicGainFor(0) === 0);
});
