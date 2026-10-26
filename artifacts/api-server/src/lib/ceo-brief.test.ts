import test from "node:test";
import assert from "node:assert/strict";
import { buildBrief, type BriefInput, type BriefTicket } from "./ceo-brief.ts";

const NOW = Date.parse("2026-10-23T12:00:00Z");
const h = (n: number) => new Date(NOW - n * 3_600_000).toISOString();
const t = (o: Partial<BriefTicket> = {}): BriefTicket => ({ open: true, priority: "medium", dueAt: null, createdAt: h(1), resolvedAt: null, assigned: true, score: null, ratedAt: null, ...o });
const base = (o: Partial<BriefInput> = {}): BriefInput => ({ tickets: [], firingP1: 0, firingP2: 0, nodesDown: 0, nodesDegraded: 0, poorRoutes: [], onDuty: 3, pending: { appRequests: 0, shares: 0, escalations: 0 }, ...o });

test("quiet day is good", () => {
  const b = buildBrief(base({ tickets: [t()] }), NOW);
  assert.equal(b.verdict, "good"); assert.equal(b.attention.length, 0); assert.match(b.headline, /All good/);
});
test("P1 or a node down is a problem and listed first", () => {
  const b = buildBrief(base({ firingP1: 1, firingP2: 2, tickets: [t({ dueAt: h(2) })] }), NOW);
  assert.equal(b.verdict, "problem"); assert.match(b.attention[0]!.text, /critical alarm/);
  assert.equal(b.cards[0]!.value, "Problem");
});
test("late and ownerless tickets make it watch; nobody on duty is a problem", () => {
  const w = buildBrief(base({ tickets: [t({ dueAt: h(2) }), t({ assigned: false })] }), NOW);
  assert.equal(w.verdict, "watch"); assert.equal(w.cards[1]!.note.includes("1 late"), true);
  assert.equal(buildBrief(base({ onDuty: 0 }), NOW).verdict, "problem");
});
test("week compares with last week and rating needs 3 ratings to alarm", () => {
  const rated = (s: number, ago: number) => t({ open: false, resolvedAt: h(ago), score: s, ratedAt: h(ago), createdAt: h(ago + 5) });
  const b = buildBrief(base({ tickets: [rated(2, 10), rated(3, 20), rated(3, 30), rated(5, 24 * 9)] }), NOW);
  assert.equal(b.week.resolved, 3); assert.equal(b.week.resolvedPrev, 1);
  assert.equal(b.week.rating, 2.7); assert.equal(b.week.ratingPrev, 5);
  assert.ok(b.attention.some((a) => /rated us 2.7/.test(a.text)));
  assert.equal(buildBrief(base({ tickets: [rated(1, 5)] }), NOW).attention.length, 0);
});
