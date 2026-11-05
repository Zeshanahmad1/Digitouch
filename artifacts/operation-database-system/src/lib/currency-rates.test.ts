import assert from "node:assert/strict";
import test from "node:test";
import {
  DEFAULT_PROVIDER,
  PROVIDERS,
  RATE_DISCLAIMER,
  convert,
  freshness,
  freshnessText,
  formatAmount,
  isValidCode,
  loadCache,
  minorUnits,
  rateOf,
  roundTo,
  saveCache,
  type RateSet,
} from "./currency-rates.ts";

const now = Date.parse("2026-11-04T12:00:00Z");
const agoIso = (sec: number) => new Date(now - sec * 1000).toISOString();

function set(rates: Record<string, number>, fetchedAtSec: number, live = false): RateSet {
  return { provider: "erapi", rates, updatedAt: agoIso(fetchedAtSec - 30), fetchedAt: agoIso(fetchedAtSec), live };
}

test("default provider is the keyless full-coverage one and needs no key", () => {
  assert.equal(DEFAULT_PROVIDER, "erapi");
  assert.ok(!PROVIDERS.erapi.url.includes("api_key") && !PROVIDERS.frankfurter.url.includes("api_key"));
});

test("frankfurter declares historical support, erapi does not", () => {
  assert.equal(PROVIDERS.frankfurter.historical, true);
  assert.equal(PROVIDERS.erapi.historical, false);
});

test("minor units follow ISO 4217", () => {
  assert.equal(minorUnits("JPY"), 0);
  assert.equal(minorUnits("KWD"), 3);
  assert.equal(minorUnits("BHD"), 3);
  assert.equal(minorUnits("USD"), 2);
  assert.equal(minorUnits("PKR"), 2);
  assert.equal(minorUnits("jpy"), 0);
});

test("isValidCode rejects malformed codes (input is trimmed first)", () => {
  assert.equal(isValidCode("PKR"), true);
  assert.equal(isValidCode(" BTC"), true); // leading space is trimmed, code itself valid
  assert.equal(isValidCode("BTC "), true);
  assert.equal(isValidCode("A1B"), false);
  assert.equal(isValidCode("USDT"), false); // 4 letters — crypto/derivative codes rejected
  assert.equal(isValidCode(""), false);
});

test("conversion cross-rate maths: 10 USD at 280 PKR/USD and 0.9 EUR/USD", () => {
  const s = set({ USD: 1, PKR: 280, EUR: 0.9 }, 60, true);
  assert.equal(convert(10, "USD", "PKR", s), 2800);
  assert.equal(convert(10, "EUR", "PKR", s), 3111.11); // 10/0.9*280 = 3111.111... -> 3111.11
  assert.equal(rateOf("USD", "PKR", s), 280);
  assert.equal(rateOf("PKR", "USD", s), 0.003571);
});

test("conversion precision: JPY has no subunit", () => {
  const s = set({ USD: 1, JPY: 157.25 }, 60, true);
  assert.equal(convert(1, "USD", "JPY", s), 157);
  assert.equal(convert(1, "JPY", "USD", s), 0.01); // rounds into 2 decimals
});

test("positive-epsilon rounding avoids classic float artefacts", () => {
  assert.equal(roundTo(2800.005, 2), 2800.01);
  assert.equal(roundTo(1.0049999999, 2), 1.0);
});

test("conversion refuses unknown currency codes instead of inventing a rate", () => {
  const s = set({ USD: 1, PKR: 280 }, 60, true);
  assert.equal(convert(10, "USD", "BTC", s), null);
  assert.equal(convert(10, "XYZ", "USD", s), null);
  assert.equal(convert(Number.NaN, "USD", "PKR", s), null);
  assert.equal(convert(10, "USD", "PKR", null), null);
});

test("freshness: live, cached, stale and unavailable", () => {
  const fresh = set({ USD: 1, PKR: 280 }, 10, true);
  const cached = set({ USD: 1, PKR: 280 }, 600);
  const old = set({ USD: 1, PKR: 280 }, 60 * 60 * 24);
  assert.equal(freshness(fresh, true, now), "live");
  assert.equal(freshness(cached, false, now), "cached");
  assert.equal(freshness(old, false, now), "stale");
  assert.equal(freshness(undefined, false, now), "unavailable");
});

test("freshness text always tells the truth about what is shown", () => {
  const entry = { provider: "erapi" as const, rates: { USD: 1 }, updatedAt: "2026-11-04T10:00:00.000Z", fetchedAt: "2026-11-04T10:00:00.000Z", live: false };
  assert.match(freshnessText("live", { ...entry, live: true }), /Live rate/);
  assert.match(freshnessText("cached", entry), /Cached rate — last updated/);
  assert.match(freshnessText("stale", entry), /Stale cached rate/);
  assert.match(freshnessText("unavailable", undefined), /No rate available/);
});

test("disclaimer is the approved wording", () => {
  assert.match(RATE_DISCLAIMER, /Indicative exchange rates/);
  assert.match(RATE_DISCLAIMER, /bank, payment-provider or remittance/);
});

test("cache round-trips through a storage stub without saving secrets", () => {
  const store = new Map<string, string>();
  const fake = { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => { store.set(k, v); } };
  assert.deepEqual(loadCache(fake), {});
  const entry: RateSet = { provider: "erapi", rates: { USD: 1, PKR: 280 }, updatedAt: agoIso(90), fetchedAt: agoIso(60), live: true };
  saveCache(entry, fake);
  const back = loadCache(fake);
  assert.equal(back.erapi?.rates.PKR, 280);
  assert.equal(back.erapi?.provider, "erapi");
  // The stored payload is plain JSON of RateSet only — no keys or credentials exist in this module.
  assert.ok(!store.get("ops-fxrates-v1")!.toLowerCase().includes("key"));
});

test("formatAmount uses minor units", () => {
  assert.equal(formatAmount(2800, "PKR"), "2,800.00");
  assert.equal(formatAmount(157.4, "JPY"), "157");
  assert.equal(formatAmount(null, "USD"), "—");
});
