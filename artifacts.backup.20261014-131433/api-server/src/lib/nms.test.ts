import assert from "node:assert/strict";
import test from "node:test";
import { createHmac } from "node:crypto";
import { normalizeAlarm } from "./nms-normalize.ts";
import { verifyWebhook } from "./webhook-auth.ts";

test("alertmanager/grafana: firing critical and resolved alerts", () => {
  const out = normalizeAlarm("alertmanager", { alerts: [
    { status: "firing", fingerprint: "ab12", labels: { alertname: "BGPSessionDown", instance: "core-rtr-1", severity: "critical" }, annotations: { summary: "BGP session down to AS65001" }, startsAt: "2026-10-12T08:00:00Z" },
    { status: "resolved", fingerprint: "cd34", labels: { alertname: "HighCPU", instance: "edge-2", severity: "warning" }, annotations: { summary: "CPU high" }, startsAt: "2026-10-12T07:00:00Z" },
  ] });
  assert.equal(out.length, 2);
  assert.deepEqual([out[0].severity, out[0].status, out[0].host], ["P1", "firing", "core-rtr-1"]);
  assert.deepEqual([out[1].severity, out[1].status], ["P3", "resolved"]);
  assert.equal(out[0].dedupeKey, "alertmanager:ab12");
});
test("zabbix severity mapping and PROBLEM/OK", () => {
  const [a] = normalizeAlarm("zabbix", { event_id: 991, status: "PROBLEM", severity: "High", host: "ODF-KHI-04", trigger_name: "Interface down" });
  assert.deepEqual([a.severity, a.status], ["P2", "firing"]);
  const [b] = normalizeAlarm("zabbix", { event_id: 991, status: "OK", severity: "High", host: "ODF-KHI-04", trigger_name: "Interface down" });
  assert.equal(b.status, "resolved");
  assert.equal(a.dedupeKey, b.dedupeKey);
});
test("a firing fiber cut is always P1, even from a low-severity source", () => {
  const [a] = normalizeAlarm("zabbix", { event_id: 5, status: "PROBLEM", severity: "Warning", host: "FOC-12", trigger_name: "Fiber cut suspected on span 12" });
  assert.equal(a.severity, "P1");
  const [r] = normalizeAlarm("zabbix", { event_id: 5, status: "OK", severity: "Warning", host: "FOC-12", trigger_name: "Fiber cut suspected on span 12" });
  assert.equal(r.severity, "P4");
});
test("prtg and solarwinds", () => {
  const [p] = normalizeAlarm("prtg", { sensorid: 77, device: "MW-Link-9", status: "Down", priority: 5, message: "No response" });
  assert.deepEqual([p.severity, p.status], ["P1", "firing"]);
  const [s] = normalizeAlarm("solarwinds", { ObjectID: 3, NodeName: "BTS-221", Severity: "Serious", AlertName: "Node down", Message: "unreachable", AlertActive: false });
  assert.deepEqual([s.severity, s.status], ["P2", "resolved"]);
  const [s2] = normalizeAlarm("solarwinds", { ObjectID: 4, NodeName: "BTS-9", Severity: "Critical", Message: "down", AlertActive: true });
  assert.deepEqual([s2.severity, s2.status], ["P1", "firing"]);
});
test("unknown source and junk bodies are ignored safely", () => {
  assert.deepEqual(normalizeAlarm("nagios", {}), []);
  assert.deepEqual(normalizeAlarm("grafana", null), []);
  assert.deepEqual(normalizeAlarm("generic", { foo: 1 }), []);
});
test("webhook auth: disabled without a long secret, token, and HMAC", () => {
  assert.equal(verifyWebhook({ secret: "", token: "x" }).reason, "disabled");
  assert.equal(verifyWebhook({ secret: "short", token: "short" }).ok, false);
  const secret = "a-very-long-shared-secret-123";
  assert.equal(verifyWebhook({ secret, token: secret }).ok, true);
  assert.equal(verifyWebhook({ secret, bearer: secret }).ok, true);
  assert.equal(verifyWebhook({ secret, token: "wrong-wrong-wrong-wrong" }).ok, false);
  const body = '{"a":1}';
  const sig = "sha256=" + createHmac("sha256", secret).update(body).digest("hex");
  assert.equal(verifyWebhook({ secret, signature: sig, rawBody: body }).ok, true);
  assert.equal(verifyWebhook({ secret, signature: sig, rawBody: '{"a":2}' }).ok, false);
});
