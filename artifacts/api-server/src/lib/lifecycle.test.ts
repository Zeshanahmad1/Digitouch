import assert from "node:assert/strict";
import { test } from "node:test";
import { addMonths, canCompleteExit, currentSalary, mayDecideChange, mayDecideSalary, pctChange, probationDue, probationPlan, validateChange, validateExit, validateExitInterview, validateLink, validateProbationDecision, validateSalary } from "./lifecycle.ts";

test("month maths keeps the day inside short months", () => {
  assert.equal(addMonths("2026-01-31", 1), "2026-02-28"); assert.equal(addMonths("2026-11-15", 3), "2027-02-15"); assert.equal(addMonths("2024-01-31", 1), "2024-02-29");
});
test("link a hire: account needed, defaults come from the accepted offer", () => {
  const d = { jobTitle: "NOC Engineer", startDate: "2026-12-01" };
  assert.equal(validateLink({}, d).ok, false);
  const v = validateLink({ memberId: 9 }, d); assert.ok(v.ok && v.value.jobTitle === "NOC Engineer" && v.value.startDate === "2026-12-01" && v.value.probationMonths === 3 && v.value.items.length >= 8);
  assert.equal(validateLink({ memberId: 9, probationMonths: 13 }, d).ok, false); assert.equal(validateLink({ memberId: 9, startDate: "soon" }, d).ok, false);
  assert.equal(validateLink({ memberId: 9, employmentType: "slave" }, d).ok, false);
});
test("probation plan, due flags and decisions", () => {
  const p = probationPlan("2026-10-01", 3); assert.equal(p.endDate, "2027-01-01"); assert.ok(p.reviews.length >= 1 && p.reviews.every((r) => r > "2026-10-01" && r <= p.endDate));
  assert.equal(probationDue({ status: "active", endDate: "2027-01-01", reviews: p.reviews }, "2026-10-05"), "upcoming");
  assert.equal(probationDue({ status: "active", endDate: "2027-01-01", reviews: [] }, "2026-12-25"), "due_soon");
  assert.equal(probationDue({ status: "active", endDate: "2027-01-01", reviews: [] }, "2027-01-02"), "overdue");
  assert.equal(probationDue({ status: "confirmed", endDate: "2027-01-01", reviews: [] }, "2027-02-01"), "none");
  assert.equal(validateProbationDecision({ action: "confirm", note: "ok" }).ok, false);
  assert.equal(validateProbationDecision({ action: "extend", months: 9, note: "needs more time" }).ok, false);
  assert.ok(validateProbationDecision({ action: "extend", months: 2, note: "needs more time" }).ok);
});
test("salary: validation, approved-only current salary, maker-checker, restricted approver", () => {
  const ok = { memberId: 4, amount: 120000.456, currency: "pkr", effectiveFrom: "2026-11-01", kind: "increase", reason: "annual review" };
  const v = validateSalary(ok); assert.ok(v.ok && v.value.amount === 120000.46 && v.value.currency === "PKR" && v.value.period === "monthly");
  assert.equal(validateSalary({ ...ok, amount: 0 }).ok, false); assert.equal(validateSalary({ ...ok, reason: "x" }).ok, false); assert.equal(validateSalary({ ...ok, kind: "bonus" }).ok, false);
  const rows = [{ id: 1, memberId: 4, amount: 100, currency: "PKR", period: "monthly", effectiveFrom: "2026-01-01", status: "approved", kind: "initial" }, { id: 2, memberId: 4, amount: 150, currency: "PKR", period: "monthly", effectiveFrom: "2026-03-01", status: "proposed", kind: "increase" }, { id: 3, memberId: 4, amount: 130, currency: "PKR", period: "monthly", effectiveFrom: "2099-01-01", status: "approved", kind: "increase" }];
  assert.equal(currentSalary(rows, "2026-10-30")?.amount, 100); assert.equal(currentSalary(rows, "2099-02-01")?.amount, 130); assert.equal(currentSalary([], "2026-10-30"), null);
  assert.equal(pctChange(100, 115), 15); assert.equal(pctChange(0, 5), null);
  assert.equal(mayDecideSalary({ id: 1, role: "ceo" }, 2).ok, true); assert.equal(mayDecideSalary({ id: 2, role: "ceo" }, 2).ok, false);
  assert.equal(mayDecideSalary({ id: 1, role: "director" }, 2).ok, false); assert.equal(mayDecideSalary({ id: 1, role: "hr_manager" }, 2).ok, false);
});
test("promotions and transfers need the right fields; salary needs the CEO", () => {
  assert.equal(validateChange({ memberId: 1, kind: "promotion", effectiveDate: "2026-12-01", reason: "great year" }).ok, false); // no title
  assert.equal(validateChange({ memberId: 1, kind: "transfer", effectiveDate: "2026-12-01", reason: "new team needs" }).ok, false); // no department
  const t = validateChange({ memberId: 1, kind: "transfer", newDepartmentId: 3, effectiveDate: "2026-12-01", reason: "new team needs" }); assert.ok(t.ok && t.value.salary === null);
  assert.equal(validateChange({ memberId: 1, kind: "transfer", newDepartmentId: 3, effectiveDate: "2026-12-01", reason: "new team needs", salary: { amount: 5, currency: "PKR" } }).ok, false);
  const p = validateChange({ memberId: 1, kind: "promotion", newJobTitle: "Senior NOC Engineer", effectiveDate: "2026-12-01", reason: "great year", salary: { amount: 200000, currency: "pkr", period: "monthly" } });
  assert.ok(p.ok && p.value.salary?.currency === "PKR");
  assert.equal(mayDecideChange({ id: 5, role: "director" }, { proposedById: 2, salary: null }).ok, true);
  assert.equal(mayDecideChange({ id: 5, role: "director" }, { proposedById: 2, salary: { amount: 1 } }).ok, false);
  assert.equal(mayDecideChange({ id: 5, role: "ceo" }, { proposedById: 2, salary: { amount: 1 } }).ok, true);
  assert.equal(mayDecideChange({ id: 2, role: "ceo" }, { proposedById: 2, salary: null }).ok, false);
  assert.equal(mayDecideChange({ id: 5, role: "hr_manager" }, { proposedById: 2, salary: null }).ok, false);
});
test("exit and exit interview", () => {
  assert.equal(validateExit({ memberId: 1, kind: "quit", lastDay: "2026-12-31" }).ok, false);
  assert.equal(validateExit({ memberId: 1, kind: "resignation", lastDay: "2026-12-31", noticeGivenOn: "2027-01-05" }).ok, false);
  assert.ok(validateExit({ memberId: 1, kind: "resignation", lastDay: "2026-12-31", noticeGivenOn: "2026-11-30" }).ok);
  assert.equal(validateExitInterview({ waived: true }).ok, false); assert.ok(validateExitInterview({ waived: true, waivedReason: "employee declined" }).ok);
  const base = { conductedOn: "2026-12-20", rating: 4, reasonForLeaving: "better opportunity abroad", wouldReturn: "yes" };
  assert.ok(validateExitInterview(base).ok); assert.equal(validateExitInterview({ ...base, rating: 6 }).ok, false); assert.equal(validateExitInterview({ ...base, wouldReturn: "?" }).ok, false);
  assert.equal(canCompleteExit({ checklistComplete: false, interviewDone: true }).ok, false); assert.equal(canCompleteExit({ checklistComplete: true, interviewDone: false }).ok, false); assert.ok(canCompleteExit({ checklistComplete: true, interviewDone: true }).ok);
});
