import { test } from "node:test";
import assert from "node:assert/strict";
import { writeFileSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { execFileSync, spawnSync } from "node:child_process";

/** The PDF text checks need poppler (pdftotext / pdfinfo). Where it is not installed they are skipped, the PDF header and size are still checked. */
const HAS_POPPLER = spawnSync("pdftotext", ["-v"]).error === undefined;
import * as B from "./traffic-billing";
import { invoicePdf, DEFAULT_SELLER } from "./invoice-pdf";
import type { TrafficBucket } from "./traffic-core";
import type { CarrierProfile, ClientRate, VendorRate } from "./billing-core";

const bucket = (o: Partial<TrafficBucket>): TrafficBucket => ({
  hour: "2026-10-10T10", client_id: "acme", vendor_id: "vendA", mcc_mnc: "410-01", submitted: 1000, delivered: 900, failed: 60, rejected: 20, expired: 10, pending: 10,
  latency_sum_ms: 0, latency_n: 0, fast_dlr: 0, dest_count: 0, unique_dest: 0, seq_pairs: 0, top_prefix: "", top_prefix_parts: 0, ...o,
});
const client: CarrierProfile = { carrier_id: "acme", company_name: "Acme Ltd", entity_type: "CLIENT", region: "UK", protocol_preference: "SMPP", wallet_balance: 0, traffic_tier: "Gold", status: "Active" };
const cr = (mcc: string, rate: number, st: "Deployed" | "Staging" = "Deployed"): ClientRate => ({ id: `r${mcc}`, client_id: "acme", mcc_mnc: mcc, custom_rate: rate, target_margin_pct: 12, manual_override_lock: false, approval_status: st });
const vr = (vendor: string, mcc: string, cost: number): VendorRate => ({ id: `v${vendor}${mcc}`, vendor_id: vendor, mcc_mnc: mcc, route_cost: cost, ingest_type: "MANUAL_OVERRIDE", updated_at: "" });
const NOW = new Date("2026-11-01T09:00:00Z");
const base = { client, from: "2026-10-01", to: "2026-10-31", baseCurrency: "EUR", number: "DT-2026-000001", now: NOW, createdBy: "tester" };

test("invoice: bills delivered parts at the deployed rate, totals add up, VAT on top", () => {
  const inv = B.buildInvoice({ ...base, buckets: [bucket({}), bucket({ hour: "2026-10-11T10", delivered: 100, submitted: 100, failed: 0, rejected: 0, expired: 0, pending: 0 })], rates: [cr("410-01", 0.0123)], vatPct: 20 });
  assert.equal(inv.lines.length, 1);
  assert.equal(inv.lines[0].qty, 1000);
  assert.equal(inv.lines[0].amount, 12.3);
  assert.equal(inv.subtotal, 12.3);
  assert.equal(inv.vat, 2.46);
  assert.equal(inv.total, 14.76);
  assert.equal(inv.status, "draft");
});

test("invoice: 'submitted' basis excludes rejected; out-of-period and other clients are ignored", () => {
  const inv = B.buildInvoice({ ...base, billOn: "submitted", buckets: [bucket({}), bucket({ hour: "2026-09-30T23" }), bucket({ client_id: "other" })], rates: [cr("410-01", 0.01)] });
  assert.equal(inv.lines[0].qty, 980);
  assert.equal(inv.lines[0].amount, 9.8);
});

test("invoice: scheduled rate change splits the lines by day", () => {
  const schedule: B.RateEntry[] = [{ client_id: "acme", mcc_mnc: "410-01", rate: 0.01, effective_from: "2000-01-01" }, { client_id: "acme", mcc_mnc: "410-01", rate: 0.012, effective_from: "2026-10-15" }];
  const inv = B.buildInvoice({ ...base, buckets: [bucket({ hour: "2026-10-14T10" }), bucket({ hour: "2026-10-15T00" })], rates: [cr("410-01", 0.012)], schedule });
  assert.equal(inv.lines.length, 2);
  assert.deepEqual(inv.lines.map((l) => l.rate).sort(), [0.01, 0.012]);
  assert.equal(inv.subtotal, 9 + 10.8);
});

test("invoice: missing or staging rate is NOT silently billed at zero, and blocks issuing", () => {
  const inv = B.buildInvoice({ ...base, buckets: [bucket({}), bucket({ mcc_mnc: "234-15" })], rates: [cr("410-01", 0.01), cr("234-15", 0.03, "Staging")] });
  assert.equal(inv.lines.filter((l) => l.unrated).length, 1);
  assert.match(inv.warnings[0], /234-15/);
  assert.throws(() => B.issueInvoice(inv, NOW), /unrated/);
});

test("invoice: other currency needs an FX rate and converts the rate", () => {
  assert.throws(() => B.buildInvoice({ ...base, buckets: [bucket({})], rates: [cr("410-01", 0.01)], currency: "USD" }), /exchange rate/);
  const inv = B.buildInvoice({ ...base, buckets: [bucket({})], rates: [cr("410-01", 0.01)], currency: "usd", fx: 1.1 });
  assert.equal(inv.lines[0].rate, 0.011);
  assert.equal(inv.currency, "USD");
});

test("invoice: reverse charge means no VAT; numbers are sequential per year", () => {
  const inv = B.buildInvoice({ ...base, buckets: [bucket({})], rates: [cr("410-01", 0.01)], vatPct: 20, reverseCharge: true });
  assert.equal(inv.vat, 0);
  assert.equal(B.nextInvoiceNumber(["DT-2026-000007", "DT-2025-000100", "junk"], 2026), "DT-2026-000008");
  assert.equal(B.nextInvoiceNumber([], 2027), "DT-2027-000001");
});

const issued = (): B.Invoice => B.issueInvoice(B.buildInvoice({ ...base, buckets: [bucket({})], rates: [cr("410-01", 0.01)] }), NOW, 14);

test("payments: partial, full, over-payment refused; credit note; state machine", () => {
  let inv = issued();
  assert.equal(inv.total, 9);
  assert.equal(inv.due_at, "2026-11-15");
  assert.equal(B.stateOf(inv, NOW), "issued");
  inv = B.addPayment(inv, { id: "p1", amount: 4, date: "2026-11-02", ref: "bank", by: "fin" });
  assert.equal(B.outstanding(inv), 5);
  assert.equal(B.stateOf(inv, NOW), "part_paid");
  assert.throws(() => B.addPayment(inv, { id: "p2", amount: 6, date: "2026-11-03", ref: "", by: "fin" }), /more than/);
  inv = B.addCreditNote(inv, { id: "c1", amount: 1, date: "2026-11-03", reason: "SLA credit", by: "fin" });
  assert.equal(B.outstanding(inv), 4);
  assert.throws(() => B.addCreditNote(inv, { id: "c2", amount: 1, date: "x", reason: " ", by: "fin" }), /reason/);
  inv = B.addPayment(inv, { id: "p3", amount: 4, date: "2026-11-04", ref: "", by: "fin" });
  assert.equal(B.stateOf(inv, NOW), "paid");
  assert.equal(B.stateOf(issued(), new Date("2026-11-20T00:00:00Z")), "overdue");
  assert.throws(() => B.voidInvoice(inv), /payments/);
  assert.equal(B.voidInvoice(issued()).status, "void");
});

test("allocatePayment pays the oldest due invoice first and returns the rest", () => {
  const a = { ...issued(), number: "A", due_at: "2026-11-01" };
  const b = { ...issued(), number: "B", due_at: "2026-10-01" };
  const r = B.allocatePayment([a, b], 12);
  assert.deepEqual(r.allocations, [{ number: "B", amount: 9 }, { number: "A", amount: 3 }]);
  assert.equal(r.unallocated, 0);
  assert.equal(B.allocatePayment([a], 20).unallocated, 11);
});

test("aging buckets by days overdue, grouped per client and currency", () => {
  const now = new Date("2026-12-31T00:00:00Z");
  const mk = (n: string, due: string) => ({ ...issued(), number: n, due_at: due });
  const rep = B.agingReport([mk("1", "2026-12-31"), mk("2", "2026-12-15"), mk("3", "2026-11-15"), mk("4", "2026-10-20"), mk("5", "2026-08-01")], now);
  assert.equal(rep.rows.length, 1);
  assert.deepEqual(rep.rows[0].buckets, { current: 9, "1-30": 9, "31-60": 9, "61-90": 9, "90+": 9 });
  assert.equal(rep.rows[0].total, 45);
  assert.ok(rep.rows[0].oldest_days >= 150);
});

test("credit: postpaid utilisation levels, prepaid cover, overdue trigger, suspend plan", () => {
  const t = { ...B.DEFAULT_TERMS("acme"), limit: 1000, auto_suspend: true };
  const pos = (exposureOut: number, extra: Partial<Parameters<typeof B.creditPosition>[0]> = {}) => B.creditPosition({ terms: t, wallet_balance: 0, outstanding: exposureOut, unbilled: 0, avg_daily_spend: 10, max_overdue_days: 0, ...extra });
  assert.equal(pos(500).level, "ok");
  assert.equal(pos(800).level, "warn");
  assert.equal(pos(950).level, "critical");
  const breach = pos(1000);
  assert.equal(breach.level, "breach");
  assert.equal(breach.action, "suspend");
  assert.equal(pos(1000, { wallet_balance: 600 }).level, "ok", "wallet credit reduces exposure");
  assert.equal(pos(100, { max_overdue_days: 0, terms: { ...t, overdue_suspend_days: 30 } }).level, "ok");
  assert.equal(pos(100, { max_overdue_days: 45, terms: { ...t, overdue_suspend_days: 30 } }).level, "breach");
  assert.equal(pos(1000, { terms: { ...t, auto_suspend: false } }).action, "notify");
  const pre = B.creditPosition({ terms: { ...t, mode: "prepaid" }, wallet_balance: 25, outstanding: 0, unbilled: 0, avg_daily_spend: 10, max_overdue_days: 0 });
  assert.equal(pre.level, "warn");
  assert.equal(pre.days_of_cover, 2.5);
  assert.equal(B.creditPosition({ terms: { ...t, mode: "prepaid" }, wallet_balance: 5, outstanding: 0, unbilled: 8, avg_daily_spend: 10, max_overdue_days: 0 }).level, "breach");
  assert.deepEqual(B.planCreditActions([breach], [{ carrier_id: "acme", status: "Active" }]).map((a) => a.client_id), ["acme"]);
  assert.deepEqual(B.planCreditActions([breach], [{ carrier_id: "acme", status: "Suspended" }]), []);
});

test("leakage: finds unrated traffic, negative and thin margins, missing vendor cost", () => {
  const res = B.leakageReport({
    buckets: [bucket({}), bucket({ mcc_mnc: "234-15" }), bucket({ mcc_mnc: "424-02", vendor_id: "vendB" }), bucket({ mcc_mnc: "404-10" })],
    profiles: [client], clientRates: [cr("410-01", 0.02), cr("424-02", 0.02), cr("404-10", 0.02)],
    vendorRates: [vr("vendA", "410-01", 0.01), vr("vendA", "234-15", 0.03), vr("vendB", "424-02", 0.03)], from: "2026-10-01", to: "2026-10-31",
  });
  const by = (m: string) => res.rows.find((r) => r.mcc_mnc === m)!;
  assert.deepEqual(by("410-01").flags, []);
  assert.equal(by("410-01").revenue, 18);
  assert.equal(by("410-01").cost, 9.8);
  assert.ok(by("234-15").flags.includes("unrated"));
  assert.ok(by("234-15").missed_revenue > 0);
  assert.ok(by("424-02").flags.includes("negative_margin"));
  assert.ok(by("404-10").flags.includes("no_vendor_cost"));
  assert.equal(res.rows[0].mcc_mnc, "234-15", "worst margin first: unrated traffic still costs money");
  assert.equal(res.totals.flagged, 3);
});

test("invoice PDF is a valid PDF whose text can be read back", () => {
  const inv = B.addPayment(issued(), { id: "p", amount: 3, date: "2026-11-02", ref: "x", by: "t" });
  const pdf = invoicePdf(inv, { ...DEFAULT_SELLER, name: "Digi-Touch", address: ["1 Example Street"], vat_no: "GB123", bank: ["IBAN XX00 0000"] }, { address: ["Buyer Road 5"] }, NOW);
  assert.equal(pdf.subarray(0, 8).toString(), "%PDF-1.4");
  if (!HAS_POPPLER) { assert.ok(pdf.length > 800); return; }
  const dir = mkdtempSync(join(tmpdir(), "inv-"));
  const file = join(dir, "i.pdf");
  writeFileSync(file, pdf);
  const text = execFileSync("pdftotext", ["-layout", file, "-"], { encoding: "utf8" });
  assert.match(text, /INVOICE/);
  assert.match(text, /DT-2026-000001/);
  assert.match(text, /Pakistan/);
  assert.match(text, /Amount due/);
  assert.match(text, /EUR 6\.00/);
  const info = execFileSync("pdfinfo", [file], { encoding: "utf8" });
  assert.match(info, /Pages:\s+1/);
});

test("invoice PDF paginates a long invoice and the CSV matches the lines", () => {
  const buckets: TrafficBucket[] = [];
  const rates: ClientRate[] = [];
  for (let i = 0; i < 120; i++) { const mcc = `${300 + i}-01`; buckets.push(bucket({ mcc_mnc: mcc })); rates.push(cr(mcc, 0.01)); }
  const inv = B.buildInvoice({ ...base, buckets, rates });
  const pdf = invoicePdf(inv, DEFAULT_SELLER);
  assert.equal(B.invoiceCsv(inv).split("\r\n").length, 1 + 120 + 3);
  if (!HAS_POPPLER) { assert.ok(pdf.length > 5000); return; }
  const dir = mkdtempSync(join(tmpdir(), "inv-"));
  const file = join(dir, "long.pdf");
  writeFileSync(file, pdf);
  const pages = Number(/Pages:\s+(\d+)/.exec(execFileSync("pdfinfo", [file], { encoding: "utf8" }))![1]);
  assert.ok(pages >= 3);
  assert.equal(B.invoiceCsv(inv).split("\r\n").length, 1 + 120 + 3);
});
