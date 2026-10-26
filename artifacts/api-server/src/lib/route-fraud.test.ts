import { test } from "node:test";
import assert from "node:assert/strict";
import * as Q from "./route-quality";
import * as F from "./fraud-shield";
import type { TrafficBucket } from "./traffic-core";
import type { CarrierProfile, ClientRate, Db, VendorRate } from "./billing-core";

const bucket = (o: Partial<TrafficBucket>): TrafficBucket => ({
  hour: "2026-10-10T10", client_id: "acme", vendor_id: "vendA", mcc_mnc: "410-01", submitted: 1000, delivered: 900, failed: 100, rejected: 0, expired: 0, pending: 0,
  latency_sum_ms: 5000 * 1000, latency_n: 1000, fast_dlr: 0, dest_count: 0, unique_dest: 0, seq_pairs: 0, top_prefix: "", top_prefix_parts: 0, ...o,
});
const prof = (id: string, type: "VENDOR" | "CLIENT", tier: "Silver" | "Gold" | "Platinum" = "Silver", status: "Active" | "Suspended" = "Active"): CarrierProfile => ({ carrier_id: id, company_name: id, entity_type: type, region: "UK", protocol_preference: "SMPP", wallet_balance: 0, traffic_tier: tier, status });
const vr = (vendor: string, mcc: string, cost: number): VendorRate => ({ id: vendor + mcc, vendor_id: vendor, mcc_mnc: mcc, route_cost: cost, ingest_type: "MANUAL_OVERRIDE", updated_at: "" });
const cr = (client: string, mcc: string, rate: number, lock = false): ClientRate => ({ id: client + mcc, client_id: client, mcc_mnc: mcc, custom_rate: rate, target_margin_pct: 0, manual_override_lock: lock, approval_status: "Deployed" });
const P = Q.DEFAULT_POLICY;

const db: Db = {
  profiles: [prof("cheap", "VENDOR"), prof("good", "VENDOR"), prof("pricey", "VENDOR"), prof("off", "VENDOR", "Silver", "Suspended"), prof("plat", "CLIENT", "Platinum"), prof("silv", "CLIENT", "Silver")],
  vendor_rates: [vr("cheap", "410-01", 0.005), vr("good", "410-01", 0.007), vr("pricey", "410-01", 0.012), vr("off", "410-01", 0.001)],
  client_rates: [cr("plat", "410-01", 0.0053), cr("silv", "410-01", 0.006), cr("silv", "999-99", 0.01), cr("plat", "999-98", 0.01, true)],
};
const stats = (): Q.VendorMccStats[] => Q.vendorStats([
  bucket({ vendor_id: "cheap", submitted: 2000, delivered: 1000, failed: 1000 }), // 50% DLR
  bucket({ vendor_id: "good", submitted: 2000, delivered: 1900, failed: 100 }), // 95%
  bucket({ vendor_id: "pricey", submitted: 2000, delivered: 1980, failed: 20 }), // 99%
]);

test("vendorStats: DLR from resolved messages only", () => {
  const s = stats().find((x) => x.vendor_id === "good")!;
  assert.equal(s.dlr_pct, 95);
  assert.equal(s.resolved, 2000);
});

test("routeCandidates: cheapest vendor that meets the tier bar; suspended vendors excluded; chain of failovers", () => {
  const plat = Q.routeCandidates(db, stats(), "410-01", "Platinum", P);
  assert.equal(plat.primary!.vendor_id, "good");
  assert.deepEqual(plat.failover.map((f) => f.vendor_id), ["pricey"]);
  assert.equal(plat.cheapest!.vendor_id, "off" === plat.cheapest!.vendor_id ? "off" : "cheap");
  assert.equal(plat.cheapest!.vendor_id, "cheap", "suspended vendor is not even a candidate");
  assert.ok(plat.excluded.some((e) => e.vendor_id === "cheap" && /below/.test(e.reason)));
  assert.ok(plat.excluded.some((e) => e.vendor_id === "off" && /Suspended/.test(e.reason)));
  assert.equal(plat.price_of_quality_pct, 40);
  const silver = Q.routeCandidates(db, stats(), "410-01", "Silver", P);
  assert.equal(silver.primary!.vendor_id, "good", "cheap is at 50%, below even the Silver 75%");
});

test("routeCandidates: unproven routes (little data) rank after proven ones", () => {
  const few = Q.vendorStats([bucket({ vendor_id: "cheap", submitted: 20, delivered: 20, failed: 0 }), bucket({ vendor_id: "good", submitted: 2000, delivered: 1900, failed: 100 })]);
  const r = Q.routeCandidates(db, few, "410-01", "Silver", P);
  assert.equal(r.primary!.vendor_id, "good");
  assert.equal(r.failover[0].vendor_id, "cheap");
  assert.equal(r.failover[0].proven, false);
});

test("proposeRoutes: skips locked rows and rows without a qualifying vendor; prices from the chosen vendor", () => {
  const props = Q.proposeRoutes(db, stats(), P);
  const plat = props.find((p) => p.client_id === "plat")!;
  assert.equal(plat.vendor_id, "good");
  assert.equal(plat.proposed_rate, 0.00735);
  assert.match(plat.reason, /cheap/);
  assert.ok(!props.some((p) => p.mcc_mnc === "999-98"), "locked");
  assert.ok(!props.some((p) => p.mcc_mnc === "999-99"), "no vendor");
});

test("failoverDecision: bind down and collapsed DLR are P1, mild drop P2, healthy none", () => {
  const recent = stats();
  const d1 = Q.failoverDecision({ current_vendor: "cheap", mcc_mnc: "410-01", tier: "Silver", db, recent, policy: P });
  assert.equal(d1.severity, "P2");
  assert.equal(d1.action, "failover");
  assert.equal(d1.to, "good");
  const bad = Q.vendorStats([bucket({ vendor_id: "cheap", submitted: 500, delivered: 100, failed: 400 }), bucket({ vendor_id: "good", submitted: 2000, delivered: 1900, failed: 100 })]);
  assert.equal(Q.failoverDecision({ current_vendor: "cheap", mcc_mnc: "410-01", tier: "Silver", db, recent: bad, policy: P }).severity, "P1");
  assert.equal(Q.failoverDecision({ current_vendor: "good", mcc_mnc: "410-01", tier: "Silver", db, recent, bind: "down", policy: P }).severity, "P1");
  assert.equal(Q.failoverDecision({ current_vendor: "good", mcc_mnc: "410-01", tier: "Silver", db, recent, policy: P }).action, "none");
  const alone: Db = { ...db, vendor_rates: [vr("cheap", "410-01", 0.005)] };
  const lone = Q.failoverDecision({ current_vendor: "cheap", mcc_mnc: "410-01", tier: "Silver", db: alone, recent, bind: "down", policy: P });
  assert.equal(lone.action, "none");
  assert.match(lone.reason, /escalate/);
});

test("fakeDlr: Wilson bound avoids false accusations on small samples", () => {
  const mk = (vendor: string, n: number, lies: number): Q.Probe[] => Array.from({ length: n }, (_, i) => ({ vendor_id: vendor, mcc_mnc: "410-01", sent_at: "t", dlr: "delivered" as const, handset_received: i >= lies, dlr_ms: 3000 }));
  const rows = Q.fakeDlr([...mk("honest", 40, 0), ...mk("liar", 40, 12), ...mk("small", 5, 3), ...mk("borderline", 40, 3)]);
  const v = (id: string) => rows.find((r) => r.vendor_id === id)!;
  assert.equal(v("honest").verdict, "ok");
  assert.equal(v("liar").verdict, "fake");
  assert.equal(v("liar").false_dlr_pct, 30);
  assert.equal(v("small").verdict, "not_enough_data");
  assert.equal(v("borderline").verdict, "suspect");
  const pending = Q.fakeDlr([{ vendor_id: "x", mcc_mnc: "410-01", sent_at: "t", dlr: "delivered", handset_received: null, dlr_ms: 1 }]);
  assert.equal(pending[0].pending_check, 1);
});

test("scorecards: grade, share, cost index, flags for fake and instant DLR", () => {
  const st = Q.vendorStats([
    bucket({ vendor_id: "cheap", submitted: 2000, delivered: 900, failed: 1100 }),
    bucket({ vendor_id: "good", submitted: 6000, delivered: 5700, failed: 300, fast_dlr: 3000 }),
  ]);
  const probes: Q.Probe[] = Array.from({ length: 30 }, (_, i) => ({ vendor_id: "cheap", mcc_mnc: "410-01", sent_at: "t", dlr: "delivered", handset_received: i % 2 === 0, dlr_ms: 100 }));
  const cards = Q.scorecards(db, st, probes, P);
  assert.equal(cards[0].vendor_id, "good");
  assert.equal(cards[0].share_pct, 75);
  const good = cards[0], cheap = cards[1];
  assert.ok(good.grade === "A" || good.grade === "B");
  assert.ok(good.flags.some((f) => /unusually fast/.test(f)));
  assert.equal(cheap.fake_dlr, "fake");
  assert.ok(cheap.flags.some((f) => /never received/.test(f)));
  assert.ok(cheap.flags.some((f) => /hard floor/.test(f)));
  assert.equal(cheap.grade, "D");
  assert.equal(good.fake_dlr, "no_probes");
  assert.ok(good.cost_index !== null && cheap.cost_index !== null && cheap.cost_index < good.cost_index);
});

test("atRiskClientRoutes lists clients whose cheapest vendor is below the tier minimum", () => {
  const risk = Q.atRiskClientRoutes(db, stats(), P);
  assert.ok(risk.some((r) => r.client_id === "plat" && r.vendor_id === "cheap"));
});

test("policy sanitising ignores garbage", () => {
  const p = Q.sanitizePolicy({ min_dlr_pct: { Gold: 200, Silver: 60 }, max_latency_ms: "x", hard_floor_pct: 40 });
  assert.equal(p.min_dlr_pct.Gold, 88);
  assert.equal(p.min_dlr_pct.Silver, 60);
  assert.equal(p.max_latency_ms, 30000);
  assert.equal(p.hard_floor_pct, 40);
});

/* ------------------------------ fraud ------------------------------ */
const NOW = new Date("2026-10-20T12:30:00Z");
const hourStr = (offsetH: number) => new Date(NOW.getTime() - offsetH * 3600000).toISOString().slice(0, 13);
const normalDay = (mcc = "424-02", client = "acme"): TrafficBucket[] => Array.from({ length: 24 * 5 }, (_, i) => bucket({ hour: hourStr(i + 2), client_id: client, mcc_mnc: mcc, submitted: 100 + (i % 5) * 10, delivered: 90, failed: 10, dest_count: 100, unique_dest: 60, seq_pairs: 2 }));

test("fraud: ordinary traffic raises nothing", () => {
  assert.deepEqual(F.scanFraud([...normalDay(), bucket({ hour: hourStr(0), mcc_mnc: "424-02", submitted: 130, dest_count: 100, unique_dest: 60, seq_pairs: 2 })], NOW), []);
});

test("fraud: spike against the client's own normal", () => {
  const al = F.scanFraud([...normalDay(), bucket({ hour: hourStr(0), mcc_mnc: "424-02", submitted: 1500, dest_count: 800, unique_dest: 300, seq_pairs: 5, top_prefix: "9715011", top_prefix_parts: 200 })], NOW);
  assert.equal(al.length, 1);
  assert.equal(al[0].type, "spike");
  assert.ok(al[0].ratio! >= 10);
  assert.equal(al[0].country, "UAE");
});

test("fraud: new destination burst, and nothing below the minimum", () => {
  const burst = F.scanFraud([bucket({ hour: hourStr(0), mcc_mnc: "620-01", submitted: 900 })], NOW);
  assert.equal(burst[0].type, "new_destination");
  assert.deepEqual(F.scanFraud([bucket({ hour: hourStr(0), mcc_mnc: "620-01", submitted: 50 })], NOW), []);
});

test("fraud: sequential numbers + one number block = pumping pattern with a block proposal", () => {
  const b = bucket({ hour: hourStr(0), mcc_mnc: "620-01", submitted: 1000, dest_count: 1000, unique_dest: 1000, seq_pairs: 700, top_prefix: "2348012", top_prefix_parts: 900 });
  const al = F.scanFraud([...normalDay("620-01"), b], NOW);
  const p = al.find((a) => a.type === "pumping_pattern")!;
  assert.equal(p.severity, "high");
  assert.equal(p.action, "block_proposal");
  const prop = F.blockProposal(p, 12);
  assert.equal(prop.type, "route_block");
  assert.equal(prop.hours, 12);
  assert.equal(prop.client_id, "acme");
});

test("fraud: watch list raises the score; old hours outside the window are ignored; one alert per key per day", () => {
  const b = bucket({ hour: hourStr(0), mcc_mnc: "620-01", submitted: 1000, dest_count: 300, unique_dest: 300, seq_pairs: 150 });
  const plain = F.scanFraud([b], NOW)[0];
  const watched = F.scanFraud([b], NOW, { ...F.DEFAULT_FRAUD_POLICY, watch_mcc: ["620-01"] })[0];
  assert.ok(watched.score > plain.score);
  assert.match(watched.evidence.join(" "), /watch list/);
  assert.deepEqual(F.scanFraud([bucket({ hour: hourStr(60), mcc_mnc: "620-01", submitted: 900 })], NOW), []);
  const two = F.scanFraud([bucket({ hour: hourStr(0), mcc_mnc: "620-01", submitted: 900 }), bucket({ hour: hourStr(1), mcc_mnc: "620-01", submitted: 1200 })], NOW).filter((a) => a.type === "new_destination");
  assert.equal(two.length, 1);
});

test("blocks expire by themselves", () => {
  const blocks = [{ client_id: "acme", mcc_mnc: "620-01", until: "2026-10-21T00:00:00.000Z" }];
  assert.ok(F.isBlocked(blocks, "acme", "620-01", NOW));
  assert.ok(!F.isBlocked(blocks, "acme", "620-01", new Date("2026-10-21T00:00:01Z")));
  assert.ok(!F.isBlocked(blocks, "other", "620-01", NOW));
  assert.equal(F.sanitizeFraudPolicy({ watch_mcc: ["620-01", "bad"], spike_ratio: 0 }).watch_mcc.length, 1);
});
