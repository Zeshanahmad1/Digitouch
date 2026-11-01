import assert from "node:assert/strict";
import test from "node:test";
import { DEFAULT_CRITERIA, buildIcs, cleanCriteria, dueReminders, overlaps, signForm, summarizeScorecards, validateSchedule, validateScorecard, verifyForm, zonedToUtc } from "./interviews.ts";

test("zonedToUtc converts wall time in a zone and refuses the clock-change gap", () => {
  assert.deepEqual(zonedToUtc("2027-03-10", "10:00", "Asia/Karachi"), { ok: true, value: "2027-03-10T05:00:00.000Z" });
  assert.deepEqual(zonedToUtc("2027-01-15", "09:30", "America/New_York"), { ok: true, value: "2027-01-15T14:30:00.000Z" });
  assert.deepEqual(zonedToUtc("2027-07-15", "09:30", "America/New_York"), { ok: true, value: "2027-07-15T13:30:00.000Z" });
  assert.equal(zonedToUtc("2027-03-14", "02:30", "America/New_York").ok, false, "02:30 does not exist on that day");
  assert.equal(zonedToUtc("2027-02-30", "10:00", "UTC").ok, false);
  assert.equal(zonedToUtc("2027-03-10", "10:00", "Not/AZone").ok, false);
});
test("schedule validation per mode", () => {
  const now = Date.parse("2027-03-01T00:00:00Z");
  const base = { round: "hr_interview", date: "2027-03-10", time: "10:00", timeZone: "Asia/Karachi", interviewerIds: [3, 3, 4] };
  assert.equal(validateSchedule({ ...base, mode: "in_person" }, now).ok, false);
  assert.equal(validateSchedule({ ...base, mode: "in_person", location: "Head office, Room 2" }, now).ok, true);
  assert.equal(validateSchedule({ ...base, mode: "online", provider: "zoom", meetingUrl: "https://evil.com/j/1" }, now).ok, false);
  assert.equal(validateSchedule({ ...base, mode: "online", provider: "zoom", meetingUrl: "http://zoom.us/j/1" }, now).ok, false);
  const z = validateSchedule({ ...base, mode: "online", provider: "teams", meetingUrl: "https://teams.microsoft.com/l/meetup-join/abc" }, now);
  assert.ok(z.ok && z.value.interviewerIds.length === 2 && z.value.startsAt === "2027-03-10T05:00:00.000Z");
  assert.equal(validateSchedule({ ...base, mode: "online", provider: "internal" }, now).ok, true);
  assert.equal(validateSchedule({ ...base, mode: "phone", date: "2027-02-01" }, now).ok, false, "past");
  assert.equal(validateSchedule({ ...base, mode: "phone", interviewerIds: [] }, now).ok, false);
  assert.equal(validateSchedule({ ...base, mode: "phone", durationMin: 5 }, now).ok, false);
  assert.equal(overlaps("2027-03-10T05:00:00Z", 45, "2027-03-10T05:30:00Z", 30), true);
  assert.equal(overlaps("2027-03-10T05:00:00Z", 30, "2027-03-10T05:30:00Z", 30), false);
});
test("ics file and reminders", () => {
  const ics = buildIcs({ uid: "iv-1@digi-touch", title: "Interview: A, B; C", startsAt: "2027-03-10T05:00:00.000Z", durationMin: 45, location: "", description: "Line1\nLine2", url: "https://meet.jit.si/x", sequence: 2, cancelled: false, now: 0 });
  assert.match(ics, /DTSTART:20270310T050000Z/); assert.match(ics, /DTEND:20270310T054500Z/); assert.match(ics, /SEQUENCE:2/); assert.match(ics, /SUMMARY:Interview: A\\, B\\; C/); assert.match(ics, /METHOD:REQUEST/); assert.ok(ics.includes("\r\n"));
  assert.match(buildIcs({ uid: "x", title: "t", startsAt: "2027-03-10T05:00:00.000Z", durationMin: 30, location: "", description: "", url: "", sequence: 3, cancelled: true, now: 0 }), /METHOD:CANCEL[\s\S]*STATUS:CANCELLED/);
  const now = Date.parse("2027-03-10T04:30:00Z");
  const mk = (id: number, startsAt: string, extra = {}) => ({ id, payload: { status: "scheduled", startsAt, ...extra } });
  assert.deepEqual(dueReminders([mk(1, "2027-03-10T05:00:00Z"), mk(2, "2027-03-10T07:00:00Z"), mk(3, "2027-03-10T04:00:00Z"), mk(4, "2027-03-10T05:00:00Z", { reminderSent: true }), { id: 5, payload: { status: "cancelled", startsAt: "2027-03-10T05:00:00Z" } }], now).map((x) => x.id), [1]);
});
test("scorecards: all criteria, 1-5, recommendation, summary", () => {
  const scores = Object.fromEntries(DEFAULT_CRITERIA.map((c) => [c.key, 4]));
  assert.equal(validateScorecard({ scores: { technical: 4 }, recommendation: "yes" }, DEFAULT_CRITERIA).ok, false);
  assert.equal(validateScorecard({ scores: { ...scores, technical: 6 }, recommendation: "yes" }, DEFAULT_CRITERIA).ok, false);
  assert.equal(validateScorecard({ scores, recommendation: "maybe" }, DEFAULT_CRITERIA).ok, false);
  assert.equal(validateScorecard({ scores, recommendation: "no" }, DEFAULT_CRITERIA).ok, false, "negative needs concerns");
  const a = validateScorecard({ scores, recommendation: "yes" }, DEFAULT_CRITERIA), b = validateScorecard({ scores: { ...scores, technical: 2 }, recommendation: "no", concerns: "weak basics" }, DEFAULT_CRITERIA);
  assert.ok(a.ok && b.ok);
  const s = summarizeScorecards([a.value, b.value]);
  assert.equal(s.count, 2); assert.equal(s.average, 3.8); assert.equal(s.perCriterion.technical, 3); assert.deepEqual(s.recommendations, { yes: 1, no: 1 });
  assert.equal(cleanCriteria([{ label: "A b" }, { label: "A  b" }]).ok, false);
  assert.equal(cleanCriteria([]).ok, false);
});
test("form token: signed, not too fast, not expired, tied to the vacancy", () => {
  const t = signForm("k", "noc-engineer-abc", 1_000_000);
  assert.equal(verifyForm("k", t, "noc-engineer-abc", 1_001_000).ok, false, "too fast");
  assert.equal(verifyForm("k", t, "noc-engineer-abc", 1_010_000).ok, true);
  assert.equal(verifyForm("k", t, "other-job", 1_010_000).ok, false);
  assert.equal(verifyForm("k2", t, "noc-engineer-abc", 1_010_000).ok, false);
  assert.equal(verifyForm("k", t, "noc-engineer-abc", 1_000_000 + 3 * 3_600_000).ok, false, "expired");
  assert.equal(verifyForm("k", "garbage", "noc-engineer-abc", 1_010_000).ok, false);
  assert.equal(verifyForm("k", undefined, "noc-engineer-abc", 1_010_000).ok, false);
});
