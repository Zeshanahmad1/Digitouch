import assert from "node:assert/strict";
import test from "node:test";
import {
  PK_TZ,
  businessStatus,
  convertTime,
  diffLabel,
  dayOrNight,
  minutesFromPk,
  parseOffsetMinutes,
  zoneOffsetMinutes,
  zonedClock,
  zonedParts,
} from "./world-time.ts";

// Fixed instants: winter (Europe/US on standard time) and summer (both in DST).
const WINTER = new Date("2026-01-15T12:00:00Z");
const SUMMER = new Date("2026-07-15T12:00:00Z");

test("longOffset parser", () => {
  assert.equal(parseOffsetMinutes("GMT+05:00"), 300);
  assert.equal(parseOffsetMinutes("GMT+5:45"), 345);
  assert.equal(parseOffsetMinutes("GMT-04:00"), -240);
  assert.equal(parseOffsetMinutes("GMT"), 0); // a zone exactly on UTC (London in winter) is reported as a bare "GMT"
  assert.equal(parseOffsetMinutes("GMT\u221205:00"), -300); // some browsers use a real minus sign
  assert.equal(parseOffsetMinutes(""), null);
  assert.equal(parseOffsetMinutes("nonsense"), null);
});

test("Pakistan is always UTC+5, summer and winter", () => {
  assert.equal(zoneOffsetMinutes(PK_TZ, WINTER), 300);
  assert.equal(zoneOffsetMinutes(PK_TZ, SUMMER), 300);
});

test("New York honors DST through Intl, not hardcoding", () => {
  assert.equal(zoneOffsetMinutes("America/New_York", WINTER), -300);
  assert.equal(zoneOffsetMinutes("America/New_York", SUMMER), -240);
});

test("London honors DST (GMT vs BST)", () => {
  assert.equal(zoneOffsetMinutes("Europe/London", WINTER), 0);
  assert.equal(zoneOffsetMinutes("Europe/London", SUMMER), 60);
});

test("wall clock 12:00Z is 17:00 in Karachi, 07:00 in New York (winter)", () => {
  const pk = zonedClock(PK_TZ, WINTER);
  const ny = zonedClock("America/New_York", WINTER);
  assert.equal(pk?.time24, "17:00:00");
  assert.equal(ny?.time24, "07:00:00");
  assert.equal(pk?.zoneOffset, "GMT+05:00");
});

test("zonedParts returns local weekday/hour", () => {
  const parts = zonedParts(PK_TZ, WINTER);
  assert.equal(parts?.hour, 17);
  assert.equal(parts?.minute, 0);
  assert.equal(parts?.second, 0);
  assert.equal(parts?.day, 4); // Thursday
});

test("unknown/typo zone is null, never a wrong clock", () => {
  assert.equal(zonedClock("Asia/Lahoree", WINTER), null);
  assert.equal(zoneOffsetMinutes("Not/AZone", WINTER), null);
});

test("minutesFromPk: Dubai one hour behind, London 300m behind in winter", () => {
  assert.equal(minutesFromPk("Asia/Dubai", WINTER), -60);
  assert.equal(minutesFromPk("Europe/London", WINTER), -300);
  assert.equal(minutesFromPk("Asia/Dubai", SUMMER), -60);
  assert.equal(minutesFromPk("Europe/London", SUMMER), -240);
  assert.equal(minutesFromPk(PK_TZ, WINTER), 0);
});

test("diffLabel", () => {
  assert.equal(diffLabel(60), "1h ahead of Pakistan");
  assert.equal(diffLabel(-30), "30m behind Pakistan");
  assert.equal(diffLabel(0), "Same as Pakistan");
  assert.equal(diffLabel(765), "12h 45m ahead of Pakistan");
});

test("business hours: open middle of a workday, closed at 17:00 sharp, weekend on Sat/Sun", () => {
  // 2026-01-15 is a Thursday; 2026-01-17 a Saturday.
  const sat = new Date("2026-01-17T06:00:00Z"); // 11:00 Karachi
  assert.equal(businessStatus(PK_TZ, new Date("2026-01-15T06:30:00Z")), "OPEN"); // 11:30 PKT
  assert.equal(businessStatus(PK_TZ, WINTER), "CLOSED"); // 17:00 PKT is past close
  assert.equal(businessStatus(PK_TZ, new Date("2026-01-15T04:00:00Z")), "OPEN"); // 09:00 PKT is in
  assert.equal(businessStatus(PK_TZ, sat), "WEEKEND");
});

test("day/night follows local hour", () => {
  assert.equal(dayOrNight(PK_TZ, WINTER), "day"); // 17:00 local, before the 18:00 sunset cut
  assert.equal(dayOrNight("Europe/London", SUMMER), "day"); // 13:00 local
  assert.equal(dayOrNight("Asia/Dubai", WINTER), "day"); // 16:00 local
});

test("converter carries date rollover when the target crosses midnight", () => {
  // 21:00 Wed PKT = 17:00 CET same day? PKT(UTC+5) 21:00 => 16:00 UTC => 17:00 CET same evening.
  const same = convertTime(PK_TZ, "2026-01-14", 21, 0, "Europe/Berlin");
  assert.equal(same?.date, "2026-01-14");
  assert.equal(same?.time, "17:00");
  // 09:00 Thu PKT = 04:00 UTC = 23:00 Wed New York (winter, UTC-5) -> previous day.
  const back = convertTime(PK_TZ, "2026-01-15", 9, 0, "America/New_York");
  assert.equal(back?.date, "2026-01-14");
  assert.equal(back?.time, "23:00");
});

test("converter resolves DST edge: a mid-summer Karachi time maps 4h shift for New York", () => {
  const r = convertTime(PK_TZ, "2026-07-15", 12, 0, "America/New_York");
  assert.equal(r?.time, "03:00"); // 12:00 +05 = 07:00 UTC = 03:00 EDT
  const w = convertTime(PK_TZ, "2026-01-15", 12, 0, "America/New_York");
  assert.equal(w?.time, "02:00"); // 07:00 UTC = 02:00 EST
});

test("converter rejects bad input", () => {
  assert.equal(convertTime(PK_TZ, "not-a-date", 9, 0, "Europe/London"), null);
  assert.equal(convertTime(PK_TZ, "2026-01-15", 25, 0, "Europe/London"), null);
  assert.equal(convertTime("Not/AZone", "2026-01-15", 9, 0, "Europe/London"), null);
});
