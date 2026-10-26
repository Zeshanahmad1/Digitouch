import { test } from "node:test";
import assert from "node:assert/strict";
import * as A from "./approvals";
import * as H from "./traffic-hardening";
import * as N from "./noc-traffic";
import * as O from "./oncall-pager";
import * as Q from "./route-quality";
import { hashWith } from "./traffic-core";
import type { Db, CarrierProfile, VendorRate } from "./billing-core";

const NOW = new Date("2026-10-26T10:00:00Z");
const srOps: A.Actor = { id: 1, name: "Sara", role: "super_admin" };
const director: A.Actor = { id: 2, name: "Dawood", role: "director" };
const ceo: A.Actor = { id: 3, name: "Chief", role: "ceo" };
const agent: A.Actor = { id: 4, name: "Ali", role: "member" };

test("approvals: four-eyes, roles, rejection note, expiry, withdrawal", () => {
  assert.throws(() => A.createRequest({ kind: "rate_deploy", title: "x", payload: {}, by: agent, now: NOW, id: "a" }), /cannot ask/);
  const req = A.createRequest({ kind: "rate_deploy", title: "Deploy 12 rates", payload: { ids: [1, 2] }, by: srOps, now: NOW, id: "a1" });
  assert.equal(req.status, "pending");
  assert.deepEqual(A.canDecide(req, srOps, NOW), { ok: false, reason: "You cannot approve your own request: a second person must decide (four-eyes)." });
  assert.equal(A.canDecide(req, agent, NOW).ok, false);
  assert.throws(() => A.decide(req, director, "rejected", " ", NOW), /why/);
  const ok = A.decide(req, director, "approved", "ok", NOW);
  assert.equal(ok.status, "approved");
  assert.equal(ok.decided_by!.id, 2);
  assert.throws(() => A.decide(ok, ceo, "approved", "", NOW), /already approved/);
  const later = new Date(NOW.getTime() + 80 * 3600000);
  assert.equal(A.settle(req, later).status, "expired");
  assert.equal(A.canDecide(req, director, later).ok, false);
  assert.throws(() => A.cancel(req, director, NOW), /Only the person/);
  assert.equal(A.cancel(req, srOps, NOW).status, "cancelled");
});

test("approvals: big credit increases need the CEO; the system can raise a block that any NOC admin approves", () => {
  const small = A.createRequest({ kind: "credit_change", title: "Limit", payload: { old_limit: 1000, new_limit: 20000 }, by: srOps, now: NOW, id: "c1" });
  assert.equal(A.canDecide(small, director, NOW).ok, true);
  const big = A.createRequest({ kind: "credit_change", title: "Limit", payload: { old_limit: 1000, new_limit: 90000 }, by: srOps, now: NOW, id: "c2" });
  assert.equal(A.canDecide(big, director, NOW).ok, false);
  assert.equal(A.canDecide(big, ceo, NOW).ok, true);
  const block = A.createRequest({ kind: "route_block", title: "Block 620-01 for acme", payload: {}, by: { id: 0, name: "Fraud shield", role: "system" }, now: NOW, id: "b1" });
  assert.equal(A.canDecide(block, { id: 9, name: "NOC lead", role: "admin" }, NOW).ok, true);
  assert.equal(A.canDecide(block, agent, NOW).ok, false);
  assert.equal(Date.parse(block.expires_at) - Date.parse(block.created_at), 24 * 3600000);
});

test("hardening: PII scrub, audit chain detects edit / delete / reorder, manifest verifies a restore", () => {
  assert.equal(H.scrubPii("call +92 300 1234567 now, ticket 4567"), "call 923*******67 now, ticket 4567");
  assert.ok(!H.scrubPii("My number is 00447700900123").includes("7700900123"));
  let last: H.AuditEntry | null = null;
  const log: H.AuditEntry[] = [];
  for (let i = 0; i < 5; i++) { last = H.appendAudit(last, { at: `2026-10-26T10:0${i}:00Z`, by: "sara", action: "rate.deploy", detail: { n: i, b: 1, a: 2 } }); log.push(last); }
  assert.deepEqual(H.verifyChain(log), { ok: true, checked: 5, broken_at: null, reason: "" });
  const edited = log.map((e, i) => (i === 2 ? { ...e, detail: { n: 99 } } : e));
  assert.equal(H.verifyChain(edited).broken_at, 3);
  assert.match(H.verifyChain(log.filter((_, i) => i !== 1)).reason, /missing/);
  const data = { a: [{ x: 1 }, { x: 2 }], b: [{ y: 1 }] };
  const m = H.backupManifest(data, NOW);
  assert.equal(m.entities.a.count, 2);
  assert.deepEqual(H.verifyManifest(m, data), { ok: true, problems: [] });
  assert.equal(H.verifyManifest(m, { a: [{ x: 1 }], b: [{ y: 1 }] }).ok, false);
  assert.match(H.verifyManifest(m, { a: data.a, b: [{ y: 2 }] }).problems[0], /differ/);
  assert.deepEqual(H.expiredDays(["2026-10-01", "2026-10-20", "2026-10-25"], NOW, 14), ["2026-10-01"]);
});

const prof = (id: string, type: "VENDOR" | "CLIENT"): CarrierProfile => ({ carrier_id: id, company_name: id, entity_type: type, region: "UK", protocol_preference: "SMPP", wallet_balance: 0, traffic_tier: "Silver", status: "Active" });
const vr = (vendor: string, mcc: string, cost: number): VendorRate => ({ id: vendor + mcc, vendor_id: vendor, mcc_mnc: mcc, route_cost: cost, ingest_type: "MANUAL_OVERRIDE", updated_at: "" });
const db: Db = { profiles: [prof("vA", "VENDOR"), prof("vB", "VENDOR"), prof("acme", "CLIENT")], vendor_rates: [vr("vA", "410-01", 0.005), vr("vB", "410-01", 0.007)], client_rates: [] };
const stat = (v: string, mcc: string, resolved: number, delivered: number, lat: number | null = 4000): Q.VendorMccStats => ({ vendor_id: v, mcc_mnc: mcc, submitted: resolved, resolved, delivered, dlr_pct: resolved ? Math.round((delivered / resolved) * 10000) / 100 : null, avg_latency_ms: lat, fast_dlr_pct: 0 });
const P = Q.DEFAULT_POLICY;

test("wallboard: stale heartbeat = down, queue, TPS, DLR rules; unknown vendor without a heartbeat", () => {
  const beats: N.Heartbeat[] = [
    { vendor_id: "vA", bind: "up", tps: 95, tps_limit: 100, queue_depth: 30000, ts: new Date(NOW.getTime() - 10000).toISOString() },
    { vendor_id: "vB", bind: "up", tps: 5, tps_limit: 100, queue_depth: 0, ts: new Date(NOW.getTime() - 600000).toISOString() },
  ];
  const rows = N.wallboard(beats, [stat("vA", "410-01", 500, 480)], ["vA", "vB", "vC"], NOW, P);
  const by = (id: string) => rows.find((r) => r.vendor_id === id)!;
  assert.equal(by("vA").status, "crit");
  assert.ok(by("vA").reasons.some((r) => /Queue/.test(r)));
  assert.ok(by("vA").reasons.some((r) => /TPS/.test(r)));
  assert.equal(by("vB").status, "crit");
  assert.equal(by("vB").bind, "unknown");
  assert.equal(by("vC").status, "unknown");
  const healthy = N.wallboard([{ vendor_id: "vA", bind: "up", tps: 10, tps_limit: 100, queue_depth: 0, ts: NOW.toISOString() }], [stat("vA", "410-01", 500, 480)], ["vA"], NOW, P)[0];
  assert.equal(healthy.status, "ok");
  assert.equal(healthy.dlr_pct, 96);
  const sick = N.wallboard([{ vendor_id: "vA", bind: "up", tps: 10, tps_limit: 100, queue_depth: 0, ts: NOW.toISOString() }], [stat("vA", "410-01", 500, 100)], ["vA"], NOW, P)[0];
  assert.equal(sick.status, "crit");
  assert.equal(N.sanitizeHeartbeat({ vendor_id: "vA", bind: "weird" }), null);
  assert.equal(N.sanitizeHeartbeat({ vendor_id: "vA", bind: "up", tps: -5 })!.tps, 0);
});

test("route incidents: bind down is P1 with a vendor e-mail; bad DLR proposes the failover vendor", () => {
  const recent = [stat("vA", "410-01", 600, 150), stat("vB", "410-01", 600, 570)];
  const rows = N.wallboard([{ vendor_id: "vA", bind: "down", tps: 0, tps_limit: 100, queue_depth: 0, ts: NOW.toISOString() }, { vendor_id: "vB", bind: "up", tps: 1, tps_limit: 100, queue_depth: 0, ts: NOW.toISOString() }], recent, ["vA", "vB"], NOW, P);
  const inc = N.routeIncidents({ rows, recent, db, policy: P, tierOf: () => "Silver", sender: "Digi-Touch NOC" });
  assert.ok(inc.some((i) => i.key === "route|vA|bind" && i.severity === "P1"));
  const dlr = inc.find((i) => i.key === "route|vA|410-01")!;
  assert.equal(dlr.severity, "P1");
  assert.equal(dlr.failover_to, "vB");
  assert.match(dlr.vendor_email.text, /410-01/);
  assert.ok(!inc.some((i) => i.vendor_id === "vB"));
});

test("trace: finds by message id or by number, never needs the number stored, explains the result", () => {
  const secret = "unit-test-secret-1234567890";
  const e = (ref: string, dest: string, status: Q.Probe["dlr"], err = ""): N.TraceEntry => ({ ref: hashWith(secret, "m", ref), dest_hash: hashWith(secret, "d", dest), ts: "2026-10-26T09:00:00.000Z", client_id: "acme", vendor_id: "vA", mcc_mnc: "410-01", status, err, latency_ms: 4000, sender: "ACME" });
  const entries = [e("m1", "923001234567", "delivered"), e("m2", "923001234567", "failed", "001"), e("m3", "923009999999", "expired"), { ...e("m4", "923001234567", "rejected"), client_id: "other" }];
  const byNumber = N.traceLookup(entries, { number: "+92 300 1234567", secret });
  assert.equal(byNumber.length, 3);
  assert.equal(byNumber[0].number_hint, "92300*****67");
  assert.equal(N.traceLookup(entries, { number: "+923001234567", client_id: "acme", secret }).length, 2);
  const one = N.traceLookup(entries, { msg_id: "m2", secret });
  assert.equal(one.length, 1);
  assert.match(one[0].explanation.en, /unknown subscriber/);
  assert.equal(one[0].explanation.blame, "number");
  assert.equal(N.explain({ status: "expired", err: "", latency_ms: null }).blame, "handset");
  assert.match(N.explain({ status: "rejected", err: "", latency_ms: null }).ur, /sender ID/);
  assert.throws(() => N.traceLookup(entries, { number: "12", secret }), /not valid/);
  assert.throws(() => N.traceLookup(entries, { secret }), /message id or a number/);
});

test("on-call: rotation by period, secondary layer, override wins, config sanitised", () => {
  const rota = O.sanitizeRota({
    layers: [{ id: "p", name: "Primary", members: [11, 12, 13], period_hours: 24, start: "2026-10-24T08:00:00Z" }, { id: "s", name: "Secondary", members: [21, 22], period_hours: 168, start: "2026-10-19T08:00:00Z" }, { members: [], period_hours: 24, start: "x" }],
    overrides: [{ member_id: 99, from: "2026-10-26T12:00:00Z", to: "2026-10-26T20:00:00Z" }, { member_id: 5, from: "2026-10-26T12:00:00Z", to: "2026-10-26T11:00:00Z" }],
  });
  assert.equal(rota.layers.length, 2);
  assert.equal(rota.overrides.length, 1);
  assert.deepEqual(O.resolveOnCall(rota, new Date("2026-10-24T09:00:00Z")), { primary: 11, secondary: 21, override: false });
  assert.equal(O.resolveOnCall(rota, new Date("2026-10-25T09:00:00Z")).primary, 12);
  assert.equal(O.resolveOnCall(rota, new Date("2026-10-27T09:00:00Z")).primary, 11, "wraps around");
  assert.equal(O.resolveOnCall(rota, new Date("2026-10-26T13:00:00Z")).primary, 99);
  assert.equal(O.resolveOnCall(rota, new Date("2026-10-26T13:00:00Z")).override, true);
  assert.equal(O.resolveOnCall(O.EMPTY_ROTA, NOW).primary, null);
});

test("paging: steps fire by elapsed time, only once, stop at acknowledgement", () => {
  const rota = O.sanitizeRota({ layers: [{ members: [11], period_hours: 24, start: "2026-10-01T00:00:00Z" }, { members: [21], period_hours: 24, start: "2026-10-01T00:00:00Z" }] });
  const dir = { managers: [31, 32], directors: [41] };
  let page = O.newPage("pg1", "route|vA|bind", "P1", "vA connection down", NOW);
  let r = O.advancePage(page, O.DEFAULT_CHAIN, rota, dir, NOW);
  assert.deepEqual(r.actions.map((a) => `${a.member_id}:${a.channel}`), ["11:sms", "11:app"]);
  page = r.page;
  assert.equal(O.advancePage(page, O.DEFAULT_CHAIN, rota, dir, NOW).actions.length, 0, "no repeats");
  r = O.advancePage(page, O.DEFAULT_CHAIN, rota, dir, new Date(NOW.getTime() + 11 * 60000));
  assert.deepEqual(r.actions.map((a) => `${a.member_id}:${a.channel}`), ["11:voice", "21:sms", "21:voice"]);
  page = r.page;
  const acked = O.ackPage(page, 21, new Date(NOW.getTime() + 12 * 60000));
  assert.equal(O.ackMinutes(acked), 12);
  assert.equal(O.advancePage(acked, O.DEFAULT_CHAIN, rota, dir, new Date(NOW.getTime() + 60 * 60000)).actions.length, 0);
  const late = O.advancePage(page, O.DEFAULT_CHAIN, rota, dir, new Date(NOW.getTime() + 45 * 60000));
  assert.deepEqual(late.actions.filter((a) => a.target === "manager").map((a) => a.member_id), [31, 31, 32, 32]);
  assert.equal(late.actions.filter((a) => a.target === "director").length, 2);
});

test("paging delivery: dry run without a gateway, skips unverified numbers, sends through the configured gateway", async () => {
  const sent: Array<{ url: string; body: string; auth: string }> = [];
  const fetcher: O.Fetcher = async (url, init) => { sent.push({ url, body: init.body, auth: init.headers.Authorization ?? "" }); return { ok: !url.includes("bad"), status: url.includes("bad") ? 502 : 200 }; };
  const phone = (id: number) => (id === 11 ? "+92 300 1234567" : id === 12 ? "0300123" : null);
  const app: number[] = [];
  const notify = async (id: number) => { app.push(id); };
  const action = (member_id: number | null, channel: O.Channel): O.PageAction => ({ step: 0, member_id, channel, target: "primary", text: "[P1] down" });
  const none = O.httpAdapters({}, fetcher);
  assert.match(await O.deliver(action(11, "sms"), phone, none, notify), /dry run/);
  const live = O.httpAdapters({ PAGER_SMS_URL: "https://gw.example/sms", PAGER_SMS_TOKEN: "tok", PAGER_VOICE_URL: "https://gw.example/bad-voice" }, fetcher);
  assert.equal(await O.deliver(action(11, "sms"), phone, live, notify), "sms sent");
  assert.equal(JSON.parse(sent[0].body).to, "+923001234567");
  assert.equal(sent[0].auth, "Bearer tok");
  assert.match(await O.deliver(action(11, "voice"), phone, live, notify), /voice failed: gateway answered 502/);
  assert.match(await O.deliver(action(12, "sms"), phone, live, notify), /no verified mobile/);
  assert.match(await O.deliver(action(null, "sms"), phone, live, notify), /nobody is on call/);
  assert.equal(await O.deliver(action(11, "app"), phone, live, notify), "app notification sent");
  assert.deepEqual(app, [11]);
});
