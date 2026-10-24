import assert from "node:assert/strict";
import test from "node:test";
import { configWarnings } from "./startup-checks.ts";

test("a fully configured server has no warnings", () => {
  assert.deepEqual(configWarnings({ CLOUD_LAYER_LOCK: "on", PLATFORM_OWNER_EMAIL: "owner@example.com" }), []);
  assert.deepEqual(configWarnings({ CLOUD_LAYER_LOCK: " ON ", PLATFORM_OWNER_EMAIL: "o@x.com" }), []);
});

test("missing lock and owner are reported", () => {
  const w = configWarnings({});
  assert.equal(w.length, 2);
  assert.match(w[0], /CLOUD_LAYER_LOCK/);
  assert.match(w[1], /PLATFORM_OWNER_EMAIL/);
});

test("blank owner e-mail and disabled rate limits are reported", () => {
  const w = configWarnings({ CLOUD_LAYER_LOCK: "on", PLATFORM_OWNER_EMAIL: "  ", RATE_LIMIT_DISABLED: "1" });
  assert.equal(w.length, 2);
  assert.match(w[1], /RATE_LIMIT_DISABLED/);
});
