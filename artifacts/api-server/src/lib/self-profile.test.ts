import test from "node:test";
import assert from "node:assert/strict";
import { applySelfProfile, toList, validTime } from "./self-profile.ts";

test("a person sets their own designation, skills, languages and hours", () => {
  const r = applySelfProfile({ role: "member", name: "Ali" }, { designation: "Core NOC engineer", skills: "BGP, SMPP, bgp, Linux", languages: ["Urdu", "English"], shiftStart: "09:00", shiftEnd: "17:30", timezone: "Asia/Karachi", workNotes: "Prefers calls" });
  assert.ok(r.ok);
  if (!r.ok) return;
  assert.deepEqual(r.next.skills, ["BGP", "SMPP", "Linux"]);
  assert.deepEqual(r.next.languages, ["Urdu", "English"]);
  assert.equal(r.next.shiftStart, "09:00");
  assert.ok(r.changed.includes("designation") && r.changed.includes("skills"));
  assert.equal(r.next.role, "member", "role untouched");
});
test("admin-only fields are never accepted", () => {
  const r = applySelfProfile({ role: "member", nocLevel: "L1", managerId: 3, teamIds: [1] }, { role: "superadmin", nocLevel: "L3", managerId: 9, teamIds: [7], status: "active", portalAccess: true });
  assert.ok(r.ok);
  if (!r.ok) return;
  assert.equal(r.next.role, "member"); assert.equal(r.next.nocLevel, "L1"); assert.equal(r.next.managerId, 3);
  assert.deepEqual(r.next.teamIds, [1]); assert.equal(r.changed.length, 0);
});
test("an administrator-assigned designation is kept", () => {
  const r = applySelfProfile({ designationId: 4, designation: "Senior Engineer" }, { designation: "CEO" });
  assert.ok(r.ok && r.next.designation === "Senior Engineer");
});
test("validation", () => {
  assert.equal(applySelfProfile({}, { shiftStart: "25:00", shiftEnd: "10:00" }).ok, false);
  assert.equal(applySelfProfile({}, { shiftStart: "09:00" }).ok, false, "both or neither");
  assert.equal(applySelfProfile({}, { shiftStart: "", shiftEnd: "" }).ok, true, "clearing both is fine");
  assert.equal(applySelfProfile({}, { timezone: "Mars/Base" }).ok, false);
  assert.equal(applySelfProfile({}, { availability: "partying" }).ok, false);
  assert.equal(applySelfProfile({}, { designation: "x".repeat(81) }).ok, false);
  assert.equal(applySelfProfile({}, { skills: 42 }).ok, false);
  assert.equal(applySelfProfile({}, { workNotes: "n".repeat(301) }).ok, false);
});
test("list helper bounds and time check", () => {
  assert.equal(toList(Array.from({ length: 50 }, (_, i) => `s${i}`), 30, 40)?.length, 30);
  assert.equal(toList("a".repeat(100), 5, 10)?.[0].length, 10);
  assert.ok(validTime("00:00") && validTime("23:59") && !validTime("24:00") && !validTime("9:00"));
});
