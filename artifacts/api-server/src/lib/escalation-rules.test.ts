import assert from "node:assert/strict";
import test from "node:test";
import { slaUsedPercent, triggerFires, type TicketFacts } from "./escalation-rules.ts";

const T0 = Date.parse("2026-10-23T08:00:00Z");
const iso = (min: number) => new Date(T0 + min * 60_000).toISOString();
const facts = (o: Partial<TicketFacts> = {}): TicketFacts => ({
  level: "l1", priority: "medium", createdAt: iso(0), dueAt: iso(240), routedAt: iso(0), lastAgentActivityAt: null, ...o,
});

test("inactive: counts from last agent activity, else routed, else created", () => {
  const t = { type: "inactive", minutes: 30 };
  assert.equal(triggerFires(t, facts(), T0 + 29 * 60_000), false);
  assert.equal(triggerFires(t, facts(), T0 + 30 * 60_000), true);
  assert.equal(triggerFires(t, facts({ lastAgentActivityAt: iso(20) }), T0 + 40 * 60_000), false);
  assert.equal(triggerFires(t, facts({ lastAgentActivityAt: iso(20) }), T0 + 50 * 60_000), true);
  assert.equal(triggerFires(t, facts({ routedAt: null }), T0 + 31 * 60_000), true);
  assert.equal(triggerFires(t, facts({ createdAt: null, routedAt: null }), T0 + 999 * 60_000), false);
});

test("level and priority filters apply to every trigger type", () => {
  const t = { type: "inactive", minutes: 10, fromLevelKey: "l2", priorities: ["urgent"] };
  const late = T0 + 60 * 60_000;
  assert.equal(triggerFires(t, facts({ level: "l1", priority: "urgent" }), late), false);
  assert.equal(triggerFires(t, facts({ level: "l2", priority: "low" }), late), false);
  assert.equal(triggerFires(t, facts({ level: "l2", priority: "urgent" }), late), true);
});

test("sla-breach with 0 minutes fires as soon as the due time has passed", () => {
  const t = { type: "sla-breach", minutes: 0 };
  assert.equal(triggerFires(t, facts(), T0 + 240 * 60_000), false);
  assert.equal(triggerFires(t, facts(), T0 + 240 * 60_000 + 1), true);
  assert.equal(triggerFires(t, facts({ dueAt: null }), T0 + 999 * 60_000), false);
});

test("sla-breach waits N minutes after the later of 'due' and 'arrived at this level'", () => {
  const t = { type: "sla-breach", minutes: 30 };
  assert.equal(triggerFires(t, facts(), T0 + 269 * 60_000), false);
  assert.equal(triggerFires(t, facts(), T0 + 271 * 60_000), true);
  // arrived at this level 20 min after the due time -> the 30 minutes start then
  const arrivedLate = facts({ routedAt: iso(260) });
  assert.equal(triggerFires(t, arrivedLate, T0 + 289 * 60_000), false);
  assert.equal(triggerFires(t, arrivedLate, T0 + 291 * 60_000), true);
});

test("sla-percent needs the percent used AND the minimum stay at this level", () => {
  const t = { type: "sla-percent", percent: 75, minutes: 10 };
  assert.equal(slaUsedPercent(iso(0), iso(240), T0 + 120 * 60_000), 50);
  assert.equal(triggerFires(t, facts(), T0 + 170 * 60_000), false); // 70.8 %
  assert.equal(triggerFires(t, facts(), T0 + 181 * 60_000), true); // 75.4 %
  // ticket reached this level 3 minutes ago while already at 90 % -> must wait
  const justArrived = facts({ routedAt: iso(216) });
  assert.equal(triggerFires(t, justArrived, T0 + 219 * 60_000), false);
  assert.equal(triggerFires(t, justArrived, T0 + 226 * 60_000), true);
});

test("sla-percent ignores tickets without a usable SLA window or without a percent", () => {
  assert.equal(triggerFires({ type: "sla-percent", percent: 50 }, facts({ dueAt: null }), T0 + 999 * 60_000), false);
  assert.equal(triggerFires({ type: "sla-percent", percent: 50 }, facts({ dueAt: iso(0) }), T0 + 999 * 60_000), false);
  assert.equal(triggerFires({ type: "sla-percent", percent: 0 }, facts(), T0 + 999 * 60_000), false);
  assert.equal(slaUsedPercent(null, iso(10), T0), null);
});

test("unknown trigger types never fire", () => {
  assert.equal(triggerFires({ type: "moon-phase", minutes: 0 }, facts(), T0 + 999 * 60_000), false);
  assert.equal(triggerFires({}, facts(), T0 + 999 * 60_000), false);
});

// The two original trigger types must behave exactly as the old inline code did.
test("equivalence with the previous inline logic (inactive and sla-breach with 0 minutes)", () => {
  let seed = 12345;
  const rnd = () => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff);
  const pick = <T,>(xs: T[]): T => xs[Math.floor(rnd() * xs.length)];
  for (let i = 0; i < 2000; i++) {
    const now = T0 + Math.floor(rnd() * 2000) * 60_000;
    const createdMin = -Math.floor(rnd() * 600);
    const f: TicketFacts = {
      level: "l1", priority: "medium",
      createdAt: iso(createdMin),
      routedAt: pick([null, iso(createdMin + Math.floor(rnd() * 300))]),
      lastAgentActivityAt: pick([null, iso(createdMin + Math.floor(rnd() * 500))]),
      dueAt: pick([null, iso(createdMin + 30 + Math.floor(rnd() * 900))]),
    };
    const minutes = Math.floor(rnd() * 200);
    const oldInactive = now - Date.parse((f.lastAgentActivityAt ?? f.routedAt ?? f.createdAt)!) >= minutes * 60_000;
    assert.equal(triggerFires({ type: "inactive", minutes }, f, now), oldInactive);
    const routedBeforeNow = f.routedAt === null || Date.parse(f.routedAt) < now;
    if (routedBeforeNow) {
      const oldBreach = Boolean(f.dueAt && Date.parse(f.dueAt) < now);
      assert.equal(triggerFires({ type: "sla-breach", minutes: 0 }, f, now), oldBreach);
    }
  }
});
