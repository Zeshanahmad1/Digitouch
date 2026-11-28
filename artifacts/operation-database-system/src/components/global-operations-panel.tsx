// @ts-nocheck -- panel uses generated API-client conventions like other large pages
/**
 * GLOBAL OPERATIONS PANEL — World Clock + All-Currency Money Converter + Tools.
 *
 * Reachable from the header clock button (Pakistan time always visible first).
 * Three clearly separated sections: GLOBAL TIME, GLOBAL MONEY and TOOLS.
 *
 * Rules honoured here (see the approved spec):
 *  - No fake data: clocks are real Intl maths, rates come from a real keyless
 *    provider with provider name + retrieval timestamp + freshness label.
 *  - Cached rates are always labelled cached; stale rates warn; missing rates
 *    are never invented.
 *  - This is an informational tool: it never writes to invoices, Traffic &
 *    Money, payments or any financial record.
 *  - Works offline: clocks keep ticking and the last cached rate stays usable.
 */
import { useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowLeftRight,
  Clock,
  Coins,
  Globe2,
  Info,
  Loader2,
  Moon,
  RefreshCw,
  Search,
  Sun,
  X,
  History,
  Wrench,
} from "lucide-react";
import {
  DEFAULT_CITIES,
  PK_TZ,
  SEARCHABLE_ZONES,
  businessStatus,
  convertTime,
  dayOrNight,
  diffLabel,
  isValidZone,
  minutesFromPk,
  zonedClock,
  type ClockCity,
} from "@/lib/world-time";
import {
  DEFAULT_PROVIDER,
  PROVIDERS,
  RATE_DISCLAIMER,
  convert,
  fetchHistory,
  fetchLatest,
  freshness,
  freshnessText,
  formatAmount,
  isValidCode,
  loadCache,
  rateOf,
  saveCache,
  type ProviderId,
  type RateSet,
} from "@/lib/currency-rates";
import QuickToolsTab from "@/components/quick-tools-tab";

const CLOCKS_KEY = "ops-world-clocks-v1";
const FX_PREFS_KEY = "ops-fxprefs-v1";

const cardCls = "rounded-2xl border border-border bg-card p-4 shadow-sm";
const field = "w-full rounded-lg border border-input bg-background px-3 py-2 text-sm outline-none focus:border-primary";
const chip = "inline-flex items-center gap-1 rounded-full border border-border bg-muted px-2.5 py-1 text-[11px] font-bold text-muted-foreground";
const labelCls = "text-[10px] font-extrabold uppercase tracking-[.14em] text-muted-foreground";

/** Live "now" shared by every clock on the wall, updated once per second. */
function useTickingNow() {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const t = window.setInterval(() => setNow(new Date()), 1000);
    return () => window.clearInterval(t);
  }, []);
  return now;
}

function loadUserClocks(): ClockCity[] {
  try {
    const raw = JSON.parse(localStorage.getItem(CLOCKS_KEY) || "[]");
    if (!Array.isArray(raw)) return [];
    return raw.filter((c) => c?.tz && typeof c.tz === "string" && isValidZone(String(c.tz))).slice(0, 30);
  } catch {
    return [];
  }
}

function saveUserClocks(list: ClockCity[]) {
  try { localStorage.setItem(CLOCKS_KEY, JSON.stringify(list.slice(0, 30))); } catch { /* optional */ }
}

function loadFxPrefs(): { provider: ProviderId } {
  try {
    const raw = JSON.parse(localStorage.getItem(FX_PREFS_KEY) || "{}");
    return typeof raw?.provider === "string" && raw.provider in PROVIDERS ? { provider: raw.provider } : { provider: DEFAULT_PROVIDER };
  } catch {
    return { provider: DEFAULT_PROVIDER };
  }
}

function saveFxPrefs(p: { provider: ProviderId }) {
  try { localStorage.setItem(FX_PREFS_KEY, JSON.stringify(p)); } catch { /* optional */ }
}

/** Human currency names straight from the platform Intl database (all provider codes covered, no hardcoded list). */
function currencyName(code: string): string {
  try {
    const dn = new Intl.DisplayNames(["en"], { type: "currency" });
    const n = dn.of(code.toUpperCase());
    return n && n !== code.toUpperCase() ? n : code.toUpperCase();
  } catch {
    return code.toUpperCase();
  }
}

/* ------------------------------------------------------------------ GLOBAL TIME */

function CityCard({ city, now, removable, onRemove }: { city: ClockCity; now: Date; removable?: boolean; onRemove?: () => void }) {
  const c = zonedClock(city.tz, now);
  if (!c) return null;
  const diff = minutesFromPk(city.tz, now);
  const status = businessStatus(city.tz, now);
  const dn = dayOrNight(city.tz, now);
  const statusTone = status === "OPEN" ? "text-emerald-600 dark:text-emerald-400" : status === "WEEKEND" ? "text-amber-600 dark:text-amber-400" : "text-muted-foreground";
  return (
    <div className={`${cardCls} min-w-[210px] flex-1 ${city.pinned ? "gop-pk" : ""}`} data-testid={`world-clock-${city.tz}`}>
      <div className="flex items-start justify-between gap-2">
        <div>
          <p className="text-sm font-black leading-tight">
            {city.city}
            {city.pinned && <span title="Pinned — Pakistan always remains first on the wall" className="ml-1 align-middle text-[10px] font-extrabold text-primary">PINNED</span>}
          </p>
          <p className="text-[11px] text-muted-foreground">{city.country}</p>
        </div>
        <span aria-hidden="true">{dn === "day" ? <Sun size={18} className="text-amber-500" /> : <Moon size={18} className="text-indigo-400" />}</span>
      </div>
      <p className="mt-2 font-mono text-2xl font-bold tracking-tight" style={{ fontVariantNumeric: "tabular-nums" }}>{c.time24}</p>
      <p className="text-[11px] text-muted-foreground">{c.dateShort} · {c.weekdayShort}</p>
      <div className="mt-2 flex flex-wrap gap-1.5">
        <span className={chip}>{c.zoneAbbr} · {c.zoneOffset}</span>
        <span className={chip}>{diff === 0 ? "PK reference" : diffLabel(diff)}</span>
        <span className={chip}>{status}</span>
      </div>
      <p className={`mt-1.5 text-[10px] font-bold ${statusTone}`}>Estimated business hours (Mon–Fri 09:00–17:00, not verified opening status)</p>
      {removable && (
        <button type="button" aria-label={`Remove ${city.city} from the wall`} title="Remove this city" onClick={onRemove} className="absolute -right-1.5 -top-1.5 rounded-full border border-border bg-card p-1 text-muted-foreground hover:text-destructive">
          <X size={12} />
        </button>
      )}
    </div>
  );
}

function TimeConverter() {
  const zones = useMemo(() => SEARCHABLE_ZONES.filter((z, i, arr) => arr.findIndex((x) => x.tz === z.tz && x.city === z.city) === i), []);
  const [from, setFrom] = useState(SEARCHABLE_ZONES[0]); // Islamabad
  const [to, setTo] = useState(SEARCHABLE_ZONES[3]); // New York
  const [date, setDate] = useState(() => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; });
  const [time, setTime] = useState("09:00");
  const result = useMemo(() => {
    const [hh, mm] = time.split(":").map(Number);
    return convertTime(from.tz, date, hh, mm, to.tz);
  }, [from, to, date, time]);
  return (
    <div className={cardCls}>
      <h3 className="flex items-center gap-2 text-sm font-black"><Clock size={15} className="text-primary" /> Meeting time converter</h3>
      <p className="mt-1 text-[11px] text-muted-foreground">Pick a date and local time in one city; see the exact local time in the other (DST handled by the platform time-zone database).</p>
      <div className="mt-3 grid gap-2 sm:grid-cols-2 lg:grid-cols-5">
        <select aria-label="Source city" className={field} value={from.city} onChange={(e) => setFrom(zones.find((z) => z.city === e.target.value) ?? from)}>
          {zones.map((z) => <option key={z.city + z.tz} value={z.city}>{z.city} ({z.country})</option>)}
        </select>
        <input aria-label="Date" type="date" className={field} value={date} onChange={(e) => setDate(e.target.value)} />
        <input aria-label="Time in the source city" type="time" className={field} value={time} onChange={(e) => setTime(e.target.value)} />
        <select aria-label="Destination city" className={field} value={to.city} onChange={(e) => setTo(zones.find((z) => z.city === e.target.value) ?? to)}>
          {zones.map((z) => <option key={z.city + z.tz} value={z.city}>{z.city} ({z.country})</option>)}
        </select>
        <button type="button" className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-border bg-background px-3 py-2 text-xs font-extrabold hover:bg-muted" onClick={() => { const f = from; setFrom(to); setTo(f); }} aria-label="Swap source and destination cities">
          <ArrowLeftRight size={13} /> Swap
        </button>
      </div>
      {result ? (
        <div className="mt-3 rounded-xl border border-border bg-muted/40 px-3 py-2.5 text-sm" role="status">
          <strong className="font-mono">{result.time}</strong> on <strong>{result.date}</strong> in {to.city} ({to.tz}).
          <span className="ml-1 text-[11px] text-muted-foreground">Source {from.city}: GMT{result.offsetFrom >= 0 ? "+" : ""}{(result.offsetFrom / 60).toFixed(2)} · Target {to.city}: GMT{result.offsetTo >= 0 ? "+" : ""}{(result.offsetTo / 60).toFixed(2)}</span>
        </div>
      ) : (
        <div className="mt-3 rounded-xl border border-red-500/40 bg-red-500/10 px-3 py-2 text-xs font-bold text-red-700 dark:text-red-300">That time could not be converted. Check the date, time and cities.</div>
      )}
      <div className="mt-2 flex flex-wrap gap-1.5">
        {["Asia/Karachi", "Asia/Dubai", "Europe/London", "America/New_York", "Asia/Tokyo"].map((tz) => (
          <button key={tz} type="button" className={chip} onClick={() => setTo(zones.find((z) => z.tz === tz) ?? to)}>To {tz.split("/")[1]?.replace("_", " ") ?? tz}</button>
        ))}
      </div>
    </div>
  );
}

function GlobalTimeSection() {
  const now = useTickingNow();
  const [extra, setExtra] = useState<ClockCity[]>(() => loadUserClocks());
  const [query, setQuery] = useState("");
  const wall = useMemo(() => {
    // Pakistan is always first and pinned; user cities follow (deduped).
    const seen = new Set<string>([PK_TZ]);
    const list: ClockCity[] = [DEFAULT_CITIES[0]];
    for (const c of extra) {
      if (!seen.has(c.tz + c.city)) { seen.add(c.tz + c.city); list.push(c); }
    }
    for (const c of DEFAULT_CITIES.slice(1)) {
      if (!seen.has(c.tz + c.city)) { seen.add(c.tz + c.city); list.push(c); }
    }
    return list;
  }, [extra]);
  const matches = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (q.length < 2) return [];
    return SEARCHABLE_ZONES.filter((z) => !wall.some((w) => w.city === z.city && w.tz === z.tz) && (z.city.toLowerCase().includes(q) || z.country.toLowerCase().includes(q))).slice(0, 8);
  }, [query, wall]);
  const addUser = (z: ClockCity) => {
    const next = [...loadUserClocks(), z];
    saveUserClocks(next);
    setExtra(next);
    setQuery("");
  };
  const removeUser = (z: ClockCity) => {
    const next = loadUserClocks().filter((u) => !(u.city === z.city && u.tz === z.tz));
    saveUserClocks(next);
    setExtra(next);
  };
  const utc = useMemo(() => zonedClock("UTC", now), [now]);
  const userKeys = useMemo(() => new Set(extra.map((c) => c.city + c.tz)), [extra]);
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        {wall.map((city) => (
          <div key={city.city + city.tz} className="relative flex items-center">
            <CityCard
              city={city}
              now={now}
              removable={userKeys.has(city.city + city.tz)}
              onRemove={() => removeUser(city)}
            />
          </div>
        ))}
      </div>
      <div className={cardCls}>
        <div className="flex items-center gap-2 text-[11px] font-bold text-muted-foreground">
          <Globe2 size={13} className="text-primary" />
          UTC reference: <span className="font-mono text-foreground">{utc?.time24}</span> · {utc?.dateShort}
        </div>
        <div className="relative mt-3">
          <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
          <input
            aria-label="Search cities to add to the wall"
            className={`${field} pl-9`}
            placeholder="Add a city — search by city or country…"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
          {matches.length > 0 && (
            <ul className="absolute z-10 mt-1 max-h-60 w-full overflow-auto rounded-lg border border-border bg-card p-1 shadow-lg" role="listbox" aria-label="City results">
              {matches.map((z) => (
                <li key={z.city + z.tz}>
                  <button type="button" role="option" className="flex w-full items-center justify-between rounded-md px-3 py-2 text-left text-xs hover:bg-muted" onClick={() => addUser(z)}>
                    <span>{z.city}</span>
                    <span className="text-muted-foreground">{z.country} · {z.tz}</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
          {query.trim().length >= 2 && matches.length === 0 && (
            <p className="mt-1 px-1 text-[11px] text-muted-foreground">No matching city. The panel uses a curated list of major zones; Pakistan is always pinned.</p>
          )}
        </div>
      </div>
      <TimeConverter />
    </div>
  );
}

/* ------------------------------------------------------------------ GLOBAL MONEY */

/** One currency <select>. The chosen value is always an option, even when the filter box would hide it. */
function CurrencySelect({ id, label, value, codes, popular, recent, className, onChange }: { id: string; label: string; value: string; codes: string[]; popular: string[]; recent: string[]; className: string; onChange: (code: string) => void }) {
  const seen = new Set<string>();
  const once = (list: string[]) => list.filter((c) => (seen.has(c) ? false : (seen.add(c), true)));
  const mine = once([value]);
  const fav = once(recent.filter((c) => codes.includes(c) || popular.includes(c)));
  const pop = once(popular);
  const rest = once(codes.slice(0, 400));
  const opt = (c: string) => <option key={c} value={c}>{c} — {currencyName(c)}</option>;
  return (
    <div>
      <label htmlFor={id} className={labelCls}>{label}</label>
      <select id={id} className={className} value={value} onChange={(e) => onChange(e.target.value)}>
        {mine.map(opt)}
        {fav.length > 0 && <optgroup label="Recently used">{fav.map(opt)}</optgroup>}
        {pop.length > 0 && <optgroup label="Popular">{pop.map(opt)}</optgroup>}
        <optgroup label="All provider-supported currencies">{rest.map(opt)}</optgroup>
      </select>
    </div>
  );
}

function GlobalMoneySection() {
  const prefs = useRef(loadFxPrefs());
  const [provider, setProvider] = useState<ProviderId>(prefs.current.provider);
  const [rates, setRates] = useState<RateSet | null>(null);
  const [loading, setLoading] = useState(false);
  const [refreshedJustNow, setRefreshedJustNow] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [amount, setAmount] = useState("100");
  const [from, setFrom] = useState("USD");
  const [to, setTo] = useState("PKR");
  const [swapTick, setSwapTick] = useState(0);
  const [history, setHistory] = useState<Array<{ date: string; rate: number }> | null>(null);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [historyUnavailable, setHistoryUnavailable] = useState(false);

  const cache = useMemo(() => loadCache(), []);
  const cached = cache[provider] ?? Object.values(cache)[0] as RateSet | undefined;
  const state = freshness(cached, refreshedJustNow && rates?.provider === provider);

  useEffect(() => {
    let cancelled = false;
    setRefreshedJustNow(false);
    setError(null);
    setLoading(true);
    fetchLatest(provider)
      .then((r) => {
        if (cancelled) return;
        if (r) { setRates(r); saveCache(r); }
        else setError("Live rates could not be reached. The last saved rate (labelled CACHED or STALE) is shown if there is one; press Refresh rates to retry.");
      })
      .catch(() => { if (!cancelled) setError(null); })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [provider]);

  const active = rates?.provider === provider ? rates : cached ?? null;
  const display = freshness(active, refreshedJustNow);

  const refresh = async () => {
    setLoading(true);
    setError(null);
    const r = await fetchLatest(provider);
    setLoading(false);
    if (r) { setRates(r); saveCache(r); setRefreshedJustNow(true); }
    else setError("Could not fetch rates just now. Showing the last successful cached rate (clearly labelled below) until the provider is reachable again.");
  };

  const amt = Number(amount);
  const converted = useMemo(() => {
    const n = Number(amount);
    return Number.isFinite(n) && amount.trim() !== "" ? convert(n, from, to, active) : null;
  }, [amount, from, to, active]);
  const rate = useMemo(() => rateOf(from, to, active), [from, to, active]);

  const codes = useMemo(() => Object.keys(active?.rates ?? {}).filter(isValidCode).sort(), [active]);
  const popular = useMemo(() => ["USD", "PKR", "EUR", "GBP", "AED", "SAR", "CNY", "INR", "JPY", "CAD", "AUD", "CHF", "SGD", "HKD", "TRY", "MYR", "QAR", "KWD", "BHD", "OMR"].filter((c) => codes.includes(c)), [codes]);
  const [freq, setFreq] = useState<string[]>(() => { try { return JSON.parse(localStorage.getItem("ops-fx-freq") || "[]").filter((c) => typeof c === "string"); } catch { return []; } });
  const remember = (code: string) => {
    const next = [code, ...freq.filter((f) => f !== code)].slice(0, 8);
    setFreq(next);
    try { localStorage.setItem("ops-fx-freq", JSON.stringify(next)); } catch { /* optional */ }
  };

  const [search, setSearch] = useState("");
  const filteredCodes = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return codes;
    return codes.filter((c) => c.toLowerCase().includes(q) || currencyName(c).toLowerCase().includes(q));
  }, [codes, search]);

  const swap = () => { setFrom(to); setTo(from); setHistory(null); setHistoryUnavailable(false); };
  const reset = () => { setAmount("100"); setFrom("USD"); setTo("PKR"); setHistory(null); setHistoryUnavailable(false); };

  useEffect(() => {
    let cancelled = false;
    setHistory(null);
    setHistoryUnavailable(false);
    if (from === to) return;
    if (!PROVIDERS[provider].historical) { setHistoryUnavailable(true); return; }
    setHistoryLoading(true);
    fetchHistory(provider, from, to)
      .then((pts) => { if (!cancelled) { if (pts && pts.length) setHistory(pts); else setHistoryUnavailable(true); } })
      .catch(() => { if (!cancelled) setHistoryUnavailable(true); })
      .finally(() => { if (!cancelled) setHistoryLoading(false); });
    return () => { cancelled = true; };
  }, [from, to, provider]);

  const selectCls = `${field}`;
  return (
    <div className="space-y-3">
      <div className={cardCls}>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="flex items-center gap-2 text-sm font-black"><Coins size={15} className="text-primary" /> All-currency converter</h3>
          <button type="button" onClick={refresh} disabled={loading} className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-background px-3 py-2 text-xs font-extrabold hover:bg-muted disabled:opacity-50" aria-label="Refresh rates now">
            {loading ? <Loader2 size={13} className="animate-spin" /> : <RefreshCw size={13} />} Refresh rates
          </button>
        </div>

        <div className="mt-3 grid items-end gap-2 sm:grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)_auto_minmax(0,1.4fr)]">
          <div>
            <label htmlFor="fx-amount" className={labelCls}>Amount</label>
            <input id="fx-amount" className={selectCls} inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value.replace(/[^0-9.,]/g, "").replace(",", "."))} placeholder="100" />
          </div>
          <CurrencySelect id="fx-from" label="From" value={from} codes={filteredCodes} popular={popular} recent={freq} className={selectCls} onChange={(c) => { setFrom(c); remember(c); setHistory(null); }} />
          <div className="flex justify-center sm:pb-1">
            <button type="button" onClick={swap} className="rounded-full border border-border bg-background p-2.5 hover:bg-muted" aria-label="Swap the currencies" title="Swap currencies" data-testid="fx-swap">
              <ArrowLeftRight size={14} />
            </button>
          </div>
          <CurrencySelect id="fx-to" label="To" value={to} codes={filteredCodes} popular={popular} recent={freq} className={selectCls} onChange={(c) => { setTo(c); remember(c); setHistory(null); }} />
        </div>
        <input aria-label="Search currencies" className={`${field} mt-2`} placeholder="Filter the From / To lists: type a code or name (e.g. riyal, GBP)…" value={search} onChange={(e) => setSearch(e.target.value)} />

        <div className="mt-3 rounded-xl border border-primary/25 bg-primary/5 px-4 py-3" role="status" aria-live="polite" data-testid="fx-result">
          {converted !== null ? (
            <>
              <p className="text-[11px] font-extrabold uppercase tracking-[.14em] text-muted-foreground">{amount || "0"} {from} equals</p>
              <p className="font-mono text-3xl font-black tracking-tight" style={{ fontVariantNumeric: "tabular-nums" }}>{formatAmount(converted, to)} <span className="text-base font-bold text-muted-foreground">{to}</span></p>
              <p className="mt-1 text-xs text-muted-foreground" data-testid="fx-rate">
                1 {from} = <strong>{rate ?? "—"}</strong> {to} · {PROVIDERS[active?.provider ?? provider].label}
              </p>
              <p className="mt-1 text-[11px] font-bold" data-testid="fx-freshness" style={{ color: display === "live" ? "#15803d" : display === "stale" ? "#b45309" : undefined }}>
                {display === "live" ? "● LIVE" : display === "cached" ? "◐ CACHED" : display === "stale" ? "⚠ STALE" : "○ UNAVAILABLE"} · {freshnessText(display, active)}
              </p>
              {display === "stale" && <p className="mt-1 rounded-lg bg-amber-500/10 px-2 py-1 text-[11px] font-bold text-amber-700 dark:text-amber-300">Warning: this rate is old. Press “Refresh rates” and verify against your bank before any financial decision.</p>}
            </>
          ) : (
            <p className="text-sm text-muted-foreground">Enter an amount to convert{active ? "." : " — waiting for the first successful rate fetch."}</p>
          )}
        </div>

        <div className="mt-2 flex flex-wrap items-center gap-1.5">
          {freq.map((c) => <button key={c} type="button" className={chip} onClick={() => { setTo(c); setHistory(null); }}>{c}</button>)}
          <button type="button" className={`${chip} text-primary`} onClick={reset}>Reset to PKR default (USD → PKR)</button>
        </div>

        {error && (
          <div role="alert" className="mt-2 rounded-xl border border-red-500/40 bg-red-500/10 px-3 py-2 text-xs font-semibold text-red-700 dark:text-red-300">{error}</div>
        )}
        <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-border pt-2.5">
          <label className="flex items-center gap-2 text-[11px] font-bold text-muted-foreground" htmlFor="fx-provider">
            Rate provider
            <select id="fx-provider" className="rounded-lg border border-input bg-background px-2 py-1 text-[11px] font-bold" value={provider} onChange={(e) => { const id = e.target.value as ProviderId; setProvider(id); saveFxPrefs({ provider: id }); setRates(null); setHistory(null); }}>
              {Object.values(PROVIDERS).map((p) => <option key={p.id} value={p.id}>{p.label}{p.historical ? " · history" : " · latest only"}</option>)}
            </select>
          </label>
          <span className="text-[11px] text-muted-foreground">Note: informational only — never changes invoices, Traffic &amp; Money records or locked transaction rates.</span>
        </div>
      </div>

      <div className={cardCls}>
        <h3 className="flex items-center gap-2 text-sm font-black"><History size={15} className="text-primary" /> Rate history &amp; trend {from} → {to}</h3>
        {historyLoading && <p className="mt-2 flex items-center gap-2 text-xs text-muted-foreground"><Loader2 size={13} className="animate-spin" /> Fetching the 90-day series…</p>}
        {!historyLoading && history && history.length > 1 && (
          <SmallSparkline points={history} />
        )}
        {!historyLoading && history && history.length <= 1 && <p className="mt-2 text-xs text-muted-foreground">Not enough history points for a trend.</p>}
        {!historyLoading && historyUnavailable && (
          <p className="mt-2 text-xs text-muted-foreground">Historical rates are not available from the selected provider (this provider publishes only the latest table). Trend unavailable — no history is invented.</p>
        )}
      </div>

      <div className={`flex items-start gap-2 rounded-xl border border-border bg-muted/40 px-3 py-2.5 text-[11px] text-muted-foreground ${cardCls}`}>
        <Info size={13} className="mt-0.5 shrink-0" aria-hidden="true" />
        <div>
          <p className="font-bold text-foreground">{RATE_DISCLAIMER}</p>
          <p className="mt-1">Supported currencies load dynamically from the selected provider ({codes.length} available right now). Rates update automatically when this panel opens, based on the provider's own publication schedule; manual refresh is always available. Exchange-rate maths uses ISO 4217 minor-unit precision (e.g. JPY has 0 decimals, KWD has 3).</p>
        </div>
      </div>
    </div>
  );
}

/** Lightweight inline SVG sparkline for provider history (oldest → newest). */
function SmallSparkline({ points }: { points: Array<{ date: string; rate: number }> }) {
  const w = 640;
  const h = 120;
  const rates = points.map((p) => p.rate);
  const min = Math.min(...rates);
  const max = Math.max(...rates);
  const span = max - min || max || 1;
  const x = (i: number) => (i / (points.length - 1)) * (w - 8) + 4;
  const y = (r: number) => h - 6 - ((r - min) / span) * (h - 16);
  const path = points.map((p, i) => `${i ? "L" : "M"}${x(i).toFixed(1)},${y(p.rate).toFixed(1)}`).join(" ");
  const first = rates[0];
  const last = rates[rates.length - 1];
  const pct = first ? ((last - first) / first) * 100 : 0;
  return (
    <div className="mt-2">
      <svg viewBox={`0 0 ${w} ${h}`} className="w-full" role="img" aria-label={`90-day ${points[0]?.date} to ${points[points.length - 1]?.date}: from ${first} to ${last}`}>
        <path d={path} fill="none" stroke="currentColor" strokeWidth="2" className="text-primary" />
      </svg>
      <p className="mt-1 text-[11px] font-bold text-muted-foreground">
        {points[0]?.date} → {points[points.length - 1]?.date} · {first} → {last} ({pct >= 0 ? "+" : ""}{pct.toFixed(2)}% of start)
      </p>
      <p className="text-[10px] text-muted-foreground">Annualized extrapolation / long-term forecast is out of scope — history only. Historical date lookup is provided by the provider directly.</p>
    </div>
  );
}

/* ------------------------------------------------------------------ PANEL SHELL */

const TABS = [
  { id: "time", label: "GLOBAL TIME", Icon: Clock },
  { id: "money", label: "GLOBAL MONEY", Icon: Coins },
  { id: "tools", label: "TOOLS", Icon: Wrench },
] as const;
type TabId = (typeof TABS)[number]["id"];
const TAB_KEY = "ops-global-tab-v1";
function loadTab(): TabId {
  try { const v = localStorage.getItem(TAB_KEY); return TABS.some((t) => t.id === v) ? (v as TabId) : "time"; } catch { return "time"; }
}

export default function GlobalOperationsPanel({ open, onClose }: { open: boolean; onClose: () => void }) {
  const [tab, setTab] = useState<TabId>(loadTab);
  const dialogRef = useRef<HTMLDivElement>(null);
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  const pick = (id: TabId) => { setTab(id); try { localStorage.setItem(TAB_KEY, id); } catch { /* optional */ } };
  const onTabKey = (e: React.KeyboardEvent, id: TabId) => {
    const i = TABS.findIndex((t) => t.id === id);
    const next = e.key === "ArrowRight" ? TABS[(i + 1) % TABS.length] : e.key === "ArrowLeft" ? TABS[(i + TABS.length - 1) % TABS.length] : e.key === "Home" ? TABS[0] : e.key === "End" ? TABS[TABS.length - 1] : null;
    if (!next) return;
    e.preventDefault();
    pick(next.id);
    window.setTimeout(() => document.getElementById(`gop-tab-${next.id}`)?.focus(), 0);
  };
  useEffect(() => {
    if (!open) return;
    const before = document.activeElement as HTMLElement | null;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") { closeRef.current(); return; }
      if (e.key !== "Tab" || !dialogRef.current) return;
      // Keep keyboard focus inside the dialog.
      const items = [...dialogRef.current.querySelectorAll<HTMLElement>("button, [href], input, select, textarea, [tabindex]:not([tabindex='-1'])")].filter((el) => !el.hasAttribute("disabled") && el.offsetParent !== null);
      if (!items.length) return;
      const first = items[0], last = items[items.length - 1];
      if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
    };
    window.addEventListener("keydown", onKey);
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    window.setTimeout(() => document.getElementById(`gop-tab-${tab}`)?.focus(), 0);
    return () => { window.removeEventListener("keydown", onKey); document.body.style.overflow = prevOverflow; before?.focus?.(); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);
  if (!open) return null;
  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Global operations panel — world clock, money converter and quick tools"
      className="fixed inset-0 z-[100] flex items-start justify-center overflow-auto bg-black/40 p-0 sm:p-4 sm:pt-[6vh]"
      onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}
    >
      <div ref={dialogRef} className="min-h-full w-full max-w-4xl overflow-hidden border-border bg-card shadow-2xl sm:min-h-0 sm:rounded-2xl sm:border">
        <header className="flex items-center justify-between gap-2 px-4 py-3">
          <div className="gop-head"><span className="gop-badge" aria-hidden="true"><Globe2 size={19} /></span><div>
            <h2 className="text-sm font-black tracking-tight">Global Operations &amp; Tools</h2>
            <p className="text-[11px] text-muted-foreground">Pakistan time first · real exchange-rate providers only · browser tools · no financial records are modified</p>
          </div></div>
          <button type="button" aria-label="Close global operations panel" onClick={onClose} className="rounded-lg border border-border p-1.5 hover:bg-muted"><X size={14} /></button>
        </header>
        <div className="gop-tabs" role="tablist" aria-label="Global operations sections">
          {TABS.map(({ id, label, Icon }) => (
            <button
              key={id}
              type="button"
              role="tab"
              id={`gop-tab-${id}`}
              aria-selected={tab === id}
              aria-controls="gop-body"
              tabIndex={tab === id ? 0 : -1}
              onClick={() => pick(id)}
              onKeyDown={(e) => onTabKey(e, id)}
              className="gop-tab"
            >
              <Icon size={13} aria-hidden="true" /> {label}
            </button>
          ))}
        </div>
        <div id="gop-body" role="tabpanel" aria-labelledby={`gop-tab-${tab}`} className="max-h-[calc(100vh-9rem)] overflow-auto p-3 sm:max-h-[78vh] sm:p-4">{tab === "time" ? <GlobalTimeSection /> : tab === "money" ? <GlobalMoneySection /> : <QuickToolsTab />}</div>
      </div>
    </div>
  );
}

/** Compact live header clock: Pakistan first, clicking opens the panel. */
export function HeaderGlobalClock({ onOpen }: { onOpen: () => void }) {
  const now = useTickingNow();
  const pk = zonedClock(PK_TZ, now);
  if (!pk) return null;
  return (
    <button
      type="button"
      onClick={onOpen}
      className="sb-time sb-time-pk text-left"
      aria-label={`Pakistan time ${pk.time24}. Open the world clock and money converter`}
      title="Pakistan Time (PKT, UTC+05:00) — click for the world clock & money converter"
      data-testid="header-pk-clock"
    >
      <Globe2 size={16} className="sb-time-icon" aria-hidden="true" />
      <span className="sb-time-text">
        <small>PKT · {pk.dateShort} · {pk.weekdayShort}</small>
        <strong style={{ fontVariantNumeric: "tabular-nums" }}>{pk.time24}</strong>
      </span>
    </button>
  );
}

/* The header previously showed only the device-local time. The new
 * HeaderGlobalClock keeps Pakistan time (PKT, UTC+05:00) permanently visible
 * and opens this panel. The old LOCAL TIME widget is replaced, not removed
 * from the app: device-local time remains available in the sidebar profile
 * card and on the wall through the browser's own locale. */
