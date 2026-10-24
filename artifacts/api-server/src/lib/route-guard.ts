/**
 * Route guard: spots an SMS-spam surge or a BGP route leak / hijack from route samples.
 * Pure code (no database, no network) so every rule can be tested on its own.
 *
 * A sample is one reading for one route: { route, prefix?, originAsn?, smsPerMin, latencyMs? }.
 * "route" is the identity you chose for a BGP session / SMS route (for example "LON-gw1 -> Vodafone UK").
 *
 *  - Spike: smsPerMin is far above the route's own recent median (needs a baseline first).
 *  - Prefix change: the route now announces another prefix than the one it first announced (trust on first use).
 *    A MORE SPECIFIC prefix inside the old one is the classic hijack / leak shape and is reported as such.
 *  - Origin change: the origin AS of the route changed.
 * A spike sample is never added to the baseline, so an attack cannot teach the guard that attack traffic is normal.
 */
export type Cidr = { v: 4 | 6; addr: bigint; len: number };

export function parseIp(ip: string): { v: 4 | 6; addr: bigint } | null {
  const s = ip.trim();
  if (/^\d{1,3}(\.\d{1,3}){3}$/.test(s)) {
    const p = s.split(".").map(Number);
    if (p.some((n) => n > 255)) return null;
    return { v: 4, addr: p.reduce((a, n) => (a << 8n) | BigInt(n), 0n) };
  }
  if (!s.includes(":") || /[^0-9a-fA-F:]/.test(s) || s.split("::").length > 2) return null;
  const [head, tail] = s.split("::");
  const h = head ? head.split(":") : [];
  const t = tail !== undefined && tail ? tail.split(":") : [];
  const hasGap = s.includes("::");
  if (hasGap ? h.length + t.length > 7 : h.length !== 8) return null;
  const groups = hasGap ? [...h, ...Array(8 - h.length - t.length).fill("0"), ...t] : h;
  if (groups.some((g) => !/^[0-9a-fA-F]{1,4}$/.test(g))) return null;
  return { v: 6, addr: groups.reduce((a, g) => (a << 16n) | BigInt(parseInt(g, 16)), 0n) };
}

export function parseCidr(input: string): Cidr | null {
  const parts = String(input ?? "").trim().split("/");
  if (parts.length > 2 || !parts[0]) return null;
  const ip = parseIp(parts[0]);
  if (!ip) return null;
  const max = ip.v === 4 ? 32 : 128;
  const len = parts[1] === undefined ? max : /^\d{1,3}$/.test(parts[1]) ? Number(parts[1]) : -1;
  if (len < 0 || len > max) return null;
  const host = BigInt(max - len);
  return { v: ip.v, addr: (ip.addr >> host) << host, len };
}

export function formatCidr(c: Cidr): string {
  if (c.v === 4) return `${[24n, 16n, 8n, 0n].map((s) => Number((c.addr >> s) & 255n)).join(".")}/${c.len}`;
  const g = Array.from({ length: 8 }, (_, i) => Number((c.addr >> BigInt((7 - i) * 16)) & 0xffffn));
  let bestStart = -1, bestLen = 0;
  for (let i = 0; i < 8; ) {
    if (g[i] !== 0) { i += 1; continue; }
    let j = i;
    while (j < 8 && g[j] === 0) j += 1;
    if (j - i > bestLen) { bestStart = i; bestLen = j - i; }
    i = j;
  }
  const hex = (a: number[]) => a.map((n) => n.toString(16)).join(":");
  const text = bestLen >= 2 ? `${hex(g.slice(0, bestStart))}::${hex(g.slice(bestStart + bestLen))}` : hex(g);
  return `${text}/${c.len}`;
}

/** True when `inner` is a strictly more specific prefix inside `outer`. */
export function isMoreSpecific(outer: Cidr, inner: Cidr): boolean {
  if (outer.v !== inner.v || inner.len <= outer.len) return false;
  const shift = BigInt((outer.v === 4 ? 32 : 128) - outer.len);
  return inner.addr >> shift === outer.addr >> shift;
}

export const normalizeAsn = (v: unknown): string => {
  const m = /^(?:AS)?\s*(\d{1,10})$/i.exec(String(v ?? "").trim());
  return m ? `AS${Number(m[1])}` : "";
};

export type RouteSample = { route: string; prefix: string; originAsn: string; smsPerMin: number; latencyMs: number | null };

export function parseSample(raw: unknown): { ok: true; value: RouteSample } | { ok: false; error: string } {
  const b = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const route = String(b.route ?? "").trim();
  if (route.length < 1 || route.length > 120) return { ok: false, error: "route is required (1 to 120 characters)." };
  let prefix = "";
  if (b.prefix !== undefined && String(b.prefix).trim() !== "") {
    const c = parseCidr(String(b.prefix));
    if (!c) return { ok: false, error: `prefix "${String(b.prefix).slice(0, 60)}" is not a valid IPv4/IPv6 prefix.` };
    prefix = formatCidr(c);
  }
  let originAsn = "";
  if (b.originAsn !== undefined && String(b.originAsn).trim() !== "") {
    originAsn = normalizeAsn(b.originAsn);
    if (!originAsn) return { ok: false, error: "originAsn must look like 64500 or AS64500." };
  }
  const sms = Number(b.smsPerMin);
  if (!Number.isFinite(sms) || sms < 0 || sms > 1e9) return { ok: false, error: "smsPerMin must be a number from 0 up." };
  const lat = b.latencyMs === undefined || b.latencyMs === null || b.latencyMs === "" ? null : Number(b.latencyMs);
  if (lat !== null && (!Number.isFinite(lat) || lat < 0 || lat > 600_000)) return { ok: false, error: "latencyMs must be a number from 0 up." };
  return { ok: true, value: { route, prefix, originAsn, smsPerMin: sms, latencyMs: lat } };
}

export type GuardConfig = { minSamples: number; windowSize: number; spikeFactor: number; hardSpikeFactor: number; spikeFloor: number };
export const DEFAULT_GUARD: GuardConfig = { minSamples: 10, windowSize: 30, spikeFactor: 5, hardSpikeFactor: 10, spikeFloor: 200 };

/** Reads the optional ROUTE_GUARD_* settings; anything invalid falls back to the default. */
export function guardConfigFrom(env: Record<string, string | undefined>): GuardConfig {
  const num = (k: string, d: number, min: number) => { const n = Number(env[k]); return Number.isFinite(n) && n >= min ? n : d; };
  return {
    minSamples: Math.floor(num("ROUTE_GUARD_MIN_SAMPLES", DEFAULT_GUARD.minSamples, 3)),
    windowSize: Math.floor(num("ROUTE_GUARD_WINDOW", DEFAULT_GUARD.windowSize, 5)),
    spikeFactor: num("ROUTE_GUARD_SPIKE_FACTOR", DEFAULT_GUARD.spikeFactor, 1.5),
    hardSpikeFactor: num("ROUTE_GUARD_HARD_FACTOR", DEFAULT_GUARD.hardSpikeFactor, 2),
    spikeFloor: num("ROUTE_GUARD_SPIKE_FLOOR", DEFAULT_GUARD.spikeFloor, 1),
  };
}

export type RouteState = { route: string; prefix: string; originAsn: string; samples: number[] };
export type FindingKind = "spike" | "prefix_change" | "more_specific_prefix" | "origin_change";
export type Finding = { kind: FindingKind; severity: "P1" | "P2"; summary: string; evidence: Record<string, string | number> };

export const median = (xs: number[]): number => {
  if (!xs.length) return 0;
  const s = [...xs].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m]! : (s[m - 1]! + s[m]!) / 2;
};

export function evaluateSample(prev: RouteState | null, s: RouteSample, cfg: GuardConfig = DEFAULT_GUARD): { next: RouteState; findings: Finding[] } {
  const state: RouteState = prev
    ? { route: prev.route, prefix: prev.prefix, originAsn: prev.originAsn, samples: [...prev.samples] }
    : { route: s.route, prefix: "", originAsn: "", samples: [] };
  const findings: Finding[] = [];

  if (s.prefix) {
    if (!state.prefix) state.prefix = s.prefix;
    else if (state.prefix !== s.prefix) {
      const known = parseCidr(state.prefix), seen = parseCidr(s.prefix);
      const narrower = known && seen && isMoreSpecific(known, seen);
      findings.push({
        kind: narrower ? "more_specific_prefix" : "prefix_change",
        severity: "P1",
        summary: narrower
          ? `Route ${s.route} now announces ${s.prefix}, a more specific prefix inside ${state.prefix} (possible BGP leak or hijack)`
          : `Route ${s.route} announces ${s.prefix} instead of ${state.prefix} (possible BGP route leak)`,
        evidence: { expectedPrefix: state.prefix, seenPrefix: s.prefix },
      });
    }
  }
  if (s.originAsn) {
    if (!state.originAsn) state.originAsn = s.originAsn;
    else if (state.originAsn !== s.originAsn) {
      findings.push({
        kind: "origin_change",
        severity: "P1",
        summary: `Route ${s.route} origin changed from ${state.originAsn} to ${s.originAsn} (possible BGP hijack)`,
        evidence: { expectedAsn: state.originAsn, seenAsn: s.originAsn },
      });
    }
  }

  const base = median(state.samples);
  const enough = state.samples.length >= cfg.minSamples;
  const limit = Math.max(cfg.spikeFloor, base * cfg.spikeFactor);
  if (enough && s.smsPerMin >= limit) {
    const hard = s.smsPerMin >= Math.max(cfg.spikeFloor, base * cfg.hardSpikeFactor);
    findings.push({
      kind: "spike",
      severity: hard ? "P1" : "P2",
      summary: `Route ${s.route} traffic ${Math.round(s.smsPerMin)} SMS/min is ${base > 0 ? `${(s.smsPerMin / base).toFixed(1)}x` : "far above"} its normal ${Math.round(base)} SMS/min (possible SMS spamming)`,
      evidence: { smsPerMin: Math.round(s.smsPerMin), baselineSmsPerMin: Math.round(base), latencyMs: s.latencyMs ?? 0 },
    });
  } else {
    state.samples.push(s.smsPerMin);
    if (state.samples.length > cfg.windowSize) state.samples.splice(0, state.samples.length - cfg.windowSize);
  }
  return { next: state, findings };
}
