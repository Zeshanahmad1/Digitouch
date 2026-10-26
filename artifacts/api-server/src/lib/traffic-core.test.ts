import { test } from "node:test";
import assert from "node:assert/strict";
import * as T from "./traffic-core";
import { readCsv } from "./xlsx-read";

const SECRET = "unit-test-secret-1234567890";
const csvRows = (text: string): string[][] => readCsv(text).sheets[0].rows.map((r) => r.map((c) => String(c.value ?? "")));

test("parseTs understands ISO, space, epoch seconds/ms and dd/mm/yyyy; rejects junk", () => {
  assert.equal(T.parseTs("2026-10-25 14:05:09"), "2026-10-25T14:05:09.000Z");
  assert.equal(T.parseTs("2026-10-25T14:05:09+05:00"), "2026-10-25T09:05:09.000Z");
  assert.equal(T.parseTs("1793000000"), new Date(1793000000 * 1000).toISOString());
  assert.equal(T.parseTs("1793000000000"), new Date(1793000000000).toISOString());
  assert.equal(T.parseTs("25/10/2026 14:05"), "2026-10-25T14:05:00.000Z");
  assert.equal(T.parseTs("yesterday"), null);
  assert.equal(T.parseTs(""), null);
});

test("normalizeDlr maps common SMPP / vendor words", () => {
  assert.equal(T.normalizeDlr("DELIVRD"), "delivered");
  assert.equal(T.normalizeDlr("delivered"), "delivered");
  assert.equal(T.normalizeDlr("UNDELIV"), "failed");
  assert.equal(T.normalizeDlr("REJECTD"), "rejected");
  assert.equal(T.normalizeDlr("EXPIRED"), "expired");
  assert.equal(T.normalizeDlr("ACCEPTD"), "pending");
  assert.equal(T.normalizeDlr(""), "pending");
});

test("msisdn: normalised, hashed with a key, masked; prefix kept short", () => {
  assert.equal(T.normalizeMsisdn("+92 300 1234567"), "923001234567");
  assert.equal(T.normalizeMsisdn("0092-300-1234567"), "923001234567");
  assert.equal(T.normalizeMsisdn("12"), null);
  assert.notEqual(T.hashWith(SECRET, "d", "923001234567"), T.hashWith("another-secret-1234567", "d", "923001234567"));
  assert.equal(T.maskMsisdn("923001234567"), "92300*****67");
  assert.ok(!T.maskMsisdn("923001234567").includes("1234"));
});

const CSV = [
  "Submit Time,Customer,Route,MCC,MNC,Segments,DLR,Latency,Message ID,Destination,Sender",
  "2026-10-25 14:01:00,acme,vendA,410,1,1,DELIVRD,4,m1,+923001000001,ACME",
  "2026-10-25 14:02:00,acme,vendA,410,1,2,DELIVRD,0.5,m2,+923001000002,ACME",
  "2026-10-25 14:03:00,acme,vendA,410,1,1,UNDELIV,9,m3,+923001000003,ACME",
  "2026-10-25 14:04:00,acme,vendA,410,1,1,ACCEPTD,,m4,+923009999999,ACME",
  "2026-10-25 15:01:00,acme,vendB,234,15,1,DELIVRD,2,m5,+447700900001,ACME",
  "not a time,acme,vendA,410,1,1,DELIVRD,2,m6,+923001000009,ACME",
  "2026-10-25 14:05:00,acme,vendA,410,1,1,DELIVRD,2,m1,+923001000001,ACME",
].join("\n");

test("parseCdrRows maps columns, flags bad rows and duplicate ids, keeps no message text", () => {
  const rows = csvRows(CSV);
  const map = T.suggestCdrMapping(rows[0]);
  assert.deepEqual(map.slice(0, 5), ["ts", "client", "vendor", "mcc", "mnc"]);
  const res = T.parseCdrRows(rows, { secret: SECRET });
  assert.equal(res.records.length, 5);
  assert.equal(res.errors.length, 2);
  assert.match(res.errors[0].reason, /Time not understood/);
  assert.match(res.errors[1].reason, /Duplicate/);
  const r0 = res.records[0];
  assert.equal(r0.mcc_mnc, "410-01");
  assert.equal(r0.latency_ms, 4000);
  assert.equal(r0.dest_prefix, "9230010");
  assert.equal(r0.dest_prefix.length, T.PREFIX_LEN);
  assert.equal(res.records[3].latency_ms, null, "pending has no latency");
  const stored = JSON.stringify(T.stripTransient(res.records));
  assert.ok(!stored.includes("923001000001"), "full number must not be stored");
});

test("parseCdrRows refuses a short secret and missing columns", () => {
  assert.throws(() => T.parseCdrRows(csvRows(CSV), { secret: "short" }), /secret/);
  assert.throws(() => T.parseCdrRows([["a", "b"], ["1", "2"]], { secret: SECRET }), /could not be found/);
  const noClient = csvRows("time,mccmnc,status\n2026-10-25 10:00:00,410-01,DELIVRD");
  assert.throws(() => T.parseCdrRows(noClient, { secret: SECRET }), /client/);
  const ok = T.parseCdrRows(noClient, { secret: SECRET, defaultClient: "acme", defaultVendor: "vendA" });
  assert.equal(ok.records.length, 1);
});

test("aggregate counts parts per hour, DLR %, latency, sequential numbers", () => {
  const res = T.parseCdrRows(csvRows(CSV), { secret: SECRET });
  const b = T.aggregate(res.records);
  assert.equal(b.length, 2);
  const a = b.find((x) => x.vendor_id === "vendA")!;
  assert.equal(a.hour, "2026-10-25T14");
  assert.equal(a.submitted, 5);
  assert.equal(a.delivered, 3);
  assert.equal(a.failed, 1);
  assert.equal(a.pending, 1);
  assert.equal(a.fast_dlr, 2, "0.5 s DLR counts as fast (part-weighted)");
  assert.equal(a.unique_dest, 4);
  assert.equal(a.seq_pairs, 2, "..001,..002,..003 are adjacent");
  assert.equal(a.top_prefix, "9230010");
  const m = T.metricsOf(a);
  assert.equal(m.dlr_pct, 75);
  assert.equal(m.avg_latency_ms, Math.round((4000 + 500 + 9000) / 3));
});

test("mergeInto adds to an existing hour and rollup groups by country / day", () => {
  const res = T.parseCdrRows(csvRows(CSV), { secret: SECRET });
  const first = T.aggregate(res.records);
  const merged = T.mergeInto(first, first);
  assert.equal(merged.length, 2);
  assert.equal(merged.find((x) => x.vendor_id === "vendA")!.submitted, 10);
  const byCountry = T.rollup(first, ["country"]);
  assert.equal(byCountry[0].country, "Pakistan");
  assert.equal(byCountry[0].submitted, 5);
  assert.equal(T.rollup(first, ["day"])[0].day, "2026-10-25");
});

test("range helpers", () => {
  assert.ok(T.inRange("2026-10-25T14", "2026-10-25", "2026-10-25"));
  assert.ok(!T.inRange("2026-10-26T01", "2026-10-25", "2026-10-25"));
  assert.deepEqual(T.daysBetween("2026-10-30", "2026-11-02"), ["2026-10-30", "2026-10-31", "2026-11-01", "2026-11-02"]);
  assert.equal(T.isDay("2026-02-31"), false);
  assert.equal(T.countryOf("424-02"), "UAE");
});
