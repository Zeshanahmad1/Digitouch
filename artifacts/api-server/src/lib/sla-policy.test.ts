import assert from "node:assert/strict";
import test from "node:test";
import { TICKET_SLA_HOURS, slaDueFor, slaHoursFromEnv } from "./sla-policy.ts";

test("defaults are the hours the ticket screens show: 1 / 4 / 24 / 72", () => {
  assert.deepEqual(TICKET_SLA_HOURS, { urgent: 1, high: 4, medium: 24, low: 72 });
});

test("due time is created + hours for the priority", () => {
  assert.equal(slaDueFor("2026-10-23T08:00:00.000Z", "urgent"), "2026-10-23T09:00:00.000Z");
  assert.equal(slaDueFor("2026-10-23T08:00:00.000Z", "high"), "2026-10-23T12:00:00.000Z");
  assert.equal(slaDueFor("2026-10-23T08:00:00.000Z", "low"), "2026-10-26T08:00:00.000Z");
});

test("an unknown priority counts as medium; a bad date gives null", () => {
  assert.equal(slaDueFor("2026-10-23T08:00:00.000Z", "weird"), "2026-10-24T08:00:00.000Z");
  assert.equal(slaDueFor("not a date", "high"), null);
});

test("SLA_HOURS overrides only valid entries", () => {
  assert.deepEqual(slaHoursFromEnv({}), TICKET_SLA_HOURS);
  assert.deepEqual(slaHoursFromEnv({ SLA_HOURS: "urgent=2, high=6" }), { urgent: 2, high: 6, medium: 24, low: 72 });
  assert.deepEqual(slaHoursFromEnv({ SLA_HOURS: "urgent=0,high=abc,medium=-5,bogus=3,low=48" }), { urgent: 1, high: 4, medium: 24, low: 48 });
  assert.equal(slaDueFor("2026-10-23T08:00:00.000Z", "medium", slaHoursFromEnv({ SLA_HOURS: "medium=8" })), "2026-10-23T16:00:00.000Z");
});
