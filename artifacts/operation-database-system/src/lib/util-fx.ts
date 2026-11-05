/** Client helpers for the Currency Center. Rates come ONLY from the server's configured provider (no invented rates, no paid fallback). */
import { dec, div, fixed, group, mul, trimmed, type Dec } from "./util-decimal.ts";

export type FxPayload = { provider: string; providerUrl: string; base: string; fetchedAt: string; providerUpdatedAt: string | null; stale: boolean; staleReason: string | null; ageMinutes: number; rates: Record<string, string>; names?: Record<string, string>; terms: string | null };

/** Cross rate through the provider's base currency: 1 FROM = (rate[TO] / rate[FROM]) TO. Exact. */
export function crossRate(rates: Record<string, string>, from: string, to: string): Dec | null {
  const a = dec(rates[from]), b = dec(rates[to]);
  if (!a || !b || a.n === 0n) return null;
  return div(b, a);
}
export function convertMoney(rates: Record<string, string>, amount: string, from: string, to: string): { rate: Dec; value: Dec } | { error: string } {
  const amt = dec(amount);
  if (!amt) return { error: "Enter an amount." };
  const r = crossRate(rates, from, to);
  if (!r) return { error: "The provider has no rate for that pair." };
  return { rate: r, value: mul(amt, r) };
}
/** Number of decimals a currency normally uses (JPY 0, KWD 3, most 2), from the platform's own data. */
export function currencyDigits(code: string): number { try { return new Intl.NumberFormat("en", { style: "currency", currency: code }).resolvedOptions().maximumFractionDigits ?? 2; } catch { return 2; } }
export const showMoney = (d: Dec, code: string): string => group(fixed(d, currencyDigits(code)));
export const showRate = (d: Dec): string => trimmed(d, 6);
export const currencyName = (code: string, fallback?: string): string => { try { return new Intl.DisplayNames(["en"], { type: "currency" }).of(code) ?? fallback ?? code; } catch { return fallback ?? code; } };
