import assert from "node:assert/strict";
import test from "node:test";
import { bigBodyPrefixes, bodyLimitsFromEnv, wantsBigBody } from "./body-limits.ts";

test("file-carrying routes get the large limit", () => {
  for (const u of ["/api/chat/conversations/4/messages", "/api/complaints/9/messages?x=1", "/api/public/portal/tickets", "/api/profile", "/api/billing/parse"]) {
    assert.equal(wantsBigBody(u), true, u);
  }
});

test("everything else stays small, including machine endpoints", () => {
  for (const u of ["/api/tasks", "/api/v1/alarms/webhook/zabbix", "/api/network/ingest", "/api/layer/promote", "/api/search?q=a", "/api/chatty", "/api/telemetry"]) {
    assert.equal(wantsBigBody(u), false, u);
  }
});

test("prefix match is by whole path segment", () => {
  assert.equal(wantsBigBody("/api/chat"), true);
  assert.equal(wantsBigBody("/api/chat-archive"), false);
});

test("BIG_BODY_PREFIXES adds routes; with or without /api and slash", () => {
  const p = bigBodyPrefixes({ BIG_BODY_PREFIXES: "/api/imports, uploads" });
  assert.equal(wantsBigBody("/api/imports/x", p), true);
  assert.equal(wantsBigBody("/api/uploads", p), true);
  assert.equal(wantsBigBody("/api/chat/1", p), true);
  assert.equal(wantsBigBody("/api/tasks", p), false);
});

test("limits come from env only when they look like a size", () => {
  assert.deepEqual(bodyLimitsFromEnv({}), { small: "1mb", big: "20mb" });
  assert.deepEqual(bodyLimitsFromEnv({ JSON_LIMIT: "2MB", BIG_JSON_LIMIT: "50mb" }), { small: "2mb", big: "50mb" });
  assert.deepEqual(bodyLimitsFromEnv({ JSON_LIMIT: "huge", BIG_JSON_LIMIT: "" }), { small: "1mb", big: "20mb" });
});
