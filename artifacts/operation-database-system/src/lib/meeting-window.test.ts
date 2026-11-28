import assert from "node:assert/strict";
import test from "node:test";
import { MEETING_GRACE_MS, isUpcomingMeeting, meetingInView, sortMeetings, viewForNewMeeting } from "./meeting-window.ts";

const NOW = Date.parse("2026-11-06T10:00:00Z");
const at = (ms: number) => new Date(NOW + ms).toISOString();

test("a meeting created for right now (minute precision) is Upcoming, not Past", () => {
  assert.equal(isUpcomingMeeting(at(-45_000), NOW), true);          // scheduled for 09:59:15, created at 10:00:00
  assert.equal(isUpcomingMeeting(at(0), NOW), true);
  assert.equal(isUpcomingMeeting(at(5 * 86_400_000), NOW), true);
  assert.equal(viewForNewMeeting(at(-60_000), NOW), "upcoming");
});

test("a meeting only drops to Past history after the grace window; undated meetings are never lost", () => {
  assert.equal(isUpcomingMeeting(at(-MEETING_GRACE_MS + 1_000), NOW), true);
  assert.equal(isUpcomingMeeting(at(-MEETING_GRACE_MS - 1_000), NOW), false);
  assert.equal(viewForNewMeeting(at(-3 * 3_600_000), NOW), "past");
  assert.equal(isUpcomingMeeting("", NOW), true); assert.equal(isUpcomingMeeting(undefined, NOW), true); assert.equal(isUpcomingMeeting("not a date", NOW), true);
});

test("the three views partition correctly", () => {
  const future = at(3_600_000), old = at(-86_400_000);
  assert.deepEqual([meetingInView(future, "upcoming", NOW), meetingInView(future, "past", NOW), meetingInView(future, "all", NOW)], [true, false, true]);
  assert.deepEqual([meetingInView(old, "upcoming", NOW), meetingInView(old, "past", NOW), meetingInView(old, "all", NOW)], [false, true, true]);
});

test("Upcoming lists the soonest first, Past and All list the most recent first; ties keep a stable order", () => {
  const items = [{ id: 1, scheduledAt: at(7_200_000) }, { id: 2, scheduledAt: at(3_600_000) }, { id: 3, scheduledAt: at(-3_600_000) }, { id: 4, scheduledAt: at(3_600_000) }];
  assert.deepEqual(sortMeetings(items, "upcoming").map((m) => m.id), [3, 2, 4, 1]);
  assert.deepEqual(sortMeetings(items, "past").map((m) => m.id), [1, 4, 2, 3]);
  assert.equal(items[0]!.id, 1); // the input is not mutated
});
