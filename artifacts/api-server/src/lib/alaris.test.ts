import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { canSetup, groupBy, latestSignal, mentionsAlaris, sumBuckets, tabsFor, validateConfig } from "./alaris.ts";

const read = (p: string) => readFileSync(new URL(p, import.meta.url), "utf8");

test("tabsFor follows the plan's access table", () => {
  assert.deepEqual(tabsFor("read_only_member"), ["overview"]);
  assert.deepEqual(tabsFor("hr_manager"), ["overview"]);
  assert.deepEqual(tabsFor("somethingelse"), ["overview"]);
  assert.ok(tabsFor("member").includes("traffic") && !tabsFor("member").includes("pricing") && !tabsFor("member").includes("reports") && !tabsFor("member").includes("setup"));
  for (const r of ["admin", "super_admin", "ceo", "director"]) assert.ok(tabsFor(r).includes("reports") && !tabsFor(r).includes("setup"), r);
  assert.ok(tabsFor("superadmin").includes("setup"));
  assert.ok(canSetup("superadmin") && !canSetup("admin") && !canSetup("ceo"));
});

test("validateConfig accepts relative paths and refuses addresses", () => {
  const ok = validateConfig({ endpoints: { traffic: "/api/traffic?x=1" }, fieldMap: { submitted: "sent_parts" }, pollEveryMin: 15, enabled: true, note: "hi" });
  assert.ok(ok.ok && ok.value.enabled && ok.value.fieldMap.submitted === "sent_parts");
  for (const bad of ["https://evil.example/x", "//evil.example", "api/x", "/a b", "/../etc"]) assert.equal(validateConfig({ endpoints: { traffic: bad }, fieldMap: {}, pollEveryMin: 15 }).ok, false, bad);
  assert.equal(validateConfig({ endpoints: {}, fieldMap: {}, pollEveryMin: 4 }).ok, false);
  assert.equal(validateConfig({ endpoints: {}, fieldMap: {}, pollEveryMin: 1441 }).ok, false);
  assert.equal(validateConfig({ endpoints: {}, fieldMap: { "Bad Name": "x" }, pollEveryMin: 15 }).ok, false);
  assert.equal(validateConfig({ endpoints: {}, fieldMap: { good: "" }, pollEveryMin: 15 }).ok, false);
});

test("summaries and signals", () => {
  const b = (o: object) => ({ hour: "2026-11-05T10", client_id: "c1", vendor_id: "v1", mcc_mnc: "41001", submitted: 10, delivered: 8, failed: 1, rejected: 0, expired: 0, pending: 1, latency_sum_ms: 800, latency_n: 8, fast_dlr: 5, ...o }) as any;
  const m: any = sumBuckets([b({}), b({ client_id: "c2", submitted: 10, delivered: 10 })]);
  assert.equal(m.submitted, 20);
  assert.equal(groupBy([b({}), b({ client_id: "c2" })], "client_id").length, 2);
  assert.equal(latestSignal([{ source: "a", at: null }, { source: "b", at: null }]), null);
  assert.equal(latestSignal([{ source: "a", at: "2026-11-05T01:00:00Z" }, { source: "b", at: "2026-11-05T02:00:00Z" }])?.source, "b");
  assert.ok(mentionsAlaris("x", "Alaris Labs") && !mentionsAlaris("x", null));
});

test("routes are append-only and gated", () => {
  const r = read("../routes/alaris.ts");
  const code = r.replace(/\/\*[\s\S]*?\*\//g, "");
  assert.ok(!/(?<![.\w])(update|remove|deleteRow|saveRow)\s*\(/.test(code), "no mutation helpers");
  assert.ok(!/import \{[^}]*\b(update|remove|deleteRow|saveRow)\b[^}]*\} from "\.\/operation"/.test(code), "mutation helpers not imported");
  assert.ok(r.includes('tabActor(req, res, "traffic")') && r.includes('tabActor(req, res, "setup")'));
});
