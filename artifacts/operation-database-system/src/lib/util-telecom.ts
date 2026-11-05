/**
 * Telecom calculators: SMS segmenting (GSM-7 / UCS-2), TPS, delivery rate, traffic volume, revenue, vendor rate comparison, bandwidth.
 * These are CALCULATORS for quick checks. The Traffic & Money billing engine remains the only source of billed figures.
 */
import { add, cmp, dec, div, fixed, int, mul, sub, trimmed, type Dec } from "./util-decimal.ts";

/** GSM 03.38 basic character set. */
const GSM_BASIC = "@£$¥èéùìòÇ\nØø\rÅåΔ_ΦΓΛΩΠΨΣΘΞ\u001bÆæßÉ !\"#¤%&'()*+,-./0123456789:;<=>?¡ABCDEFGHIJKLMNOPQRSTUVWXYZÄÖÑÜ§¿abcdefghijklmnopqrstuvwxyzäöñüà";
/** Extension table: each of these costs two septets (escape + character). */
const GSM_EXT = "\f^{}\\[~]|€";
const BASIC = new Set(GSM_BASIC.split(""));
const EXT = new Set(GSM_EXT.split(""));

export type SmsResult = { encoding: "GSM-7" | "UCS-2"; characters: number; units: number; segments: number; perSegment: number; remaining: number; nonGsm: string[]; note: string };

export function smsSegments(text: string): SmsResult {
  const chars = Array.from(text ?? "");
  const nonGsm = Array.from(new Set(chars.filter((c) => !BASIC.has(c) && !EXT.has(c))));
  if (!nonGsm.length) {
    const units = chars.reduce((n, c) => n + (EXT.has(c) ? 2 : 1), 0);
    const single = units <= 160;
    const segments = units === 0 ? 0 : single ? 1 : Math.ceil(units / 153);
    const per = single ? 160 : 153;
    return { encoding: "GSM-7", characters: chars.length, units, segments, perSegment: per, remaining: segments === 0 ? 160 : segments * per - units, nonGsm: [], note: "GSM-7: 160 characters in one message, 153 per part when concatenated. { } [ ] ~ \\ ^ | € count as 2." };
  }
  // UCS-2 counts UTF-16 code units (an emoji is 2).
  const units = chars.reduce((n, c) => n + (c.codePointAt(0)! > 0xffff ? 2 : 1), 0);
  const single = units <= 70;
  const segments = single ? 1 : Math.ceil(units / 67);
  const per = single ? 70 : 67;
  return { encoding: "UCS-2", characters: chars.length, units, segments, perSegment: per, remaining: segments * per - units, nonGsm, note: "One character outside GSM-7 switches the whole message to UCS-2: 70 characters in one message, 67 per part." };
}

/** Transactions per second from a count over a period (seconds). */
export function tps(count: string, seconds: string): string | null { const c = dec(count), s = dec(seconds); return c && s && s.n > 0n ? trimmed(div(c, s), 4) : null; }
export function countFromTps(rate: string, seconds: string): string | null { const r = dec(rate), s = dec(seconds); return r && s ? trimmed(mul(r, s), 2) : null; }

export function deliveryStats(submitted: string, delivered: string, failed: string) {
  const s = dec(submitted), d = dec(delivered), f = dec(failed);
  if (!s || !d || !f || s.n <= 0n || d.n < 0n || f.n < 0n) return { error: "Enter submitted, delivered and failed counts (zero or more; submitted above zero)." } as const;
  if (cmp(add(d, f), s) > 0) return { error: "Delivered plus failed cannot be more than submitted." } as const;
  const pending = sub(s, add(d, f));
  const pct = (x: Dec) => trimmed(mul(div(x, s), int(100)), 2);
  const finished = add(d, f);
  return {
    deliveryRate: pct(d), failureRate: pct(f), pendingRate: pct(pending), pending: trimmed(pending, 0),
    successToFailRatio: f.n === 0n ? "no failures" : `${trimmed(div(d, f), 2)} : 1`,
    // Rate among messages that have a final status: the number that matters when many are still pending.
    deliveryOfFinal: finished.n === 0n ? null : trimmed(mul(div(d, finished), int(100)), 2),
  } as const;
}

/** Volume per day/month from a steady rate. */
export function trafficVolume(perSecond: string, hoursPerDay = "24", days = "30") {
  const r = dec(perSecond), h = dec(hoursPerDay), d = dec(days);
  if (!r || !h || !d || r.n < 0n || h.n < 0n || d.n < 0n || cmp(h, int(24)) > 0) return { error: "Enter a rate, hours per day (0 to 24) and a number of days." } as const;
  const perDay = mul(mul(r, h), int(3600));
  return { perHour: trimmed(mul(r, int(3600)), 0), perDay: trimmed(perDay, 0), perPeriod: trimmed(mul(perDay, d), 0) } as const;
}

/** Revenue and margin estimate. Prices are per message in any currency; this does not touch billing records. */
export function revenueEstimate(messages: string, sellRate: string, costRate: string, deliveredPct = "100") {
  const m = dec(messages), s = dec(sellRate), c = dec(costRate), p = dec(deliveredPct);
  if (!m || !s || !c || !p || m.n < 0n || s.n < 0n || c.n < 0n || p.n < 0n || cmp(p, int(100)) > 0) return { error: "Enter messages, sell rate, cost rate and a delivered percentage between 0 and 100." } as const;
  const billable = div(mul(m, p), int(100));
  const revenue = mul(billable, s), cost = mul(m, c), profit = sub(revenue, cost);
  return { billable: trimmed(billable, 0), revenue: fixed(revenue, 4), cost: fixed(cost, 4), profit: fixed(profit, 4), marginPct: revenue.n === 0n ? null : trimmed(mul(div(profit, revenue), int(100)), 2),
    note: "Cost is assumed on all submitted messages and revenue on delivered ones. Check your contract's billing basis." } as const;
}

export type VendorRate = { name: string; rate: string; currency: string };
/** Cheapest first; vendors in different currencies are NOT mixed, they are listed per currency. */
export function compareVendors(rates: VendorRate[], volume: string) {
  const v = dec(volume);
  const rows = rates.map((r) => ({ ...r, d: dec(r.rate) })).filter((r) => r.name.trim() && r.d && r.d.n >= 0n);
  if (!v || v.n < 0n || !rows.length) return { error: "Enter a volume and at least one vendor with a rate." } as const;
  const byCur = new Map<string, typeof rows>();
  for (const r of rows) { const k = r.currency.trim().toUpperCase() || "—"; byCur.set(k, [...(byCur.get(k) ?? []), r]); }
  return {
    groups: [...byCur.entries()].map(([currency, list]) => {
      const sorted = [...list].sort((a, b) => cmp(a.d!, b.d!));
      const best = sorted[0].d!;
      return { currency, rows: sorted.map((r, i) => ({ name: r.name.trim(), rate: trimmed(r.d!, 6), total: fixed(mul(r.d!, v), 2), extraVsBest: i === 0 ? "—" : fixed(mul(sub(r.d!, best), v), 2), best: i === 0 })) };
    }),
  } as const;
}

/** Bandwidth needed for a message rate, and how long a file takes on a link. Protocol overhead is NOT included (stated in the UI). */
export function bandwidthForMessages(perSecond: string, bytesPerMessage: string) {
  const r = dec(perSecond), b = dec(bytesPerMessage);
  if (!r || !b || r.n < 0n || b.n < 0n) return null;
  const bps = mul(mul(r, b), int(8));
  return { kbps: trimmed(div(bps, int(1000)), 3), mbps: trimmed(div(bps, int(1_000_000)), 4) };
}
export function transferSeconds(sizeValue: string, sizeUnitBits: Dec, mbps: string) {
  const s = dec(sizeValue), l = dec(mbps);
  if (!s || !l || s.n < 0n || l.n <= 0n) return null;
  return trimmed(div(mul(s, sizeUnitBits), mul(l, int(1_000_000))), 3);
}
