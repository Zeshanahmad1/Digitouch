/**
 * Global Money Converter — exchange-rate engine.
 *
 * Real providers only. No invented, estimated or fake rates, ever.
 *
 * Providers (Platform Owner configurable; no key or a free key required):
 *  - "erapi"      open.er-api.com   — keyless, ~160 ISO 4217 fiat currencies,
 *                                     no historical series.
 *  - "frankfurter" api.frankfurter.dev — keyless ECB reference (~30 majors),
 *                                     historical series supported.
 *
 * Displayed data always carries: provider name, retrieval timestamp, and a
 * freshness state ("live", "cached", "stale", "unavailable"). Existing finance
 * records are NEVER touched by this module — it is an informational tool.
 */

export const PROVIDERS = {
  erapi: {
    id: "erapi",
    label: "open.er-api.com (Exchangerate.host API)",
    url: "https://open.er-api.com/v6/latest/USD",
    historical: false,
  },
  frankfurter: {
    id: "frankfurter",
    label: "api.frankfurter.dev (European Central Bank)",
    url: "https://api.frankfurter.dev/v1/latest?base=USD",
    historical: true,
  },
} as const;

export type ProviderId = keyof typeof PROVIDERS;
export const DEFAULT_PROVIDER: ProviderId = "erapi";

/** Indicative-rate disclaimer, shown verbatim by the panel. */
export const RATE_DISCLAIMER =
  "Indicative exchange rates are for reference. Actual bank, payment-provider or remittance rates may differ due to fees, spreads and settlement timing.";

export type RateSet = {
  provider: ProviderId;
  /** All rates quoted per 1 USD (the internal comparison base). */
  rates: Record<string, number>;
  /** Provider-reported retrieval timestamp (ISO), if given. */
  updatedAt: string | null;
  /** When OUR cache stored it (ISO). */
  fetchedAt: string;
  /** true = straight from the provider just now; false = served from cache. */
  live: boolean;
};

export type Freshness = "live" | "cached" | "stale" | "unavailable";

/* ------------------------------------------------------------------ caching */

const CACHE_KEY = "ops-fxrates-v1";
const CACHE_MAX_AGE_SEC = 60 * 60 * 6; // six hours before a rate is shown stale

type CacheShape = Partial<Record<ProviderId, RateSet>>;

export function loadCache(storage: Pick<Storage, "getItem" | "setItem"> | null = tryStorage()): CacheShape {
  if (!storage) return {};
  try {
    const raw = storage.getItem(CACHE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as CacheShape;
    return parsed && typeof parsed === "object" ? parsed : {};
  } catch {
    return {};
  }
}

export function saveCache(entry: RateSet, storage: Pick<Storage, "getItem" | "setItem"> | null = tryStorage()): void {
  if (!storage) return;
  try {
    const all = loadCache(storage);
    all[entry.provider] = entry;
    storage.setItem(CACHE_KEY, JSON.stringify(all));
  } catch { /* storage unavailable — rates stay in memory only */ }
}

function tryStorage(): Pick<Storage, "getItem" | "setItem"> | null {
  try {
    if (typeof localStorage === "undefined") return null;
    return localStorage;
  } catch {
    return null;
  }
}

/** Age of a cached RateSet in seconds (Infinity when unknown). */
export function cacheAgeSec(entry: RateSet | undefined, now = Date.now()): number {
  if (!entry?.fetchedAt) return Infinity;
  const t = Date.parse(entry.fetchedAt);
  return Number.isNaN(t) ? Infinity : Math.max(0, (now - t) / 1000);
}

/**
 * Freshness state for display.
 * - "live" just fetched
 * - "cached" recent cache, still served
 * - "stale" older than CACHE_MAX_AGE_SEC — UI must warn
 * - "unavailable" nothing at all
 */
export function freshness(entry: RateSet | undefined, live: boolean, now = Date.now()): Freshness {
  if (!entry || !entry.rates || !Object.keys(entry.rates).length) return "unavailable";
  if (live) return "live";
  return cacheAgeSec(entry, now) <= CACHE_MAX_AGE_SEC ? "cached" : "stale";
}

/* --------------------------------------------------------------- validation */

const MINOR_UNITS: Record<string, number> = {
  // ISO 4217 minor units that are not 2.
  BHD: 3, IQD: 3, JOD: 3, KWD: 3, LYD: 3, OMR: 3, TND: 3,
  BIF: 0, CLP: 0, DJF: 0, GNF: 0, ISK: 0, JPY: 0, KMF: 0, KRW: 0,
  PYG: 0, RWF: 0, UGX: 0, UYW: 0, VND: 0, VUV: 0, XAF: 0, XOF: 0, XPF: 0,
};

/** Correct ISO 4217 minor-unit decimals for a currency code. */
export function minorUnits(code: string): number {
  return MINOR_UNITS[code.trim().toUpperCase()] ?? 2;
}

/** Reasonable ISO 4217 shape (no sign, 3 letters, no digits). */
export function isValidCode(code: string): boolean {
  return /^[a-zA-Z]{3}$/.test(code.trim());
}

/* ---------------------------------------------------------------- providers */

type ProviderRaw = { rates: Record<string, number>; updatedAt: string | null };

function parseErapi(json: unknown): ProviderRaw | null {
  const d = json as { result?: string; rates?: Record<string, number>; time_last_update_unix?: number };
  if (d?.result !== "success" || !d.rates || typeof d.rates !== "object") return null;
  return {
    rates: d.rates,
    updatedAt: typeof d.time_last_update_unix === "number" ? new Date(d.time_last_update_unix * 1000).toISOString() : null,
  };
}

function parseFrankfurter(json: unknown): ProviderRaw | null {
  const d = json as { rates?: Record<string, number>; date?: string };
  if (!d?.rates || typeof d.rates !== "object") return null;
  return { rates: { USD: 1, ...d.rates }, updatedAt: d.date ? `${d.date}T12:00:00Z` : null };
}

/** Fetch one provider's latest table. Never throws; null on any failure. */
export async function fetchLatest(provider: ProviderId, timeoutMs = 10_000): Promise<RateSet | null> {
  const spec = PROVIDERS[provider];
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(spec.url, { signal: controller.signal, headers: { accept: "application/json" } });
    if (!res.ok) return null;
    const json = await res.json();
    const parsed = provider === "erapi" ? parseErapi(json) : parseFrankfurter(json);
    if (!parsed) return null;
    return {
      provider,
      rates: parsed.rates,
      updatedAt: parsed.updatedAt,
      fetchedAt: new Date().toISOString(),
      live: true,
    };
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Fetch historical series for one currency pair when the provider supports it
 * (frankfurter only). Returns points oldest-first; null when unsupported / empty.
 * Never invents history.
 */
export async function fetchHistory(provider: ProviderId, from: string, to: string, days = 90, timeoutMs = 10_000): Promise<Array<{ date: string; rate: number }> | null> {
  if (!PROVIDERS[provider].historical || !isValidCode(from) || !isValidCode(to)) return null;
  const start = new Date(Date.now() - days * 86_400_000).toISOString().slice(0, 10);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(`https://api.frankfurter.dev/v1/${start}?base=${from.toUpperCase()}&symbols=${to.toUpperCase()}`, { signal: controller.signal, headers: { accept: "application/json" } });
    if (!res.ok) return null;
    const json = await res.json() as { rates?: Record<string, Record<string, number>> };
    if (!json || !json.rates) return null;
    const points = Object.entries(json.rates)
      .map(([date, row]) => ({ date, rate: row?.[to.toUpperCase()] ?? Number.NaN }))
      .filter((p) => Number.isFinite(p.rate))
      .sort((a, b) => a.date.localeCompare(b.date));
    return points.length ? points : null;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

/* --------------------------------------------------------------- conversion */

/**
 * Decimal-safe conversion using the internal USD comparison base.
 * Rounds with correct ISO minor units. Returns null when either currency is
 * missing — never approximates by inventing a rate.
 */
export function convert(amount: number, from: string, to: string, set: RateSet | null | undefined): number | null {
  if (set == null || typeof amount !== "number" || !Number.isFinite(amount) || !isValidCode(from) || !isValidCode(to)) return null;
  const f = from.trim().toUpperCase();
  const t = to.trim().toUpperCase();
  const rf = set.rates[f];
  const rt = set.rates[t];
  if (typeof rf !== "number" || typeof rt !== "number" || !Number.isFinite(rf) || rf <= 0 || !Number.isFinite(rt) || rt <= 0) return null;
  const value = (amount / rf) * rt;
  if (!Number.isFinite(value)) return null;
  return roundTo(value, minorUnits(t));
}

/** Straight rate "1 from = X to", decimal-safe for display. Round-trip safe to 6 decimals. */
export function rateOf(from: string, to: string, set: RateSet | null | undefined): number | null {
  if (set == null || !isValidCode(from) || !isValidCode(to)) return null;
  const f = from.trim().toUpperCase();
  const t = to.trim().toUpperCase();
  const rf = set.rates[f];
  const rt = set.rates[t];
  if (typeof rf !== "number" || typeof rt !== "number" || !Number.isFinite(rf) || rf <= 0 || !Number.isFinite(rt) || rt <= 0) return null;
  const value = rt / rf;
  if (!Number.isFinite(value)) return null;
  if (value === 0 || Math.abs(value) >= 0.0001) return roundTo(value, 6);
  // Very small rates keep 8 decimals so the number is not shown as zero.
  return roundTo(value, 8);
}

export function roundTo(value: number, units: number): number {
  const factor = 10 ** units;
  return Math.round((value + Number.EPSILON) * factor) / factor;
}

/** Format a converted amount with its minor-unit precision. */
export function formatAmount(value: number | null, code: string): string {
  if (value === null || !Number.isFinite(value)) return "—";
  return value.toLocaleString("en-US", { minimumFractionDigits: minorUnits(code), maximumFractionDigits: minorUnits(code) });
}

/** The human-readable update line shown with every conversion. */
export function freshnessText(state: Freshness, entry: RateSet | undefined): string {
  const when = entry?.updatedAt ?? entry?.fetchedAt ?? null;
  const shown = when && !Number.isNaN(Date.parse(when))
    ? new Date(when).toLocaleString([], { dateStyle: "medium", timeStyle: "short" })
    : null;
  switch (state) {
    case "live":
      return shown ? `Live rate — updated ${shown}` : "Live rate";
    case "cached":
      return shown ? `Cached rate — last updated ${shown}` : "Cached rate";
    case "stale":
      return shown ? `Stale cached rate (older than ${Math.round(CACHE_MAX_AGE_SEC / 3600)}h) — last updated ${shown}` : "Stale cached rate";
    case "unavailable":
      return "No rate available — the provider could not be reached and nothing is cached.";
  }
}
