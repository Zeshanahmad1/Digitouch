import { test } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import { gunzipSync } from "node:zlib";
import type { AddressInfo } from "node:net";
import express from "express";
import { gzipJson, wantsGzip } from "./gzip-json";

const big = { rows: Array.from({ length: 400 }, (_, i) => ({ id: i, name: `Customer number ${i}`, status: "open", note: "the quick brown fox jumps over the lazy dog" })) };

function server(): Promise<{ port: number; close: () => Promise<void> }> {
  const app = express();
  app.use("/api", gzipJson());
  app.get("/api/big", (_req, res) => res.json(big));
  app.get("/api/small", (_req, res) => res.json({ ok: true }));
  app.get("/api/missing", (_req, res) => res.status(404).json({ error: "x".repeat(2000) }));
  app.get("/api/stream", (_req, res) => { res.setHeader("Content-Type", "text/event-stream"); res.write("data: hello\n\n"); res.end(); });
  app.get("/api/text", (_req, res) => res.type("text/plain").send("y".repeat(5000)));
  app.get("/api/empty", (_req, res) => res.json(undefined));
  return new Promise((resolve) => {
    const s = app.listen(0, () => resolve({ port: (s.address() as AddressInfo).port, close: () => new Promise((r) => s.close(() => r())) }));
  });
}
function get(port: number, path: string, headers: Record<string, string> = {}, method = "GET"): Promise<{ status: number; headers: http.IncomingHttpHeaders; body: Buffer }> {
  return new Promise((resolve, reject) => {
    const req = http.request({ host: "127.0.0.1", port, path, method, headers }, (res) => {
      const chunks: Buffer[] = [];
      res.on("data", (c) => chunks.push(c));
      res.on("end", () => resolve({ status: res.statusCode ?? 0, headers: res.headers, body: Buffer.concat(chunks) }));
    });
    req.on("error", reject); req.end();
  });
}

test("Accept-Encoding is read properly: gzip yes, q=0 no, wildcard yes, nothing no", () => {
  assert.equal(wantsGzip("gzip, deflate, br"), true);
  assert.equal(wantsGzip("br;q=1.0, gzip;q=0.8"), true);
  assert.equal(wantsGzip("gzip;q=0"), false);
  assert.equal(wantsGzip("deflate"), false);
  assert.equal(wantsGzip(undefined), false);
  assert.equal(wantsGzip("*"), true);
  assert.equal(wantsGzip(["identity", "gzip"]), true);
});

test("a big JSON answer is gzipped, decodes to exactly the same data, and is much smaller", async () => {
  const s = await server();
  try {
    const plain = await get(s.port, "/api/big");
    assert.equal(plain.headers["content-encoding"], undefined, "no Accept-Encoding, no compression");
    const zipped = await get(s.port, "/api/big", { "Accept-Encoding": "gzip" });
    assert.equal(zipped.status, 200);
    assert.equal(zipped.headers["content-encoding"], "gzip");
    assert.match(String(zipped.headers["content-type"]), /application\/json/);
    assert.match(String(zipped.headers["vary"]), /Accept-Encoding/i);
    assert.equal(Number(zipped.headers["content-length"]), zipped.body.length);
    assert.deepEqual(JSON.parse(gunzipSync(zipped.body).toString("utf8")), big);
    assert.ok(zipped.body.length < plain.body.length / 5, `${zipped.body.length} should be far below ${plain.body.length}`);
  } finally { await s.close(); }
});

test("small answers, errors, empty answers, text and live streams are left alone", async () => {
  const s = await server();
  try {
    const h = { "Accept-Encoding": "gzip" };
    const small = await get(s.port, "/api/small", h);
    assert.equal(small.headers["content-encoding"], undefined); assert.deepEqual(JSON.parse(small.body.toString()), { ok: true });
    const missing = await get(s.port, "/api/missing", h);
    assert.equal(missing.status, 404, "the status code survives"); assert.equal(JSON.parse(gunzipSync(missing.body).toString()).error.length, 2000);
    const stream = await get(s.port, "/api/stream", h);
    assert.equal(stream.headers["content-encoding"], undefined); assert.equal(stream.body.toString(), "data: hello\n\n");
    const text = await get(s.port, "/api/text", h);
    assert.equal(text.headers["content-encoding"], undefined); assert.equal(text.body.length, 5000);
    const empty = await get(s.port, "/api/empty", h);
    assert.equal(empty.status, 200);
  } finally { await s.close(); }
});

test("a repeat request with the ETag gets 304 and no body", async () => {
  const s = await server();
  try {
    const h = { "Accept-Encoding": "gzip" };
    const first = await get(s.port, "/api/big", h);
    const tag = String(first.headers.etag);
    assert.match(tag, /^W\/"/);
    const again = await get(s.port, "/api/big", { ...h, "If-None-Match": tag });
    assert.equal(again.status, 304); assert.equal(again.body.length, 0);
    const other = await get(s.port, "/api/big", { ...h, "If-None-Match": 'W/"something-else"' });
    assert.equal(other.status, 200);
  } finally { await s.close(); }
});

test("HEAD requests work and a client that refuses gzip gets plain JSON", async () => {
  const s = await server();
  try {
    const head = await get(s.port, "/api/big", { "Accept-Encoding": "gzip" }, "HEAD");
    assert.equal(head.status, 200); assert.equal(head.body.length, 0);
    const no = await get(s.port, "/api/big", { "Accept-Encoding": "gzip;q=0" });
    assert.equal(no.headers["content-encoding"], undefined); assert.deepEqual(JSON.parse(no.body.toString()), big);
  } finally { await s.close(); }
});
