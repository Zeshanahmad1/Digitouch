/**
 * Exchange rates for the Currency Center. ONE provider, chosen by the Cloud Administrator (FX_PROVIDER_URL, default: the free open.er-api.com
 * daily feed, no key). There is never a silent switch to another or a paid provider. When the provider fails, the last good copy is shown
 * and clearly labelled as cached/stale; with no copy at all the person gets an honest error. Rates are indicative, not for booking.
 * Nothing here reads or changes invoices, payments or locked transaction rates.
 */
export type FxSnapshot = { provider: string; providerUrl: string; base: string; fetchedAt: number; providerUpdatedAt: string | null; rates: Record<string, string>; terms: string | null };
export type FxView = Omit<FxSnapshot, "fetchedAt"> & { fetchedAt: string; stale: boolean; staleReason: string | null; ageMinutes: number };
type Fetcher = (url: string, init?: { signal?: AbortSignal; headers?: Record<string, string> }) => Promise<{ ok: boolean; status: number; json(): Promise<unknown> }>;

export const DEFAULT_FX_URL = "https://open.er-api.com/v6/latest/USD";
const CODE = /^[A-Z]{3}$/;

/** Accepts the open.er-api.com / exchangerate-api "latest" shape. Anything else is rejected rather than guessed at. */
export function parseRates(body: unknown, url: string, now: number): FxSnapshot {
  const b = body as Record<string, any>;
  const rates = b?.rates ?? b?.conversion_rates;
  if (!rates || typeof rates !== "object" || (b.result && b.result !== "success")) throw new Error("The provider answered in an unexpected format.");
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(rates)) {
    const n = Number(v);
    if (CODE.test(k) && Number.isFinite(n) && n > 0) out[k] = String(v);
  }
  const base = String(b.base_code ?? b.base ?? "USD").toUpperCase();
  if (!CODE.test(base)) throw new Error("The provider answered in an unexpected format.");
  out[base] = out[base] ?? "1";
  if (Object.keys(out).length < 5) throw new Error("The provider returned too few currencies.");
  const host = (() => { try { return new URL(url).hostname; } catch { return "provider"; } })();
  return { provider: String(b.provider ?? host), providerUrl: url, base, fetchedAt: now, providerUpdatedAt: b.time_last_update_utc ? new Date(String(b.time_last_update_utc)).toISOString() : b.date ? new Date(String(b.date)).toISOString() : null, rates: out, terms: b.terms_of_use ? String(b.terms_of_use) : null };
}

export class FxCache {
  private snap: FxSnapshot | null = null;
  private lastError: string | null = null;
  private inflight: Promise<void> | null = null;
  private readonly opts: { url: string; ttlMs: number; staleAfterMs: number; fetcher: Fetcher; now?: () => number };
  constructor(opts: { url: string; ttlMs: number; staleAfterMs: number; fetcher: Fetcher; now?: () => number }) { this.opts = opts; }
  private now() { return (this.opts.now ?? Date.now)(); }

  private async refresh(): Promise<void> {
    const ctl = new AbortController(); const timer = setTimeout(() => ctl.abort(), 6000);
    try {
      const res = await this.opts.fetcher(this.opts.url, { signal: ctl.signal, headers: { Accept: "application/json" } });
      if (!res.ok) throw new Error(`The provider answered HTTP ${res.status}.`);
      this.snap = parseRates(await res.json(), this.opts.url, this.now());
      this.lastError = null;
    } catch (e) {
      this.lastError = e instanceof Error && e.name !== "AbortError" ? e.message : "The provider did not answer in time.";
    } finally { clearTimeout(timer); }
  }

  async get(force = false): Promise<FxView | { error: string }> {
    const fresh = this.snap && this.now() - this.snap.fetchedAt < this.opts.ttlMs;
    if (!fresh || force) { this.inflight ??= this.refresh().finally(() => { this.inflight = null; }); await this.inflight; }
    if (!this.snap) return { error: `Exchange rates are unavailable right now. ${this.lastError ?? ""}`.trim() };
    const age = this.now() - this.snap.fetchedAt;
    const failed = this.lastError !== null;
    return { ...this.snap, fetchedAt: new Date(this.snap.fetchedAt).toISOString(), ageMinutes: Math.round(age / 60000), stale: failed || age > this.opts.staleAfterMs, staleReason: failed ? `The provider could not be reached (${this.lastError}). Showing the last saved rates.` : age > this.opts.staleAfterMs ? "These rates are older than expected." : null };
  }
}

/** Historical series from a time-series provider (default: Frankfurter / ECB reference rates, which cover about 30 major currencies, not PKR). */
export const DEFAULT_HISTORY_URL = "https://api.frankfurter.dev/v1";
export async function fetchHistory(base: string, quote: string, from: string, to: string, fetcher: Fetcher, root = DEFAULT_HISTORY_URL): Promise<{ provider: string; points: { date: string; rate: string }[] } | { error: string }> {
  if (!root) return { error: "Historical rates are not enabled." };
  if (!CODE.test(base) || !CODE.test(quote) || base === quote) return { error: "Choose two different currencies." };
  if (!/^\d{4}-\d{2}-\d{2}$/.test(from) || !/^\d{4}-\d{2}-\d{2}$/.test(to) || from > to) return { error: "Choose a valid date range." };
  if ((Date.parse(to) - Date.parse(from)) / 86_400_000 > 366) return { error: "Choose a range of at most one year." };
  try {
    const res = await fetcher(`${root}/${from}..${to}?base=${base}&symbols=${quote}`, { headers: { Accept: "application/json" } });
    if (res.status === 404 || res.status === 422) return { error: `The history provider has no data for ${base}/${quote}. Its reference rates cover only some major currencies.` };
    if (!res.ok) return { error: `The history provider answered HTTP ${res.status}.` };
    const body = (await res.json()) as { rates?: Record<string, Record<string, number>> };
    const points = Object.entries(body.rates ?? {}).filter(([, r]) => Number.isFinite(r?.[quote])).map(([date, r]) => ({ date, rate: String(r[quote]) })).sort((a, b) => a.date.localeCompare(b.date));
    return points.length ? { provider: new URL(root).hostname, points } : { error: `No historical rates were returned for ${base}/${quote}.` };
  } catch { return { error: "The history provider could not be reached." }; }
}
