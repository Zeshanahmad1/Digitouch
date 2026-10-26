/**
 * Phase 2: fraud shield. Looks for traffic that behaves like SMS pumping / artificially inflated traffic (AIT) and for plain spikes.
 * Signals (all from the hourly buckets, no message text and no full numbers):
 *   spike              - volume far above this client's own normal for that network
 *   new_destination    - a burst to a network the client has not used in the last 7 days
 *   sequential_numbers - many destinations that are numerically next to each other
 *   prefix_concentration - almost everything goes to one number block, each number only once
 *   pumping_pattern    - sequential numbers AND concentration together
 * These are heuristics: they raise a case for a person; they never block anything by themselves.
 * A block is always a PROPOSAL that goes through four-eyes approval (approvals.ts).
 */
import { countryOf, dayOf } from "./traffic-core";
import type { TrafficBucket } from "./traffic-core";

export interface FraudPolicy {
  spike_ratio: number; spike_min_parts: number; new_dest_min_parts: number;
  seq_ratio: number; seq_min_dest: number; concentration: number; unique_ratio: number;
  /** Networks that need extra care (set by a person from their own experience). Alerts there score higher. */
  watch_mcc: string[];
  history_days: number;
}
export const DEFAULT_FRAUD_POLICY: FraudPolicy = { spike_ratio: 5, spike_min_parts: 300, new_dest_min_parts: 300, seq_ratio: 0.4, seq_min_dest: 100, concentration: 0.7, unique_ratio: 0.9, watch_mcc: [], history_days: 7 };

export function sanitizeFraudPolicy(raw: unknown): FraudPolicy {
  const o = (typeof raw === "object" && raw !== null ? raw : {}) as Record<string, unknown>;
  const n = (v: unknown, d: number, lo: number, hi: number) => { const x = Number(v); return Number.isFinite(x) && x >= lo && x <= hi ? x : d; };
  const d = DEFAULT_FRAUD_POLICY;
  return {
    spike_ratio: n(o.spike_ratio, d.spike_ratio, 1.5, 1000), spike_min_parts: n(o.spike_min_parts, d.spike_min_parts, 1, 1e7), new_dest_min_parts: n(o.new_dest_min_parts, d.new_dest_min_parts, 1, 1e7),
    seq_ratio: n(o.seq_ratio, d.seq_ratio, 0.05, 1), seq_min_dest: n(o.seq_min_dest, d.seq_min_dest, 5, 1e6), concentration: n(o.concentration, d.concentration, 0.2, 1), unique_ratio: n(o.unique_ratio, d.unique_ratio, 0.2, 1),
    watch_mcc: Array.isArray(o.watch_mcc) ? o.watch_mcc.map(String).filter((x) => /^\d{3}-\d{2,3}$/.test(x)).slice(0, 200) : [], history_days: n(o.history_days, d.history_days, 2, 30),
  };
}

export type FraudType = "spike" | "new_destination" | "sequential_numbers" | "prefix_concentration" | "pumping_pattern";
export interface FraudAlert {
  key: string; type: FraudType; severity: "medium" | "high"; score: number; client_id: string; mcc_mnc: string; country: string; hour: string; parts: number;
  baseline: number | null; ratio: number | null; evidence: string[]; action: "review" | "throttle" | "block_proposal";
}

const median = (xs: number[]): number => { const s = [...xs].sort((a, b) => a - b); return s.length === 0 ? 0 : s.length % 2 ? s[(s.length - 1) / 2] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2; };
const hourMs = (h: string): number => Date.parse(`${h}:00:00Z`);

interface Merged { hour: string; parts: number; dest_count: number; unique_dest: number; seq_pairs: number; top_prefix: string; top_prefix_parts: number }

/** Scans the most recent `windowHours` hours that exist in the data (ending at `now`). */
export function scanFraud(buckets: TrafficBucket[], now: Date, policy: FraudPolicy = DEFAULT_FRAUD_POLICY, windowHours = 24): FraudAlert[] {
  const byPair = new Map<string, Map<string, Merged>>();
  for (const b of buckets) {
    const pair = `${b.client_id}|${b.mcc_mnc}`;
    const hours = byPair.get(pair) ?? new Map<string, Merged>();
    const m = hours.get(b.hour) ?? { hour: b.hour, parts: 0, dest_count: 0, unique_dest: 0, seq_pairs: 0, top_prefix: "", top_prefix_parts: 0 };
    m.parts += b.submitted; m.dest_count += b.dest_count; m.unique_dest += b.unique_dest; m.seq_pairs += b.seq_pairs;
    if (b.top_prefix_parts > m.top_prefix_parts) { m.top_prefix = b.top_prefix; m.top_prefix_parts = b.top_prefix_parts; }
    hours.set(b.hour, m);
    byPair.set(pair, hours);
  }
  const end = now.getTime();
  const start = end - windowHours * 3600000;
  const alerts: FraudAlert[] = [];
  for (const [pair, hours] of byPair) {
    const [client_id, mcc_mnc] = pair.split("|");
    const watch = policy.watch_mcc.includes(mcc_mnc);
    for (const cur of hours.values()) {
      const t = hourMs(cur.hour);
      if (t < start || t > end) continue;
      const histFrom = t - policy.history_days * 86400000;
      const history = [...hours.values()].filter((h) => hourMs(h.hour) >= histFrom && hourMs(h.hour) < t);
      const histParts = history.map((h) => h.parts).filter((x) => x > 0);
      const found: Array<{ type: FraudType; score: number; evidence: string[]; baseline: number | null; ratio: number | null }> = [];
      if (histParts.length === 0 && cur.parts >= policy.new_dest_min_parts) {
        found.push({ type: "new_destination", score: 55, baseline: 0, ratio: null, evidence: [`${cur.parts} parts in one hour to ${mcc_mnc} (${countryOf(mcc_mnc)}), a network this client has not used in the last ${policy.history_days} days.`] });
      } else if (histParts.length >= 12 && cur.parts >= policy.spike_min_parts) {
        const base = Math.max(1, median(histParts));
        const ratio = cur.parts / base;
        if (ratio >= policy.spike_ratio) found.push({ type: "spike", score: Math.min(85, 40 + Math.round(Math.log2(ratio / policy.spike_ratio + 1) * 20)), baseline: Math.round(base), ratio: Math.round(ratio * 10) / 10, evidence: [`${cur.parts} parts this hour, ${Math.round(ratio * 10) / 10}x this client's normal hour (${Math.round(base)}) for this network.`] });
      }
      const seqRatio = cur.unique_dest > 0 ? cur.seq_pairs / cur.unique_dest : 0;
      const uniqueRatio = cur.dest_count > 0 ? cur.unique_dest / cur.dest_count : 0;
      const conc = cur.parts > 0 ? cur.top_prefix_parts / cur.parts : 0;
      const seq = cur.dest_count >= policy.seq_min_dest && seqRatio >= policy.seq_ratio;
      const concentrated = cur.parts >= policy.spike_min_parts && conc >= policy.concentration && uniqueRatio >= policy.unique_ratio;
      if (seq && concentrated) found.push({ type: "pumping_pattern", score: 90, baseline: null, ratio: null, evidence: [`${Math.round(seqRatio * 100)}% of destinations are numerically next to another one.`, `${Math.round(conc * 100)}% of the traffic goes to number block ${cur.top_prefix}*, and ${Math.round(uniqueRatio * 100)}% of numbers are used only once.`] });
      else if (seq) found.push({ type: "sequential_numbers", score: 70, baseline: null, ratio: null, evidence: [`${Math.round(seqRatio * 100)}% of ${cur.unique_dest} destinations are numerically next to another one (numbers are being walked in order).`] });
      else if (concentrated) found.push({ type: "prefix_concentration", score: 55, baseline: null, ratio: null, evidence: [`${Math.round(conc * 100)}% of ${cur.parts} parts go to number block ${cur.top_prefix}*, each number used about once.`] });
      for (const f of found) {
        let score = f.score + (watch ? 10 : 0);
        const spikeToo = found.some((x) => x.type === "spike" || x.type === "new_destination");
        if (spikeToo && f.type !== "spike" && f.type !== "new_destination") score += 5;
        score = Math.min(100, score);
        const severity: FraudAlert["severity"] = score >= 70 ? "high" : "medium";
        const evidence = watch ? [...f.evidence, `${mcc_mnc} is on the watch list.`] : f.evidence;
        alerts.push({
          key: `${f.type}|${client_id}|${mcc_mnc}|${dayOf(cur.hour)}`, type: f.type, severity, score, client_id, mcc_mnc, country: countryOf(mcc_mnc), hour: cur.hour, parts: cur.parts, baseline: f.baseline, ratio: f.ratio, evidence,
          action: severity === "high" && (f.type === "pumping_pattern" || f.type === "sequential_numbers") ? "block_proposal" : severity === "high" ? "throttle" : "review",
        });
      }
    }
  }
  // one alert per key and day: the worst hour
  const best = new Map<string, FraudAlert>();
  for (const a of alerts) { const cur = best.get(a.key); if (!cur || a.score > cur.score || (a.score === cur.score && a.parts > cur.parts)) best.set(a.key, a); }
  return [...best.values()].sort((a, b) => b.score - a.score || b.parts - a.parts);
}

export interface BlockProposal { type: "route_block"; client_id: string; mcc_mnc: string; scope: "client_destination"; hours: number; reason: string; evidence: string[]; alert_key: string }
export function blockProposal(a: FraudAlert, hours = 24): BlockProposal {
  return { type: "route_block", client_id: a.client_id, mcc_mnc: a.mcc_mnc, scope: "client_destination", hours, reason: `${a.type.replace(/_/g, " ")} (score ${a.score}) on ${a.mcc_mnc} ${a.country}`, evidence: a.evidence, alert_key: a.key };
}

export interface ActiveBlock { client_id: string; mcc_mnc: string; until: string }
/** The list the SMS gateway polls. Expired blocks drop out by themselves. */
export const activeBlocks = (blocks: ActiveBlock[], now: Date): ActiveBlock[] => blocks.filter((b) => b.until > now.toISOString());
export const isBlocked = (blocks: ActiveBlock[], client: string, mcc: string, now: Date): boolean => activeBlocks(blocks, now).some((b) => b.client_id === client && b.mcc_mnc === mcc);
