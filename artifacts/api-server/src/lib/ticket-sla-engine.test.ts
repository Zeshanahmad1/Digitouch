import { test } from "node:test";
import assert from "node:assert/strict";
import {
  addBusinessMinutes,
  computeBusinessMinutesBetween,
  evaluateTicketSla,
  legacyFieldsFromCanonical,
  matchSlaPolicy,
  normalizeCanonicalStatus,
  transitionSlaPause,
  type SlaPolicyRule,
} from "./ticket-sla-engine";

const BUSINESS_POLICY: SlaPolicyRule = {
  id: 1,
  name: "Standard 9-18 UTC",
  priority: "medium",
  companyDomain: null,
  frtMinutes: 60,
  resolutionMinutes: 180,
  timezone: "UTC",
  workDays: [1, 2, 3, 4, 5],
  workStartHour: 9,
  workEndHour: 18,
  holidays: ["2026-12-25"],
  active: true,
};

const VIP_DOMAIN_POLICY: SlaPolicyRule = {
  id: 2,
  name: "VIP Carrier 24/7",
  priority: "medium",
  companyDomain: "vipcarrier.com",
  frtMinutes: 15,
  resolutionMinutes: 60,
  timezone: "UTC",
  workDays: [0, 1, 2, 3, 4, 5, 6],
  workStartHour: 0,
  workEndHour: 24,
  holidays: [],
  active: true,
};

test("Business hours calendar skips nights, weekends, and holidays", () => {
  // Friday Dec 25 2026 is a configured holiday; start Thu Dec 24 17:00 UTC -> Mon Dec 28 11:00 UTC
  // Should only count Thu 17:00-18:00 (60 min) + Mon 09:00-11:00 (120 min) = 180 min
  const start = Date.parse("2026-12-24T17:00:00Z");
  const end = Date.parse("2026-12-28T11:00:00Z");
  const busMin = computeBusinessMinutesBetween(start, end, BUSINESS_POLICY);
  assert.equal(busMin, 180);

  const due = addBusinessMinutes(start, 180, BUSINESS_POLICY);
  assert.equal(due.toISOString(), "2026-12-28T11:00:00.000Z");
});

test("Domain-specific VIP SLA policy overrides generic priority rule", () => {
  const matched = matchSlaPolicy([BUSINESS_POLICY, VIP_DOMAIN_POLICY], "medium", "ops@vipcarrier.com");
  assert.equal(matched.id, 2);
  assert.equal(matched.frtMinutes, 15);
});

test("SLA clock automatically pauses in pending_customer and resumes with accumulated pausedMs", () => {
  const t0 = new Date("2026-12-01T10:00:00Z");
  const tPause = new Date("2026-12-01T10:30:00Z");
  const tResume = new Date("2026-12-01T12:30:00Z");

  const paused = transitionSlaPause("in_progress", "pending_customer", null, 0, tPause);
  assert.equal(paused.slaPausedAt?.toISOString(), tPause.toISOString());
  assert.equal(paused.slaPausedTotalMs, 0);

  const whilePaused = evaluateTicketSla(
    {
      status: "pending_customer",
      priority: "medium",
      createdAt: t0,
      slaPausedAt: paused.slaPausedAt,
      slaPausedTotalMs: paused.slaPausedTotalMs,
    },
    [VIP_DOMAIN_POLICY],
    tResume.getTime(),
  );
  assert.equal(whilePaused.resolutionState, "paused");
  assert.equal(whilePaused.pausedMinutes, 120);

  const resumed = transitionSlaPause("pending_customer", "in_progress", paused.slaPausedAt, paused.slaPausedTotalMs, tResume);
  assert.equal(resumed.slaPausedAt, null);
  assert.equal(resumed.slaPausedTotalMs, 2 * 3_600_000);
});

test("Canonical status normalization stays synced with legacy mirror fields", () => {
  assert.equal(normalizeCanonicalStatus("open", "pending", "Pending"), "pending_customer");
  assert.equal(normalizeCanonicalStatus("open", "", "New"), "new");
  assert.equal(normalizeCanonicalStatus("in-progress", "on-hold", ""), "on_hold");

  const resolvedMirror = legacyFieldsFromCanonical("resolved");
  assert.equal(resolvedMirror.status, "resolved");
  assert.equal(resolvedMirror.managementStatus, "Resolved");
  assert.equal(resolvedMirror.progressPercent, 100);
});
