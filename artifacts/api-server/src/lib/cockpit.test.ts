import { test } from "node:test";
import assert from "node:assert/strict";
import { writeFileSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { execFileSync, spawnSync } from "node:child_process";

const HAS_POPPLER = spawnSync("pdftotext", ["-v"]).error === undefined;
import * as C from "./cockpit";
import { DEFAULT_TERMS, creditPosition } from "./traffic-billing";
import type { TrafficBucket } from "./traffic-core";
import type { CarrierProfile, ClientRate, VendorRate } from "./billing-core";

const NOW = new Date("2026-10-26T10:00:00Z");
const bucket = (o: Partial<TrafficBucket>): TrafficBucket => ({
  hour: "2026-10-10T10", client_id: "acme", vendor_id: "vA", mcc_mnc: "410-01", submitted: 1000, delivered: 900, failed: 100, rejected: 0, expired: 0, pending: 0,
  latency_sum_ms: 0, latency_n: 0, fast_dlr: 0, dest_count: 0, unique_dest: 0, seq_pairs: 0, top_prefix: "", top_prefix_parts: 0, ...o,
});
const prof = (id: string, type: "VENDOR" | "CLIENT"): CarrierProfile => ({ carrier_id: id, company_name: id, entity_type: type, region: "UK", protocol_preference: "SMPP", wallet_balance: 0, traffic_tier: "Gold", status: "Active" });
const cr = (client: string, mcc: string, rate: number): ClientRate => ({ id: client + mcc, client_id: client, mcc_mnc: mcc, custom_rate: rate, target_margin_pct: 0, manual_override_lock: false, approval_status: "Deployed" });
const vr = (v: string, mcc: string, cost: number): VendorRate => ({ id: v + mcc, vendor_id: v, mcc_mnc: mcc, route_cost: cost, ingest_type: "MANUAL_OVERRIDE", updated_at: "" });
const ctx: C.Ctx = { profiles: [prof("acme", "CLIENT"), prof("zed", "CLIENT"), prof("vA", "VENDOR")], clientRates: [cr("acme", "410-01", 0.02), cr("zed", "424-02", 0.03)], vendorRates: [vr("vA", "410-01", 0.01), vr("vA", "424-02", 0.02)], schedule: [], billOn: "delivered", vendorBillsOn: "submitted" };

const dayStr = (n: number) => new Date(Date.parse("2026-10-25T00:00:00Z") - n * 86400000).toISOString().slice(0, 10);
const weekly = [1.2, 0.6, 1, 1, 1, 1.1, 1.1];
function history(days: number, growth = 0): TrafficBucket[] {
  const out: TrafficBucket[] = [];
  for (let n = days - 1; n >= 0; n--) {
    const d = dayStr(n);
    const f = weekly[new Date(`${d}T00:00:00Z`).getUTCDay()];
    const parts = Math.round((1000 + growth * (days - n)) * f);
    out.push(bucket({ hour: `${d}T12`, submitted: parts, delivered: Math.round(parts * 0.9), failed: parts - Math.round(parts * 0.9) }));
  }
  return out;
}

test("forecast: needs 14 days, follows weekday pattern and trend, never negative", () => {
  assert.equal(C.forecastDaily(Array.from({ length: 10 }, (_, i) => ({ day: dayStr(10 - i), value: 100 })), 7), null);
  const fin = C.dailyFinance(history(56, 5), ctx, dayStr(55), dayStr(0));
  const fc = C.forecastDaily(fin.map((d) => ({ day: d.day, value: d.revenue })), 14)!;
  assert.equal(fc.days.length, 14);
  assert.equal(fc.days[0].day, "2026-10-26");
  const sunday = fc.days.find((d) => new Date(`${d.day}T00:00:00Z`).getUTCDay() === 1)!; // Monday factor 0.6
  const tuesday = fc.days.find((d) => new Date(`${d.day}T00:00:00Z`).getUTCDay() === 2)!;
  assert.ok(sunday.expected < tuesday.expected * 0.8, "Monday is the quiet day in this data");
  assert.ok(fc.trend_per_day > 0);
  assert.ok(fc.days.every((d) => d.low <= d.expected && d.expected <= d.high && d.low >= 0));
  const flat = C.forecastDaily(Array.from({ length: 28 }, (_, i) => ({ day: dayStr(28 - i), value: 0 })), 7);
  assert.equal(flat, null);
});

function model(): C.Cockpit {
  const prevWeek = Array.from({ length: 7 }, (_, i) => bucket({ hour: `${dayStr(13 - i)}T10`, submitted: 1000, delivered: 1000, failed: 0 }));
  const thisWeek = Array.from({ length: 7 }, (_, i) => bucket({ hour: `${dayStr(6 - i)}T10`, submitted: 1000, delivered: 1000, failed: 0 }));
  const zedPrev = Array.from({ length: 7 }, (_, i) => bucket({ hour: `${dayStr(13 - i)}T10`, client_id: "zed", mcc_mnc: "424-02", submitted: 1000, delivered: 1000, failed: 0 }));
  const unrated = [bucket({ hour: `${dayStr(2)}T10`, client_id: "newco", mcc_mnc: "505-01", submitted: 500, delivered: 500, failed: 0 })];
  const pos = [creditPosition({ terms: { ...DEFAULT_TERMS("acme"), limit: 100 }, wallet_balance: 0, outstanding: 120, unbilled: 0, avg_daily_spend: 0, max_overdue_days: 0 })];
  return C.buildCockpit({ buckets: [...prevWeek, ...thisWeek, ...zedPrev, ...unrated], ctx: { ...ctx, vendorRates: [...ctx.vendorRates, vr("vA", "505-01", 0.02)] }, from: dayStr(6), to: dayStr(0), now: NOW, invoices: [], positions: pos, fraud: [], vendors: [], approvalsPending: 2 });
}

test("cockpit: revenue and margin against the previous period, movers, alerts, risks", () => {
  const c = model();
  assert.deepEqual(c.period, { from: "2026-10-19", to: "2026-10-25", prev_from: "2026-10-12", prev_to: "2026-10-18" });
  assert.equal(c.kpis.revenue, 7 * 1000 * 0.02);
  assert.equal(c.kpis.revenue_prev, 7 * 1000 * 0.02 + 7 * 1000 * 0.03);
  assert.ok(c.kpis.revenue_delta_pct! < 0);
  assert.equal(c.movers.clients_down[0].name, "zed", "zed stopped sending");
  assert.equal(c.movers.clients_down[0].delta, -210);
  assert.ok(c.movers.countries_down.some((m) => m.name === "UAE"));
  const un = c.margin_alerts.find((a) => a.kind === "unrated")!;
  assert.equal(un.client_id, "newco");
  assert.equal(c.risk.unrated_parts, 500);
  assert.ok(c.risk.missed_revenue > 0);
  assert.equal(c.risk.approvals_pending, 2);
  assert.equal(c.credit.breaches, 1);
  assert.equal(c.credit.exposure_total, 120);
  assert.equal(c.daily.length, 56);
});

test("cockpit: a margin that falls by 5+ points raises an alert; negative margin comes first", () => {
  const prev = Array.from({ length: 7 }, (_, i) => bucket({ hour: `${dayStr(13 - i)}T10`, submitted: 1000, delivered: 1000, failed: 0 }));
  const cur = Array.from({ length: 7 }, (_, i) => bucket({ hour: `${dayStr(6 - i)}T10`, submitted: 1000, delivered: 1000, failed: 0 }));
  // vendor cost rose from 0.010 to 0.019 only in the current period: use a second vendor route for the current week
  const cur2 = cur.map((b) => ({ ...b, vendor_id: "vB" }));
  const c = C.buildCockpit({ buckets: [...prev, ...cur2], ctx: { ...ctx, vendorRates: [vr("vA", "410-01", 0.01), vr("vB", "410-01", 0.019)] }, from: dayStr(6), to: dayStr(0), now: NOW, invoices: [], positions: [], fraud: [], vendors: [], approvalsPending: 0 });
  const drop = c.margin_alerts.find((a) => a.client_id === "acme")!;
  assert.equal(drop.kind, "drop");
  assert.equal(drop.drop_pts, 45);
  const neg = C.buildCockpit({ buckets: cur.map((b) => ({ ...b, vendor_id: "vB" })), ctx: { ...ctx, vendorRates: [vr("vB", "410-01", 0.05)] }, from: dayStr(6), to: dayStr(0), now: NOW, invoices: [], positions: [], fraud: [], vendors: [], approvalsPending: 0 });
  assert.equal(neg.margin_alerts[0].kind, "negative");
});

test("board pack: text summary and a readable multi-section PDF", () => {
  const c = model();
  const text = C.boardPackText(c, "EUR");
  assert.match(text, /weekly board pack, 2026-10-19 to 2026-10-25/);
  assert.match(text, /Credit exposure EUR 120\.00/);
  const pdf = C.boardPackPdf(c, "EUR", "Digi-Touch", NOW);
  if (!HAS_POPPLER) { assert.equal(pdf.subarray(0, 5).toString(), "%PDF-"); return; }
  const dir = mkdtempSync(join(tmpdir(), "bp-"));
  const file = join(dir, "b.pdf");
  writeFileSync(file, pdf);
  const out = execFileSync("pdftotext", ["-layout", file, "-"], { encoding: "utf8" });
  assert.match(out, /weekly board pack/);
  assert.match(out, /Headline numbers/);
  assert.match(out, /Clients shrinking/);
  assert.match(out, /zed/);
  assert.match(out, /Risks needing a decision/);
  assert.match(out, /Page 1 of/);
});
