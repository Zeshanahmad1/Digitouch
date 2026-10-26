import assert from "node:assert/strict";
import test from "node:test";
import { customerHealth, gradeOf, type HealthTicket } from "./customer-health.ts";

const NOW = Date.parse("2026-10-25T10:00:00Z");
const DAY = 86_400_000;
const iso = (ms: number) => new Date(ms).toISOString();
const t = (o: Partial<HealthTicket> = {}): HealthTicket => ({ company: "Acme", open: true, priority: "medium", dueAt: iso(NOW + DAY), createdAt: iso(NOW - 2 * DAY), escalationCount: 0, score: null, ratedAt: null, ...o });

test("a quiet customer is green with a full score and no reasons", () => {
  const [c] = customerHealth([t()], NOW);
  assert.equal(c.score, 100); assert.equal(c.grade, "green"); assert.deepEqual(c.reasons, []);
});

test("late, urgent and escalated tickets take points off and say why", () => {
  const [c] = customerHealth([t({ dueAt: iso(NOW - DAY), priority: "urgent", escalationCount: 2 }), t({ dueAt: iso(NOW - DAY) })], NOW);
  assert.equal(c.late, 2); assert.equal(c.urgent, 1); assert.equal(c.escalations, 2);
  assert.equal(c.score, 100 - 20 - 8 - 10);
  assert.equal(c.grade, "amber");
  assert.ok(c.reasons.some((r) => r.includes("2 tickets past the promised time")));
  assert.ok(c.reasons.some((r) => r.includes("1 urgent or high ticket still open")));
});

test("each penalty has a ceiling, so the score never goes below zero", () => {
  const many = Array.from({ length: 40 }, () => t({ dueAt: iso(NOW - DAY), priority: "high", escalationCount: 3, createdAt: iso(NOW - DAY) }));
  const [c] = customerHealth(many, NOW);
  assert.ok(c.score >= 0 && c.score <= 100);
  assert.equal(c.grade, "red");
});

test("ratings count only with two or more ratings from the last 30 days", () => {
  const one = customerHealth([t({ score: 1, ratedAt: iso(NOW - DAY) })], NOW)[0];
  assert.equal(one.score, 100);
  const two = customerHealth([t({ score: 2, ratedAt: iso(NOW - DAY) }), t({ score: 2, ratedAt: iso(NOW - DAY) })], NOW)[0];
  assert.equal(two.rating, 2); assert.equal(two.score, 80);
  const old = customerHealth([t({ score: 1, ratedAt: iso(NOW - 40 * DAY) }), t({ score: 1, ratedAt: iso(NOW - 40 * DAY) })], NOW)[0];
  assert.equal(old.ratings, 0); assert.equal(old.score, 100);
});

test("tickets with no company are ignored, names match without case or spacing", () => {
  const list = customerHealth([t({ company: "" }), t({ company: "ACME  Ltd" }), t({ company: "acme ltd" })], NOW);
  assert.equal(list.length, 1); assert.equal(list[0].open, 2);
});

test("red first, then amber, then green; worst score first", () => {
  const list = customerHealth([
    t({ company: "Green Co" }),
    t({ company: "Red Co", dueAt: iso(NOW - DAY), priority: "urgent", escalationCount: 3 }),
    t({ company: "Amber Co", dueAt: iso(NOW - DAY) }),
  ], NOW);
  assert.deepEqual(list.map((c) => c.company), ["Red Co", "Amber Co", "Green Co"]);
  assert.equal(gradeOf(79), "amber"); assert.equal(gradeOf(80), "green"); assert.equal(gradeOf(59), "red");
});

test("closed tickets do not count as open problems", () => {
  const [c] = customerHealth([t({ open: false, dueAt: iso(NOW - DAY), priority: "urgent" })], NOW);
  assert.equal(c.late, 0); assert.equal(c.urgent, 0); assert.equal(c.score, 100);
});
