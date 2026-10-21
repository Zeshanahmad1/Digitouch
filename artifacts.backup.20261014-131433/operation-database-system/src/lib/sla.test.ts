import assert from "node:assert/strict";
import test from "node:test";
import { slaState } from "./sla.ts";

const NOW = Date.parse("2026-10-10T12:00:00Z");
const ago = (minutes: number) => new Date(NOW - minutes * 60_000).toISOString();

test("resolved tickets show no timer", () => assert.equal(slaState(ago(10), "urgent", "resolved", NOW), null));
test("invalid dates show no timer", () => assert.equal(slaState("nope", "high", "open", NOW), null));
test("urgent ticket 30 minutes old has 30 minutes left (still ok)", () =>
  assert.deepEqual(slaState(ago(30), "urgent", "open", NOW), { label: "30m left", tone: "ok" }));
test("urgent ticket 50 minutes old has 10 minutes left and is due soon", () =>
  assert.deepEqual(slaState(ago(50), "urgent", "open", NOW), { label: "10m left", tone: "soon" }));
test("urgent ticket 90 minutes old is overdue by 30 minutes", () =>
  assert.deepEqual(slaState(ago(90), "urgent", "open", NOW), { label: "Overdue 30m", tone: "overdue" }));
test("medium ticket 1 hour old is ok", () =>
  assert.deepEqual(slaState(ago(60), "medium", "open", NOW), { label: "23h 0m left", tone: "ok" }));
test("unknown priority falls back to the medium target", () =>
  assert.equal(slaState(ago(60), "weird", "open", NOW)?.tone, "ok"));
test("long overdue is shown in days", () =>
  assert.equal(slaState(ago(60 * 24 * 5), "low", "in-progress", NOW)?.label, "Overdue 2d 0h"));
