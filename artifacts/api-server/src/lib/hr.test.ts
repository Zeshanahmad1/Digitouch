import test from "node:test";
import assert from "node:assert/strict";
import { approvedDaysInYear, attendanceSummary, checklistState, entitlementDays, exceedsBalance, leaveBalances, openSessionOf, sessionOf, validateEntitlement, mayDecideLeave, nextLeaveStatus, overlaps, trainingOverdue, validateChecklist, validateDepartment, validateLeave, validateLeaveDecision, validateProfile, validateTraining } from "./hr.ts";
import { daysInclusive, isDate, markCurrentBy, statusFromEvents } from "./records-util.ts";

const NOW = Date.parse("2026-10-29T12:00:00Z");

test("dates and day counts are exact", () => {
  assert.equal(isDate("2026-02-28"), true); assert.equal(isDate("2026-02-30"), false); assert.equal(isDate("26-02-01"), false); assert.equal(isDate(5), false);
  assert.equal(daysInclusive("2026-10-01", "2026-10-01"), 1); assert.equal(daysInclusive("2026-10-01", "2026-10-07"), 7); assert.equal(daysInclusive("2026-12-30", "2027-01-02"), 4);
});

test("versioned and event-sourced helpers", () => {
  assert.deepEqual(markCurrentBy([{ id: 1, k: "a" }, { id: 2, k: "a" }, { id: 3, k: "b" }], (r) => r.k).map((r) => [r.id, r.current]), [[1, false], [2, true], [3, true]]);
  assert.equal(statusFromEvents([], "submitted"), "submitted");
  assert.equal(statusFromEvents([{ id: 9, type: "approved" }, { id: 2, type: "submitted" }], "submitted"), "approved");
});

test("department and employee profile validation", () => {
  assert.equal(validateDepartment({ name: "Finance" }).ok, true); assert.equal(validateDepartment({ name: "x" }).ok, false); assert.equal(validateDepartment({ name: "Ops", headMemberId: "z" }).ok, false);
  assert.equal(validateProfile({ jobTitle: "Analyst", status: "active", startDate: "2026-01-05" }, 4).ok, true);
  assert.equal(validateProfile({}, 0).ok, false);
  assert.equal(validateProfile({ status: "retired" }, 4).ok, false);
  assert.equal(validateProfile({ employmentType: "slave" }, 4).ok, false);
  assert.equal(validateProfile({ startDate: "2026-05-01", endDate: "2026-04-01" }, 4).ok, false);
  assert.equal(validateProfile({ status: "exited" }, 4).ok, false); // an exit needs an end date
  assert.equal(validateProfile({ status: "exited", endDate: "2026-09-30" }, 4).ok, true);
});

test("checklists: steps are real, and each step's newest event decides whether it is done", () => {
  assert.equal(validateChecklist({ employeeId: 3, kind: "onboarding", items: ["Account created", "  ", "Equipment issued"] }).ok, true);
  const v = validateChecklist({ employeeId: 3, kind: "offboarding", items: ["a", "", "b"] }); assert.equal(v.ok && v.value.items.length, 2);
  for (const bad of [{ employeeId: 3, kind: "x", items: ["a"] }, { employeeId: 3, kind: "onboarding", items: [] }, { employeeId: 0, kind: "onboarding", items: ["a"] }, { employeeId: 3, kind: "onboarding", items: new Array(31).fill("s") }]) assert.equal(validateChecklist(bad).ok, false);
  const s = checklistState(3, [{ id: 1, type: "item_done", index: 0 }, { id: 2, type: "item_done", index: 1 }, { id: 3, type: "item_reopened", index: 0 }, { id: 4, type: "item_done", index: 7 }]);
  assert.deepEqual([s.done, s.doneCount, s.complete], [[false, true, false], 1, false]);
  assert.equal(checklistState(2, [{ id: 1, type: "item_done", index: 0 }, { id: 2, type: "item_done", index: 1 }]).complete, true);
  assert.equal(checklistState(0, []).complete, false);
});

test("leave validation", () => {
  assert.deepEqual(validateLeave({ type: "annual", from: "2026-11-02", to: "2026-11-06", reason: "Family" }, NOW), { ok: true, value: { type: "annual", from: "2026-11-02", to: "2026-11-06", days: 5, reason: "Family" } });
  for (const bad of [{ type: "holiday", from: "2026-11-02", to: "2026-11-03" }, { type: "sick", from: "2026-11-05", to: "2026-11-03" }, { type: "sick", from: "2026-02-30", to: "2026-03-03" }, { type: "annual", from: "2026-11-01", to: "2027-02-01" }, { type: "annual", from: "2025-01-01", to: "2025-01-05" }]) assert.equal(validateLeave(bad, NOW).ok, false, JSON.stringify(bad));
  assert.equal(validateLeave({ type: "sick", from: "2026-10-27", to: "2026-10-29" }, NOW).ok, true); // already started or recent sick leave is fine
});

test("leave decisions: nobody decides their own, and only the HR Manager, the CEO and the Cloud Administrator decide", () => {
  assert.equal(nextLeaveStatus("submitted", "approve"), "approved"); assert.equal(nextLeaveStatus("approved", "cancel"), "cancelled");
  assert.equal(nextLeaveStatus("approved", "approve"), null); assert.equal(nextLeaveStatus("rejected", "cancel"), null); assert.equal(nextLeaveStatus("cancelled", "approve"), null);
  assert.equal(validateLeaveDecision({ action: "reject", note: "no" }).ok, false); assert.equal(validateLeaveDecision({ action: "approve" }).ok, true); assert.equal(validateLeaveDecision({ action: "x" }).ok, false);
  assert.equal(mayDecideLeave("approve", { id: 1, role: "superadmin" }, 9).ok, true);
  assert.equal(mayDecideLeave("approve", { id: 1, role: "ceo" }, 9).ok, true);
  assert.equal(mayDecideLeave("approve", { id: 1, role: "hr_manager" }, 9).ok, true);
  assert.equal(mayDecideLeave("approve", { id: 9, role: "superadmin" }, 9).ok, false); // nobody decides their own leave
  assert.equal(mayDecideLeave("reject", { id: 9, role: "ceo" }, 9).ok, false);
  assert.equal(mayDecideLeave("reject", { id: 9, role: "hr_manager" }, 9).ok, false);
  for (const role of ["member", "admin", "super_admin", "director", "finance_manager"]) assert.equal(mayDecideLeave("approve", { id: 2, role }, 9).ok, false, role);
  assert.equal(mayDecideLeave("cancel", { id: 9, role: "member" }, 9).ok, true);
  assert.equal(mayDecideLeave("cancel", { id: 2, role: "member" }, 9).ok, false);
});

test("overlap and days actually taken (clipped to the year, no invented balances)", () => {
  assert.equal(overlaps({ from: "2026-11-01", to: "2026-11-05" }, { from: "2026-11-05", to: "2026-11-09" }), true);
  assert.equal(overlaps({ from: "2026-11-01", to: "2026-11-04" }, { from: "2026-11-05", to: "2026-11-09" }), false);
  assert.deepEqual(approvedDaysInYear([{ from: "2026-12-29", to: "2027-01-03", type: "annual" }, { from: "2026-03-02", to: "2026-03-03", type: "sick" }, { from: "2025-05-01", to: "2025-05-02", type: "annual" }], "2026"), { annual: 3, sick: 2 });
});

test("training records need real completion data", () => {
  const ok = { employeeId: 3, title: "BGP fundamentals", kind: "course", status: "completed", completedDate: "2026-09-12" };
  assert.equal(validateTraining(ok, NOW).ok, true);
  assert.equal(validateTraining({ ...ok, completedDate: "" }, NOW).ok, false);
  assert.equal(validateTraining({ ...ok, completedDate: "2026-12-01" }, NOW).ok, false);
  assert.equal(validateTraining({ ...ok, status: "done" }, NOW).ok, false);
  assert.equal(validateTraining({ ...ok, title: "" }, NOW).ok, false);
  const planned = validateTraining({ employeeId: 3, title: "CCNA", status: "planned", completedDate: "2026-01-01", dueDate: "2026-12-01" }, NOW);
  assert.equal(planned.ok && planned.value.completedDate, ""); // a planned item cannot carry a completion date
  assert.equal(trainingOverdue({ status: "planned", dueDate: "2026-10-01" }, "2026-10-29"), true);
  assert.equal(trainingOverdue({ status: "completed", dueDate: "2026-10-01" }, "2026-10-29"), false);
  assert.equal(trainingOverdue({ status: "planned", dueDate: "" }, "2026-10-29"), false);
});

test("entitlements: HR sets days per year; an employee-specific figure wins over the general one", () => {
  assert.equal(validateEntitlement({ type: "annual", daysPerYear: "21" }).ok, true);
  assert.equal(validateEntitlement({ type: "annual", daysPerYear: 14.5, employeeId: 4 }).ok, true);
  for (const bad of [{ type: "unpaid", daysPerYear: 5 }, { type: "annual", daysPerYear: -1 }, { type: "annual", daysPerYear: 400 }, { type: "annual", daysPerYear: 10.3 }, { type: "annual", daysPerYear: "x" }, { type: "annual", daysPerYear: 5, employeeId: "z" }]) assert.equal(validateEntitlement(bad).ok, false, JSON.stringify(bad));
  const cur = [{ type: "annual", employeeId: null, daysPerYear: 20 }, { type: "annual", employeeId: 4, daysPerYear: 25 }, { type: "sick", employeeId: null, daysPerYear: 10 }];
  assert.equal(entitlementDays(cur, "annual", 4), 25); assert.equal(entitlementDays(cur, "annual", 9), 20); assert.equal(entitlementDays(cur, "other", 9), null);
});

test("balances exist only where HR set an entitlement, and only approved days are deducted", () => {
  const cur = [{ type: "annual", employeeId: null, daysPerYear: 20 }];
  const leaves = [{ from: "2026-03-02", to: "2026-03-06", type: "annual", status: "approved" }, { from: "2026-05-04", to: "2026-05-05", type: "annual", status: "submitted" }, { from: "2026-04-01", to: "2026-04-02", type: "annual", status: "rejected" }, { from: "2026-06-01", to: "2026-06-03", type: "sick", status: "approved" }];
  assert.deepEqual(leaveBalances(cur, 4, leaves, "2026"), [{ type: "annual", entitled: 20, taken: 5, waiting: 2, remaining: 15 }]); // sick has no entitlement, so no balance
  assert.deepEqual(leaveBalances([], 4, leaves, "2026"), []);
  assert.equal(exceedsBalance(cur, 4, { from: "2026-07-01", to: "2026-07-20", type: "annual", status: "submitted" }, leaves), true); // 5 taken + 20 > 20
  assert.equal(exceedsBalance(cur, 4, { from: "2026-07-01", to: "2026-07-10", type: "annual", status: "submitted" }, leaves), false); // 5 + 10 <= 20
  assert.equal(exceedsBalance(cur, 4, { from: "2026-07-01", to: "2026-07-30", type: "sick", status: "submitted" }, leaves), false); // no sick entitlement set
});

test("attendance sessions: server-time clock-in/out, 20 hour limit, no invented absences", () => {
  const NOW = Date.parse("2026-10-29T12:00:00Z");
  const rec = (id: number, inAt: string, emp = 1) => ({ id, employeeId: emp, employeeName: "E" + emp, inAt });
  const open = sessionOf(rec(1, "2026-10-29T08:30:00.000Z"), [], NOW); assert.deepEqual([open.status, open.minutes, open.date], ["open", null, "2026-10-29"]);
  const closed = sessionOf(rec(2, "2026-10-28T08:00:00.000Z"), [{ type: "clock_out", at: "2026-10-28T16:30:00.000Z" }], NOW); assert.deepEqual([closed.status, closed.minutes], ["closed", 510]);
  const forgot = sessionOf(rec(3, "2026-10-27T09:00:00.000Z"), [], NOW); assert.equal(forgot.status, "unclosed");
  assert.equal(openSessionOf([forgot, open], 1)?.id, 1); // an unclosed old session does not block a new clock-in
  assert.equal(openSessionOf([closed], 1), undefined); assert.equal(openSessionOf([open], 2), undefined);
  const sum = attendanceSummary([closed, forgot, open, sessionOf(rec(4, "2026-10-28T10:00:00.000Z", 2), [{ type: "clock_out", at: "2026-10-28T14:00:00.000Z" }], NOW), sessionOf(rec(5, "2026-09-30T10:00:00.000Z", 2), [{ type: "clock_out", at: "2026-09-30T11:00:00.000Z" }], NOW)], "2026-10");
  assert.deepEqual(sum, [{ employeeId: 1, employeeName: "E1", daysWithRecord: 3, hours: 8.5, unclosed: 1 }, { employeeId: 2, employeeName: "E2", daysWithRecord: 1, hours: 4, unclosed: 0 }]);
  assert.deepEqual(attendanceSummary([], "2026-10"), []);
});
