/**
 * Real request telemetry for the app's own API: counts, 5xx errors and latency per minute.
 * Kept in memory (retention below); it resets when the app restarts. Pure and unit-tested.
 */
export type Bucket = { minute: number; count: number; errors: number; samples: number[]; max: number };
export type Point = { t: number; count: number; errors: number; p50: number; p95: number; max: number; errorRatePct: number };
export type Summary = { requests: number; errors: number; errorRatePct: number; p50: number; p95: number; max: number };
export type Snapshot = { v: 1; savedAt: number; buckets: Array<{ minute: number; count: number; errors: number; max: number; samples: number[] }>; db: Array<{ t: number; ms: number; ok: boolean }> };
export type State = "healthy" | "degraded" | "down" | "unknown";

export type Thresholds = { latencyDegradedMs: number; latencyDownMs: number; errorRateDegradedPct: number; errorRateDownPct: number; dbDegradedMs: number; minSamples: number };
export const DEFAULT_THRESHOLDS: Thresholds = { latencyDegradedMs: 800, latencyDownMs: 3000, errorRateDegradedPct: 2, errorRateDownPct: 10, dbDegradedMs: 300, minSamples: 10 };

const MIN = 60_000;
const SAMPLE_CAP = 300;

export const percentile = (sorted: number[], p: number): number => {
  if (!sorted.length) return 0;
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1));
  return Math.round(sorted[idx]);
};

export class TelemetryStore {
  private buckets = new Map<number, Bucket>();
  private db: Array<{ t: number; ms: number; ok: boolean }> = [];
  readonly startedAt: number;
  readonly retentionMinutes: number;
  constructor(retentionMinutes = 360, startedAt = Date.now()) { this.retentionMinutes = retentionMinutes; this.startedAt = startedAt; }

  record(ms: number, status: number, now = Date.now()) {
    const minute = Math.floor(now / MIN);
    let b = this.buckets.get(minute);
    if (!b) { b = { minute, count: 0, errors: 0, samples: [], max: 0 }; this.buckets.set(minute, b); this.prune(minute); }
    b.count += 1;
    if (status >= 500) b.errors += 1;
    if (b.samples.length < SAMPLE_CAP) b.samples.push(ms);
    else b.samples[Math.floor(Math.random() * SAMPLE_CAP)] = ms; // keep a representative sample
    if (ms > b.max) b.max = ms;
  }

  recordDb(ms: number, ok: boolean, now = Date.now()) {
    this.db.push({ t: now, ms, ok });
    const cutoff = now - this.retentionMinutes * MIN;
    while (this.db.length && this.db[0].t < cutoff) this.db.shift();
  }

  private prune(currentMinute: number) {
    for (const k of this.buckets.keys()) if (k < currentMinute - this.retentionMinutes) this.buckets.delete(k);
  }

  series(minutes: number, now = Date.now()): Point[] {
    const end = Math.floor(now / MIN);
    const out: Point[] = [];
    for (let m = end - minutes + 1; m <= end; m++) {
      const b = this.buckets.get(m);
      if (!b) { out.push({ t: m * MIN, count: 0, errors: 0, p50: 0, p95: 0, max: 0, errorRatePct: 0 }); continue; }
      const s = [...b.samples].sort((x, y) => x - y);
      out.push({ t: m * MIN, count: b.count, errors: b.errors, p50: percentile(s, 50), p95: percentile(s, 95), max: Math.round(b.max), errorRatePct: b.count ? Math.round((b.errors / b.count) * 1000) / 10 : 0 });
    }
    return out;
  }

  summary(minutes: number, now = Date.now()): Summary {
    const end = Math.floor(now / MIN);
    let requests = 0, errors = 0, max = 0;
    const all: number[] = [];
    for (let m = end - minutes + 1; m <= end; m++) {
      const b = this.buckets.get(m);
      if (!b) continue;
      requests += b.count; errors += b.errors; if (b.max > max) max = b.max; all.push(...b.samples);
    }
    all.sort((x, y) => x - y);
    return { requests, errors, errorRatePct: requests ? Math.round((errors / requests) * 1000) / 10 : 0, p50: percentile(all, 50), p95: percentile(all, 95), max: Math.round(max) };
  }

  /** Compact copy for saving: at most `samplesPerBucket` latency samples per minute, spread over the sorted list so percentiles survive. */
  snapshot(now = Date.now(), samplesPerBucket = 24): Snapshot {
    const cutoff = Math.floor(now / MIN) - this.retentionMinutes;
    const thin = (xs: number[]): number[] => {
      const s = [...xs].sort((a, b) => a - b);
      if (s.length <= samplesPerBucket) return s;
      return Array.from({ length: samplesPerBucket }, (_, i) => s[Math.round((i * (s.length - 1)) / (samplesPerBucket - 1))]);
    };
    const buckets = [...this.buckets.values()]
      .filter((b) => b.minute >= cutoff)
      .sort((a, b) => a.minute - b.minute)
      .map((b) => ({ minute: b.minute, count: b.count, errors: b.errors, max: b.max, samples: thin(b.samples) }));
    return { v: 1, savedAt: now, buckets, db: this.db.slice(-this.retentionMinutes) };
  }

  /** Loads a saved snapshot. Minutes already measured in this process are kept; expired or malformed entries are skipped. Returns the number of minutes restored. */
  restore(snap: unknown, now = Date.now()): number {
    const s = snap as Partial<Snapshot> | null;
    if (!s || s.v !== 1 || !Array.isArray(s.buckets)) return 0;
    const num = (x: unknown): x is number => typeof x === "number" && Number.isFinite(x);
    const current = Math.floor(now / MIN);
    let restored = 0;
    for (const b of s.buckets) {
      if (!b || !num(b.minute) || !num(b.count) || !num(b.errors) || !num(b.max) || !Array.isArray(b.samples)) continue;
      if (b.count < 0 || b.errors < 0 || b.minute < current - this.retentionMinutes || b.minute > current || this.buckets.has(b.minute)) continue;
      this.buckets.set(b.minute, { minute: b.minute, count: b.count, errors: b.errors, max: b.max, samples: b.samples.filter(num).slice(0, SAMPLE_CAP) });
      restored += 1;
    }
    if (Array.isArray(s.db)) {
      const cutoff = now - this.retentionMinutes * MIN;
      const have = new Set(this.db.map((d) => d.t));
      for (const d of s.db) {
        if (d && num(d.t) && num(d.ms) && typeof d.ok === "boolean" && d.t >= cutoff && d.t <= now && !have.has(d.t)) this.db.push({ t: d.t, ms: d.ms, ok: d.ok });
      }
      this.db.sort((a, b) => a.t - b.t);
    }
    return restored;
  }

  dbSeries(minutes: number, now = Date.now()) { return this.db.filter((d) => d.t >= now - minutes * MIN); }
  lastDb() { return this.db.length ? this.db[this.db.length - 1] : null; }
}

export function evaluateApi(s: Summary, t: Thresholds): { state: State; reasons: string[] } {
  if (s.requests < t.minSamples) return { state: "unknown", reasons: [`Only ${s.requests} request${s.requests === 1 ? "" : "s"} in this window (need ${t.minSamples}).`] };
  const reasons: string[] = [];
  let state: State = "healthy";
  if (s.p95 >= t.latencyDownMs) { state = "down"; reasons.push(`p95 latency ${s.p95} ms (limit ${t.latencyDownMs} ms)`); }
  else if (s.p95 >= t.latencyDegradedMs) { state = "degraded"; reasons.push(`p95 latency ${s.p95} ms (warning ${t.latencyDegradedMs} ms)`); }
  if (s.errorRatePct >= t.errorRateDownPct) { state = "down"; reasons.push(`error rate ${s.errorRatePct}% (limit ${t.errorRateDownPct}%)`); }
  else if (s.errorRatePct >= t.errorRateDegradedPct) { if (state === "healthy") state = "degraded"; reasons.push(`error rate ${s.errorRatePct}% (warning ${t.errorRateDegradedPct}%)`); }
  return { state, reasons };
}

export function evaluateDb(last: { ms: number; ok: boolean; t: number } | null, t: Thresholds, now = Date.now()): { state: State; reasons: string[] } {
  if (!last || now - last.t > 5 * MIN) return { state: "unknown", reasons: ["No recent database check."] };
  if (!last.ok) return { state: "down", reasons: ["Database check failed."] };
  if (last.ms >= t.dbDegradedMs) return { state: "degraded", reasons: [`Query took ${last.ms} ms (warning ${t.dbDegradedMs} ms)`] };
  return { state: "healthy", reasons: [] };
}

const clampNum = (v: unknown, d: number, lo: number, hi: number) => { const n = Number(v); return Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : d; };
export function sanitizeThresholds(input: unknown): Thresholds {
  const p: any = input && typeof input === "object" ? input : {};
  const d = DEFAULT_THRESHOLDS;
  const t: Thresholds = {
    latencyDegradedMs: clampNum(p.latencyDegradedMs, d.latencyDegradedMs, 50, 60_000),
    latencyDownMs: clampNum(p.latencyDownMs, d.latencyDownMs, 100, 120_000),
    errorRateDegradedPct: clampNum(p.errorRateDegradedPct, d.errorRateDegradedPct, 0.1, 100),
    errorRateDownPct: clampNum(p.errorRateDownPct, d.errorRateDownPct, 0.1, 100),
    dbDegradedMs: clampNum(p.dbDegradedMs, d.dbDegradedMs, 10, 60_000),
    minSamples: Math.round(clampNum(p.minSamples, d.minSamples, 1, 1000)),
  };
  if (t.latencyDownMs <= t.latencyDegradedMs) t.latencyDownMs = t.latencyDegradedMs + 1;
  if (t.errorRateDownPct <= t.errorRateDegradedPct) t.errorRateDownPct = Math.min(100, t.errorRateDegradedPct + 1);
  return t;
}
