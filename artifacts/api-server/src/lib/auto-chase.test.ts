import assert from "node:assert/strict";
import test from "node:test";
import { chaseAction, chaseMessage, chasePolicy, type ChaseFacts } from "./auto-chase.ts";

const H = 3_600_000;
const T0 = Date.parse("2026-10-20T08:00:00Z");
const iso = (h: number) => new Date(T0 + h * H).toISOString();
const on = chasePolicy({ autoChase: true });
const facts = (o: Partial<ChaseFacts> = {}): ChaseFacts => ({
  open: true, managementStatus: "Pending", pendingReason: "Waiting for Customer", pendingSince: iso(0), lastCustomerReplyAt: null,
  chaseFor: null, chaseCount: 0, lastChaseAt: null, lastFailAt: null, requesterEmail: "client@example.com", source: "email", ...o,
});

test("policy: off by default, defaults 48 / 96 / 168 h, always in order", () => {
  assert.equal(chasePolicy({}).enabled, false);
  assert.deepEqual([on.firstHours, on.secondHours, on.closeHours], [48, 96, 168]);
  const odd = chasePolicy({ autoChase: true, chaseFirstHours: 100, chaseSecondHours: 10, chaseCloseHours: 5 });
  assert.deepEqual([odd.firstHours, odd.secondHours, odd.closeHours], [100, 101, 102]);
  assert.equal(chasePolicy({ autoChase: true, chaseFirstHours: "abc", chaseCloseHours: 0 }).firstHours, 48);
  assert.equal(chasePolicy(null).enabled, false);
});

test("timeline: reminder 1, reminder 2, then close, each only when due", () => {
  const at = (h: number) => T0 + h * H;
  assert.equal(chaseAction(facts(), on, at(47)), "none");
  assert.equal(chaseAction(facts(), on, at(48)), "remind1");
  const afterOne = facts({ chaseFor: iso(0), chaseCount: 1, lastChaseAt: iso(48) });
  assert.equal(chaseAction(afterOne, on, at(95)), "none");
  assert.equal(chaseAction(afterOne, on, at(96)), "remind2");
  const afterTwo = facts({ chaseFor: iso(0), chaseCount: 2, lastChaseAt: iso(96) });
  assert.equal(chaseAction(afterTwo, on, at(167)), "none");
  assert.equal(chaseAction(afterTwo, on, at(168)), "close");
});

test("an old ticket gets one step per day, never a burst", () => {
  const old = facts({ pendingSince: iso(0) });
  const now = T0 + 200 * H;
  assert.equal(chaseAction(old, on, now), "remind1");
  const justSent = facts({ chaseFor: iso(0), chaseCount: 1, lastChaseAt: new Date(now).toISOString() });
  assert.equal(chaseAction(justSent, on, now + 60_000), "none");
  assert.equal(chaseAction(justSent, on, now + 25 * H), "remind2");
});

test("the customer answering stops the chaser; a new waiting period starts from zero", () => {
  assert.equal(chaseAction(facts({ lastCustomerReplyAt: iso(10) }), on, T0 + 100 * H), "none");
  assert.equal(chaseAction(facts({ lastCustomerReplyAt: iso(-5) }), on, T0 + 100 * H), "remind1"); // answer was before the question
  const newRound = facts({ pendingSince: iso(300), chaseFor: iso(0), chaseCount: 2, lastChaseAt: iso(250) });
  assert.equal(chaseAction(newRound, on, T0 + 340 * H), "none"); // 40 h into the new round
  assert.equal(chaseAction(newRound, on, T0 + 350 * H), "remind1"); // 50 h
});

test("only real customers waiting for a customer, only when switched on", () => {
  const now = T0 + 100 * H;
  assert.equal(chaseAction(facts(), chasePolicy({}), now), "none");
  assert.equal(chaseAction(facts({ open: false }), on, now), "none");
  assert.equal(chaseAction(facts({ managementStatus: "In Progress" }), on, now), "none");
  assert.equal(chaseAction(facts({ pendingReason: "Waiting for Vendor" }), on, now), "none");
  assert.equal(chaseAction(facts({ requesterEmail: "NMS alarm (zabbix)" }), on, now), "none");
  assert.equal(chaseAction(facts({ source: "alarm" }), on, now), "none");
  assert.equal(chaseAction(facts({ source: "internal" }), on, now), "none");
  assert.equal(chaseAction(facts({ pendingSince: null }), on, now), "none");
});

test("very old waiting tickets are left to people; failed sends wait 30 minutes", () => {
  assert.equal(chaseAction(facts(), on, T0 + 31 * 24 * H), "none");
  assert.equal(chaseAction(facts({ lastFailAt: new Date(T0 + 60 * H).toISOString() }), on, T0 + 60 * H + 10 * 60_000), "none");
  assert.equal(chaseAction(facts({ lastFailAt: new Date(T0 + 60 * H).toISOString() }), on, T0 + 60 * H + 31 * 60_000), "remind1");
});

test("messages carry the reference and never print 'undefined'", () => {
  for (const a of ["remind1", "remind2", "close"] as const) {
    const m = chaseMessage(a, { name: "", ref: "DT-0042", subject: "Link down", daysLeft: 3 });
    assert.match(m.subject + m.body, /DT-0042/);
    assert.ok(!/undefined|NaN|\{\{/.test(m.subject + m.body));
    assert.match(m.body, /^Hello there,/);
  }
  assert.match(chaseMessage("remind1", { name: "Sara", ref: "R", subject: "S", daysLeft: 1 }).body, /about 1 day\./);
});
