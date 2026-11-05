import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { approvalsNeeded, conflictsWith, mayApproveRisk, mayDecide, mayRun, riskOf, statusOf, validateChange } from "./change-mgmt.ts";

const NOW = Date.parse("2026-11-05T10:00:00Z");
const base = { title: "Upgrade LON gateway", description: "Upgrade firmware to fix a memory leak", type: "normal", impact: "none", customerImpact: false, tested: true, targets: "LON-gw1, LON-gw2", startsAt: "2026-11-06T01:00:00Z", endsAt: "2026-11-06T02:00:00Z", rollbackPlan: "Reinstall previous image from backup", validation: "Check delivery rate" };

test("validateChange", () => {
  const v = validateChange(base, NOW); assert.ok(v.ok && v.value.targets.length === 2);
  for (const bad of [{ title: "x" }, { description: "short" }, { type: "weird" }, { impact: "huge" }, { rollbackPlan: "" }, { endsAt: "2026-11-05T09:00:00Z" }, { endsAt: "2026-11-20T00:00:00Z" }, { targets: "*" }, { targets: "a b" }, { startsAt: "nope" }])
    assert.equal(validateChange({ ...base, ...bad }, NOW).ok, false, JSON.stringify(bad));
});
test("risk is calculated from stated facts and explained", () => {
  const c = (o = {}) => riskOf({ ...(validateChange({ ...base, ...o }, NOW) as any).value });
  assert.equal(c().risk, "low");
  assert.equal(c({ impact: "partial", customerImpact: true }).risk, "medium");
  assert.equal(c({ impact: "full", customerImpact: true, tested: false }).risk, "high");
  assert.equal(c({ impact: "full", customerImpact: true, tested: false, type: "emergency", targets: "a1,a2,a3,a4,a5,a6" }).risk, "critical");
  assert.ok(c({ impact: "full" }).reasons.some((r) => /outage/.test(r)));
  assert.equal(approvalsNeeded("low", "normal"), 1); assert.equal(approvalsNeeded("high", "normal"), 2); assert.equal(approvalsNeeded("critical", "emergency"), 1);
  assert.ok(mayApproveRisk("admin", "medium") && !mayApproveRisk("admin", "high") && mayApproveRisk("director", "critical") && !mayApproveRisk("member", "low"));
});
test("status machine: approvals, reject, start, complete", () => {
  const e = (id: number, type: string, byId = 0, outcome?: string) => ({ id, type, byId, outcome });
  assert.deepEqual(statusOf(2, [e(1, "approved", 5)]), { status: "pending_approval", approvals: 1 });
  assert.equal(statusOf(2, [e(1, "approved", 5), e(2, "approved", 5)]).status, "pending_approval"); // same person twice counts once
  assert.equal(statusOf(2, [e(1, "approved", 5), e(2, "approved", 6)]).status, "approved");
  assert.equal(statusOf(1, [e(1, "started", 1)]).status, "pending_approval"); // cannot start before approval
  assert.equal(statusOf(1, [e(1, "approved", 5), e(2, "started"), e(3, "completed", 0, "success")]).status, "completed");
  assert.equal(statusOf(1, [e(1, "approved", 5), e(2, "started"), e(3, "completed", 0, "rolled_back")]).status, "rolled_back");
  assert.equal(statusOf(1, [e(1, "rejected")]).status, "rejected");
  assert.equal(statusOf(1, [e(1, "cancelled"), e(2, "approved", 5)]).status, "cancelled");
});
test("gates: nobody decides their own change; seniority; run steps", () => {
  assert.equal(mayDecide("director", 5, 5, "pending_approval", "low", []).ok, false);
  assert.equal(mayDecide("admin", 6, 5, "pending_approval", "high", []).ok, false);
  assert.ok(mayDecide("director", 6, 5, "pending_approval", "high", []).ok);
  assert.equal(mayDecide("director", 6, 5, "pending_approval", "high", [6]).ok, false);
  assert.equal(mayDecide("director", 6, 5, "approved", "low", []).ok, false);
  assert.ok(mayRun("member", 5, 5, "approved", "start").ok && !mayRun("member", 6, 5, "approved", "start").ok && mayRun("admin", 6, 5, "in_progress", "complete").ok);
  assert.equal(mayRun("ceo", 6, 5, "approved", "start").ok, false);
  assert.equal(mayRun("admin", 6, 5, "pending_approval", "cancel").ok, false); assert.ok(mayRun("member", 5, 5, "pending_approval", "cancel").ok);
});
test("conflicts: same target, overlapping time", () => {
  const c = { startsAt: "2026-11-06T01:00:00Z", endsAt: "2026-11-06T02:00:00Z", targets: ["LON-gw1"] };
  assert.deepEqual(conflictsWith(c, [{ id: 1, startsAt: "2026-11-06T01:30:00Z", endsAt: "2026-11-06T03:00:00Z", targets: ["LON-*"] }, { id: 2, startsAt: "2026-11-06T02:00:00Z", endsAt: "2026-11-06T03:00:00Z", targets: ["LON-gw1"] }, { id: 3, startsAt: "2026-11-06T01:00:00Z", endsAt: "2026-11-06T02:00:00Z", targets: ["PAR-gw1"] }]), [1]);
});
test("routes are append-only", () => {
  const r = readFileSync(new URL("../routes/change-mgmt.ts", import.meta.url), "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
  assert.ok(!/(?<![.\w])(update|remove|deleteRow|saveRow)\s*\(/.test(r));
  assert.ok(!/import \{[^}]*\b(update|remove|deleteRow|saveRow)\b[^}]*\} from "\.\/operation"/.test(r));
});
