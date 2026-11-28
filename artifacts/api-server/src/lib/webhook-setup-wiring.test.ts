import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const src = (p: string) => readFileSync(new URL(p, import.meta.url), "utf8");
test("setup route is Cloud-Administrator only and append-only", () => {
  const s = src("../routes/webhook-setup.ts");
  assert.match(s, /=== "superadmin"/);
  assert.ok(!/\.(update|delete|remove)\(/.test(s));
  assert.match(s, /404/);
});
test("start-up loads the secret and the route is mounted", () => {
  assert.match(src("../index.ts"), /ensureWebhookSecret/);
  assert.match(src("../routes/index.ts"), /webhookSetupRouter/);
});
