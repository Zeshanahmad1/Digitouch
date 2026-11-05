import test from "node:test";
import assert from "node:assert/strict";
import { announce, mergeAlert, onAnnounce, pruneAlerts } from "./alert-overlay.ts";
import { playSound, SOUNDS } from "./alert-sounds.ts";

const a = (title: string, at = 0, detail?: string) => ({ title, detail, tone: "info" as const, at });

test("the same alert again bumps a counter instead of stacking", () => {
  let l = mergeAlert([], a("New ticket", 1));
  l = mergeAlert(l, a("New ticket", 2));
  assert.equal(l.length, 1);
  assert.equal(l[0].count, 2);
  assert.equal(l[0].at, 2);
});
test("at most three cards show; the oldest drops", () => {
  let l: ReturnType<typeof mergeAlert> = [];
  for (const t of ["A", "B", "C", "D"]) l = mergeAlert(l, a(t));
  assert.deepEqual(l.map((x) => x.title), ["B", "C", "D"]);
});
test("a card is gone after 5 seconds", () => {
  const l = mergeAlert(mergeAlert([], a("old", 0)), a("new", 4000));
  assert.deepEqual(pruneAlerts(l, 5200).map((x) => x.title), ["new"]);
});
test("every alert sound announces what it is, even when its sound is switched off", () => {
  const got: string[] = [];
  const off = onAnnounce((x) => got.push(x.title));
  playSound("ticket-new", { now: 1_000_000, detail: "From Vodafone" });
  playSound("alarm-p1", { now: 1_000_000, force: true });
  off();
  assert.deepEqual(got, [SOUNDS["ticket-new"].label, SOUNDS["alarm-p1"].label]);
});
test("announce reaches listeners and stops after unsubscribe", () => {
  let n = 0;
  const off = onAnnounce(() => { n += 1; });
  announce({ title: "x" });
  off();
  announce({ title: "y" });
  assert.equal(n, 1);
});
