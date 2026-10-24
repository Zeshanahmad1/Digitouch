import test from "node:test";
import assert from "node:assert/strict";
import { activeWindowFor, targetMatches, validateWindow, windowState } from "./planned-work.ts";
import { findParent, groupKeyOf } from "./alarm-group.ts";
import { STARTER_RUNBOOKS, matchRunbooks, validateRunbook } from "./runbooks.ts";

const NOW = Date.parse("2026-10-23T10:00:00Z");
const mkWin = (over = {}) => {
  const r = validateWindow({ title: "Dubai upgrade", startsAt: "2026-10-23T09:00:00Z", endsAt: "2026-10-23T12:00:00Z", targets: ["DXB-*", "LON-gw1"], ...over }, NOW);
  assert.ok(r.ok, r.ok ? "" : r.error);
  return r.value;
};

test("window validation", () => {
  const bad = (o: object) => validateWindow({ title: "ok title", startsAt: "2026-10-23T09:00:00Z", endsAt: "2026-10-23T12:00:00Z", targets: ["a"], ...o }, NOW);
  assert.equal(bad({ title: "x" }).ok, false);
  assert.equal(bad({ endsAt: "2026-10-23T08:00:00Z" }).ok, false);
  assert.equal(bad({ endsAt: "2026-11-30T08:00:00Z" }).ok, false);
  assert.equal(bad({ targets: [] }).ok, false);
  assert.equal(bad({ targets: ["*"] }).ok, false, "a lone * would silence everything");
  assert.equal(bad({ startsAt: "2026-10-22T01:00:00Z", endsAt: "2026-10-22T02:00:00Z" }).ok, false, "already over");
  assert.equal(validateWindow({ title: "ok title", startsAt: "x", endsAt: "y", targets: ["a"] }, NOW).ok, false);
});

test("targets match by name or prefix, only while the window is active", () => {
  assert.equal(targetMatches("DXB-*", "dxb-gw1"), true);
  assert.equal(targetMatches("LON-gw1", "LON-gw2"), false);
  const w = mkWin();
  assert.ok(activeWindowFor([w], ["DXB-sw3"], NOW));
  assert.equal(activeWindowFor([w], ["NYC-gw1"], NOW), null);
  assert.equal(activeWindowFor([w], ["DXB-sw3"], NOW + 4 * 3600_000), null);
  assert.equal(activeWindowFor([{ ...w, cancelledAt: "2026-10-23T09:30:00Z" }], ["DXB-sw3"], NOW), null);
  assert.equal(windowState(w, NOW), "active");
  assert.equal(windowState(w, NOW - 3600_000 * 2), "upcoming");
});

test("group key and parent selection", () => {
  assert.equal(groupKeyOf({ host: "LON-gw1" }), "lon");
  assert.equal(groupKeyOf({ host: "core1", labels: { site: "Dubai-DC2" } }), "dubai-dc2");
  assert.equal(groupKeyOf({ host: "singlehost" }), "");
  const p = { id: 1, status: "firing", severity: "P2", host: "LON-gw1", createdAtMs: NOW - 120_000 };
  assert.equal(findParent([p], { host: "LON-sw2", severity: "P2" }, NOW)?.id, 1);
  assert.equal(findParent([p], { host: "LON-sw2", severity: "P3" }, NOW)?.id, 1, "milder alarm joins");
  assert.equal(findParent([p], { host: "LON-sw2", severity: "P1" }, NOW), null, "more severe alarm gets its own ticket");
  assert.equal(findParent([p], { host: "NYC-sw2", severity: "P2" }, NOW), null);
  assert.equal(findParent([{ ...p, createdAtMs: NOW - 11 * 60_000 }], { host: "LON-sw2", severity: "P2" }, NOW), null);
  assert.equal(findParent([{ ...p, groupId: 9 }], { host: "LON-sw2", severity: "P2" }, NOW), null);
  assert.equal(findParent([{ ...p, suppressed: true }], { host: "LON-sw2", severity: "P2" }, NOW), null);
});

test("runbook validation and matching", () => {
  assert.equal(validateRunbook({ title: "BGP", keywords: [], steps: ["a"] }).ok, false);
  assert.equal(validateRunbook({ title: "BGP down", keywords: "bgp, peer", steps: "one\ntwo" }).ok, true);
  for (const r of STARTER_RUNBOOKS) assert.ok(validateRunbook(r as never).ok, r.title);
  const m = matchRunbooks(STARTER_RUNBOOKS, { source: "syslog", host: "edge1", summary: "BGP session down on edge1: neighbor 10.0.0.2 Down" });
  assert.equal(m[0]?.title, "BGP session down");
  const spam = matchRunbooks(STARTER_RUNBOOKS, { source: "route-guard", host: "LON route", summary: "Route traffic is 12x its normal (possible SMS spamming)" });
  assert.equal(spam[0]?.title, "SMS traffic spike (possible spamming)");
  assert.equal(matchRunbooks(STARTER_RUNBOOKS, { source: "zabbix", host: "x", summary: "disk full" }).length, 0);
});
