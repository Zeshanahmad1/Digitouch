/**
 * Phase 4: the CEO / Director Operations cockpit. One model with money, traffic, risk and a forecast, and the weekly board pack made from it.
 * Pure functions: the service passes in what it loaded.
 */
import { round2 } from "./billing-core";
import type { CarrierProfile, ClientRate, VendorRate } from "./billing-core";
import { countryOf, dayOf, daysBetween, inRange, metricsOf, mergeBucket } from "./traffic-core";
import type { TrafficBucket } from "./traffic-core";
import { leakageReport, outstanding, stateOf, bucketOf } from "./traffic-billing";
import type { BillOn, CreditPosition, Invoice, RateEntry } from "./traffic-billing";
import type { FraudAlert } from "./fraud-shield";
import type { Scorecard } from "./route-quality";
import { PdfFlow } from "./mini-pdf";

export interface Ctx { profiles: CarrierProfile[]; clientRates: ClientRate[]; vendorRates: VendorRate[]; schedule: RateEntry[]; billOn?: BillOn; vendorBillsOn?: BillOn }

/** Revenue, cost and volume per day, grouped once (not once per day). */
export function dailyFinance(buckets: TrafficBucket[], ctx: Ctx, from: string, to: string): Array<{ day: string; revenue: number; cost: number; margin: number; volume: number; delivered: number }> {
  const byDay = new Map<string, TrafficBucket[]>();
  for (const b of buckets) if (inRange(b.hour, from, to)) { const d = dayOf(b.hour); byDay.set(d, [...(byDay.get(d) ?? []), b]); }
  return daysBetween(from, to).map((day) => {
    const list = byDay.get(day) ?? [];
    const rep = leakageReport({ buckets: list, profiles: ctx.profiles, clientRates: ctx.clientRates, vendorRates: ctx.vendorRates, schedule: ctx.schedule, from: day, to: day, billOn: ctx.billOn, vendorBillsOn: ctx.vendorBillsOn });
    return { day, revenue: rep.totals.revenue, cost: rep.totals.cost, margin: rep.totals.margin, volume: list.reduce((a, b) => a + b.submitted, 0), delivered: list.reduce((a, b) => a + b.delivered, 0) };
  });
}

/* ------------------------------ forecast ------------------------------ */
export interface Forecast { horizon: number; days: Array<{ day: string; expected: number; low: number; high: number }>; method: string; weekly_pattern: number[]; trend_per_day: number }
const dow = (day: string): number => new Date(`${day}T00:00:00Z`).getUTCDay();
const addDay = (day: string, n: number): string => new Date(Date.parse(`${day}T00:00:00Z`) + n * 86400000).toISOString().slice(0, 10);

/** Weekday pattern x straight-line trend of the last 8 weeks. Needs 14 days of history; the range shown is +-1.64 standard deviations of the fit error (about 90%). */
export function forecastDaily(series: Array<{ day: string; value: number }>, horizon = 14): Forecast | null {
  const s = series.slice(-56);
  if (s.length < 14) return null;
  const mean = s.reduce((a, x) => a + x.value, 0) / s.length;
  if (!(mean > 0)) return null;
  const sums = Array(7).fill(0), counts = Array(7).fill(0);
  for (const x of s) { sums[dow(x.day)] += x.value; counts[dow(x.day)]++; }
  const factor = sums.map((v, i) => (counts[i] ? v / counts[i] / mean : 1));
  const adj = s.map((x, i) => ({ t: i, y: x.value / (factor[dow(x.day)] || 1) }));
  const n = adj.length, mt = adj.reduce((a, p) => a + p.t, 0) / n, my = adj.reduce((a, p) => a + p.y, 0) / n;
  const sxx = adj.reduce((a, p) => a + (p.t - mt) ** 2, 0);
  const slope = sxx > 0 ? adj.reduce((a, p) => a + (p.t - mt) * (p.y - my), 0) / sxx : 0;
  const icpt = my - slope * mt;
  const resid = s.map((x, i) => x.value - (icpt + slope * i) * (factor[dow(x.day)] || 1));
  const sd = Math.sqrt(resid.reduce((a, r) => a + r * r, 0) / Math.max(1, n - 2));
  const last = s[s.length - 1].day;
  const days = Array.from({ length: horizon }, (_, k) => {
    const day = addDay(last, k + 1);
    const exp = Math.max(0, (icpt + slope * (n + k)) * (factor[dow(day)] || 1));
    return { day, expected: round2(exp), low: round2(Math.max(0, exp - 1.64 * sd)), high: round2(exp + 1.64 * sd) };
  });
  return { horizon, days, method: "weekday pattern x linear trend (last 8 weeks)", weekly_pattern: factor.map((f) => round2(f)), trend_per_day: round2(slope) };
}

/* ------------------------------ cockpit ------------------------------ */
export interface Mover { name: string; revenue: number; prev_revenue: number; delta: number; delta_pct: number | null }
export interface MarginAlert { client_id: string; mcc_mnc: string; country: string; margin_pct: number | null; prev_margin_pct: number | null; drop_pts: number | null; kind: "negative" | "drop" | "unrated" }
export interface CockpitInput {
  buckets: TrafficBucket[]; ctx: Ctx; from: string; to: string; now: Date; invoices: Invoice[]; positions: CreditPosition[]; fraud: FraudAlert[]; vendors: Scorecard[];
  approvalsPending: number; marginDropPts?: number;
}
export interface Cockpit {
  period: { from: string; to: string; prev_from: string; prev_to: string };
  kpis: { revenue: number; cost: number; margin: number; margin_pct: number | null; volume: number; dlr_pct: number | null; revenue_prev: number; margin_prev: number; volume_prev: number; revenue_delta_pct: number | null; volume_delta_pct: number | null };
  daily: Array<{ day: string; revenue: number; cost: number; margin: number; volume: number }>;
  movers: { clients_up: Mover[]; clients_down: Mover[]; countries_up: Mover[]; countries_down: Mover[] };
  margin_alerts: MarginAlert[];
  credit: { exposure_total: number; breaches: number; critical: number; top: Array<{ client_id: string; exposure: number; utilization_pct: number | null; level: string }> };
  receivables: { outstanding: Record<string, number>; overdue: Record<string, number>; overdue_invoices: number };
  risk: { unrated_parts: number; missed_revenue: number; fraud_high: number; vendors_poor: number; approvals_pending: number };
  forecast: Forecast | null;
}
const pct = (cur: number, prev: number): number | null => (prev > 0 ? round2(((cur - prev) / prev) * 100) : null);
const addDays = (day: string, n: number): string => new Date(Date.parse(`${day}T00:00:00Z`) + n * 86400000).toISOString().slice(0, 10);

export function buildCockpit(i: CockpitInput): Cockpit {
  const span = daysBetween(i.from, i.to).length;
  const prevTo = addDays(i.from, -1), prevFrom = addDays(i.from, -span);
  const mk = (from: string, to: string) => leakageReport({ buckets: i.buckets, profiles: i.ctx.profiles, clientRates: i.ctx.clientRates, vendorRates: i.ctx.vendorRates, schedule: i.ctx.schedule, from, to, billOn: i.ctx.billOn, vendorBillsOn: i.ctx.vendorBillsOn });
  const cur = mk(i.from, i.to), prev = mk(prevFrom, prevTo);
  const sum = (from: string, to: string) => { let t: TrafficBucket | null = null; for (const b of i.buckets) if (inRange(b.hour, from, to)) t = t ? mergeBucket(t, b) : { ...b }; return t ? metricsOf(t) : metricsOf({ submitted: 0, delivered: 0, failed: 0, rejected: 0, expired: 0, pending: 0, latency_sum_ms: 0, latency_n: 0, fast_dlr: 0 }); };
  const m = sum(i.from, i.to), pm = sum(prevFrom, prevTo);

  const group = (rows: ReturnType<typeof mk>["rows"], key: (r: ReturnType<typeof mk>["rows"][number]) => string) => { const g = new Map<string, number>(); for (const r of rows) g.set(key(r), round2((g.get(key(r)) ?? 0) + r.revenue)); return g; };
  const movers = (a: Map<string, number>, b: Map<string, number>): Mover[] => [...new Set([...a.keys(), ...b.keys()])].map((name) => { const r = a.get(name) ?? 0, p = b.get(name) ?? 0; return { name, revenue: r, prev_revenue: p, delta: round2(r - p), delta_pct: pct(r, p) }; });
  const cl = movers(group(cur.rows, (r) => r.client_id), group(prev.rows, (r) => r.client_id));
  const co = movers(group(cur.rows, (r) => r.country), group(prev.rows, (r) => r.country));
  const up = (x: Mover[]) => x.filter((m2) => m2.delta > 0).sort((p, q) => q.delta - p.delta).slice(0, 5);
  const down = (x: Mover[]) => x.filter((m2) => m2.delta < 0).sort((p, q) => p.delta - q.delta).slice(0, 5);

  const dropPts = i.marginDropPts ?? 5;
  const prevPct = new Map<string, (typeof prev.rows)[number]>(prev.rows.map((r) => [`${r.client_id}|${r.mcc_mnc}`, r]));
  const alerts: MarginAlert[] = [];
  const seen = new Map<string, { rev: number; cost: number; unrated: boolean }>();
  for (const r of cur.rows) { const k = `${r.client_id}|${r.mcc_mnc}`; const s = seen.get(k) ?? { rev: 0, cost: 0, unrated: false }; s.rev += r.revenue; s.cost += r.cost; s.unrated = s.unrated || r.flags.includes("unrated"); seen.set(k, s); }
  for (const [k, s] of seen) {
    const [client_id, mcc_mnc] = k.split("|");
    const p = prevPct.get(k);
    const now = s.rev > 0 ? round2(((s.rev - s.cost) / s.rev) * 100) : null;
    const was = p && p.revenue > 0 ? round2(((p.revenue - p.cost) / p.revenue) * 100) : null;
    const base = { client_id, mcc_mnc, country: countryOf(mcc_mnc), margin_pct: now, prev_margin_pct: was, drop_pts: now !== null && was !== null ? round2(was - now) : null };
    if (s.unrated) alerts.push({ ...base, kind: "unrated" });
    else if (s.rev > 0 && s.cost > s.rev) alerts.push({ ...base, kind: "negative" });
    else if (base.drop_pts !== null && base.drop_pts >= dropPts) alerts.push({ ...base, kind: "drop" });
  }
  alerts.sort((a, b) => (a.kind === b.kind ? (b.drop_pts ?? 0) - (a.drop_pts ?? 0) : a.kind === "negative" ? -1 : b.kind === "negative" ? 1 : a.kind === "unrated" ? -1 : 1));

  const daily = dailyFinance(i.buckets, i.ctx, addDays(i.to, -55), i.to);
  const out: Record<string, number> = {}, over: Record<string, number> = {};
  let overdueN = 0;
  for (const inv of i.invoices) {
    const o = outstanding(inv);
    if (o <= 0) continue;
    out[inv.currency] = round2((out[inv.currency] ?? 0) + o);
    if (stateOf(inv, i.now) === "overdue") { over[inv.currency] = round2((over[inv.currency] ?? 0) + o); overdueN++; }
  }
  void bucketOf;
  return {
    period: { from: i.from, to: i.to, prev_from: prevFrom, prev_to: prevTo },
    kpis: { revenue: cur.totals.revenue, cost: cur.totals.cost, margin: cur.totals.margin, margin_pct: cur.totals.margin_pct, volume: m.submitted, dlr_pct: m.dlr_pct, revenue_prev: prev.totals.revenue, margin_prev: prev.totals.margin, volume_prev: pm.submitted, revenue_delta_pct: pct(cur.totals.revenue, prev.totals.revenue), volume_delta_pct: pct(m.submitted, pm.submitted) },
    daily: daily.slice(-56).map(({ day, revenue, cost, margin, volume }) => ({ day, revenue, cost, margin, volume })),
    movers: { clients_up: up(cl), clients_down: down(cl), countries_up: up(co), countries_down: down(co) },
    margin_alerts: alerts.slice(0, 20),
    credit: { exposure_total: round2(i.positions.reduce((a, p) => a + p.exposure, 0)), breaches: i.positions.filter((p) => p.level === "breach").length, critical: i.positions.filter((p) => p.level === "critical").length, top: [...i.positions].sort((a, b) => b.exposure - a.exposure).slice(0, 5).map((p) => ({ client_id: p.client_id, exposure: p.exposure, utilization_pct: p.utilization_pct, level: p.level })) },
    receivables: { outstanding: out, overdue: over, overdue_invoices: overdueN },
    risk: { unrated_parts: cur.rows.filter((r) => r.flags.includes("unrated")).reduce((a, r) => a + r.billed_qty, 0), missed_revenue: cur.totals.missed_revenue, fraud_high: i.fraud.filter((f) => f.severity === "high").length, vendors_poor: i.vendors.filter((v) => v.grade === "D" || v.fake_dlr === "fake").length, approvals_pending: i.approvalsPending },
    forecast: forecastDaily(daily.map((d) => ({ day: d.day, value: d.revenue })), 14),
  };
}

/* ------------------------------ board pack ------------------------------ */
const money = (n: number): string => n.toLocaleString("en-GB", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const signed = (n: number | null): string => (n === null ? "-" : `${n > 0 ? "+" : ""}${n}%`);

export function boardPackText(c: Cockpit, currency: string, org = "Digi-Touch"): string {
  const k = c.kpis;
  return [
    `${org}: weekly board pack, ${c.period.from} to ${c.period.to}`, "",
    `Revenue ${currency} ${money(k.revenue)} (${signed(k.revenue_delta_pct)} vs previous period)`, `Margin ${currency} ${money(k.margin)}${k.margin_pct === null ? "" : ` (${k.margin_pct}%)`}`,
    `Volume ${k.volume.toLocaleString("en-GB")} parts (${signed(k.volume_delta_pct)}), delivery rate ${k.dlr_pct ?? "-"}%`, "",
    `Credit exposure ${currency} ${money(c.credit.exposure_total)}; ${c.credit.breaches} breach(es), ${c.credit.critical} critical.`,
    `Overdue invoices: ${c.receivables.overdue_invoices}.`, `Open risks: ${c.risk.fraud_high} high fraud alert(s), ${c.risk.vendors_poor} poor vendor(s), ${c.risk.unrated_parts} unrated parts, ${c.risk.approvals_pending} approval(s) waiting.`,
  ].join("\n");
}

export function boardPackPdf(c: Cockpit, currency: string, org = "Digi-Touch", generated = new Date()): Buffer {
  const f = new PdfFlow(`${org} board pack ${c.period.from} to ${c.period.to}`, `${org} board pack | generated ${generated.toISOString().slice(0, 16).replace("T", " ")} UTC`);
  f.heading(`${org}: weekly board pack`, 18);
  f.para(`Period ${c.period.from} to ${c.period.to}, compared with ${c.period.prev_from} to ${c.period.prev_to}. Amounts in ${currency}.`, 9, 0.35);
  f.sub("Headline numbers");
  f.table([{ header: "Measure", width: 140 }, { header: "This period", width: 110, align: "right" }, { header: "Previous", width: 110, align: "right" }, { header: "Change", width: 80, align: "right" }], [
    ["Revenue", money(c.kpis.revenue), money(c.kpis.revenue_prev), signed(c.kpis.revenue_delta_pct)],
    ["Margin", `${money(c.kpis.margin)}${c.kpis.margin_pct === null ? "" : ` (${c.kpis.margin_pct}%)`}`, money(c.kpis.margin_prev), signed(c.kpis.margin_prev > 0 ? round2(((c.kpis.margin - c.kpis.margin_prev) / c.kpis.margin_prev) * 100) : null)],
    ["Volume (parts)", c.kpis.volume.toLocaleString("en-GB"), c.kpis.volume_prev.toLocaleString("en-GB"), signed(c.kpis.volume_delta_pct)],
    ["Delivery rate", c.kpis.dlr_pct === null ? "-" : `${c.kpis.dlr_pct}%`, "", ""],
  ]);
  const moverRows = (list: Mover[]) => list.map((m) => [m.name, money(m.revenue), money(m.prev_revenue), `${m.delta > 0 ? "+" : ""}${money(m.delta)}`]);
  const mc = [{ header: "Name", width: 150 }, { header: "This period", width: 100, align: "right" as const }, { header: "Previous", width: 100, align: "right" as const }, { header: "Change", width: 90, align: "right" as const }];
  if (c.movers.clients_up.length) { f.sub("Clients growing"); f.table(mc, moverRows(c.movers.clients_up)); }
  if (c.movers.clients_down.length) { f.sub("Clients shrinking"); f.table(mc, moverRows(c.movers.clients_down)); }
  if (c.movers.countries_down.length) { f.sub("Destinations shrinking"); f.table(mc, moverRows(c.movers.countries_down)); }
  if (c.margin_alerts.length) {
    f.sub("Margin alerts");
    f.table([{ header: "Client", width: 110 }, { header: "Network", width: 100 }, { header: "Issue", width: 90 }, { header: "Margin", width: 70, align: "right" }, { header: "Was", width: 70, align: "right" }], c.margin_alerts.slice(0, 12).map((a) => [a.client_id, `${a.mcc_mnc} ${a.country}`, a.kind === "negative" ? "Below cost" : a.kind === "unrated" ? "No rate" : "Margin fell", a.margin_pct === null ? "-" : `${a.margin_pct}%`, a.prev_margin_pct === null ? "-" : `${a.prev_margin_pct}%`]));
  }
  f.sub("Credit and receivables");
  f.para(`Credit exposure ${money(c.credit.exposure_total)}: ${c.credit.breaches} client(s) over limit, ${c.credit.critical} critical. ${c.receivables.overdue_invoices} overdue invoice(s): ${Object.entries(c.receivables.overdue).map(([k, v]) => `${k} ${money(v)}`).join(", ") || "none"}.`);
  if (c.credit.top.length) f.table([{ header: "Client", width: 150 }, { header: "Exposure", width: 100, align: "right" }, { header: "Limit used", width: 80, align: "right" }, { header: "Level", width: 80 }], c.credit.top.map((t) => [t.client_id, money(t.exposure), t.utilization_pct === null ? "-" : `${t.utilization_pct}%`, t.level]));
  f.sub("Risks needing a decision");
  f.para(`${c.risk.fraud_high} high fraud alert(s); ${c.risk.vendors_poor} vendor(s) graded D or caught faking delivery reports; ${c.risk.unrated_parts.toLocaleString("en-GB")} parts sent without a rate (about ${money(c.risk.missed_revenue)} not billed); ${c.risk.approvals_pending} approval(s) waiting.`);
  if (c.forecast) {
    const next7 = c.forecast.days.slice(0, 7).reduce((a, d) => a + d.expected, 0);
    f.sub("Forecast");
    f.para(`Expected revenue for the next 7 days: ${money(round2(next7))} (${c.forecast.method}). A forecast is an estimate from past traffic: it cannot see a client leaving or a price change not yet entered.`);
  } else f.para("Forecast needs at least 14 days of traffic.", 9, 0.4);
  return f.build();
}
