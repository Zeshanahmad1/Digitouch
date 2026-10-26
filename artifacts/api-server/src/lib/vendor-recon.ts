/**
 * Phase 1: (a) match a vendor's invoice against our own traffic and open a dispute for the difference,
 * (b) rate-change notices with an effective date, and (c) the margin guard that stops a rate going live below the floor.
 * Pure functions: the service layer stores the results.
 */
import { round2, effectiveMarginPct, bestRoute, toMicro } from "./billing-core";
import type { CarrierProfile, ClientRate, VendorRate, Db } from "./billing-core";
import { countryOf, inRange, norm } from "./traffic-core";
import type { TrafficBucket } from "./traffic-core";
import { normalizeMccMnc } from "./billing-core";
import type { BillOn, RateEntry } from "./traffic-billing";
import { priceFor } from "./traffic-billing";

/* ------------------------------ vendor invoice lines ------------------------------ */
/** Vendor invoices come with "1,000", "1.234,50", "EUR 12.30" or "1 000": read them all. A lone "1.000" is read as one (a decimal point). */
export function parseNumberLoose(raw: unknown): number | null {
  let t = String(raw ?? "").trim().replace(/[A-Za-z\u20ac$\u00a3\s\u00a0']/g, "");
  if (!t) return null;
  const neg = /^\(.*\)$/.test(t) || t.startsWith("-");
  t = t.replace(/[()-]/g, "");
  const lastDot = t.lastIndexOf("."), lastComma = t.lastIndexOf(",");
  if (lastDot >= 0 && lastComma >= 0) t = lastDot > lastComma ? t.replace(/,/g, "") : t.replace(/\./g, "").replace(",", ".");
  else if (lastComma >= 0) t = /^\d{1,3}(,\d{3})+$/.test(t) ? t.replace(/,/g, "") : t.replace(",", ".");
  else if ((t.match(/\./g) ?? []).length > 1) t = t.replace(/\./g, "");
  if (!/^\d+(\.\d+)?$/.test(t)) return null;
  const n = Number(t);
  return Number.isFinite(n) ? (neg ? -n : n) : null;
}

export interface VendorLine { mcc_mnc: string; qty: number; rate: number | null; amount: number | null }
type VField = "mcc_mnc" | "mcc" | "mnc" | "qty" | "rate" | "amount" | "ignore";
const VSYN: Array<[VField, RegExp]> = [
  ["mcc_mnc", /^(mccmnc|mccmncs|networkcode|plmn|operatorcode)$/],
  ["mcc", /^(mcc)$/], ["mnc", /^(mnc)$/],
  ["qty", /^(qty|quantity|units|messages|sms|smscount|count|volume|submitted|billableunits|totalsms|msgs)$/],
  ["rate", /^(rate|price|unitprice|priceperunit|rateperunit|cost)$/],
  ["amount", /^(amount|total|value|net|netamount|charge|totalamount|cost\w*total)$/],
];
export function parseVendorInvoice(rows: string[][]): { lines: VendorLine[]; errors: Array<{ row: number; reason: string }> } {
  const header = rows[0] ?? [];
  const used = new Set<VField>();
  const map: VField[] = header.map((h) => { const n = norm(h); for (const [f, re] of VSYN) if (!used.has(f) && re.test(n)) { used.add(f); return f; } return "ignore"; });
  const has = (f: VField) => map.indexOf(f) >= 0;
  if (!has("mcc_mnc") && !(has("mcc") && has("mnc"))) throw new Error("The vendor invoice needs an MCC-MNC column (or MCC and MNC columns).");
  if (!has("qty")) throw new Error("The vendor invoice needs a quantity column.");
  if (!has("rate") && !has("amount")) throw new Error("The vendor invoice needs a rate or an amount column.");
  const errors: Array<{ row: number; reason: string }> = [];
  const merged = new Map<string, VendorLine>();
  for (let r = 1; r < rows.length; r++) {
    const row = rows[r];
    const cell = (f: VField) => String(row[map.indexOf(f)] ?? "").trim();
    if (row.every((c) => String(c ?? "").trim() === "")) continue;
    const m = has("mcc_mnc") ? normalizeMccMnc(cell("mcc_mnc")) : normalizeMccMnc(`${cell("mcc")}${cell("mnc").padStart(2, "0")}`);
    const qty = parseNumberLoose(cell("qty"));
    if (!m.valid) { if (errors.length < 100) errors.push({ row: r + 1, reason: "MCC-MNC invalid" }); continue; }
    if (qty === null || qty < 0) { if (errors.length < 100) errors.push({ row: r + 1, reason: "Quantity invalid" }); continue; }
    const rate = has("rate") && cell("rate") !== "" ? parseNumberLoose(cell("rate")) : null;
    const amount = has("amount") && cell("amount") !== "" ? parseNumberLoose(cell("amount")) : null;
    const cur = merged.get(m.value);
    if (cur) { cur.qty += qty; if (amount !== null) cur.amount = round2((cur.amount ?? 0) + amount); if (cur.rate !== rate) cur.rate = cur.rate ?? rate; }
    else merged.set(m.value, { mcc_mnc: m.value, qty, rate, amount });
  }
  return { lines: [...merged.values()], errors };
}

/* ------------------------------ reconciliation ------------------------------ */
export type ReconStatus = "match" | "over_billed" | "under_billed" | "rate_mismatch" | "not_in_our_data" | "not_billed";
export interface ReconRow {
  mcc_mnc: string; country: string; our_qty: number; vendor_qty: number; qty_diff: number; qty_diff_pct: number | null;
  our_rate: number | null; vendor_rate: number | null; expected_amount: number; vendor_amount: number; amount_diff: number; status: ReconStatus; claim: number;
}
export interface ReconReport {
  vendor_id: string; from: string; to: string; basis: BillOn; rows: ReconRow[];
  totals: { vendor_amount: number; expected_amount: number; claim: number; mismatched: number; matched: number };
}
export function reconcile(i: {
  vendor_id: string; buckets: TrafficBucket[]; lines: VendorLine[]; vendorRates: VendorRate[]; from: string; to: string;
  basis?: BillOn; qtyTolPct?: number; amountTol?: number;
}): ReconReport {
  const basis = i.basis ?? "submitted";
  const qtyTol = i.qtyTolPct ?? 0.5;
  const amtTol = i.amountTol ?? 0.5;
  const ours = new Map<string, number>();
  for (const b of i.buckets) {
    if (b.vendor_id !== i.vendor_id || !inRange(b.hour, i.from, i.to)) continue;
    ours.set(b.mcc_mnc, (ours.get(b.mcc_mnc) ?? 0) + (basis === "delivered" ? b.delivered : Math.max(0, b.submitted - b.rejected)));
  }
  const theirs = new Map(i.lines.map((l) => [l.mcc_mnc, l] as const));
  const rows: ReconRow[] = [];
  for (const mcc of new Set([...ours.keys(), ...theirs.keys()])) {
    const our_qty = ours.get(mcc) ?? 0;
    const line = theirs.get(mcc);
    const ourRate = i.vendorRates.find((r) => r.vendor_id === i.vendor_id && r.mcc_mnc === mcc)?.route_cost ?? null;
    const vendor_qty = line?.qty ?? 0;
    const vendor_rate = line?.rate ?? (line && line.amount !== null && line.qty > 0 ? round2(line.amount / line.qty * 1e6) / 1e6 : null);
    const vendor_amount = line ? (line.amount ?? round2(line.qty * (line.rate ?? 0))) : 0;
    const expected = ourRate === null ? 0 : round2(our_qty * ourRate);
    const qty_diff = vendor_qty - our_qty;
    const qty_diff_pct = our_qty > 0 ? round2((qty_diff / our_qty) * 100) : null;
    const amount_diff = round2(vendor_amount - expected);
    let status: ReconStatus;
    if (!line) status = "not_billed";
    else if (our_qty === 0) status = "not_in_our_data";
    else if (ourRate !== null && vendor_rate !== null && Math.abs(toMicro(vendor_rate) - toMicro(ourRate)) > 0) status = "rate_mismatch";
    else if (qty_diff_pct !== null && Math.abs(qty_diff_pct) > qtyTol) status = qty_diff > 0 ? "over_billed" : "under_billed";
    else status = amount_diff > amtTol ? "over_billed" : "match";
    const claim = (status === "over_billed" || status === "rate_mismatch" || status === "not_in_our_data") && amount_diff > amtTol ? amount_diff : 0;
    rows.push({ mcc_mnc: mcc, country: countryOf(mcc), our_qty, vendor_qty, qty_diff, qty_diff_pct, our_rate: ourRate, vendor_rate, expected_amount: expected, vendor_amount: round2(vendor_amount), amount_diff, status, claim: round2(claim) });
  }
  rows.sort((a, b) => b.claim - a.claim || Math.abs(b.amount_diff) - Math.abs(a.amount_diff));
  return {
    vendor_id: i.vendor_id, from: i.from, to: i.to, basis, rows,
    totals: {
      vendor_amount: round2(rows.reduce((a, r) => a + r.vendor_amount, 0)), expected_amount: round2(rows.reduce((a, r) => a + r.expected_amount, 0)),
      claim: round2(rows.reduce((a, r) => a + r.claim, 0)), mismatched: rows.filter((r) => r.status !== "match").length, matched: rows.filter((r) => r.status === "match").length,
    },
  };
}

/* ------------------------------ disputes ------------------------------ */
export type DisputeStatus = "open" | "sent" | "acknowledged" | "credited" | "rejected" | "closed";
export interface Dispute {
  id: string; vendor_id: string; period_from: string; period_to: string; claim: number; credited: number; status: DisputeStatus;
  items: ReconRow[]; history: Array<{ at: string; by: string; status: DisputeStatus; note: string }>;
}
export function createDispute(report: ReconReport, id: string, by: string, now: Date): Dispute {
  const items = report.rows.filter((r) => r.claim > 0);
  if (items.length === 0) throw new Error("There is nothing to dispute: no line is billed above our own numbers.");
  return { id, vendor_id: report.vendor_id, period_from: report.from, period_to: report.to, claim: round2(items.reduce((a, r) => a + r.claim, 0)), credited: 0, status: "open", items, history: [{ at: now.toISOString(), by, status: "open", note: "Created from reconciliation" }] };
}
const NEXT: Record<DisputeStatus, DisputeStatus[]> = { open: ["sent", "closed"], sent: ["acknowledged", "credited", "rejected", "closed"], acknowledged: ["credited", "rejected", "closed"], credited: ["closed"], rejected: ["sent", "closed"], closed: [] };
export function moveDispute(d: Dispute, to: DisputeStatus, by: string, note: string, now: Date, credited?: number): Dispute {
  if (!NEXT[d.status].includes(to)) throw new Error(`A dispute that is "${d.status}" cannot move to "${to}".`);
  let paid = d.credited;
  if (to === "credited") {
    if (credited === undefined || !(credited > 0) || credited > d.claim + 0.005) throw new Error("Enter the credit the vendor agreed (above zero, not more than the claim).");
    paid = round2(credited);
  }
  return { ...d, status: to, credited: paid, history: [...d.history, { at: now.toISOString(), by, status: to, note: note.slice(0, 300) }] };
}
export function disputeEmail(d: Dispute, vendorName: string, currency: string, sender: string): { subject: string; text: string } {
  const lines = d.items.map((r) => `- ${r.mcc_mnc} (${r.country}): you billed ${r.vendor_qty} parts / ${currency} ${r.vendor_amount.toFixed(2)}; our records show ${r.our_qty} parts / ${currency} ${r.expected_amount.toFixed(2)}. Difference ${currency} ${r.claim.toFixed(2)} (${r.status.replace("_", " ")}).`);
  return {
    subject: `Invoice dispute ${d.id}: ${d.period_from} to ${d.period_to}`,
    text: [`Dear ${vendorName} billing team,`, "", `We have reconciled your invoice for ${d.period_from} to ${d.period_to} against our own delivery records and found differences on ${d.items.length} destination(s), a total of ${currency} ${d.claim.toFixed(2)}.`, "", ...lines, "", "Please review and send a credit note for the difference, or send us your supporting records within 5 working days.", "", `Regards,`, sender].join("\n"),
  };
}

/* ------------------------------ rate-change notices ------------------------------ */
export interface RateChange { client_id: string; mcc_mnc: string; country: string; old_rate: number | null; new_rate: number; pct: number | null; direction: "increase" | "decrease" | "new" }

/** Staging rates compared with the price that is valid today (from the rate history). Same price = no change. */
export function pendingChanges(rates: ClientRate[], schedule: RateEntry[], today: string): RateChange[] {
  const out: RateChange[] = [];
  for (const r of rates) {
    if (r.approval_status !== "Staging") continue;
    const old = priceFor(r.client_id, r.mcc_mnc, today, [], schedule).rate;
    if (old !== null && toMicro(old) === toMicro(r.custom_rate)) continue;
    out.push({ client_id: r.client_id, mcc_mnc: r.mcc_mnc, country: countryOf(r.mcc_mnc), old_rate: old, new_rate: r.custom_rate, pct: old && old > 0 ? round2(((r.custom_rate - old) / old) * 100) : null, direction: old === null ? "new" : r.custom_rate > old ? "increase" : "decrease" });
  }
  return out;
}

export interface NoticePolicy { minNoticeDaysIncrease: number; waiverReason?: string }
export interface NoticePlan {
  ok: boolean; errors: string[]; entries: RateEntry[];
  notices: Array<{ client_id: string; subject: string; text: string; changes: RateChange[] }>;
}
const addDays = (day: string, n: number): string => new Date(Date.parse(`${day}T00:00:00Z`) + n * 86400000).toISOString().slice(0, 10);

export function planRateChange(changes: RateChange[], today: string, effectiveFrom: string, policy: NoticePolicy, clientNames: Record<string, string>, sender: string): NoticePlan {
  const errors: string[] = [];
  if (!/^\d{4}-\d{2}-\d{2}$/.test(effectiveFrom)) errors.push("Choose the day the new rates start.");
  else if (effectiveFrom < today) errors.push("The start day cannot be in the past.");
  const increases = changes.filter((c) => c.direction === "increase");
  const earliest = addDays(today, policy.minNoticeDaysIncrease);
  if (increases.length && effectiveFrom < earliest && !policy.waiverReason?.trim()) errors.push(`Price increases need ${policy.minNoticeDaysIncrease} days notice: the earliest start is ${earliest}. To go sooner, record why the customer's notice period is waived.`);
  if (changes.length === 0) errors.push("There are no rate changes to announce.");
  if (errors.length) return { ok: false, errors, entries: [], notices: [] };
  const entries: RateEntry[] = [];
  const by = new Map<string, RateChange[]>();
  for (const c of changes) {
    // keep the old price valid until the day before the new one starts, so past invoices never change
    if (c.old_rate !== null) entries.push({ client_id: c.client_id, mcc_mnc: c.mcc_mnc, rate: c.old_rate, effective_from: "2000-01-01" });
    entries.push({ client_id: c.client_id, mcc_mnc: c.mcc_mnc, rate: c.new_rate, effective_from: effectiveFrom });
    by.set(c.client_id, [...(by.get(c.client_id) ?? []), c]);
  }
  const notices = [...by.entries()].map(([client_id, list]) => {
    const name = clientNames[client_id] ?? client_id;
    const rows = list.map((c) => `- ${c.country} (${c.mcc_mnc}): ${c.old_rate === null ? "new rate" : `${c.old_rate.toFixed(6)} ->`} ${c.new_rate.toFixed(6)}${c.pct === null ? "" : ` (${c.pct > 0 ? "+" : ""}${c.pct}%)`}`);
    return { client_id, changes: list, subject: `Rate change notice: effective ${effectiveFrom}`, text: [`Dear ${name},`, "", `Please note the following rate changes, effective ${effectiveFrom}. Traffic sent before that day is billed at the current rates.`, "", ...rows, "", "If you have questions, reply to this message.", "", "Regards,", sender].join("\n") };
  });
  return { ok: true, errors: [], entries, notices };
}

/** Removes duplicates in the history (same client, route and start day): the last one wins. */
export function mergeHistory(existing: RateEntry[], add: RateEntry[]): RateEntry[] {
  const map = new Map<string, RateEntry>();
  for (const e of [...existing, ...add]) map.set(`${e.client_id}|${e.mcc_mnc}|${e.effective_from}`, e);
  return [...map.values()].sort((a, b) => (a.client_id + a.mcc_mnc + a.effective_from < b.client_id + b.mcc_mnc + b.effective_from ? -1 : 1));
}
/** First time only: records every deployed rate as valid "since forever", so the rate history starts from what is live now. */
export function snapshotDeployed(rates: ClientRate[], existing: RateEntry[]): RateEntry[] {
  const has = new Set(existing.map((e) => `${e.client_id}|${e.mcc_mnc}`));
  return rates.filter((r) => r.approval_status === "Deployed" && !has.has(`${r.client_id}|${r.mcc_mnc}`)).map((r) => ({ client_id: r.client_id, mcc_mnc: r.mcc_mnc, rate: r.custom_rate, effective_from: "2000-01-01" }));
}

/**
 * Keeps the price history true to what is live. Called whenever the module reads rates:
 *  - a deployed rate with no history is recorded as valid "since forever";
 *  - a deployed rate that differs from the latest price in the history (it was deployed on the Billing screen, outside this module)
 *    is recorded from the day it was approved (or today), unless a scheduled future price already equals it.
 * Without this, an old history entry would keep pricing invoices at the old rate for ever.
 */
export function syncHistory(rates: ClientRate[], existing: RateEntry[], today: string): RateEntry[] {
  const add: RateEntry[] = [];
  for (const r of rates) {
    if (r.approval_status !== "Deployed") continue;
    const mine = existing.filter((e) => e.client_id === r.client_id && e.mcc_mnc === r.mcc_mnc);
    if (mine.length === 0) { add.push({ client_id: r.client_id, mcc_mnc: r.mcc_mnc, rate: r.custom_rate, effective_from: "2000-01-01" }); continue; }
    const now = mine.filter((e) => e.effective_from <= today).sort((a, b) => (a.effective_from < b.effective_from ? 1 : -1))[0];
    if (mine.some((e) => e.effective_from > today && toMicro(e.rate) === toMicro(r.custom_rate))) continue;
    if (now && toMicro(now.rate) === toMicro(r.custom_rate)) continue;
    const approved = (r.approved_at ?? "").slice(0, 10);
    const from = /^\d{4}-\d{2}-\d{2}$/.test(approved) && approved <= today && (!now || approved > now.effective_from) ? approved : today;
    add.push({ client_id: r.client_id, mcc_mnc: r.mcc_mnc, rate: r.custom_rate, effective_from: from });
  }
  return add;
}

/* ------------------------------ margin guard ------------------------------ */
export interface GuardResult { client_id: string; mcc_mnc: string; rate: number; cost: number | null; vendor_id: string | null; markup_pct: number | null; verdict: "ok" | "below_floor" | "below_cost" | "no_cost" }
export function marginGuard(rates: Array<Pick<ClientRate, "client_id" | "mcc_mnc" | "custom_rate">>, db: Db, floorPct: number): GuardResult[] {
  return rates.map((r) => {
    const best = bestRoute(db, r.mcc_mnc);
    if (!best) return { client_id: r.client_id, mcc_mnc: r.mcc_mnc, rate: r.custom_rate, cost: null, vendor_id: null, markup_pct: null, verdict: "no_cost" as const };
    const pct = effectiveMarginPct(r.custom_rate, best.route_cost);
    return { client_id: r.client_id, mcc_mnc: r.mcc_mnc, rate: r.custom_rate, cost: best.route_cost, vendor_id: best.vendor_id, markup_pct: pct, verdict: r.custom_rate < best.route_cost ? "below_cost" as const : pct !== null && pct < floorPct ? "below_floor" as const : "ok" as const };
  });
}

/** A vendor raised or lowered a cost: which client routes lose margin, how much per 1,000 parts. */
export function vendorCostImpact(change: { vendor_id: string; mcc_mnc: string; new_cost: number }, db: Db, profiles: CarrierProfile[], floorPct: number): Array<{ client_id: string; rate: number; old_cost: number | null; new_cost: number; markup_after_pct: number | null; per_1000: number | null; verdict: GuardResult["verdict"] }> {
  const oldRate = db.vendor_rates.find((v) => v.vendor_id === change.vendor_id && v.mcc_mnc === change.mcc_mnc);
  const after: Db = { ...db, vendor_rates: db.vendor_rates.map((v) => (v === oldRate ? { ...v, route_cost: change.new_cost } : v)) };
  void profiles;
  return db.client_rates.filter((c) => c.mcc_mnc === change.mcc_mnc).map((c) => {
    const g = marginGuard([c], after, floorPct)[0];
    const before = bestRoute(db, c.mcc_mnc);
    return { client_id: c.client_id, rate: c.custom_rate, old_cost: before?.route_cost ?? null, new_cost: g.cost ?? change.new_cost, markup_after_pct: g.markup_pct, per_1000: g.cost === null ? null : round2((c.custom_rate - g.cost) * 1000), verdict: g.verdict };
  });
}
