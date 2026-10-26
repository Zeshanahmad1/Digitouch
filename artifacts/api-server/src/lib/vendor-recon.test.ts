import { test } from "node:test";
import assert from "node:assert/strict";
import * as R from "./vendor-recon";
import type { TrafficBucket } from "./traffic-core";
import type { ClientRate, VendorRate, CarrierProfile, Db } from "./billing-core";

const bucket = (o: Partial<TrafficBucket>): TrafficBucket => ({
  hour: "2026-10-10T10", client_id: "acme", vendor_id: "vendA", mcc_mnc: "410-01", submitted: 1000, delivered: 900, failed: 60, rejected: 0, expired: 40, pending: 0,
  latency_sum_ms: 0, latency_n: 0, fast_dlr: 0, dest_count: 0, unique_dest: 0, seq_pairs: 0, top_prefix: "", top_prefix_parts: 0, ...o,
});
const vr = (vendor: string, mcc: string, cost: number): VendorRate => ({ id: `${vendor}${mcc}`, vendor_id: vendor, mcc_mnc: mcc, route_cost: cost, ingest_type: "MANUAL_OVERRIDE", updated_at: "" });
const cr = (client: string, mcc: string, rate: number, st: "Deployed" | "Staging" = "Staging"): ClientRate => ({ id: client + mcc, client_id: client, mcc_mnc: mcc, custom_rate: rate, target_margin_pct: 0, manual_override_lock: false, approval_status: st });
const prof = (id: string, type: "VENDOR" | "CLIENT", status: "Active" | "Suspended" = "Active"): CarrierProfile => ({ carrier_id: id, company_name: id, entity_type: type, region: "UK", protocol_preference: "SMPP", wallet_balance: 0, traffic_tier: "Silver", status });

test("parseNumberLoose reads thousands and decimal commas", () => {
  for (const [raw, want] of [["1,000", 1000], ["1.234,50", 1234.5], ["1,234.50", 1234.5], ["EUR 12.30", 12.3], ["1 000", 1000], ["0,0123", 0.0123], ["(5.00)", -5], ["", null], ["abc", null]] as const) assert.equal(R.parseNumberLoose(raw), want, String(raw));
});

test("parseVendorInvoice reads headers by name, merges duplicate lines, flags bad rows", () => {
  const rows = [["Network", "MCC-MNC", "Quantity", "Rate", "Amount"], ["PK Jazz", "410-01", "1,000", "0.010", "10.00"], ["PK Jazz", "41001", "200", "0.010", "2.00"], ["bad", "xx", "5", "1", "5"], ["UK", "234-15", "-4", "1", "1"]];
  const res = R.parseVendorInvoice(rows);
  assert.equal(res.lines.length, 1);
  assert.deepEqual(res.lines[0], { mcc_mnc: "410-01", qty: 1200, rate: 0.01, amount: 12 });
  assert.equal(res.errors.length, 2);
  assert.throws(() => R.parseVendorInvoice([["a", "b"]]), /MCC-MNC/);
});

test("reconcile: match, over-billed, rate mismatch, unknown destination, not billed", () => {
  const buckets = [bucket({ mcc_mnc: "410-01" }), bucket({ mcc_mnc: "234-15" }), bucket({ mcc_mnc: "424-02" }), bucket({ mcc_mnc: "404-10" }), bucket({ vendor_id: "other", mcc_mnc: "410-01" })];
  const vendorRates = [vr("vendA", "410-01", 0.01), vr("vendA", "234-15", 0.02), vr("vendA", "424-02", 0.03), vr("vendA", "404-10", 0.005)];
  const lines: R.VendorLine[] = [
    { mcc_mnc: "410-01", qty: 1000, rate: 0.01, amount: 10 }, // match
    { mcc_mnc: "234-15", qty: 1200, rate: 0.02, amount: 24 }, // 20% over
    { mcc_mnc: "424-02", qty: 1000, rate: 0.035, amount: 35 }, // rate mismatch
    { mcc_mnc: "505-01", qty: 500, rate: 0.04, amount: 20 }, // not in our data
  ];
  const rep = R.reconcile({ vendor_id: "vendA", buckets, lines, vendorRates, from: "2026-10-01", to: "2026-10-31" });
  const by = (m: string) => rep.rows.find((r) => r.mcc_mnc === m)!;
  assert.equal(by("410-01").status, "match");
  assert.equal(by("234-15").status, "over_billed");
  assert.equal(by("234-15").claim, 4);
  assert.equal(by("424-02").status, "rate_mismatch");
  assert.equal(by("424-02").claim, 5);
  assert.equal(by("505-01").status, "not_in_our_data");
  assert.equal(by("505-01").claim, 20);
  assert.equal(by("404-10").status, "not_billed");
  assert.equal(rep.totals.claim, 29);
  assert.equal(rep.rows[0].mcc_mnc, "505-01", "biggest claim first");
});

test("reconcile: small quantity noise inside the tolerance is a match; under-billing is never a claim", () => {
  const rep = R.reconcile({ vendor_id: "vendA", buckets: [bucket({}), bucket({ mcc_mnc: "234-15" })], vendorRates: [vr("vendA", "410-01", 0.01), vr("vendA", "234-15", 0.01)], from: "2026-10-01", to: "2026-10-31",
    lines: [{ mcc_mnc: "410-01", qty: 1003, rate: 0.01, amount: 10.03 }, { mcc_mnc: "234-15", qty: 800, rate: 0.01, amount: 8 }] });
  assert.equal(rep.rows.find((r) => r.mcc_mnc === "410-01")!.status, "match");
  const under = rep.rows.find((r) => r.mcc_mnc === "234-15")!;
  assert.equal(under.status, "under_billed");
  assert.equal(under.claim, 0);
});

test("disputes: only claims, status flow is enforced, credit cannot exceed the claim", () => {
  const rep = R.reconcile({ vendor_id: "vendA", buckets: [bucket({})], vendorRates: [vr("vendA", "410-01", 0.01)], from: "2026-10-01", to: "2026-10-31", lines: [{ mcc_mnc: "410-01", qty: 1500, rate: 0.01, amount: 15 }] });
  const now = new Date("2026-11-02T10:00:00Z");
  let d = R.createDispute(rep, "DSP-1", "fin", now);
  assert.equal(d.claim, 5);
  assert.throws(() => R.moveDispute(d, "credited", "fin", "", now, 5), /cannot move/);
  d = R.moveDispute(d, "sent", "fin", "emailed", now);
  assert.throws(() => R.moveDispute(d, "credited", "fin", "", now, 6), /credit/);
  d = R.moveDispute(d, "credited", "fin", "credit note 77", now, 5);
  assert.equal(d.credited, 5);
  d = R.moveDispute(d, "closed", "fin", "", now);
  assert.throws(() => R.moveDispute(d, "sent", "fin", "", now), /cannot move/);
  assert.equal(d.history.length, 4);
  const mail = R.disputeEmail(R.createDispute(rep, "DSP-2", "fin", now), "Vend A", "EUR", "Digi-Touch Finance");
  assert.match(mail.text, /410-01/);
  assert.match(mail.text, /EUR 5\.00/);
  assert.throws(() => R.createDispute(R.reconcile({ vendor_id: "vendA", buckets: [bucket({})], vendorRates: [vr("vendA", "410-01", 0.01)], from: "2026-10-01", to: "2026-10-31", lines: [{ mcc_mnc: "410-01", qty: 1000, rate: 0.01, amount: 10 }] }), "x", "fin", now), /nothing to dispute/);
});

test("rate notices: increases need notice (or a recorded waiver), decreases can start at once, history keeps old price", () => {
  const history = R.snapshotDeployed([cr("acme", "410-01", 0.01, "Deployed"), cr("acme", "234-15", 0.02, "Deployed")], []);
  assert.equal(history.length, 2);
  const staged = [cr("acme", "410-01", 0.012), cr("acme", "234-15", 0.018), cr("acme", "424-02", 0.03), cr("acme", "404-10", 0.02, "Deployed")];
  const changes = R.pendingChanges(staged, history, "2026-11-01");
  assert.deepEqual(changes.map((c) => [c.mcc_mnc, c.direction]).sort(), [["234-15", "decrease"], ["410-01", "increase"], ["424-02", "new"]]);
  assert.equal(changes.find((c) => c.mcc_mnc === "410-01")!.pct, 20);
  const names = { acme: "Acme Ltd" };
  const early = R.planRateChange(changes, "2026-11-01", "2026-11-05", { minNoticeDaysIncrease: 14 }, names, "Digi-Touch");
  assert.equal(early.ok, false);
  assert.match(early.errors[0], /2026-11-15/);
  assert.equal(R.planRateChange(changes, "2026-11-01", "2026-11-05", { minNoticeDaysIncrease: 14, waiverReason: "Customer agreed by email 31 Oct" }, names, "x").ok, true);
  const ok = R.planRateChange(changes, "2026-11-01", "2026-11-20", { minNoticeDaysIncrease: 14 }, names, "Digi-Touch");
  assert.equal(ok.ok, true);
  assert.equal(ok.notices.length, 1);
  assert.match(ok.notices[0].text, /Acme Ltd/);
  assert.match(ok.notices[0].text, /\+20%/);
  const merged = R.mergeHistory(history, ok.entries);
  const { priceFor } = await_import();
  assert.equal(priceFor("acme", "410-01", "2026-11-19", [], merged).rate, 0.01);
  assert.equal(priceFor("acme", "410-01", "2026-11-20", [], merged).rate, 0.012);
  assert.equal(R.planRateChange([], "2026-11-01", "2026-11-20", { minNoticeDaysIncrease: 14 }, names, "x").ok, false);
  assert.equal(R.planRateChange(changes, "2026-11-01", "2026-10-01", { minNoticeDaysIncrease: 0 }, names, "x").ok, false);
});
import * as Billing from "./traffic-billing";
function await_import() { return Billing; }

test("margin guard: below cost, below floor, no cost; vendor cost impact per 1000 parts", () => {
  const db: Db = { profiles: [prof("vendA", "VENDOR"), prof("vendB", "VENDOR", "Suspended"), prof("acme", "CLIENT")], vendor_rates: [vr("vendA", "410-01", 0.01), vr("vendB", "410-01", 0.005)], client_rates: [cr("acme", "410-01", 0.0102, "Deployed")] };
  const g = R.marginGuard([{ client_id: "acme", mcc_mnc: "410-01", custom_rate: 0.0102 }, { client_id: "acme", mcc_mnc: "410-01", custom_rate: 0.009 }, { client_id: "acme", mcc_mnc: "410-01", custom_rate: 0.02 }, { client_id: "acme", mcc_mnc: "999-99", custom_rate: 0.02 }], db, 3);
  assert.deepEqual(g.map((x) => x.verdict), ["below_floor", "below_cost", "ok", "no_cost"]);
  assert.equal(g[0].vendor_id, "vendA", "suspended vendors are not used for the cost");
  const impact = R.vendorCostImpact({ vendor_id: "vendA", mcc_mnc: "410-01", new_cost: 0.011 }, db, db.profiles, 3);
  assert.equal(impact[0].verdict, "below_cost");
  assert.equal(impact[0].per_1000, -0.8);
});

test("syncHistory: records new deployed rates and drift from the Billing screen, but never overrides a scheduled change", () => {
  const dep = (rate: number, approved_at?: string): ClientRate => ({ ...cr("acme", "410-01", rate, "Deployed"), ...(approved_at ? { approved_at } : {}) });
  const first = R.syncHistory([dep(0.01)], [], "2026-11-01");
  assert.deepEqual(first, [{ client_id: "acme", mcc_mnc: "410-01", rate: 0.01, effective_from: "2000-01-01" }]);
  const base = first;
  assert.deepEqual(R.syncHistory([dep(0.01)], base, "2026-11-01"), []);
  const drift = R.syncHistory([dep(0.012, "2026-10-28T09:00:00Z")], base, "2026-11-01");
  assert.deepEqual(drift, [{ client_id: "acme", mcc_mnc: "410-01", rate: 0.012, effective_from: "2026-10-28" }]);
  assert.equal(R.syncHistory([dep(0.012)], base, "2026-11-01")[0].effective_from, "2026-11-01");
  const scheduled = [...base, { client_id: "acme", mcc_mnc: "410-01", rate: 0.012, effective_from: "2026-11-20" }];
  assert.deepEqual(R.syncHistory([dep(0.012)], scheduled, "2026-11-01"), [], "the scheduled start day stays");
  assert.deepEqual(R.syncHistory([cr("acme", "410-01", 0.02, "Staging")], base, "2026-11-01"), []);
});
