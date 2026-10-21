import test from "node:test";
import assert from "node:assert/strict";
import { fetchProblems, parseProblems, requestFor, wordSeverity, zabbixSeverity } from "./live-sources";

const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status });
const pub = async () => [{ address: "93.184.216.34" }];

test("severity mapping", () => {
  assert.equal(zabbixSeverity(5), "P1"); assert.equal(zabbixSeverity(4), "P2"); assert.equal(zabbixSeverity(3), "P3"); assert.equal(zabbixSeverity(1), "P4");
  assert.equal(wordSeverity("critical"), "P1");
});

test("zabbix problems become alarms", () => {
  const a = parseProblems("zabbix", { result: [{ eventid: "9", name: "Link down", severity: "5", clock: "1700000000", hosts: [{ host: "core-1" }] }] });
  assert.equal(a.length, 1); assert.equal(a[0].severity, "P1"); assert.match(a[0].dedupeKey, /9/);
});

test("prometheus and grafana alerts parse; garbage yields nothing", () => {
  const p = parseProblems("prometheus", { data: { alerts: [{ labels: { alertname: "HighCPU", instance: "h1", severity: "critical" }, state: "firing", annotations: { summary: "cpu" } }, { labels: { alertname: "Quiet" }, state: "pending" }] } });
  assert.ok(p.length >= 1 && p[0].summary);
  assert.equal(parseProblems("grafana", [{ labels: { alertname: "Disk", severity: "warning" }, status: { state: "active" }, annotations: {} }]).length, 1);
  assert.deepEqual(parseProblems("zabbix", "nonsense"), []);
});

test("zabbix request is a POST JSON-RPC problem.get; others are GET", () => {
  assert.equal(requestFor("zabbix", "https://z.example.com").init.method, "POST");
  assert.equal(requestFor("prometheus", "https://p.example.com").init.method, "GET");
});

test("fetchProblems refuses http and private addresses and scrubs secrets", async () => {
  const base = { category: "prometheus" as const, authMethod: "bearer" as const, apiKeyHeader: "X", secret: "SECRET123", allowPrivate: false };
  assert.equal((await fetchProblems({ ...base, endpoint: "http://p.example.com" }, { lookup: pub })).ok, false);
  assert.equal((await fetchProblems({ ...base, endpoint: "https://p.example.com" }, { lookup: async () => [{ address: "10.0.0.5" }] })).ok, false);
  const r = await fetchProblems({ ...base, endpoint: "https://p.example.com" }, { lookup: pub, fetch: (async () => { throw new Error("boom SECRET123"); }) as never });
  assert.equal(r.ok, false);
  if (!r.ok) assert.ok(!r.error.includes("SECRET123"));
});

test("fetchProblems returns alarms on success", async () => {
  const r = await fetchProblems({ category: "prometheus", endpoint: "https://p.example.com", authMethod: "none", apiKeyHeader: "X", secret: "", allowPrivate: false }, { lookup: pub, fetch: (async () => json({ data: { alerts: [{ labels: { alertname: "A", instance: "i", severity: "critical" }, state: "firing", annotations: {} }] } })) as never });
  assert.equal(r.ok, true);
});
