import assert from "node:assert/strict";
import test from "node:test";
import { batchIdFor, buildUrl, findRows, getPath, guardedGetJson, isDue, mapRows, runSync, windowFor } from "./alaris-client.ts";

// SAMPLE payload shape for testing the mapper only. It is NOT Alaris's real format (the real API documentation was not supplied).
const MAP = { rows: "data.items", ts: "time", status: "dlr", client: "account", vendor: "route.name", mcc_mnc: "net", parts: "segments", msg_id: "id", dest: "to", since_param: "startTime", until_param: "endTime", limit_param: "limit" };
const sample = (n = 3) => ({ data: { items: Array.from({ length: n }, (_, i) => ({ time: `2026-11-05T10:0${i}:00Z`, dlr: "DELIVRD", account: "acme", route: { name: "vendA" }, net: "41001", segments: 1, id: `m${i}`, to: "+923001111111" })) } });

test("getPath and findRows", () => {
  assert.equal(getPath({ a: { b: [{ c: 5 }] } }, "a.b[0].c"), 5);
  assert.equal(getPath({ a: 1 }, "a.b"), undefined);
  assert.equal(getPath({ a: [1] }, "a[3]"), undefined);
  assert.equal(findRows(sample(2), MAP)?.length, 2);
  assert.equal(findRows([1, 2], {})?.length, 2);
  assert.equal(findRows({ results: [1] }, {})?.length, 1);
  assert.equal(findRows({ x: 1 }, {}), null);
});
test("mapRows maps, skips incomplete rows and never guesses", () => {
  const m = mapRows([...(findRows(sample(2), MAP) as unknown[]), { dlr: "x" }, { time: "t" }], MAP);
  assert.equal(m.records.length, 2); assert.equal(m.skipped, 2); assert.equal(m.records[0]!.vendor, "vendA"); assert.equal(m.records[0]!.parts, 1);
  assert.equal(mapRows([{}], { client: "a" }).records.length, 0);
});
test("window and batch ids", () => {
  const now = Date.parse("2026-11-05T12:00:00Z");
  assert.equal(windowFor(null, now).from, "2026-11-05T11:00:00.000Z");
  assert.equal(windowFor("2026-11-05T11:30:00Z", now).from, "2026-11-05T11:30:00.000Z");
  assert.equal(windowFor("2026-10-01T00:00:00Z", now).from, "2026-11-04T12:00:00.000Z");
  assert.ok(isDue(null, 15, now) && !isDue(now - 60_000, 15, now) && isDue(now - 16 * 60_000, 15, now));
  assert.equal(batchIdFor(1, "a", "b", 0, 3), batchIdFor(1, "a", "b", 0, 3)); assert.notEqual(batchIdFor(1, "a", "b", 0, 3), batchIdFor(2, "a", "b", 0, 3));
  const u = buildUrl("https://api.example.com/v1", "/traffic", MAP, { from: "F", until: "U" }, 50);
  assert.equal(u.pathname, "/v1/traffic"); assert.equal(u.searchParams.get("startTime"), "F"); assert.equal(u.searchParams.get("limit"), "50");
});
test("guardedGetJson refuses http, private addresses and redirects, and scrubs the secret", async () => {
  const auth = { method: "bearer" as const, secret: "S3CRETVALUE" };
  assert.equal((await guardedGetJson(new URL("http://a.example/x"), auth)).ok, false);
  const priv = await guardedGetJson(new URL("https://a.example/x"), auth, { lookup: async () => [{ address: "10.0.0.5" }] });
  assert.ok(!priv.ok && /private/.test(priv.error));
  const redir = await guardedGetJson(new URL("https://a.example/x"), auth, { lookup: async () => [{ address: "8.8.8.8" }], fetch: async () => new Response("", { status: 302 }) });
  assert.ok(!redir.ok && /redirect/i.test(redir.error));
  const rej = await guardedGetJson(new URL("https://a.example/x"), auth, { lookup: async () => [{ address: "8.8.8.8" }], fetch: async () => new Response("", { status: 401 }) });
  assert.ok(!rej.ok && /credentials/.test(rej.error));
  const leak = await guardedGetJson(new URL("https://a.example/x"), auth, { lookup: async () => [{ address: "8.8.8.8" }], fetch: async () => { throw new Error("boom S3CRETVALUE"); } });
  assert.ok(!leak.ok && !leak.error.includes("S3CRETVALUE"));
  let seen = "";
  const ok = await guardedGetJson(new URL("https://a.example/x"), auth, { lookup: async () => [{ address: "8.8.8.8" }], fetch: async (_u, i) => { seen = String((i.headers as any).Authorization); return new Response(JSON.stringify({ a: 1 }), { status: 200 }); } });
  assert.ok(ok.ok); assert.equal(seen, "Bearer S3CRETVALUE");
  assert.ok(!(await guardedGetJson(new URL("https://a.example/x"), auth, { lookup: async () => [{ address: "8.8.8.8" }], fetch: async () => new Response("<html>", { status: 200 }) })).ok);
});
test("runSync: ingests through the gateway service, retries are deduplicated, errors are honest", async () => {
  const now = Date.parse("2026-11-05T12:00:00Z");
  const inp = { connectorId: 7, endpoint: "https://a.example", trafficPath: "/t", fieldMap: MAP, cursor: null };
  const seen = new Set<string>(); const batches: any[] = [];
  const ingest = async (b: any) => { batches.push(b); if (seen.has(b.batch_id)) return { status: 202, body: { duplicate: true, accepted: 0 } }; seen.add(b.batch_id); return { status: 202, body: { accepted: b.records.length } }; };
  const get = async () => ({ ok: true as const, status: 200, json: sample(3) });
  const a = await runSync(inp, { get, ingest, nowMs: now });
  assert.ok(a.ok); assert.equal(a.rowsIn, 3); assert.equal(a.rowsOut, 3);
  const b = await runSync(inp, { get, ingest, nowMs: now }); // same window again: acknowledged, not counted twice
  assert.ok(b.ok); assert.equal(b.rowsOut, 0); assert.equal(b.duplicate, 3);
  assert.equal((await runSync({ ...inp, trafficPath: "" }, { get, ingest, nowMs: now })).ok, false);
  assert.match((await runSync(inp, { get: async () => ({ ok: false, error: "Alaris answered HTTP 500." }), ingest, nowMs: now })).error, /500/);
  assert.match((await runSync(inp, { get: async () => ({ ok: true, status: 200, json: { x: 1 } }), ingest, nowMs: now })).error, /list of rows/);
  assert.equal((await runSync(inp, { get: async () => ({ ok: true, status: 200, json: { data: { items: [] } } }), ingest, nowMs: now })).ok, true);
  assert.match((await runSync({ ...inp, fieldMap: { ...MAP, ts: "nope" } }, { get, ingest, nowMs: now })).error, /time or status/);
  assert.match((await runSync(inp, { get, ingest: async () => ({ status: 503, body: { error: "TRAFFIC_HASH_SECRET is not set" } }), nowMs: now })).error, /HASH_SECRET/);
  const big = await runSync(inp, { get: async () => ({ ok: true, status: 200, json: sample(15001) }), ingest, nowMs: now });
  assert.ok(!big.ok && /more than/.test(big.error));
});
