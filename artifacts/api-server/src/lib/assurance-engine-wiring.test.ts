import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
const src = (p: string) => readFileSync(new URL(p, import.meta.url), "utf8");

test("receipt webhooks are open (no cookies) and keep their raw body for signature checks", () => {
  assert.match(src("../app.ts"), /\/api\/v1\/assurance\/webhook/);
  assert.match(src("./security.ts"), /\/api\/v1\/assurance\/webhook/);
  const idx = src("../routes/index.ts");
  assert.ok(idx.indexOf("publicAssuranceRouter);") > 0 && idx.indexOf("publicAssuranceRouter);") < idx.indexOf("router.use(assuranceRouter);"), "public receipts must be mounted before the signed-in routes");
  assert.match(idx, /router\.use\(assuranceCampaignsRouter\)/);
});
test("every receipt webhook authenticates before it stores anything", () => {
  const s = src("../routes/assurance-hooks.ts");
  assert.equal((s.match(/publicAssuranceRouter\.post\(/g) ?? []).length, 4);
  assert.match(s, /a === "off"/); assert.match(s, /a === "bad"/);
  assert.ok(s.indexOf("applyReceipts(") > s.indexOf('a === "bad"'));
  assert.ok(!/req\.query\.token/.test(s), "no secret in the URL");
});
test("the engine never edits history and starts its sweep once", () => {
  const e = src("../routes/assurance-engine.ts") + src("../routes/assurance-campaigns.ts");
  assert.ok(!/\.(update|remove|delete)\(/.test(e.replace(/inflight\.delete\(/g, "")));
  assert.match(src("../index.ts"), /startAssuranceSweep\(\)/);
  assert.match(e, /if \(timer \|\| process\.env\.ASSURANCE_SWEEP === "off"\) return;/);
});
test("rules the server must enforce are present", () => {
  const c = src("../routes/assurance-campaigns.ts");
  assert.match(c, /cannot approve your own campaign/);
  assert.match(c, /Not in Test scope/);
  assert.match(c, /waiting for approval/);
  assert.match(c, /outOfScope\(c\.input\)/);
  assert.match(c, /Only a failed test can be run again/);
  const eng = src("../routes/assurance-engine.ts");
  assert.match(eng, /not in the approved Test scope/);
  assert.match(eng, /integration not connected/);
});
