import assert from "node:assert/strict";
import test from "node:test";
import { ackAction, ackWindowMs, buildAlert, eligibleTargets, ladderAbove, ladderLabel, pickNext, summarizeDelivery, tierOf, validateEscalationInput, type LadderAgent } from "./escalation.ts";

const A = (id: number, role: string, rank: number, extra: Partial<LadderAgent> = {}): LadderAgent => ({
  id, name: `Agent ${id}`, role, levelKey: rank ? `l${rank}` : null, levelRank: rank, active: true, availability: "available", load: 0, ...extra,
});

test("ladder positions", () => {
  assert.equal(tierOf(A(1, "member", 1)), 1);
  assert.equal(tierOf(A(2, "member", 3)), 3);
  assert.equal(tierOf(A(3, "admin", 0)), 100);
  assert.equal(tierOf(A(4, "super_admin", 0)), 200);
  assert.equal(tierOf(A(5, "superadmin", 0)), 300);
  assert.equal(tierOf(A(6, "read_only_member", 5)), -1);
  assert.equal(tierOf(A(7, "member", 0)), 0);
});
test("labels", () => {
  assert.equal(ladderLabel(A(1, "admin", 0)), "Operations Manager");
  assert.equal(ladderLabel(A(1, "super_admin", 0)), "Senior Operations Manager");
  assert.equal(ladderLabel(A(1, "superadmin", 0)), "Cloud Administrator");
  assert.equal(ladderLabel(A(1, "member", 2), "L2 Engineer"), "L2 Engineer");
});
test("L1 can only escalate upward, never to self, peers, lower or inactive people", () => {
  const l1 = A(1, "member", 1);
  const pool = [l1, A(2, "member", 1), A(3, "member", 2), A(4, "member", 3), A(5, "member", 2, { active: false }), A(6, "admin", 0), A(7, "member", 0), A(8, "read_only_member", 9)];
  assert.deepEqual(eligibleTargets(l1, pool).map((a) => a.id), [3, 4, 6]);
});
test("each layer escalates to the next ones only", () => {
  const pool = [A(1, "member", 1), A(2, "member", 2), A(3, "member", 3), A(4, "admin", 0), A(5, "super_admin", 0), A(6, "superadmin", 0)];
  assert.deepEqual(eligibleTargets(pool[1], pool).map((a) => a.id), [3, 4, 5, 6]);
  assert.deepEqual(eligibleTargets(pool[3], pool).map((a) => a.id), [5, 6]);
  assert.deepEqual(eligibleTargets(pool[4], pool).map((a) => a.id), [6]);
  assert.deepEqual(eligibleTargets(pool[5], pool).map((a) => a.id), []);
});
test("a person with no NOC level or a read-only account cannot escalate", () => {
  const pool = [A(2, "member", 2), A(3, "admin", 0)];
  assert.deepEqual(eligibleTargets(A(1, "read_only_member", 1), pool), []);
});
test("nearest layer first, then available, then lighter load", () => {
  const l1 = A(1, "member", 1);
  const pool = [A(2, "member", 2, { availability: "away" }), A(3, "member", 2, { availability: "available", load: 9 }), A(4, "member", 2, { availability: "available", load: 2 }), A(5, "member", 3)];
  assert.deepEqual(eligibleTargets(l1, pool).map((a) => a.id), [4, 3, 2, 5]);
});
test("delivery summary comes from what really happened", () => {
  assert.equal(summarizeDelivery({ ok: true }, { status: "sent", message: "" }), "delivered");
  assert.equal(summarizeDelivery({ ok: true }, { status: "skipped", message: "no email" }), "delivered");
  assert.equal(summarizeDelivery({ ok: true }, { status: "failed", message: "SMTP refused" }), "partial");
  assert.equal(summarizeDelivery({ ok: false, error: "db" }, { status: "sent", message: "" }), "failed");
});
test("input validation", () => {
  assert.equal(validateEscalationInput({ reason: "abc", problem: "link down" }).ok, false);
  assert.equal(validateEscalationInput({ reason: "no L1 fix", problem: "x" }).ok, false);
  assert.equal(validateEscalationInput({ reason: "r".repeat(601), problem: "link down" }).ok, false);
  const ok = validateEscalationInput({ reason: "  Needs router access ", problem: "Fiber link down at site 12", actionsTaken: "Rebooted CPE" });
  assert.deepEqual(ok, { ok: true, value: { reason: "Needs router access", problem: "Fiber link down at site 12", actionsTaken: "Rebooted CPE" } });
});
test("alert text carries the ticket, people, reason and problem", () => {
  const a = buildAlert({ ref: "DT-101", subject: "Link down", priority: "high", status: "Open", requesterName: "Acme", requesterEmail: "ops@acme.com", fromName: "Sara", fromLabel: "L1", toName: "Bilal", toLabel: "L2", reason: "Need core access", problem: "BGP flapping", actionsTaken: "Cleared session" });
  assert.match(a.subject, /^\[HIGH\] Escalation DT-101/);
  for (const part of ["Sara (L1)", "Link down", "ops@acme.com", "Need core access", "BGP flapping", "Cleared session"]) assert.ok(a.text.includes(part), part);
});

const T0 = Date.parse("2026-10-13T10:00:00Z");
const MIN = 60_000;
test("ack window depends on priority", () => {
  assert.equal(ackWindowMs("urgent"), 10 * MIN);
  assert.equal(ackWindowMs("HIGH"), 20 * MIN);
  assert.equal(ackWindowMs("whatever"), 60 * MIN);
});
test("no reminder before the window, one after", () => {
  const r = { status: "open", priority: "high", createdAt: T0 };
  assert.equal(ackAction(r, T0 + 19 * MIN), "none");
  assert.equal(ackAction(r, T0 + 20 * MIN), "remind");
});
test("reminders are spaced one window apart and capped at three, then the sender is told once", () => {
  const base = { status: "open", priority: "urgent", createdAt: T0 };
  assert.equal(ackAction({ ...base, reminders: 1, lastRemindedAt: new Date(T0 + 10 * MIN).toISOString() }, T0 + 15 * MIN), "none");
  assert.equal(ackAction({ ...base, reminders: 1, lastRemindedAt: new Date(T0 + 10 * MIN).toISOString() }, T0 + 20 * MIN), "remind");
  const last = { ...base, reminders: 3, lastRemindedAt: new Date(T0 + 30 * MIN).toISOString() };
  assert.equal(ackAction(last, T0 + 35 * MIN), "none");
  assert.equal(ackAction(last, T0 + 40 * MIN), "tell_sender");
  assert.equal(ackAction({ ...last, senderTold: true }, T0 + 90 * MIN), "none");
});
test("acknowledged or odd records are left alone", () => {
  assert.equal(ackAction({ status: "acknowledged", priority: "urgent", createdAt: T0 }, T0 + 999 * MIN), "none");
  assert.equal(ackAction({ status: "open", priority: "urgent", createdAt: "not a date" }, T0 + 999 * MIN), "none");
});

import { emptyTargetsReason } from "./escalation.ts";
test("empty list explains itself", () => {
  const l1 = A(1, "member", 1);
  const owner = A(9, "superadmin", 0);
  assert.equal(emptyTargetsReason(l1, [l1, owner]), null);
  assert.match(emptyTargetsReason(owner, [l1, owner]) ?? "", /top of the ladder/);
  assert.match(emptyTargetsReason(l1, [l1]) ?? "", /nobody above you/);
  assert.match(emptyTargetsReason(l1, [l1, { ...owner, active: false }]) ?? "", /inactive/);
  assert.match(emptyTargetsReason(A(2, "read_only_member", 1), [owner]) ?? "", /read-only/);
});

import { mayDeleteEscalation } from "./escalation.ts";
test("who may delete an escalation", () => {
  const open = { fromId: 1, toId: 2, status: "open" };
  const done = { fromId: 1, toId: 2, status: "acknowledged" };
  assert.equal(mayDeleteEscalation(open, 9, true), true);
  assert.equal(mayDeleteEscalation(open, 1, false), false);
  assert.equal(mayDeleteEscalation(done, 1, false), true);
  assert.equal(mayDeleteEscalation(done, 2, false), true);
  assert.equal(mayDeleteEscalation(done, 3, false), false);
});

test("CEO sits between Senior Operations Manager and Cloud Administrator", () => {
  assert.equal(tierOf(A(1, "ceo", 0)), 250);
  assert.equal(ladderLabel(A(1, "ceo", 0)), "CEO");
  const agents = [A(2, "super_admin", 0), A(3, "ceo", 0), A(4, "superadmin", 0), A(5, "admin", 0)];
  assert.deepEqual(eligibleTargets(A(1, "super_admin", 0), agents).map((a) => a.id), [3, 4]);
});

test("an Assistant Manager level (rank 4.5) escalates upward to managers but not to L3", () => {
  const am = A(1, "member", 4.5, { levelKey: "assistant_manager" });
  const targets = eligibleTargets(am, [A(2, "member", 3), A(3, "member", 4), A(4, "admin", 0), A(5, "ceo", 0)]);
  assert.deepEqual(targets.map((a) => a.id), [4, 5]);
});

test("pickNext chooses the nearest higher layer; ladderAbove lists the layers in order", () => {
  const me = A(1, "member", 1);
  const agents = [A(2, "member", 2), A(3, "member", 3), A(4, "admin", 0), A(5, "ceo", 0), A(6, "member", 1)];
  assert.equal(pickNext(me, agents)?.id, 2);
  assert.deepEqual(ladderAbove(me, agents, (a) => ladderLabel(a)).map((s) => [s.tier, s.people.map((p) => p.id)]), [[2, [2]], [3, [3]], [100, [4]], [250, [5]]]);
  // nobody on L2: falls to the next layer that has someone active
  assert.equal(pickNext(me, [A(3, "member", 3), A(4, "admin", 0)])?.id, 3);
  assert.equal(pickNext(A(9, "superadmin", 0), agents), null);
  assert.equal(pickNext(A(8, "read_only_member", 5), agents), null);
});
