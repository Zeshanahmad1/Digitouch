/**
 * Unit and data converters (exact, via util-decimal). Data SIZE has two conventions and the page shows both, because
 * "GB" on a vendor sheet (1000^3) and "GiB" in an operating system (1024^3) differ by about 7%.
 */
import { add, dec, div, fixed, int, mul, sub, trimmed, type Dec } from "./util-decimal.ts";

export type Unit = { key: string; label: string; factor: Dec }; // factor = size of one unit in the group's base unit
const u = (key: string, label: string, n: bigint, d = 1n): Unit => ({ key, label, factor: { n, d } });
const P = (b: bigint, e: number) => b ** BigInt(e);

/** Base unit: bit per second. */
export const RATE_UNITS: Unit[] = [u("bps", "bps", 1n), u("kbps", "Kbps", 1000n), u("mbps", "Mbps", P(1000n, 2)), u("gbps", "Gbps", P(1000n, 3)), u("tbps", "Tbps", P(1000n, 4)),
  u("Bps", "Bytes/s (B/s)", 8n), u("KBps", "KB/s", 8000n), u("MBps", "MB/s", 8n * P(1000n, 2)), u("GBps", "GB/s", 8n * P(1000n, 3))];
/** Base unit: bit. Decimal (SI) and binary (IEC) bytes are kept apart on purpose. */
export const SIZE_UNITS: Unit[] = [u("bit", "bits", 1n), u("B", "Bytes", 8n), u("KB", "KB (1000 B)", 8000n), u("MB", "MB (1000² B)", 8n * P(1000n, 2)), u("GB", "GB (1000³ B)", 8n * P(1000n, 3)), u("TB", "TB (1000⁴ B)", 8n * P(1000n, 4)),
  u("KiB", "KiB (1024 B)", 8n * 1024n), u("MiB", "MiB (1024² B)", 8n * P(1024n, 2)), u("GiB", "GiB (1024³ B)", 8n * P(1024n, 3)), u("TiB", "TiB (1024⁴ B)", 8n * P(1024n, 4))];
/** Base unit: millisecond. */
export const TIME_UNITS: Unit[] = [u("us", "Microseconds", 1n, 1000n), u("ms", "Milliseconds", 1n), u("s", "Seconds", 1000n), u("min", "Minutes", 60_000n), u("h", "Hours", 3_600_000n), u("d", "Days", 86_400_000n), u("wk", "Weeks", 604_800_000n)];

export const GROUPS = { rate: RATE_UNITS, size: SIZE_UNITS, time: TIME_UNITS } as const;
export type Group = keyof typeof GROUPS;

export function convert(group: Group, value: string, from: string, to: string): { value: Dec; text: string } | { error: string } {
  const v = dec(value);
  if (!v) return { error: "Enter a number." };
  const list = GROUPS[group];
  const a = list.find((x) => x.key === from), b = list.find((x) => x.key === to);
  if (!a || !b) return { error: "Choose both units." };
  const out = div(mul(v, a.factor), b.factor);
  return { value: out, text: trimmed(out, 8) };
}

/** Celsius, Fahrenheit and Kelvin (exact fractions). */
export function temperature(value: string, from: "C" | "F" | "K"): { C: string; F: string; K: string } | { error: string } {
  const v = dec(value);
  if (!v) return { error: "Enter a number." };
  const k0 = { n: 27315n, d: 100n };
  const c: Dec = from === "C" ? v : from === "F" ? mul(sub(v, int(32)), { n: 5n, d: 9n }) : sub(v, k0);
  const f = add(mul(c, { n: 9n, d: 5n }), int(32));
  const k = add(c, k0);
  return { C: trimmed(c, 4), F: trimmed(f, 4), K: trimmed(k, 4) };
}

/** "Is X what percent of Y", "X% of Y", "change from X to Y", and ratio <-> percentage. */
export function percentOf(pct: string, of: string): string | null { const p = dec(pct), o = dec(of); return p && o ? trimmed(div(mul(p, o), int(100)), 8) : null; }
export function whatPercent(part: string, whole: string): string | null { const p = dec(part), w = dec(whole); if (!p || !w || w.n === 0n) return null; return trimmed(mul(div(p, w), int(100)), 6); }
export function percentChange(from: string, to: string): string | null { const a = dec(from), b = dec(to); if (!a || !b || a.n === 0n) return null; return trimmed(mul(div({ n: b.n * a.d - a.n * b.d, d: a.d * b.d }, a), int(100)), 6); }
/** 3:1 -> 75% / 25%; returns null for a 0:0 ratio. */
export function ratioToPercent(a: string, b: string): { first: string; second: string } | null {
  const x = dec(a), y = dec(b);
  if (!x || !y || x.n < 0n || y.n < 0n) return null;
  const sum = { n: x.n * y.d + y.n * x.d, d: x.d * y.d };
  if (sum.n === 0n) return null;
  return { first: trimmed(mul(div(x, sum), int(100)), 4), second: trimmed(mul(div(y, sum), int(100)), 4) };
}
export const fmt = (d: Dec, dp = 2) => fixed(d, dp);
