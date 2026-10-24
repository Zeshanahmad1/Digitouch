import test from "node:test";
import assert from "node:assert/strict";
import net from "node:net";
import { applyHealth, staleHeartbeat, validateNode } from "./gateway-health.ts";
import { httpsProbe, tcpProbe } from "./node-probe.ts";

const T = 1_700_000_000_000;

test("node validation", () => {
  assert.equal(validateNode({ name: "L", lat: 51, lng: 0, host: "gw.example.com" }).ok, false);
  assert.equal(validateNode({ name: "London", lat: 95, lng: 0, host: "gw.example.com" }).ok, false);
  assert.equal(validateNode({ name: "London", lat: 51.5, lng: -0.12, host: "https://gw.example.com" }).ok, false);
  assert.equal(validateNode({ name: "London", lat: 51.5, lng: -0.12, host: "gw.example.com", port: 70000 }).ok, false);
  const ok = validateNode({ name: "London", city: "London", country: "UK", lat: 51.5, lng: -0.12, host: "gw.example.com", probe: "https", path: "health" });
  assert.ok(ok.ok && ok.value.path === "/health" && ok.value.port === 443 && ok.value.degradedMs === 400);
  assert.equal(validateNode({ name: "Edge", lat: 1, lng: 1, probe: "heartbeat" }).ok, true);
});

test("status follows the checks: slow = degraded, one fail = degraded, two fails = down, recovery = up", () => {
  let s = applyHealth(null, { ok: true, latencyMs: 80, at: T }, 400);
  assert.equal(s.state.status, "up");
  assert.equal(s.changed, true);
  s = applyHealth(s.state, { ok: true, latencyMs: 700, at: T + 1 }, 400);
  assert.equal(s.state.status, "degraded");
  s = applyHealth(s.state, { ok: false, latencyMs: null, error: "Connection refused", at: T + 2 }, 400);
  assert.equal(s.state.status, "degraded");
  assert.equal(s.changed, false);
  s = applyHealth(s.state, { ok: false, latencyMs: null, error: "Connection refused", at: T + 3 }, 400);
  assert.equal(s.state.status, "down");
  assert.equal(s.changed, true);
  assert.equal(s.state.lastError, "Connection refused");
  s = applyHealth(s.state, { ok: true, latencyMs: 90, at: T + 4 }, 400);
  assert.deepEqual([s.from, s.to, s.state.consecutiveFails], ["down", "up", 0]);
});

test("heartbeat nodes go down only after three silent intervals", () => {
  assert.equal(staleHeartbeat(null, null, 60, T), null);
  assert.equal(staleHeartbeat({ status: "up" }, T - 100_000, 60, T), null);
  const s = staleHeartbeat({ status: "up" }, T - 200_000, 60, T)!;
  assert.equal(s.ok, false);
  assert.equal(staleHeartbeat({ status: "down" }, T - 200_000, 60, T), null);
});

test("TCP probe: open port is up with a latency, closed port fails, private address is refused", async () => {
  const srv = net.createServer((c) => c.end());
  await new Promise<void>((r) => srv.listen(0, "127.0.0.1", () => r()));
  const port = (srv.address() as net.AddressInfo).port;
  const up = await tcpProbe({ host: "127.0.0.1", port, allowPrivate: true });
  assert.equal(up.ok, true);
  assert.ok((up.latencyMs ?? 0) >= 1);
  assert.equal((await tcpProbe({ host: "127.0.0.1", port, allowPrivate: false })).ok, false);
  await new Promise<void>((r) => srv.close(() => r()));
  const down = await tcpProbe({ host: "127.0.0.1", port, allowPrivate: true });
  assert.equal(down.ok, false);
  assert.match(down.error ?? "", /refused/i);
});

test("HTTPS probe treats 4xx as reachable and 5xx as failing; private target refused", async () => {
  const f = (status: number) => (async () => new Response("x", { status })) as unknown as typeof fetch;
  const lookup = async () => [{ address: "203.0.113.10" }];
  assert.equal((await httpsProbe({ host: "gw.example.com", port: 443, path: "/", allowPrivate: false }, { fetch: f(404), lookup })).ok, true);
  assert.equal((await httpsProbe({ host: "gw.example.com", port: 443, path: "/", allowPrivate: false }, { fetch: f(503), lookup })).ok, false);
  const priv = await httpsProbe({ host: "gw.internal", port: 443, path: "/", allowPrivate: false }, { fetch: f(200), lookup: async () => [{ address: "10.0.0.5" }] });
  assert.equal(priv.ok, false);
});
