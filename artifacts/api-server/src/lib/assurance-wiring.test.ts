import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
const src = (p: string) => readFileSync(new URL(p, import.meta.url), "utf8");

test("assurance routes are mounted and page-lockable", () => {
  assert.match(src("../routes/index.ts"), /assuranceRouter/);
  assert.match(src("./access-control.ts"), /"\/messaging-assurance": \["\/assurance"\]/);
});
test("assurance routes are append-only and gated", () => {
  const s = src("../routes/assurance.ts") + src("../routes/assurance-core.ts");
  assert.ok(!/\.(update|remove|delete)\(/.test(s));
  for (const perm of ["configure", "users", "view"]) assert.match(s, new RegExp(`need\\(req, res, "${perm}"\\)`));
});
test("page route and menu entry exist", () => {
  const app = src("../../../operation-database-system/src/App.tsx");
  assert.match(app, /path="\/messaging-assurance"/);
  assert.match(app, /href: "\/messaging-assurance"/);
});

test("every kind of item a channel needs approved can be approved in the Test scope form (Telegram needs 'chat')", async () => {
  const { SCOPE_KIND } = await import("./assurance-run.ts");
  const ui = src("../../../operation-database-system/src/components/assurance-scope.tsx");
  const kinds = ui.slice(ui.indexOf("export const KINDS"), ui.indexOf("const PAGE"));
  for (const kind of new Set(Object.values(SCOPE_KIND))) assert.ok(kinds.includes(`id: "${kind}"`), `Test scope form has no entry for "${kind}"`);
  assert.ok(kinds.includes('id: "callerid"') && kinds.includes('id: "sender"'));
});

test("the Alaris Telecom pages can be locked by the Cloud Administrator and the API enforces it", () => {
  const ac = src("./access-control.ts");
  const map = ac.slice(ac.indexOf("PAGE_API_PREFIXES"), ac.indexOf("RESTRICTABLE_PAGE_IDS"));
  for (const [page, api] of [["/alaris", "/alaris"], ["/traffic-money", "/traffic"], ["/billing-routing", "/billing"], ["/network-guard", "/network"], ["/messaging-assurance", "/assurance"], ["/war-room", "/war-room"], ["/change-management", "/changes"]]) {
    assert.ok(map.includes(`"${page}": ["${api}"]`), page);
  }
  assert.ok(!/"\/v1/.test(map), "machine gateways under /v1 are never page-locked");
});

test("campaigns can be deleted one or many; deleted ones leave lists and the scheduler but stay in the audit trail", () => {
  const camp = src("../routes/assurance-campaigns.ts");
  assert.match(camp, /router\.post\("\/assurance\/campaigns\/delete"/);
  assert.match(camp, /writeCampaignEvent\(id, "deleted"/);
  assert.match(camp, /audit\(a\.name, "campaign\.delete"/);
  assert.match(camp, /cancel it first/);
  const eng = src("../routes/assurance-engine.ts");
  assert.match(eng, /type === "deleted"/);
  assert.match(eng, /!deleted\.has\(r\.id\)/);
  assert.match(eng, /!deleted\.has\(num\(t\.payload\.campaignId\)\)/);
});
