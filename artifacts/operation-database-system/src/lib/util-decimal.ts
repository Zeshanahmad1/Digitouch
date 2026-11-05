/**
 * Decimal-safe arithmetic for the Utility Center (currency, revenue, unit conversion).
 * Values are exact fractions of BigInts, so 0.1 + 0.2 is exactly 0.3 and nothing is ever rounded until it is displayed.
 * Pure and dependency-free; unit-tested.
 */
export type Dec = { n: bigint; d: bigint };

const gcd = (a: bigint, b: bigint): bigint => { a = a < 0n ? -a : a; b = b < 0n ? -b : b; while (b) [a, b] = [b, a % b]; return a || 1n; };
const norm = (n: bigint, d: bigint): Dec => {
  if (d === 0n) throw new Error("Division by zero");
  if (d < 0n) { n = -n; d = -d; }
  const g = gcd(n, d);
  return { n: n / g, d: d / g };
};

export const ZERO: Dec = { n: 0n, d: 1n };
export const ONE: Dec = { n: 1n, d: 1n };
export const int = (v: number | bigint): Dec => ({ n: BigInt(v), d: 1n });

/** Parses "1234.5", "-0.25", "1,234.50", "1e3" or "12.5%"-less plain numbers. Returns null when it is not a finite number. */
export function dec(input: unknown): Dec | null {
  const s = String(input ?? "").trim().replace(/[,_\s]/g, "");
  const m = /^([+-]?)(\d*)(?:\.(\d*))?(?:[eE]([+-]?\d{1,4}))?$/.exec(s);
  if (!m || (!m[2] && !m[3])) return null;
  const digits = (m[2] || "0") + (m[3] ?? "");
  let n = BigInt(digits);
  let d = 10n ** BigInt((m[3] ?? "").length);
  const exp = m[4] ? Number(m[4]) : 0;
  if (exp > 0) n *= 10n ** BigInt(exp); else if (exp < 0) d *= 10n ** BigInt(-exp);
  if (m[1] === "-") n = -n;
  return norm(n, d);
}

export const add = (a: Dec, b: Dec): Dec => norm(a.n * b.d + b.n * a.d, a.d * b.d);
export const sub = (a: Dec, b: Dec): Dec => norm(a.n * b.d - b.n * a.d, a.d * b.d);
export const mul = (a: Dec, b: Dec): Dec => norm(a.n * b.n, a.d * b.d);
export const div = (a: Dec, b: Dec): Dec => { if (b.n === 0n) throw new Error("Division by zero"); return norm(a.n * b.d, a.d * b.n); };
export const cmp = (a: Dec, b: Dec): -1 | 0 | 1 => { const x = a.n * b.d, y = b.n * a.d; return x < y ? -1 : x > y ? 1 : 0; };
export const isZero = (a: Dec) => a.n === 0n;
export const neg = (a: Dec): Dec => ({ n: -a.n, d: a.d });

/** Rounds half away from zero to `dp` decimals and returns a plain string such as "-1234.50" (no grouping). */
export function fixed(a: Dec, dp: number): string {
  const places = Math.min(Math.max(Math.trunc(dp), 0), 30);
  const scale = 10n ** BigInt(places);
  const neg = a.n < 0n;
  const abs = neg ? -a.n : a.n;
  let q = (abs * scale * 2n + a.d) / (a.d * 2n); // round half up on the absolute value
  const whole = q / scale;
  const frac = (q % scale).toString().padStart(places, "0");
  const out = places ? `${whole}.${frac}` : `${whole}`;
  return neg && q !== 0n ? `-${out}` : out;
}

/** Adds thousands separators to the output of fixed(). */
export function group(s: string, sep = ","): string {
  const m = /^(-?)(\d+)(\.\d+)?$/.exec(s);
  if (!m) return s;
  return `${m[1]}${m[2].replace(/\B(?=(\d{3})+(?!\d))/g, sep)}${m[3] ?? ""}`;
}

/** Display helper that trims trailing zeros but keeps at most `max` decimals. */
export function trimmed(a: Dec, max = 6): string {
  const s = fixed(a, max);
  return s.includes(".") ? s.replace(/\.?0+$/, "") || "0" : s;
}

export const toNumber = (a: Dec): number => Number(a.n) / Number(a.d);
