/**
 * Billing 2.0 (Phase 1): traffic x rates = invoices, payments, aging, credit control and margin leakage.
 * Pure functions. Money uses integer micro-units for rates and 2-decimal rounding per line (half up), so totals always add up.
 * Builds on billing-core.ts (which is NOT changed): CarrierProfile, ClientRate, VendorRate, priceFromCost.
 */
import { priceFromCost, round2, toMicro } from "./billing-core";
import type { CarrierProfile, ClientRate, VendorRate } from "./billing-core";
import { countryOf, dayOf, inRange } from "./traffic-core";
import type { TrafficBucket } from "./traffic-core";

export type BillOn = "delivered" | "submitted";
export const BILL_ON: readonly BillOn[] = ["delivered", "submitted"];

/** One price that is valid from a day onwards (the history of a rate, and the future change in a rate notice). */
export interface RateEntry { client_id: string; mcc_mnc: string; rate: number; effective_from: string }

export interface InvoiceLine { mcc_mnc: string; country: string; rate: number; qty: number; amount: number; unrated?: boolean }
export interface Payment { id: string; date: string; amount: number; ref: string; by: string }
export interface CreditNote { id: string; date: string; amount: number; reason: string; by: string }
export type InvoiceStatus = "draft" | "issued" | "void";
export interface Invoice {
  number: string;
  client_id: string;
  client_name: string;
  period_from: string;
  period_to: string;
  currency: string;
  base_currency: string;
  fx: number; // 1 base currency = fx invoice currency
  vat_pct: number;
  reverse_charge: boolean;
  bill_on: BillOn;
  lines: InvoiceLine[];
  subtotal: number;
  vat: number;
  total: number;
  status: InvoiceStatus;
  created_at: string;
  created_by: string;
  issued_at: string;
  due_at: string;
  payments: Payment[];
  credit_notes: CreditNote[];
  warnings: string[];
}

const qtyOf = (b: TrafficBucket, billOn: BillOn): number => (billOn === "delivered" ? b.delivered : Math.max(0, b.submitted - b.rejected));

/* ------------------------------ pricing ------------------------------ */
export function priceFor(clientId: string, mcc: string, day: string, current: ClientRate[], schedule: RateEntry[]): { rate: number | null; source: "schedule" | "current" | "staging" | "none" } {
  let best: RateEntry | null = null;
  for (const e of schedule) if (e.client_id === clientId && e.mcc_mnc === mcc && e.effective_from <= day && (!best || e.effective_from >= best.effective_from)) best = e;
  if (best) return { rate: best.rate, source: "schedule" };
  const cur = current.find((r) => r.client_id === clientId && r.mcc_mnc === mcc);
  if (!cur) return { rate: null, source: "none" };
  return cur.approval_status === "Deployed" ? { rate: cur.custom_rate, source: "current" } : { rate: null, source: "staging" };
}

export interface BuildOpts {
  client: Pick<CarrierProfile, "carrier_id" | "company_name">;
  buckets: TrafficBucket[];
  rates: ClientRate[];
  schedule?: RateEntry[];
  from: string;
  to: string;
  billOn?: BillOn;
  baseCurrency: string;
  currency?: string;
  fx?: number;
  vatPct?: number;
  reverseCharge?: boolean;
  number: string;
  now: Date;
  dueDays?: number;
  createdBy: string;
}

export function buildInvoice(o: BuildOpts): Invoice {
  const billOn = o.billOn ?? "delivered";
  const currency = (o.currency ?? o.baseCurrency).toUpperCase();
  const fx = currency === o.baseCurrency.toUpperCase() ? 1 : o.fx ?? 0;
  if (!(fx > 0)) throw new Error(`An exchange rate (1 ${o.baseCurrency} = ? ${currency}) is needed to invoice in ${currency}.`);
  const vatPct = o.reverseCharge ? 0 : Math.max(0, Math.min(100, o.vatPct ?? 0));
  const warnings: string[] = [];
  const groups = new Map<string, { mcc: string; rate: number | null; qty: number; why: string }>();
  for (const b of o.buckets) {
    if (b.client_id !== o.client.carrier_id || !inRange(b.hour, o.from, o.to)) continue;
    const qty = qtyOf(b, billOn);
    if (qty <= 0) continue;
    const price = priceFor(b.client_id, b.mcc_mnc, dayOf(b.hour), o.rates, o.schedule ?? []);
    const key = `${b.mcc_mnc}|${price.rate ?? "none"}`;
    const g = groups.get(key) ?? { mcc: b.mcc_mnc, rate: price.rate, qty: 0, why: price.source };
    g.qty += qty;
    groups.set(key, g);
  }
  const lines: InvoiceLine[] = [];
  for (const g of [...groups.values()].sort((a, b) => (a.mcc === b.mcc ? (b.rate ?? 0) - (a.rate ?? 0) : a.mcc < b.mcc ? -1 : 1))) {
    if (g.rate === null) {
      warnings.push(`${g.qty} message parts to ${g.mcc} (${countryOf(g.mcc)}) have no ${g.why === "staging" ? "deployed" : ""} rate and are NOT billed. Deploy a rate and generate the invoice again.`.replace("  ", " "));
      lines.push({ mcc_mnc: g.mcc, country: countryOf(g.mcc), rate: 0, qty: g.qty, amount: 0, unrated: true });
      continue;
    }
    const rate = Math.round(toMicro(g.rate) * fx) / 1e6;
    const amount = Math.round((g.qty * Math.round(rate * 1e6)) / 10000) / 100;
    lines.push({ mcc_mnc: g.mcc, country: countryOf(g.mcc), rate, qty: g.qty, amount });
  }
  const subtotal = round2(lines.reduce((a, l) => a + l.amount, 0));
  const vat = round2((subtotal * vatPct) / 100);
  if (lines.length === 0) warnings.push("There is no billable traffic for this client in this period.");
  return {
    number: o.number, client_id: o.client.carrier_id, client_name: o.client.company_name, period_from: o.from, period_to: o.to, currency, base_currency: o.baseCurrency.toUpperCase(), fx,
    vat_pct: vatPct, reverse_charge: !!o.reverseCharge, bill_on: billOn, lines, subtotal, vat, total: round2(subtotal + vat), status: "draft", created_at: o.now.toISOString(), created_by: o.createdBy,
    issued_at: "", due_at: new Date(o.now.getTime() + (o.dueDays ?? 30) * 86400000).toISOString().slice(0, 10), payments: [], credit_notes: [], warnings,
  };
}

export function nextInvoiceNumber(existing: string[], year: number): string {
  let max = 0;
  const re = new RegExp(`^DT-${year}-(\\d{6})$`);
  for (const n of existing) { const m = re.exec(n); if (m) max = Math.max(max, Number(m[1])); }
  return `DT-${year}-${String(max + 1).padStart(6, "0")}`;
}

/* ------------------------------ issue, pay, void ------------------------------ */
export function issueInvoice(inv: Invoice, now: Date, dueDays = 30): Invoice {
  if (inv.status !== "draft") throw new Error("Only a draft invoice can be issued.");
  if (inv.lines.some((l) => l.unrated)) throw new Error("This invoice has unrated traffic. Deploy the missing rates and generate it again before issuing.");
  if (inv.total <= 0) throw new Error("An invoice with a zero total cannot be issued.");
  return { ...inv, status: "issued", issued_at: now.toISOString(), due_at: new Date(now.getTime() + dueDays * 86400000).toISOString().slice(0, 10) };
}
export const paidOf = (inv: Pick<Invoice, "payments">): number => round2(inv.payments.reduce((a, p) => a + p.amount, 0));
export const creditedOf = (inv: Pick<Invoice, "credit_notes">): number => round2(inv.credit_notes.reduce((a, c) => a + c.amount, 0));
export const outstanding = (inv: Invoice): number => (inv.status === "issued" ? Math.max(0, round2(inv.total - paidOf(inv) - creditedOf(inv))) : 0);

export type InvoiceState = "draft" | "void" | "issued" | "part_paid" | "paid" | "overdue";
export function stateOf(inv: Invoice, now: Date): InvoiceState {
  if (inv.status === "draft" || inv.status === "void") return inv.status;
  const open = outstanding(inv);
  if (open <= 0) return "paid";
  if (inv.due_at && inv.due_at < now.toISOString().slice(0, 10)) return "overdue";
  return paidOf(inv) > 0 ? "part_paid" : "issued";
}

export function addPayment(inv: Invoice, p: { amount: number; date: string; ref: string; by: string; id: string }): Invoice {
  if (inv.status !== "issued") throw new Error("Payments can only be recorded on an issued invoice.");
  if (!(p.amount > 0)) throw new Error("The payment amount must be above zero.");
  if (p.amount > outstanding(inv) + 0.005) throw new Error(`The payment (${p.amount}) is more than the amount still due (${outstanding(inv)}). Record the extra as a wallet top-up instead.`);
  return { ...inv, payments: [...inv.payments, { id: p.id, date: p.date, amount: round2(p.amount), ref: p.ref.slice(0, 80), by: p.by }] };
}
export function addCreditNote(inv: Invoice, c: { amount: number; date: string; reason: string; by: string; id: string }): Invoice {
  if (inv.status !== "issued") throw new Error("A credit note needs an issued invoice.");
  if (!(c.amount > 0) || c.amount > outstanding(inv) + 0.005) throw new Error("The credit note must be above zero and not more than the amount still due.");
  if (!c.reason.trim()) throw new Error("A credit note needs a reason.");
  return { ...inv, credit_notes: [...inv.credit_notes, { id: c.id, date: c.date, amount: round2(c.amount), reason: c.reason.slice(0, 200), by: c.by }] };
}
export function voidInvoice(inv: Invoice): Invoice {
  if (inv.status === "void") return inv;
  if (inv.payments.length > 0) throw new Error("An invoice with payments cannot be voided. Use a credit note.");
  return { ...inv, status: "void" };
}

/** A payment that covers several invoices of one client: oldest due date first. Any rest is returned as `unallocated` (wallet credit). */
export function allocatePayment(invoices: Invoice[], amount: number): { allocations: Array<{ number: string; amount: number }>; unallocated: number } {
  let left = round2(amount);
  const allocations: Array<{ number: string; amount: number }> = [];
  for (const inv of [...invoices].filter((i) => outstanding(i) > 0).sort((a, b) => (a.due_at < b.due_at ? -1 : a.due_at > b.due_at ? 1 : a.number < b.number ? -1 : 1))) {
    if (left <= 0) break;
    const take = Math.min(left, outstanding(inv));
    allocations.push({ number: inv.number, amount: round2(take) });
    left = round2(left - take);
  }
  return { allocations, unallocated: left };
}

/* ------------------------------ aging ------------------------------ */
export const AGING_BUCKETS = ["current", "1-30", "31-60", "61-90", "90+"] as const;
export type AgingBucket = (typeof AGING_BUCKETS)[number];
export interface AgingRow { client_id: string; client_name: string; currency: string; buckets: Record<AgingBucket, number>; total: number; oldest_days: number }

export function bucketOf(dueAt: string, now: Date): AgingBucket {
  const days = Math.floor((Date.parse(`${now.toISOString().slice(0, 10)}T00:00:00Z`) - Date.parse(`${dueAt}T00:00:00Z`)) / 86400000);
  return days <= 0 ? "current" : days <= 30 ? "1-30" : days <= 60 ? "31-60" : days <= 90 ? "61-90" : "90+";
}
export function agingReport(invoices: Invoice[], now: Date): { rows: AgingRow[]; totals: Record<string, Record<AgingBucket, number>> } {
  const rows = new Map<string, AgingRow>();
  const totals: Record<string, Record<AgingBucket, number>> = {};
  const blank = (): Record<AgingBucket, number> => ({ current: 0, "1-30": 0, "31-60": 0, "61-90": 0, "90+": 0 });
  for (const inv of invoices) {
    const open = outstanding(inv);
    if (open <= 0) continue;
    const key = `${inv.client_id}|${inv.currency}`;
    const row = rows.get(key) ?? { client_id: inv.client_id, client_name: inv.client_name, currency: inv.currency, buckets: blank(), total: 0, oldest_days: 0 };
    const b = bucketOf(inv.due_at, now);
    row.buckets[b] = round2(row.buckets[b] + open);
    row.total = round2(row.total + open);
    row.oldest_days = Math.max(row.oldest_days, Math.floor((Date.parse(`${now.toISOString().slice(0, 10)}T00:00:00Z`) - Date.parse(`${inv.due_at}T00:00:00Z`)) / 86400000));
    rows.set(key, row);
    totals[inv.currency] ??= blank();
    totals[inv.currency][b] = round2(totals[inv.currency][b] + open);
  }
  return { rows: [...rows.values()].sort((a, b) => b.total - a.total), totals };
}

/* ------------------------------ credit control ------------------------------ */
export interface CreditTerms {
  client_id: string;
  mode: "postpaid" | "prepaid";
  /** Postpaid: the most this client may owe (unpaid invoices + unbilled traffic - wallet). Prepaid: ignored. In the base currency. */
  limit: number;
  warn_pcts: number[];
  auto_suspend: boolean;
  /** Suspend when an invoice is this many days overdue (0 = off). */
  overdue_suspend_days: number;
}
export const DEFAULT_TERMS = (client_id: string): CreditTerms => ({ client_id, mode: "postpaid", limit: 0, warn_pcts: [80, 90], auto_suspend: false, overdue_suspend_days: 0 });

export type CreditLevel = "ok" | "warn" | "critical" | "breach";
export interface CreditPosition {
  client_id: string; mode: CreditTerms["mode"]; level: CreditLevel; action: "none" | "notify" | "suspend";
  exposure: number; limit: number; utilization_pct: number | null; available: number; days_of_cover: number | null; reasons: string[];
}
export function creditPosition(i: { terms: CreditTerms; wallet_balance: number; outstanding: number; unbilled: number; avg_daily_spend: number; max_overdue_days: number }): CreditPosition {
  const t = i.terms;
  const reasons: string[] = [];
  let level = "ok" as CreditLevel;
  const raise = (l: CreditLevel, why: string) => { const order: CreditLevel[] = ["ok", "warn", "critical", "breach"]; if (order.indexOf(l) > order.indexOf(level)) level = l; reasons.push(why); };
  let exposure: number; let util: number | null = null; let available: number; let cover: number | null = null;
  if (t.mode === "prepaid") {
    available = round2(i.wallet_balance - i.unbilled);
    exposure = round2(Math.max(0, -available));
    cover = i.avg_daily_spend > 0 ? round2(Math.max(0, available) / i.avg_daily_spend) : null;
    if (available <= 0) raise("breach", "Prepaid balance is used up.");
    else if (cover !== null && cover < 1) raise("critical", `Less than 1 day of traffic left (${cover} days).`);
    else if (cover !== null && cover < 3) raise("warn", `Only ${cover} days of traffic left at the current spend.`);
  } else {
    exposure = round2(Math.max(0, i.outstanding + i.unbilled - i.wallet_balance));
    available = round2(t.limit - exposure);
    if (t.limit > 0) {
      util = round2((exposure / t.limit) * 100);
      const warns = [...t.warn_pcts].sort((a, b) => a - b);
      if (util >= 100) raise("breach", `Credit limit reached (${util}% of ${t.limit}).`);
      else if (warns.length && util >= warns[warns.length - 1]) raise("critical", `${util}% of the credit limit is used.`);
      else if (warns.length && util >= warns[0]) raise("warn", `${util}% of the credit limit is used.`);
    } else if (exposure > 0) raise("critical", "No credit limit is set but this client owes money.");
  }
  if (t.overdue_suspend_days > 0 && i.max_overdue_days >= t.overdue_suspend_days) raise("breach", `An invoice is ${i.max_overdue_days} days overdue (limit ${t.overdue_suspend_days}).`);
  const action: CreditPosition["action"] = level === "breach" && t.auto_suspend ? "suspend" : level === "ok" ? "none" : "notify";
  return { client_id: t.client_id, mode: t.mode, level, action, exposure, limit: t.limit, utilization_pct: util, available, days_of_cover: cover, reasons };
}

/** What to do now: suspend active clients that breached with auto-suspend ON. Re-activation is never automatic: a person decides. */
export function planCreditActions(positions: CreditPosition[], profiles: Pick<CarrierProfile, "carrier_id" | "status">[]): Array<{ client_id: string; action: "suspend"; reasons: string[] }> {
  const out: Array<{ client_id: string; action: "suspend"; reasons: string[] }> = [];
  for (const p of positions) {
    const prof = profiles.find((x) => x.carrier_id === p.client_id);
    if (p.action === "suspend" && prof?.status === "Active") out.push({ client_id: p.client_id, action: "suspend", reasons: p.reasons });
  }
  return out;
}

/* ------------------------------ margin leakage ------------------------------ */
export interface LeakageRow {
  client_id: string; vendor_id: string; mcc_mnc: string; country: string; billed_qty: number; cost_qty: number;
  revenue: number; cost: number; margin: number; margin_pct: number | null; flags: Array<"unrated" | "negative_margin" | "no_vendor_cost" | "low_margin">; missed_revenue: number;
}
export function leakageReport(i: {
  buckets: TrafficBucket[]; profiles: CarrierProfile[]; clientRates: ClientRate[]; vendorRates: VendorRate[]; schedule?: RateEntry[];
  from: string; to: string; billOn?: BillOn; vendorBillsOn?: BillOn; minMarginPct?: number;
}): { rows: LeakageRow[]; totals: { revenue: number; cost: number; margin: number; margin_pct: number | null; missed_revenue: number; flagged: number } } {
  const billOn = i.billOn ?? "delivered";
  const vBill = i.vendorBillsOn ?? "submitted";
  const minPct = i.minMarginPct ?? 3;
  const map = new Map<string, LeakageRow>();
  for (const b of i.buckets) {
    if (!inRange(b.hour, i.from, i.to)) continue;
    const key = `${b.client_id}|${b.vendor_id}|${b.mcc_mnc}`;
    const row = map.get(key) ?? { client_id: b.client_id, vendor_id: b.vendor_id, mcc_mnc: b.mcc_mnc, country: countryOf(b.mcc_mnc), billed_qty: 0, cost_qty: 0, revenue: 0, cost: 0, margin: 0, margin_pct: null, flags: [], missed_revenue: 0 };
    const q = qtyOf(b, billOn);
    const cq = qtyOf(b, vBill);
    const price = priceFor(b.client_id, b.mcc_mnc, dayOf(b.hour), i.clientRates, i.schedule ?? []);
    const vr = i.vendorRates.find((r) => r.vendor_id === b.vendor_id && r.mcc_mnc === b.mcc_mnc);
    row.billed_qty += q; row.cost_qty += cq;
    if (price.rate === null) { if (vr) row.missed_revenue = round2(row.missed_revenue + q * priceFromCost(vr.route_cost, i.profiles.find((p) => p.carrier_id === b.client_id)?.traffic_tier ?? "Silver")); if (!row.flags.includes("unrated") && q > 0) row.flags.push("unrated"); }
    else row.revenue = round2(row.revenue + q * price.rate);
    if (vr) row.cost = round2(row.cost + cq * vr.route_cost); else if (cq > 0 && !row.flags.includes("no_vendor_cost")) row.flags.push("no_vendor_cost");
    map.set(key, row);
  }
  const rows = [...map.values()].map((r) => {
    const margin = round2(r.revenue - r.cost);
    const pct = r.revenue > 0 ? round2((margin / r.revenue) * 100) : null;
    const flags = [...r.flags];
    if (r.revenue > 0 && r.cost > 0) { if (margin < 0) flags.push("negative_margin"); else if (pct !== null && pct < minPct) flags.push("low_margin"); }
    return { ...r, margin, margin_pct: pct, flags };
  }).sort((a, b) => a.margin - b.margin);
  const revenue = round2(rows.reduce((a, r) => a + r.revenue, 0));
  const cost = round2(rows.reduce((a, r) => a + r.cost, 0));
  return { rows, totals: { revenue, cost, margin: round2(revenue - cost), margin_pct: revenue > 0 ? round2(((revenue - cost) / revenue) * 100) : null, missed_revenue: round2(rows.reduce((a, r) => a + r.missed_revenue, 0)), flagged: rows.filter((r) => r.flags.length).length } };
}

export function invoiceCsv(inv: Invoice): string {
  const q = (s: string | number) => `"${String(s).replace(/"/g, '""')}"`;
  const head = ["Invoice", "Client", "From", "To", "Currency", "MCC-MNC", "Country", "Quantity", "Rate", "Amount"].map(q).join(",");
  const rows = inv.lines.map((l) => [inv.number, inv.client_name, inv.period_from, inv.period_to, inv.currency, l.mcc_mnc, l.country, l.qty, l.rate, l.amount].map(q).join(","));
  rows.push(["", "", "", "", inv.currency, "", "", "", "Subtotal", inv.subtotal].map(q).join(","), ["", "", "", "", inv.currency, "", "", "", `VAT ${inv.vat_pct}%`, inv.vat].map(q).join(","), ["", "", "", "", inv.currency, "", "", "", "Total", inv.total].map(q).join(","));
  return [head, ...rows].join("\r\n");
}
