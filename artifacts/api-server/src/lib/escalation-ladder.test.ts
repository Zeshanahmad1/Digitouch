import assert from "node:assert/strict";
import test from "node:test";
import { isLegacySlaJump, ladderPreset } from "./escalation-ladder.ts";

const FACTORY = ["l1", "l2", "l3", "senior", "manager", "senior_manager"];

test("factory levels give the full ladder of 9 rules with unique names", () => {
  const rules = ladderPreset(FACTORY);
  assert.equal(rules.length, 9);
  assert.equal(new Set(rules.map((r) => r.name)).size, 9);
  assert.ok(rules.every((r) => r.target.kind === "next-level" && r.preset === "ladder-v2" && r.active));
});

test("SLA rules are the slow ladder, urgent and high get faster inactivity rules", () => {
  const rules = ladderPreset(FACTORY);
  const pct = rules.filter((r) => r.trigger.type === "sla-percent").map((r) => [r.trigger.fromLevelKey, r.trigger.percent]);
  assert.deepEqual(pct, [["l1", 75], ["l2", 90]]);
  const urgent = rules.filter((r) => r.trigger.priorities.includes("urgent")).map((r) => [r.trigger.fromLevelKey, r.trigger.minutes]);
  assert.deepEqual(urgent, [["l1", 10], ["l2", 20]]);
});

test("a rule is skipped when its level is missing or is the top level", () => {
  const two = ladderPreset(["l1", "l2"]);
  assert.equal(two.filter((r) => r.trigger.fromLevelKey === "l1").length, 3); // 75 %, urgent, high
  assert.equal(two.filter((r) => r.trigger.fromLevelKey === "l2").length, 0); // l2 is the top level here: nothing above it
  assert.equal(ladderPreset(["l1", "l2"]).some((r) => r.trigger.fromLevelKey === "l3"), false);
  assert.equal(ladderPreset(["l1"]).length, 0);
  assert.equal(ladderPreset([]).length, 0);
  assert.equal(ladderPreset(["only", "two"]).length, 0);
});

test("names use the level label that is passed in", () => {
  assert.match(ladderPreset(FACTORY, (k) => `<${k}>`)[0].name, /<l1>/);
});

test("only the factory 'SLA breached -> manager' rule counts as the legacy jump", () => {
  const legacy = { name: "x", active: true, trigger: { type: "sla-breach", minutes: 0, fromLevelKey: "", priorities: [] }, target: { kind: "level", levelKey: "manager" } };
  assert.equal(isLegacySlaJump(legacy), true);
  assert.equal(isLegacySlaJump({ ...legacy, trigger: { ...legacy.trigger, minutes: 30 } }), false);
  assert.equal(isLegacySlaJump({ ...legacy, trigger: { ...legacy.trigger, fromLevelKey: "l3" } }), false);
  assert.equal(isLegacySlaJump({ ...legacy, trigger: { ...legacy.trigger, priorities: ["urgent"] } }), false);
  assert.equal(isLegacySlaJump({ ...legacy, target: { kind: "next-level", levelKey: "" } }), false);
  assert.equal(isLegacySlaJump({ ...legacy, trigger: { type: "inactive", minutes: 0, fromLevelKey: "", priorities: [] } }), false);
});
