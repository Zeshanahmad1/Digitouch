/**
 * Phase 2: routes chosen by price AND quality.
 *  - vendorStats: delivery rate (DLR) and latency per vendor and network from the traffic buckets
 *  - routeCandidates / proposeRoutes: cheapest route that meets the client tier's quality bar, with a failover chain
 *  - failoverDecision: when the live route is bad, who to switch to
 *  - scorecards: one row and one grade per vendor
 *  - fakeDlr: test-SMS probes that catch a vendor who reports "delivered" for messages that never reached a handset
 * The thresholds are DEFAULTS that a person edits in the policy screen: they are business choices, not industry facts.
 */
import { priceFromCost, round2 } from "./billing-core";
import type { Db, TrafficTier, ClientRate } from "./billing-core";
import { countryOf, metricsOf, mergeBucket } from "./traffic-core";
import type { DlrStatus, TrafficBucket } from "./traffic-core";

export interface QualityPolicy {
  /** Lowest acceptable delivery rate per client tier, in percent of resolved messages. */
  min_dlr_pct: Record<TrafficTier, number>;
  max_latency_ms: number;
  /** Fewer resolved messages than this = not enough evidence ("unproven"). */
  min_sample: number;
  /** Below this a route is treated as broken, whatever the tier. */
  hard_floor_pct: number;
}
export const DEFAULT_POLICY: QualityPolicy = { min_dlr_pct: { Silver: 75, Gold: 88, Platinum: 93 }, max_latency_ms: 30000, min_sample: 200, hard_floor_pct: 50 };

export function sanitizePolicy(raw: unknown): QualityPolicy {
  const o = (typeof raw === "object" && raw !== null ? raw : {}) as Record<string, unknown>;
  const m = (typeof o.min_dlr_pct === "object" && o.min_dlr_pct !== null ? o.min_dlr_pct : {}) as Record<string, unknown>;
  const n = (v: unknown, d: number, lo: number, hi: number) => { const x = Number(v); return Number.isFinite(x) && x >= lo && x <= hi ? x : d; };
  return {
    min_dlr_pct: { Silver: n(m.Silver, DEFAULT_POLICY.min_dlr_pct.Silver, 0, 100), Gold: n(m.Gold, DEFAULT_POLICY.min_dlr_pct.Gold, 0, 100), Platinum: n(m.Platinum, DEFAULT_POLICY.min_dlr_pct.Platinum, 0, 100) },
    max_latency_ms: n(o.max_latency_ms, DEFAULT_POLICY.max_latency_ms, 1000, 3600000), min_sample: n(o.min_sample, DEFAULT_POLICY.min_sample, 1, 1e6), hard_floor_pct: n(o.hard_floor_pct, DEFAULT_POLICY.hard_floor_pct, 0, 100),
  };
}

export interface VendorMccStats { vendor_id: string; mcc_mnc: string; submitted: number; resolved: number; delivered: number; dlr_pct: number | null; avg_latency_ms: number | null; fast_dlr_pct: number | null }
export function vendorStats(buckets: TrafficBucket[], filter: (b: TrafficBucket) => boolean = () => true): VendorMccStats[] {
  const acc = new Map<string, TrafficBucket>();
  for (const b of buckets) {
    if (!filter(b)) continue;
    const key = `${b.vendor_id}|${b.mcc_mnc}`;
    const cur = acc.get(key);
    acc.set(key, cur ? mergeBucket(cur, b) : { ...b, hour: "", client_id: "" });
  }
  return [...acc.values()].map((b) => { const m = metricsOf(b); return { vendor_id: b.vendor_id, mcc_mnc: b.mcc_mnc, submitted: m.submitted, resolved: m.resolved, delivered: m.delivered, dlr_pct: m.dlr_pct, avg_latency_ms: m.avg_latency_ms, fast_dlr_pct: m.fast_dlr_pct }; });
}

const clamp = (x: number, lo = 0, hi = 1) => Math.max(lo, Math.min(hi, x));
export function qualityScore(s: Pick<VendorMccStats, "dlr_pct" | "avg_latency_ms">, p: QualityPolicy): number | null {
  if (s.dlr_pct === null) return null;
  const dlr = clamp((s.dlr_pct - p.hard_floor_pct) / Math.max(1, 100 - p.hard_floor_pct));
  const lat = s.avg_latency_ms === null ? 0.5 : clamp(1 - s.avg_latency_ms / p.max_latency_ms);
  return Math.round((0.7 * dlr + 0.3 * lat) * 100);
}
export const gradeOf = (score: number | null): "A" | "B" | "C" | "D" | "-" => (score === null ? "-" : score >= 85 ? "A" : score >= 70 ? "B" : score >= 50 ? "C" : "D");

export interface Candidate { vendor_id: string; cost: number; dlr_pct: number | null; avg_latency_ms: number | null; sample: number; proven: boolean; score: number | null }
export interface CandidateResult {
  mcc_mnc: string; tier: TrafficTier; primary: Candidate | null; failover: Candidate[]; cheapest: Candidate | null;
  price_of_quality_pct: number | null; excluded: Array<{ vendor_id: string; reason: string }>;
}
export function routeCandidates(db: Db, stats: VendorMccStats[], mcc: string, tier: TrafficTier, p: QualityPolicy): CandidateResult {
  const all: Candidate[] = [];
  const excluded: CandidateResult["excluded"] = [];
  for (const vr of db.vendor_rates) {
    if (vr.mcc_mnc !== mcc) continue;
    const vendor = db.profiles.find((x) => x.carrier_id === vr.vendor_id);
    if (!vendor || vendor.entity_type !== "VENDOR") continue;
    if (vendor.status !== "Active") { excluded.push({ vendor_id: vr.vendor_id, reason: `vendor is ${vendor.status}` }); continue; }
    const st = stats.find((s) => s.vendor_id === vr.vendor_id && s.mcc_mnc === mcc);
    all.push({ vendor_id: vr.vendor_id, cost: vr.route_cost, dlr_pct: st?.dlr_pct ?? null, avg_latency_ms: st?.avg_latency_ms ?? null, sample: st?.resolved ?? 0, proven: (st?.resolved ?? 0) >= p.min_sample, score: st ? qualityScore(st, p) : null });
  }
  const byCost = (a: Candidate, b: Candidate) => a.cost - b.cost || (a.vendor_id < b.vendor_id ? -1 : 1);
  const cheapest = [...all].sort(byCost)[0] ?? null;
  const ok: Candidate[] = [];
  for (const c of all) {
    if (c.proven && c.dlr_pct !== null && c.dlr_pct < p.min_dlr_pct[tier]) { excluded.push({ vendor_id: c.vendor_id, reason: `delivery rate ${c.dlr_pct}% is below the ${tier} minimum of ${p.min_dlr_pct[tier]}%` }); continue; }
    if (c.proven && c.avg_latency_ms !== null && c.avg_latency_ms > p.max_latency_ms) { excluded.push({ vendor_id: c.vendor_id, reason: `delivery reports take ${Math.round(c.avg_latency_ms / 1000)} s on average` }); continue; }
    ok.push(c);
  }
  // proven good routes first (cheapest first); routes without enough evidence only after them
  const ranked = [...ok.filter((c) => c.proven).sort(byCost), ...ok.filter((c) => !c.proven).sort(byCost)];
  const primary = ranked[0] ?? null;
  return {
    mcc_mnc: mcc, tier, primary, failover: ranked.slice(1, 3), cheapest,
    price_of_quality_pct: primary && cheapest && cheapest.cost > 0 ? round2(((primary.cost - cheapest.cost) / cheapest.cost) * 100) : null, excluded,
  };
}

export interface RouteProposal {
  client_id: string; mcc_mnc: string; country: string; current_rate: number; proposed_rate: number; vendor_id: string; failover: string[];
  price_of_quality_pct: number | null; reason: string; unproven: boolean;
}
/** Staging price proposals for every unlocked client route. Nothing is changed here: a person approves (four-eyes) before deployment. */
export function proposeRoutes(db: Db, stats: VendorMccStats[], p: QualityPolicy): RouteProposal[] {
  const out: RouteProposal[] = [];
  for (const cr of db.client_rates) {
    if (cr.manual_override_lock) continue;
    const tier = db.profiles.find((x) => x.carrier_id === cr.client_id)?.traffic_tier ?? "Silver";
    const res = routeCandidates(db, stats, cr.mcc_mnc, tier, p);
    if (!res.primary) continue;
    const rate = priceFromCost(res.primary.cost, tier);
    const changedVendor = res.cheapest && res.cheapest.vendor_id !== res.primary.vendor_id;
    if (rate === cr.custom_rate && !changedVendor) continue;
    if (rate === cr.custom_rate) continue;
    out.push({
      client_id: cr.client_id, mcc_mnc: cr.mcc_mnc, country: countryOf(cr.mcc_mnc), current_rate: cr.custom_rate, proposed_rate: rate, vendor_id: res.primary.vendor_id, failover: res.failover.map((f) => f.vendor_id),
      price_of_quality_pct: res.price_of_quality_pct,
      reason: changedVendor ? `Cheapest vendor ${res.cheapest!.vendor_id} skipped for quality: ${res.excluded.filter((e) => e.vendor_id === res.cheapest!.vendor_id).map((e) => e.reason).join("; ") || "rank"}` : "Cost of the best route changed",
      unproven: !res.primary.proven,
    });
  }
  return out;
}

export type BindState = "up" | "down" | "degraded" | "unknown";
export interface FailoverDecision { action: "none" | "failover"; from: string; to: string | null; severity: "P1" | "P2" | "none"; reason: string }
export function failoverDecision(i: { current_vendor: string; mcc_mnc: string; tier: TrafficTier; db: Db; recent: VendorMccStats[]; bind?: BindState; policy: QualityPolicy }): FailoverDecision {
  const cur = i.recent.find((s) => s.vendor_id === i.current_vendor && s.mcc_mnc === i.mcc_mnc);
  const p = i.policy;
  const evidence = Math.max(10, Math.floor(p.min_sample / 4));
  let reason = "";
  let severity: FailoverDecision["severity"] = "none";
  if (i.bind === "down") { reason = "The connection (bind) to the vendor is down."; severity = "P1"; }
  else if (cur && cur.resolved >= evidence && cur.dlr_pct !== null && cur.dlr_pct < p.hard_floor_pct) { reason = `Delivery rate collapsed to ${cur.dlr_pct}% over ${cur.resolved} messages.`; severity = "P1"; }
  else if (cur && cur.resolved >= evidence && cur.dlr_pct !== null && cur.dlr_pct < p.min_dlr_pct[i.tier] - 15) { reason = `Delivery rate ${cur.dlr_pct}% is far below the ${i.tier} minimum of ${p.min_dlr_pct[i.tier]}%.`; severity = "P2"; }
  if (severity === "none") return { action: "none", from: i.current_vendor, to: null, severity, reason: "Route is healthy." };
  const alt = routeCandidates({ ...i.db, vendor_rates: i.db.vendor_rates.filter((v) => v.vendor_id !== i.current_vendor) }, i.recent, i.mcc_mnc, i.tier, p).primary;
  return { action: alt ? "failover" : "none", from: i.current_vendor, to: alt?.vendor_id ?? null, severity, reason: alt ? reason : `${reason} No other vendor qualifies, so there is nothing to switch to: escalate to the vendor.` };
}

/* ------------------------------ fake DLR ------------------------------ */
export interface Probe { vendor_id: string; mcc_mnc: string; sent_at: string; dlr: DlrStatus; handset_received: boolean | null; dlr_ms: number | null }
export interface FakeDlrRow { vendor_id: string; probes: number; dlr_delivered: number; confirmed: number; unconfirmed: number; pending_check: number; false_dlr_pct: number | null; wilson_low_pct: number | null; verdict: "ok" | "suspect" | "fake" | "not_enough_data" }
function wilsonLow(k: number, n: number): number {
  if (n === 0) return 0;
  const z = 1.96, p = k / n;
  return Math.max(0, (p + (z * z) / (2 * n) - z * Math.sqrt((p * (1 - p) + (z * z) / (4 * n)) / n)) / (1 + (z * z) / n));
}
export function fakeDlr(probes: Probe[], minKnown = 20): FakeDlrRow[] {
  const by = new Map<string, Probe[]>();
  for (const p of probes) by.set(p.vendor_id, [...(by.get(p.vendor_id) ?? []), p]);
  return [...by.entries()].map(([vendor_id, list]) => {
    const delivered = list.filter((p) => p.dlr === "delivered");
    const known = delivered.filter((p) => p.handset_received !== null);
    const lie = known.filter((p) => p.handset_received === false).length;
    const rate = known.length ? lie / known.length : null;
    const low = known.length ? wilsonLow(lie, known.length) : null;
    const verdict: FakeDlrRow["verdict"] = known.length < minKnown ? "not_enough_data" : low !== null && low > 0.05 ? "fake" : rate !== null && rate > 0.05 ? "suspect" : "ok";
    return { vendor_id, probes: list.length, dlr_delivered: delivered.length, confirmed: known.length - lie, unconfirmed: lie, pending_check: delivered.length - known.length, false_dlr_pct: rate === null ? null : round2(rate * 100), wilson_low_pct: low === null ? null : round2(low * 100), verdict };
  }).sort((a, b) => (b.false_dlr_pct ?? -1) - (a.false_dlr_pct ?? -1));
}

/* ------------------------------ scorecards ------------------------------ */
export interface Scorecard {
  vendor_id: string; volume: number; share_pct: number; dlr_pct: number | null; avg_latency_ms: number | null; fast_dlr_pct: number | null; cost_index: number | null;
  score: number | null; grade: ReturnType<typeof gradeOf>; worst_mcc: { mcc_mnc: string; dlr_pct: number } | null; fake_dlr: FakeDlrRow["verdict"] | "no_probes"; flags: string[];
}
export function scorecards(db: Db, stats: VendorMccStats[], probes: Probe[], p: QualityPolicy): Scorecard[] {
  const vendors = new Set(stats.map((s) => s.vendor_id));
  const total = stats.reduce((a, s) => a + s.submitted, 0);
  const fake = new Map(fakeDlr(probes).map((r) => [r.vendor_id, r] as const));
  const costOf = (v: string, mcc: string) => db.vendor_rates.find((r) => r.vendor_id === v && r.mcc_mnc === mcc)?.route_cost ?? null;
  const median = (xs: number[]) => { const s = [...xs].sort((a, b) => a - b); return s.length ? (s.length % 2 ? s[(s.length - 1) / 2] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2) : 0; };
  return [...vendors].map((v) => {
    const mine = stats.filter((s) => s.vendor_id === v);
    const sum = mine.reduce((a, s) => ({ sub: a.sub + s.submitted, res: a.res + s.resolved, del: a.del + s.delivered, lat: a.lat + (s.avg_latency_ms ?? 0) * s.resolved, latN: a.latN + (s.avg_latency_ms === null ? 0 : s.resolved), fast: a.fast + ((s.fast_dlr_pct ?? 0) / 100) * s.delivered }), { sub: 0, res: 0, del: 0, lat: 0, latN: 0, fast: 0 });
    const dlr = sum.res > 0 ? round2((sum.del / sum.res) * 100) : null;
    const lat = sum.latN > 0 ? Math.round(sum.lat / sum.latN) : null;
    const fastPct = sum.del > 0 ? round2((sum.fast / sum.del) * 100) : null;
    const idx: number[] = [];
    for (const s of mine) {
      const own = costOf(v, s.mcc_mnc);
      const peers = db.vendor_rates.filter((r) => r.mcc_mnc === s.mcc_mnc).map((r) => r.route_cost);
      if (own !== null && peers.length > 1 && median(peers) > 0) idx.push((own / median(peers)) * 100);
    }
    const worst = mine.filter((s) => s.dlr_pct !== null && s.resolved >= p.min_sample).sort((a, b) => (a.dlr_pct as number) - (b.dlr_pct as number))[0];
    const score = qualityScore({ dlr_pct: dlr, avg_latency_ms: lat }, p);
    const f = fake.get(v);
    const flags: string[] = [];
    if (f?.verdict === "fake") flags.push("Reports 'delivered' for messages test handsets never received");
    else if (f?.verdict === "suspect") flags.push("Some test messages reported delivered were not received");
    if (fastPct !== null && sum.del >= 500 && fastPct >= 40) flags.push(`${fastPct}% of delivery reports arrive within ${1.5} s (unusually fast, check for generated reports)`);
    if (dlr !== null && sum.res >= p.min_sample && dlr < p.hard_floor_pct) flags.push("Delivery rate is below the hard floor");
    return {
      vendor_id: v, volume: sum.sub, share_pct: total > 0 ? round2((sum.sub / total) * 100) : 0, dlr_pct: dlr, avg_latency_ms: lat, fast_dlr_pct: fastPct,
      cost_index: idx.length ? Math.round(idx.reduce((a, b) => a + b, 0) / idx.length) : null, score, grade: gradeOf(score), worst_mcc: worst ? { mcc_mnc: worst.mcc_mnc, dlr_pct: worst.dlr_pct as number } : null,
      fake_dlr: (f ? f.verdict : "no_probes") as Scorecard["fake_dlr"], flags,
    };
  }).sort((a, b) => b.volume - a.volume);
}

/** For the margin screen: which client rows currently rely on a vendor whose quality is below the tier minimum. */
export function atRiskClientRoutes(db: Db, stats: VendorMccStats[], p: QualityPolicy): Array<{ client_id: string; mcc_mnc: string; vendor_id: string; dlr_pct: number; min: number }> {
  const out: Array<{ client_id: string; mcc_mnc: string; vendor_id: string; dlr_pct: number; min: number }> = [];
  for (const cr of db.client_rates as ClientRate[]) {
    const tier = db.profiles.find((x) => x.carrier_id === cr.client_id)?.traffic_tier ?? "Silver";
    const best = routeCandidates(db, stats, cr.mcc_mnc, tier, p).cheapest;
    if (!best) continue;
    const st = stats.find((s) => s.vendor_id === best.vendor_id && s.mcc_mnc === cr.mcc_mnc);
    if (st && st.resolved >= p.min_sample && st.dlr_pct !== null && st.dlr_pct < p.min_dlr_pct[tier]) out.push({ client_id: cr.client_id, mcc_mnc: cr.mcc_mnc, vendor_id: best.vendor_id, dlr_pct: st.dlr_pct, min: p.min_dlr_pct[tier] });
  }
  return out;
}
