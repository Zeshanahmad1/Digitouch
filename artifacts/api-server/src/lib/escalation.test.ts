import assert from "node:assert/strict";
import test from "node:test";
import { buildAlert, eligibleTargets, ladderLabel, summarizeDelivery, tierOf, validateEscalationInput, type LadderAgent } from "./escalation.ts";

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
