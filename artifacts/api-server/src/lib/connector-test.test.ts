import assert from "node:assert/strict";
import test from "node:test";
import { backoffDelay, buildRequest, runConnectionTest, type TestInput } from "./connector-test.ts";
import { DEFAULT_RETRY, testSpecFor } from "./connectors.ts";

const SECRET = "xoxb-super-secret-token-123";
const input = (o: Partial<TestInput> = {}): TestInput => ({ category: "slack", endpoint: "https://slack.com/api", healthPath: "/", authMethod: "bearer", secret: SECRET, apiKeyHeader: "X-API-Key", allowPrivateTargets: false, ...o });
const publicDns = async () => [{ address: "34.1.2.3" }];
const json = (status: number, body: unknown, headers: Record<string, string> = {}) => new Response(JSON.stringify(body), { status, headers });
const noSleep = async () => undefined;

test("Slack: HTTP 200 with ok:false is NOT connected (credentials rejected)", async () => {
  const r = await runConnectionTest(input(), { lookup: publicDns, fetch: async () => json(200, { ok: false, error: "invalid_auth" }) });
  assert.equal(r.ok, false);
  assert.equal(r.authenticated, false);
  assert.match(r.error!, /invalid_auth/);
});
test("Slack: ok:true is an authenticated pass, sent as POST /auth.test with a bearer header", async () => {
  let seen: { url: string; init: RequestInit } | null = null;
  const r = await runConnectionTest(input(), { lookup: publicDns, fetch: async (u, i) => { seen = { url: u.toString(), init: i }; return json(200, { ok: true }); } });
  assert.equal(r.ok && r.authenticated, true);
  assert.equal(seen!.url, "https://slack.com/api/auth.test");
  assert.equal(seen!.init.method, "POST");
  assert.equal((seen!.init.headers as Record<string, string>).Authorization, `Bearer ${SECRET}`);
  assert.equal(seen!.init.redirect, "manual");
});
test("private and non-https targets are refused before any request is made", async () => {
  let calls = 0;
  const fetch = async () => { calls++; return json(200, {}); };
  const priv = await runConnectionTest(input({ endpoint: "https://internal.example.com" }), { lookup: async () => [{ address: "10.0.0.5" }], fetch });
  assert.match(priv.error!, /private network/);
  const plain = await runConnectionTest(input({ endpoint: "http://slack.com/api" }), { lookup: publicDns, fetch });
  assert.match(plain.error!, /https/);
  assert.equal(calls, 0);
});
test("transient answers are retried with backoff, then succeed", async () => {
  const delays: number[] = [];
  let n = 0;
  const r = await runConnectionTest(input({ category: "github", endpoint: "https://api.github.com" }), {
    lookup: publicDns, sleep: async (ms) => { delays.push(ms); },
    fetch: async () => (++n < 3 ? json(503, {}) : json(200, { login: "x" })),
  });
  assert.equal(n, 3);
  assert.deepEqual(delays, [300, 600]);
  assert.equal(r.ok && r.authenticated, true);
});
test("retries are bounded and a 401 is never retried", async () => {
  let n = 0;
  const r = await runConnectionTest(input({ category: "github", endpoint: "https://api.github.com" }), { lookup: publicDns, sleep: noSleep, fetch: async () => { n++; return json(503, {}); } });
  assert.equal(n, DEFAULT_RETRY.maxRetries + 1);
  assert.equal(r.ok, false);
  let m = 0;
  const bad = await runConnectionTest(input({ category: "github", endpoint: "https://api.github.com" }), { lookup: publicDns, sleep: noSleep, fetch: async () => { m++; return json(401, {}); } });
  assert.equal(m, 1);
  assert.match(bad.error!, /rejected the credentials/);
});
test("Retry-After is honoured but capped", () => {
  assert.equal(backoffDelay(0, DEFAULT_RETRY, "2"), 2000);
  assert.equal(backoffDelay(0, DEFAULT_RETRY, "999"), DEFAULT_RETRY.maxDelayMs);
  assert.equal(backoffDelay(10, DEFAULT_RETRY, null), DEFAULT_RETRY.maxDelayMs);
});
test("the secret never appears in a returned error", async () => {
  const r = await runConnectionTest(input(), { lookup: publicDns, fetch: async () => { throw new Error(`socket hang up while sending ${SECRET}`); } });
  assert.equal(r.ok, false);
  assert.ok(!r.error!.includes(SECRET));
  assert.match(r.error!, /\[hidden\]/);
});
test("generic categories keep the original GET on the health path", () => {
  const { url, init } = buildRequest(input({ category: "rest", endpoint: "https://api.example.com", healthPath: "/health" }), testSpecFor("rest"));
  assert.equal(url.toString(), "https://api.example.com/health");
  assert.equal(init.method, "GET");
});
test("Zabbix posts a fixed read-only JSON-RPC body with a bearer token", () => {
  const { url, init } = buildRequest(input({ category: "zabbix", endpoint: "https://z.example.com" }), testSpecFor("zabbix"));
  assert.equal(url.pathname, "/api_jsonrpc.php");
  assert.equal(init.method, "POST");
  assert.equal(JSON.parse(String(init.body)).method, "host.get");
  assert.equal((init.headers as Record<string, string>).Authorization, `Bearer ${SECRET}`);
});
