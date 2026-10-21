/**
 * Billing & Routing core: pure functions and types shared by the server and the browser.
 *
 * THIS FILE EXISTS IN TWO PLACES AND MUST STAY IDENTICAL:
 *   artifacts/api-server/src/lib/billing-core.ts
 *   artifacts/operation-database-system/src/lib/billing-core.ts
 * (billing-core.test.ts fails if the two copies differ.) It has no imports, so it runs in Node and in the browser.
 *
 * Field names match artifacts/schema/noc-platform.sql 1:1. The LCR functions below are the in-code twins of the
 * PL/pgSQL objects fn_process_lcr_margin, fn_process_profile_change and fn_client_rate_sync.
 */

/* ------------------------------------------------------------------ */
/* Types                                                               */
/* ------------------------------------------------------------------ */

export const ENTITY_TYPES = ["CUSTOMER", "VENDOR", "CLIENT"] as const;
export const REGIONS = ["UK", "UAE", "Asia", "Global"] as const;
export const PROTOCOLS = ["SMPP", "HTTP_API", "IP_BIND", "SSL_TLS"] as const;
export const TIERS = ["Silver", "Gold", "Platinum"] as const;
export const PROFILE_STATUSES = ["Active", "Suspended", "Staging"] as const;
export const INGEST_TYPES = ["AUTOMATED_INGEST", "MANUAL_OVERRIDE"] as const;
export const APPROVALS = ["Staging", "Deployed"] as const;

export type EntityType = (typeof ENTITY_TYPES)[number];
export type Region = (typeof REGIONS)[number];
export type ProtocolPreference = (typeof PROTOCOLS)[number];
export type TrafficTier = (typeof TIERS)[number];
export type ProfileStatus = (typeof PROFILE_STATUSES)[number];
export type IngestType = (typeof INGEST_TYPES)[number];
export type ApprovalStatus = (typeof APPROVALS)[number];

export interface CarrierProfile {
  carrier_id: string;
  company_name: string;
  entity_type: EntityType;
  region: Region;
  protocol_preference: ProtocolPreference;
  wallet_balance: number;
  traffic_tier: TrafficTier;
  status: ProfileStatus;
}

export interface VendorRate {
  id: string;
  vendor_id: string;
  mcc_mnc: string;
  route_cost: number;
  ingest_type: IngestType;
  updated_at: string;
}

export interface ClientRate {
  id: string;
  client_id: string;
  mcc_mnc: string;
  custom_rate: number;
  target_margin_pct: number;
  manual_override_lock: boolean;
  approval_status: ApprovalStatus;
  /** Set by the server when a route is deployed; never trusted from the browser. */
  approved_by?: string;
  approved_at?: string;
}

export interface Db {
  profiles: CarrierProfile[];
  vendor_rates: VendorRate[];
  client_rates: ClientRate[];
}

export interface WorkspaceSettings {
  /** ISO-4217 code every system rate is expressed in (vendor_rates.route_cost, client_rates.custom_rate). */
  base_currency: string;
  /** gateway name key (see gatewayKey) to vendor carrier_id, remembered between uploads. */
  gateway_map: Record<string, string>;
}

export interface Workspace extends Db {
  version: number;
  settings: WorkspaceSettings;
}

export interface SheetSettings {
  /** currency code to base-currency multiplier, e.g. { USD: 0.872 }. The base currency itself is always 1. */
  fx: Record<string, number>;
  /** Automatic target price = price in base currency x (1 - discount_pct / 100). */
  discount_pct: number;
}

export interface SheetRow {
  id: string;
  date_inserted: string;
  country: string;
  network: string;
  mcc_mnc: string;
  gateway: string;
  currency: string;
  price: number | null;
  price_note: string;
  target_override: number | null;
  exclusivity: string;
  features: string;
  remarks: string;
  dt_price: number | null;
  dt_gateway: string;
}

export interface RateSheet {
  id: string;
  version: number;
  name: string;
  filename: string;
  uploaded_by: string;
  uploaded_at: string;
  settings: SheetSettings;
  rows: SheetRow[];
}

export const EMPTY_SETTINGS: WorkspaceSettings = { base_currency: "EUR", gateway_map: {} };

export function emptyWorkspace(): Workspace {
  return { version: 0, profiles: [], vendor_rates: [], client_rates: [], settings: { base_currency: "EUR", gateway_map: {} } };
}

/* ------------------------------------------------------------------ */
/* Small helpers                                                       */
/* ------------------------------------------------------------------ */

export const MCC_MNC_RE = /^[0-9]{3}-[0-9]{2,3}$/;
export const CARRIER_ID_RE = /^[A-Za-z0-9][A-Za-z0-9._-]{1,47}$/;
const MICRO = 1_000_000;

export const toMicro = (n: number): number => Math.round(n * MICRO);
export const round6 = (n: number): number => toMicro(n) / MICRO;
export const round2 = (n: number): number => Math.round(n * 100) / 100;

export function uid(prefix: string): string {
  const c = (globalThis as { crypto?: { randomUUID?: () => string } }).crypto;
  const raw = c && typeof c.randomUUID === "function" ? c.randomUUID().replace(/-/g, "").slice(0, 12) : Math.random().toString(36).slice(2, 14);
  return `${prefix}-${raw}`;
}

export function pickOne<T extends string>(list: readonly T[], value: unknown, fallback: T): T {
  const text = String(value ?? "");
  const found = list.find((item) => item === text);
  return found === undefined ? fallback : found;
}

/** Normalised key for matching gateway / carrier names: lower case letters and digits, text in brackets dropped. */
export function gatewayKey(name: string): string {
  return String(name ?? "").replace(/\([^)]*\)/g, "").toLowerCase().replace(/[^a-z0-9]/g, "");
}

export function parseDecimal(raw: string): number | null {
  const text = raw.trim();
  if (!/^-?\d+(\.\d+)?$/.test(text)) return null;
  const n = Number(text);
  return Number.isFinite(n) ? n : null;
}

/* ------------------------------------------------------------------ */
/* MCC-MNC and price parsing                                           */
/* ------------------------------------------------------------------ */

export interface MccResult {
  value: string;
  valid: boolean;
  reason: string;
}

/** 41240 -> 412-40, "\t43705" -> 437-05, 334150 -> 334-150, "434-05" stays. Anything else is flagged, never guessed. */
export function normalizeMccMnc(raw: unknown): MccResult {
  const s = String(raw ?? "").replace(/[\s\u00a0]+/g, "");
  if (s === "") return { value: "", valid: false, reason: "MCC-MNC is missing" };
  if (MCC_MNC_RE.test(s)) return { value: s, valid: true, reason: "" };
  if (/^\d{3}[_./]\d{2,3}$/.test(s)) return { value: `${s.slice(0, 3)}-${s.slice(4)}`, valid: true, reason: "" };
  if (/^\d{5,6}$/.test(s)) return { value: `${s.slice(0, 3)}-${s.slice(3)}`, valid: true, reason: "" };
  if (/[&,;/]/.test(s) && /\d{5}/.test(s)) return { value: s, valid: false, reason: "More than one code in one cell; split it into separate rows" };
  if (/^\d+$/.test(s)) return { value: s, valid: false, reason: `Expected 5 or 6 digits, found ${s.length}` };
  return { value: s, valid: false, reason: "Not a valid MCC-MNC" };
}

export interface PriceResult {
  price: number | null;
  note: string;
}

/** Accepts numbers and numeric text ("0.1500", "0,15"). Text such as "#N/A" or "XOX not in Horisen" is kept as a note. */
export function parsePrice(raw: unknown): PriceResult {
  if (raw === null || raw === undefined) return { price: null, note: "" };
  if (typeof raw === "number") return Number.isFinite(raw) && raw >= 0 ? { price: raw, note: "" } : { price: null, note: "Invalid number" };
  const s = String(raw).trim();
  if (s === "") return { price: null, note: "" };
  const t = /^\d+,\d+$/.test(s) ? s.replace(",", ".") : s;
  if (/^\d*\.?\d+$/.test(t)) return { price: Number(t), note: "" };
  return { price: null, note: s.slice(0, 200) };
}

/* ------------------------------------------------------------------ */
/* LCR logic (twins of the SQL triggers)                               */
/* ------------------------------------------------------------------ */

/** Margin on top of the cheapest active vendor route. Mirrors fn_lcr_tier_margin_pct(). */
export const TIER_MARGIN_PCT: Record<TrafficTier, number> = { Silver: 20, Gold: 12, Platinum: 5 };

/** Integer micro-unit maths so 6-decimal prices never drift (same rounding as NUMERIC(12,6)). */
export function priceFromCost(cost: number, tier: TrafficTier): number {
  return Math.round((toMicro(cost) * (100 + TIER_MARGIN_PCT[tier])) / 100) / MICRO;
}

export function effectiveMarginPct(rate: number, cost: number): number | null {
  if (!(cost > 0)) return null;
  return round2(((rate - cost) / cost) * 100);
}

export function tierOf(db: Db, clientId: string): TrafficTier {
  const profile = db.profiles.find((p) => p.carrier_id === clientId);
  return profile ? profile.traffic_tier : "Silver";
}

export interface BestRoute {
  vendor_id: string;
  route_cost: number;
}

/** Cheapest cost among ACTIVE vendors for one network. Mirrors fn_lcr_best_cost(). */
export function bestRoute(db: Db, mccMnc: string): BestRoute | null {
  let best: BestRoute | null = null;
  for (const rate of db.vendor_rates) {
    if (rate.mcc_mnc !== mccMnc) continue;
    const vendor = db.profiles.find((p) => p.carrier_id === rate.vendor_id);
    if (!vendor || vendor.entity_type !== "VENDOR" || vendor.status !== "Active") continue;
    if (best === null || rate.route_cost < best.route_cost || (rate.route_cost === best.route_cost && rate.vendor_id < best.vendor_id)) {
      best = { vendor_id: rate.vendor_id, route_cost: rate.route_cost };
    }
  }
  return best;
}

export interface DaemonResult {
  client_rates: ClientRate[];
  repriced: number;
  bypassed: number;
}

/** Twin of fn_process_lcr_margin: re-price every UNLOCKED client route on the touched networks. */
export function runLcrDaemon(db: Db, mccList: string[]): DaemonResult {
  const touched = new Set(mccList);
  let repriced = 0;
  let bypassed = 0;
  const client_rates = db.client_rates.map((row): ClientRate => {
    if (!touched.has(row.mcc_mnc)) return row;
    const best = bestRoute(db, row.mcc_mnc);
    if (best === null) return row;
    if (row.manual_override_lock) {
      bypassed += 1;
      return row;
    }
    const tier = tierOf(db, row.client_id);
    const rate = priceFromCost(best.route_cost, tier);
    const pct = TIER_MARGIN_PCT[tier];
    if (rate === row.custom_rate && pct === row.target_margin_pct) return row;
    repriced += 1;
    return { ...row, custom_rate: rate, target_margin_pct: pct, approval_status: rate !== row.custom_rate ? "Staging" : row.approval_status };
  });
  return { client_rates, repriced, bypassed };
}

/** Twin of fn_process_profile_change (tier branch): re-price one client's unlocked routes. */
export function repriceClientTier(db: Db, clientId: string): DaemonResult {
  let repriced = 0;
  const tier = tierOf(db, clientId);
  const pct = TIER_MARGIN_PCT[tier];
  const client_rates = db.client_rates.map((row): ClientRate => {
    if (row.client_id !== clientId || row.manual_override_lock) return row;
    const best = bestRoute(db, row.mcc_mnc);
    if (best === null) return row;
    const rate = priceFromCost(best.route_cost, tier);
    if (rate === row.custom_rate && pct === row.target_margin_pct) return row;
    repriced += 1;
    return { ...row, custom_rate: rate, target_margin_pct: pct, approval_status: rate !== row.custom_rate ? "Staging" : row.approval_status };
  });
  return { client_rates, repriced, bypassed: 0 };
}

/** Twin of fn_client_rate_sync (lock switched OFF): wipe the override and recalculate. */
export function unlockRecalc(db: Db, row: ClientRate): ClientRate {
  const best = bestRoute(db, row.mcc_mnc);
  const unlocked: ClientRate = { ...row, manual_override_lock: false };
  if (best === null) return unlocked;
  const tier = tierOf(db, row.client_id);
  const rate = priceFromCost(best.route_cost, tier);
  return { ...unlocked, custom_rate: rate, target_margin_pct: TIER_MARGIN_PCT[tier], approval_status: rate !== row.custom_rate ? "Staging" : row.approval_status };
}

/* ------------------------------------------------------------------ */
/* Rate sheet maths: base currency, target, comparison                  */
/* ------------------------------------------------------------------ */

/** Price converted to the base currency. A blank currency is treated as the base currency; an unknown one gives null. */
export function toBase(price: number | null, currency: string, settings: SheetSettings, base: string): number | null {
  if (price === null) return null;
  const cur = currency.trim().toUpperCase();
  if (cur === "" || cur === base.toUpperCase()) return price;
  const rate = settings.fx[cur];
  return rate !== undefined && Number.isFinite(rate) && rate > 0 ? price * rate : null;
}

/** Automatic target = base price x (1 - discount). A typed target on the row wins. */
export function targetOf(row: SheetRow, settings: SheetSettings, base: string): number | null {
  if (row.target_override !== null) return row.target_override;
  const p = toBase(row.price, row.currency, settings, base);
  return p === null ? null : p * (1 - settings.discount_pct / 100);
}

/** DT price vs the price in the sheet (price in base currency minus DT price). Negative = the sheet is cheaper. */
export function dtDiff(row: SheetRow, settings: SheetSettings, base: string): number | null {
  const p = toBase(row.price, row.currency, settings, base);
  return p === null || row.dt_price === null ? null : p - row.dt_price;
}

export function currenciesMissingFx(rows: SheetRow[], settings: SheetSettings, base: string): string[] {
  const out = new Set<string>();
  for (const r of rows) {
    const cur = r.currency.trim().toUpperCase();
    if (r.price !== null && cur !== "" && cur !== base.toUpperCase()) {
      const rate = settings.fx[cur];
      if (!(rate !== undefined && rate > 0)) out.add(cur);
    }
  }
  return [...out].sort();
}

/** Vendor profile for a gateway name: remembered mapping first, then an exact or contained name match. */
export function matchVendor(profiles: CarrierProfile[], gateway: string, gatewayMap: Record<string, string>): CarrierProfile | undefined {
  const key = gatewayKey(gateway);
  if (key === "") return undefined;
  const vendors = profiles.filter((p) => p.entity_type === "VENDOR");
  const mapped = gatewayMap[key];
  if (mapped) {
    const hit = vendors.find((p) => p.carrier_id === mapped);
    if (hit) return hit;
  }
  const byName = vendors.find((p) => gatewayKey(p.company_name) === key);
  if (byName) return byName;
  const byId = vendors.find((p) => gatewayKey(p.carrier_id.replace(/^(vnd|vendor)[-_]?/i, "")) === key);
  if (byId) return byId;
  if (key.length >= 3) return vendors.find((p) => gatewayKey(p.carrier_id).includes(key) || gatewayKey(p.company_name).includes(key));
  return undefined;
}

export type CompareStatus = "new" | "cheaper" | "same" | "higher" | "invalid";
export const COMPARE_LABEL: Record<CompareStatus, string> = {
  new: "New destination",
  cheaper: "Cheaper",
  same: "Same",
  higher: "Higher",
  invalid: "Needs fixing",
};

export type CompareAgainst = { kind: "system" } | { kind: "sheet"; name: string; rows: SheetRow[]; settings: SheetSettings };

export interface CompareContext {
  base: string;
  settings: SheetSettings;
  workspace: Db;
  gatewayMap: Record<string, string>;
  against: CompareAgainst;
}

export interface CompareResult {
  status: CompareStatus;
  reason: string;
  price_base: number | null;
  reference: number | null;
  reference_source: string;
  delta: number | null;
  delta_pct: number | null;
  client_min: number | null;
  client_max: number | null;
  client_count: number;
  margin_pct: number | null;
}

export function rowProblem(row: SheetRow, settings: SheetSettings, base: string): string {
  const mcc = normalizeMccMnc(row.mcc_mnc);
  if (!mcc.valid) return mcc.reason;
  if (row.price === null) return row.price_note ? `No numeric price (${row.price_note})` : "Price is missing";
  if (toBase(row.price, row.currency, settings, base) === null) return `No exchange rate for ${row.currency.trim().toUpperCase()}`;
  return "";
}

export function compareRow(row: SheetRow, ctx: CompareContext): CompareResult {
  const mcc = normalizeMccMnc(row.mcc_mnc);
  const priceBase = toBase(row.price, row.currency, ctx.settings, ctx.base);
  const empty: CompareResult = {
    status: "invalid", reason: "", price_base: priceBase, reference: null, reference_source: "", delta: null, delta_pct: null,
    client_min: null, client_max: null, client_count: 0, margin_pct: null,
  };
  const problem = rowProblem(row, ctx.settings, ctx.base);
  if (problem) return { ...empty, reason: problem };

  const clients = ctx.workspace.client_rates.filter((c) => c.mcc_mnc === mcc.value);
  const clientMin = clients.length ? Math.min(...clients.map((c) => c.custom_rate)) : null;
  const clientMax = clients.length ? Math.max(...clients.map((c) => c.custom_rate)) : null;
  const margin = clientMin !== null && priceBase !== null && priceBase > 0 ? round2(((clientMin - priceBase) / priceBase) * 100) : null;

  let reference: number | null = null;
  let source = "";
  if (ctx.against.kind === "system") {
    const mapped = matchVendor(ctx.workspace.profiles, row.gateway, ctx.gatewayMap);
    const own = mapped ? ctx.workspace.vendor_rates.find((v) => v.vendor_id === mapped.carrier_id && v.mcc_mnc === mcc.value) : undefined;
    if (own) {
      reference = own.route_cost;
      source = own.vendor_id;
    } else {
      const best = bestRoute(ctx.workspace, mcc.value);
      if (best) {
        reference = best.route_cost;
        source = `${best.vendor_id} (cheapest active)`;
      }
    }
  } else {
    const other = ctx.against;
    const candidates = other.rows
      .filter((r) => normalizeMccMnc(r.mcc_mnc).value === mcc.value)
      .map((r) => ({ r, p: toBase(r.price, r.currency, other.settings, ctx.base) }))
      .filter((x): x is { r: SheetRow; p: number } => x.p !== null);
    const sameGw = candidates.filter((x) => gatewayKey(x.r.gateway) === gatewayKey(row.gateway));
    const pool = sameGw.length ? sameGw : candidates;
    if (pool.length) {
      const best = pool.reduce((a, b) => (b.p < a.p ? b : a));
      reference = best.p;
      source = `${other.name} · ${best.r.gateway || "no gateway"}`;
    }
  }
  if (reference === null || priceBase === null) {
    return { ...empty, status: "new", reason: ctx.against.kind === "system" ? "No vendor rate for this network yet" : "Not in the other sheet", reference_source: "", client_min: clientMin, client_max: clientMax, client_count: clients.length, margin_pct: margin };
  }
  const diffMicro = toMicro(priceBase) - toMicro(reference);
  const status: CompareStatus = diffMicro === 0 ? "same" : diffMicro < 0 ? "cheaper" : "higher";
  return {
    status, reason: "", price_base: priceBase, reference, reference_source: source, delta: priceBase - reference,
    delta_pct: reference > 0 ? round2(((priceBase - reference) / reference) * 100) : null,
    client_min: clientMin, client_max: clientMax, client_count: clients.length, margin_pct: margin,
  };
}

export interface CompareSummary {
  total: number;
  counts: Record<CompareStatus, number>;
}

export function summarise(results: CompareResult[]): CompareSummary {
  const counts: Record<CompareStatus, number> = { new: 0, cheaper: 0, same: 0, higher: 0, invalid: 0 };
  for (const r of results) counts[r.status] += 1;
  return { total: results.length, counts };
}

export interface GatewayUsage {
  gateway: string;
  key: string;
  rows: number;
  vendor_id: string | null;
}

/** Distinct gateways in a sheet with the vendor each one currently maps to. */
export function gatewayUsage(rows: SheetRow[], profiles: CarrierProfile[], gatewayMap: Record<string, string>): GatewayUsage[] {
  const seen = new Map<string, GatewayUsage>();
  for (const r of rows) {
    const key = gatewayKey(r.gateway);
    if (key === "") continue;
    const hit = seen.get(key);
    if (hit) { hit.rows += 1; continue; }
    const vendor = matchVendor(profiles, r.gateway, gatewayMap);
    seen.set(key, { gateway: r.gateway.replace(/\s*\([^)]*\)/g, "").trim() || r.gateway, key, rows: 1, vendor_id: vendor ? vendor.carrier_id : null });
  }
  return [...seen.values()].sort((a, b) => b.rows - a.rows || a.gateway.localeCompare(b.gateway));
}

/* ------------------------------------------------------------------ */
/* Apply sheet rows to the system                                      */
/* ------------------------------------------------------------------ */

export interface SkippedRow {
  id: string;
  label: string;
  reason: string;
}

export interface ApplyReport {
  vendors_created: string[];
  vendor_rates_added: number;
  vendor_rates_updated: number;
  client_rates_added: number;
  client_rates_updated: number;
  repriced: number;
  bypassed: number;
  skipped: SkippedRow[];
}

export interface ApplyResult {
  db: Db;
  gatewayMap: Record<string, string>;
  report: ApplyReport;
}

function rowLabel(r: SheetRow): string {
  return [r.country, r.network].filter(Boolean).join(" · ") || r.mcc_mnc || r.id;
}

function slug(name: string): string {
  return name.replace(/\([^)]*\)/g, "").toUpperCase().replace(/[^A-Z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 36);
}

function freshCarrierId(db: Db, name: string): string {
  const base = `VND-${slug(name) || "GATEWAY"}`;
  let id = base;
  for (let n = 2; db.profiles.some((p) => p.carrier_id.toLowerCase() === id.toLowerCase()); n++) id = `${base}-${n}`;
  return id;
}

export function blankReport(): ApplyReport {
  return { vendors_created: [], vendor_rates_added: 0, vendor_rates_updated: 0, client_rates_added: 0, client_rates_updated: 0, repriced: 0, bypassed: 0, skipped: [] };
}

export interface ApplyOptions {
  base: string;
  settings: SheetSettings;
  gatewayMap: Record<string, string>;
  createMissingVendors: boolean;
  now: string;
}

/**
 * Push sheet prices into vendor_rates (price in the base currency), then run the LCR daemon on every touched network,
 * so unlocked client routes are re-priced and sent to Staging while locked overrides stay untouched.
 */
export function applyAsVendorCosts(db: Db, rows: SheetRow[], opt: ApplyOptions): ApplyResult {
  const report = blankReport();
  let work: Db = { ...db, profiles: [...db.profiles], vendor_rates: [...db.vendor_rates] };
  const gatewayMap = { ...opt.gatewayMap };
  const touched = new Set<string>();
  for (const row of rows) {
    const problem = rowProblem(row, opt.settings, opt.base);
    if (problem) { report.skipped.push({ id: row.id, label: rowLabel(row), reason: problem }); continue; }
    if (gatewayKey(row.gateway) === "") { report.skipped.push({ id: row.id, label: rowLabel(row), reason: "No gateway on this row" }); continue; }
    const mcc = normalizeMccMnc(row.mcc_mnc).value;
    let vendor = matchVendor(work.profiles, row.gateway, gatewayMap);
    if (!vendor) {
      if (!opt.createMissingVendors) { report.skipped.push({ id: row.id, label: rowLabel(row), reason: `No vendor profile for "${row.gateway}"` }); continue; }
      const name = row.gateway.replace(/\s*\([^)]*\)/g, "").trim() || row.gateway.trim();
      vendor = { carrier_id: freshCarrierId(work, name), company_name: name, entity_type: "VENDOR", region: "Global", protocol_preference: "SMPP", wallet_balance: 0, traffic_tier: "Silver", status: "Active" };
      work = { ...work, profiles: [...work.profiles, vendor] };
      report.vendors_created.push(vendor.carrier_id);
    }
    gatewayMap[gatewayKey(row.gateway)] = vendor.carrier_id;
    const cost = round6(toBase(row.price, row.currency, opt.settings, opt.base) as number);
    const index = work.vendor_rates.findIndex((v) => v.vendor_id === vendor.carrier_id && v.mcc_mnc === mcc);
    if (index >= 0) {
      const old = work.vendor_rates[index];
      work.vendor_rates[index] = { ...old, route_cost: cost, ingest_type: "AUTOMATED_INGEST", updated_at: opt.now };
      report.vendor_rates_updated += 1;
    } else {
      work.vendor_rates.push({ id: uid("vr"), vendor_id: vendor.carrier_id, mcc_mnc: mcc, route_cost: cost, ingest_type: "AUTOMATED_INGEST", updated_at: opt.now });
      report.vendor_rates_added += 1;
    }
    touched.add(mcc);
  }
  const result = runLcrDaemon(work, [...touched]);
  report.repriced = result.repriced;
  report.bypassed = result.bypassed;
  return { db: { ...work, client_rates: result.client_rates }, gatewayMap, report };
}

/** Use sheet prices (or targets) as one client's selling price. The rows are locked so the LCR daemon cannot overwrite them. */
export function applyAsClientRates(db: Db, rows: SheetRow[], clientId: string, source: "price" | "target", opt: ApplyOptions): ApplyResult {
  const report = blankReport();
  const client = db.profiles.find((p) => p.carrier_id === clientId && p.entity_type !== "VENDOR");
  const work: Db = { ...db, client_rates: [...db.client_rates] };
  if (!client) {
    report.skipped.push({ id: "", label: clientId, reason: "Pick an existing client or customer profile" });
    return { db, gatewayMap: opt.gatewayMap, report };
  }
  for (const row of rows) {
    const problem = rowProblem(row, opt.settings, opt.base);
    if (problem) { report.skipped.push({ id: row.id, label: rowLabel(row), reason: problem }); continue; }
    const mcc = normalizeMccMnc(row.mcc_mnc).value;
    const value = source === "target" ? targetOf(row, opt.settings, opt.base) : toBase(row.price, row.currency, opt.settings, opt.base);
    if (value === null) { report.skipped.push({ id: row.id, label: rowLabel(row), reason: "No target price" }); continue; }
    const rate = round6(value);
    const best = bestRoute(work, mcc);
    const margin = best ? effectiveMarginPct(rate, best.route_cost) : null;
    const index = work.client_rates.findIndex((c) => c.client_id === clientId && c.mcc_mnc === mcc);
    if (index >= 0) {
      const old = work.client_rates[index];
      work.client_rates[index] = { ...old, custom_rate: rate, manual_override_lock: true, target_margin_pct: margin === null ? old.target_margin_pct : margin, approval_status: rate !== old.custom_rate ? "Staging" : old.approval_status };
      report.client_rates_updated += 1;
    } else {
      work.client_rates.push({ id: uid("cr"), client_id: clientId, mcc_mnc: mcc, custom_rate: rate, target_margin_pct: margin === null ? TIER_MARGIN_PCT[client.traffic_tier] : margin, manual_override_lock: true, approval_status: "Staging" });
      report.client_rates_added += 1;
    }
  }
  return { db: work, gatewayMap: opt.gatewayMap, report };
}

/* ------------------------------------------------------------------ */
/* Importing a table (xlsx / csv) into sheet rows                      */
/* ------------------------------------------------------------------ */

export const COLUMN_FIELDS = ["date_inserted", "country", "network", "mcc_mnc", "gateway", "currency", "price", "target", "exclusivity", "features", "remarks", "dt_price", "dt_gateway", "ignore"] as const;
export type ColumnField = (typeof COLUMN_FIELDS)[number];
export const FIELD_LABEL: Record<ColumnField, string> = {
  date_inserted: "Date inserted", country: "Country", network: "Network name", mcc_mnc: "MCC-MNC", gateway: "Gateway / vendor",
  currency: "Currency", price: "Current price", target: "Target price (file)", exclusivity: "Exclusive / preferred",
  features: "Features", remarks: "Additional remarks", dt_price: "DT price (remarks from DT)", dt_gateway: "DT gateway", ignore: "Ignore this column",
};

export interface TableCell {
  value: string | number | boolean | null;
  /** Present when the cell holds a formula ("" for a shared-formula follower whose text is not stored). */
  formula?: string;
}

const cellText = (c: TableCell | undefined): string => (c === undefined || c.value === null ? "" : String(c.value).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, "").trim());

/** First row in the top 15 that looks like a header (at least 3 non-empty text cells). */
export function findHeaderRow(rows: TableCell[][]): number {
  for (let i = 0; i < Math.min(rows.length, 15); i++) {
    const texts = rows[i].filter((c) => typeof c.value === "string" && c.value.trim() !== "");
    if (texts.length >= 3) return i;
  }
  return 0;
}

/** Header texts padded to the widest row, so unlabeled columns beyond the header's last text cell are still offered. */
export function headersOf(rows: TableCell[][], headerRow: number): string[] {
  const width = rows.slice(0, 300).reduce((w, r) => Math.max(w, r.length), 0);
  const raw = rows[headerRow] ?? [];
  return Array.from({ length: width }, (_v, i) => cellText(raw[i]));
}

/** Spreadsheet column letter: 0 -> A, 13 -> N. */
export function columnLetter(i: number): string {
  let n = i + 1;
  let out = "";
  while (n > 0) { const r = (n - 1) % 26; out = String.fromCharCode(65 + r) + out; n = Math.floor((n - 1) / 26); }
  return out;
}

/** Guess the meaning of each column from its header text; unlabeled text next to the DT price is the DT gateway. */
export function suggestMapping(headers: string[], body: TableCell[][]): ColumnField[] {
  const used = new Set<ColumnField>();
  const out: ColumnField[] = headers.map((h) => {
    const t = h.toLowerCase().trim();
    let f: ColumnField = "ignore";
    if (/target/.test(t)) f = "target";
    else if (/remarks?\s*from\s*dt|^dt\b.*(price|rate|remark)/.test(t)) f = "dt_price";
    else if (/mcc|mnc/.test(t)) f = "mcc_mnc";
    else if (/date/.test(t)) f = "date_inserted";
    else if (/^country/.test(t)) f = "country";
    else if (/network|operator/.test(t)) f = "network";
    else if (/gw|gateway|vendor|supplier|route/.test(t)) f = "gateway";
    else if (/currency|^cur$|ccy/.test(t)) f = "currency";
    else if (/(current|price|rate|cost)/.test(t)) f = "price";
    else if (/exclusiv|prefer/.test(t)) f = "exclusivity";
    else if (/feature/.test(t)) f = "features";
    else if (/remark|note|comment/.test(t)) f = "remarks";
    if (f !== "ignore" && used.has(f)) f = "ignore";
    if (f !== "ignore") used.add(f);
    return f;
  });
  const dt = out.indexOf("dt_price");
  if (dt >= 0 && dt + 1 < out.length && headers[dt + 1].trim() === "" && !used.has("dt_gateway")) {
    const texts = body.filter((r) => typeof r[dt + 1]?.value === "string" && cellText(r[dt + 1]) !== "").length;
    if (texts > 0) out[dt + 1] = "dt_gateway";
  }
  return out;
}

const numOrNull = (c: TableCell | undefined): number | null => {
  if (c === undefined || c.value === null) return null;
  const p = parsePrice(c.value);
  return p.price;
};

/** Reads discount and exchange rates out of formulas such as G2-G2*0.1 and (G11*0.872-G11*0.872*0.1). */
export function inferSettings(pairs: { currency: string; formula: string }[], base: string): SheetSettings {
  const settings: SheetSettings = { fx: {}, discount_pct: 0 };
  const discounts: number[] = [];
  for (const { currency, formula } of pairs) {
    const factors = [...formula.matchAll(/\*\s*(\d*\.?\d+)/g)].map((m) => Number(m[1])).filter((n) => Number.isFinite(n) && n > 0 && n < 100);
    const cur = currency.trim().toUpperCase();
    if (factors.length === 1) discounts.push(factors[0]);
    else if (factors.length >= 2) {
      discounts.push(factors[factors.length - 1]);
      if (cur !== "" && cur !== base.toUpperCase() && settings.fx[cur] === undefined && factors[0] > 0) settings.fx[cur] = factors[0];
    }
  }
  if (discounts.length) {
    const counts = new Map<number, number>();
    for (const d of discounts) counts.set(d, (counts.get(d) ?? 0) + 1);
    const top = [...counts.entries()].sort((a, b) => b[1] - a[1])[0][0];
    settings.discount_pct = round2(top * 100);
  }
  return settings;
}

export interface BuiltRows {
  rows: SheetRow[];
  settings: SheetSettings;
  skipped: number;
}

/** Turns the body rows of an uploaded table into editable sheet rows using the chosen column mapping. */
export function buildSheetRows(body: TableCell[][], mapping: ColumnField[], base: string): BuiltRows {
  const at = (f: ColumnField): number => mapping.indexOf(f);
  const ix = {
    date: at("date_inserted"), country: at("country"), network: at("network"), mcc: at("mcc_mnc"), gw: at("gateway"), cur: at("currency"),
    price: at("price"), target: at("target"), excl: at("exclusivity"), feat: at("features"), rem: at("remarks"), dt: at("dt_price"), dtgw: at("dt_gateway"),
  };
  const text = (r: TableCell[], i: number): string => (i < 0 ? "" : cellText(r[i]));
  const rows: SheetRow[] = [];
  const formulas: { currency: string; formula: string }[] = [];
  let skipped = 0;
  for (const r of body) {
    const mccRaw = text(r, ix.mcc);
    const hasContent = [ix.country, ix.network, ix.mcc, ix.price, ix.gw].some((i) => i >= 0 && cellText(r[i]) !== "");
    if (!hasContent) { skipped += 1; continue; }
    const price = ix.price >= 0 ? parsePrice(r[ix.price]?.value ?? null) : { price: null, note: "" };
    const mcc = normalizeMccMnc(mccRaw);
    const currency = text(r, ix.cur).toUpperCase().slice(0, 8);
    let targetOverride: number | null = null;
    if (ix.target >= 0) {
      const t = r[ix.target];
      if (t && t.formula !== undefined) { if (t.formula !== "") formulas.push({ currency, formula: t.formula }); }
      else if (t && typeof t.value === "number" && Number.isFinite(t.value)) targetOverride = t.value;
    }
    rows.push({
      id: `r${rows.length + 1}`, date_inserted: text(r, ix.date).slice(0, 40), country: text(r, ix.country).slice(0, 80), network: text(r, ix.network).slice(0, 120),
      mcc_mnc: mcc.valid || mccRaw !== "" ? mcc.value.slice(0, 40) : "", gateway: text(r, ix.gw).slice(0, 120), currency, price: price.price, price_note: price.note,
      target_override: targetOverride, exclusivity: text(r, ix.excl).slice(0, 300), features: text(r, ix.feat).slice(0, 1000), remarks: text(r, ix.rem).slice(0, 1000),
      dt_price: ix.dt >= 0 ? numOrNull(r[ix.dt]) : null, dt_gateway: text(r, ix.dtgw).slice(0, 120),
    });
  }
  const settings = inferSettings(formulas, base);
  return { rows, settings, skipped };
}

/* ------------------------------------------------------------------ */
/* Validation of what the browser sends (server side)                  */
/* ------------------------------------------------------------------ */

export const LIMITS = { profiles: 5000, rates: 50000, sheets: 200, sheetRows: 50000, mapEntries: 2000 };

export type Checked<T> = { ok: true; value: T } | { ok: false; error: string };

const str = (v: unknown, max: number): string => String(v ?? "").replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, "").trim().slice(0, max);
const num = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? v : null);
const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

export function sanitizeWorkspace(input: unknown): Checked<Omit<Workspace, "version">> {
  if (!isObj(input)) return { ok: false, error: "Workspace must be an object." };
  const rawProfiles = Array.isArray(input.profiles) ? input.profiles : [];
  const rawVendor = Array.isArray(input.vendor_rates) ? input.vendor_rates : [];
  const rawClient = Array.isArray(input.client_rates) ? input.client_rates : [];
  if (rawProfiles.length > LIMITS.profiles || rawVendor.length > LIMITS.rates || rawClient.length > LIMITS.rates) return { ok: false, error: "Too many records in one workspace." };

  const profiles: CarrierProfile[] = [];
  const ids = new Set<string>();
  for (const p of rawProfiles) {
    if (!isObj(p)) return { ok: false, error: "A profile is not an object." };
    const carrier_id = str(p.carrier_id, 48);
    if (!CARRIER_ID_RE.test(carrier_id)) return { ok: false, error: `Invalid carrier_id "${carrier_id}".` };
    if (ids.has(carrier_id.toLowerCase())) return { ok: false, error: `Duplicate carrier_id ${carrier_id}.` };
    ids.add(carrier_id.toLowerCase());
    const company_name = str(p.company_name, 120);
    if (company_name === "") return { ok: false, error: `${carrier_id} needs a company_name.` };
    const wallet = num(p.wallet_balance);
    if (wallet === null || Math.abs(wallet) > 1e12) return { ok: false, error: `${carrier_id} has an invalid wallet_balance.` };
    profiles.push({
      carrier_id, company_name, entity_type: pickOne(ENTITY_TYPES, p.entity_type, "CLIENT"), region: pickOne(REGIONS, p.region, "Global"),
      protocol_preference: pickOne(PROTOCOLS, p.protocol_preference, "SMPP"), wallet_balance: round6(wallet), traffic_tier: pickOne(TIERS, p.traffic_tier, "Silver"),
      status: pickOne(PROFILE_STATUSES, p.status, "Staging"),
    });
  }
  const byId = new Map(profiles.map((p) => [p.carrier_id, p]));

  const vendor_rates: VendorRate[] = [];
  const vKeys = new Set<string>();
  const vIds = new Set<string>();
  for (const r of rawVendor) {
    if (!isObj(r)) return { ok: false, error: "A vendor rate is not an object." };
    const id = str(r.id, 60);
    const vendor_id = str(r.vendor_id, 48);
    const mcc_mnc = str(r.mcc_mnc, 10);
    const cost = num(r.route_cost);
    if (id === "" || vIds.has(id)) return { ok: false, error: "A vendor rate has a missing or duplicate id." };
    vIds.add(id);
    if (byId.get(vendor_id)?.entity_type !== "VENDOR") return { ok: false, error: `vendor_rates.vendor_id ${vendor_id} must be an existing VENDOR profile.` };
    if (!MCC_MNC_RE.test(mcc_mnc)) return { ok: false, error: `Invalid mcc_mnc "${mcc_mnc}" on a vendor rate.` };
    if (cost === null || cost < 0 || cost > 1e6) return { ok: false, error: `Invalid route_cost for ${vendor_id} ${mcc_mnc}.` };
    if (vKeys.has(`${vendor_id}|${mcc_mnc}`)) return { ok: false, error: `Duplicate vendor rate ${vendor_id} ${mcc_mnc}.` };
    vKeys.add(`${vendor_id}|${mcc_mnc}`);
    vendor_rates.push({ id, vendor_id, mcc_mnc, route_cost: round6(cost), ingest_type: pickOne(INGEST_TYPES, r.ingest_type, "AUTOMATED_INGEST"), updated_at: str(r.updated_at, 40) });
  }

  const client_rates: ClientRate[] = [];
  const cKeys = new Set<string>();
  const cIds = new Set<string>();
  for (const r of rawClient) {
    if (!isObj(r)) return { ok: false, error: "A client rate is not an object." };
    const id = str(r.id, 60);
    const client_id = str(r.client_id, 48);
    const mcc_mnc = str(r.mcc_mnc, 10);
    const rate = num(r.custom_rate);
    const margin = num(r.target_margin_pct);
    if (id === "" || cIds.has(id)) return { ok: false, error: "A client rate has a missing or duplicate id." };
    cIds.add(id);
    const owner = byId.get(client_id);
    if (!owner || owner.entity_type === "VENDOR") return { ok: false, error: `client_rates.client_id ${client_id} must be an existing CLIENT or CUSTOMER profile.` };
    if (!MCC_MNC_RE.test(mcc_mnc)) return { ok: false, error: `Invalid mcc_mnc "${mcc_mnc}" on a client rate.` };
    if (rate === null || rate < 0 || rate > 1e6) return { ok: false, error: `Invalid custom_rate for ${client_id} ${mcc_mnc}.` };
    if (cKeys.has(`${client_id}|${mcc_mnc}`)) return { ok: false, error: `Duplicate client rate ${client_id} ${mcc_mnc}.` };
    cKeys.add(`${client_id}|${mcc_mnc}`);
    client_rates.push({
      id, client_id, mcc_mnc, custom_rate: round6(rate), target_margin_pct: margin === null ? 0 : round2(Math.max(-1e5, Math.min(1e5, margin))),
      manual_override_lock: r.manual_override_lock === true, approval_status: pickOne(APPROVALS, r.approval_status, "Staging"),
      ...(str(r.approved_by, 120) ? { approved_by: str(r.approved_by, 120), approved_at: str(r.approved_at, 40) } : {}),
    });
  }

  const rawSettings = isObj(input.settings) ? input.settings : {};
  const cur = str(rawSettings.base_currency, 3).toUpperCase();
  const gateway_map: Record<string, string> = {};
  if (isObj(rawSettings.gateway_map)) {
    const entries = Object.entries(rawSettings.gateway_map);
    if (entries.length > LIMITS.mapEntries) return { ok: false, error: "Too many gateway mappings." };
    for (const [k, v] of entries) {
      const key = gatewayKey(k);
      const target = str(v, 48);
      if (key !== "" && byId.get(target)?.entity_type === "VENDOR") gateway_map[key] = target;
    }
  }
  return { ok: true, value: { profiles, vendor_rates, client_rates, settings: { base_currency: /^[A-Z]{3}$/.test(cur) ? cur : "EUR", gateway_map } } };
}

export function sanitizeSettings(v: unknown): SheetSettings {
  const o = isObj(v) ? v : {};
  const fx: Record<string, number> = {};
  if (isObj(o.fx)) {
    for (const [k, rate] of Object.entries(o.fx).slice(0, 30)) {
      const code = k.trim().toUpperCase();
      const n = num(rate);
      if (/^[A-Z]{3}$/.test(code) && n !== null && n > 0 && n < 1e6) fx[code] = n;
    }
  }
  const d = num(o.discount_pct);
  return { fx, discount_pct: d === null ? 0 : round2(Math.max(0, Math.min(100, d))) };
}

export function sanitizeRows(input: unknown): Checked<SheetRow[]> {
  if (!Array.isArray(input)) return { ok: false, error: "rows must be an array." };
  if (input.length > LIMITS.sheetRows) return { ok: false, error: `A sheet can hold at most ${LIMITS.sheetRows} rows.` };
  const out: SheetRow[] = [];
  const seen = new Set<string>();
  for (const r of input) {
    if (!isObj(r)) return { ok: false, error: "A row is not an object." };
    let id = str(r.id, 60);
    if (id === "" || seen.has(id)) id = `r${out.length + 1}-${Math.random().toString(36).slice(2, 7)}`;
    seen.add(id);
    const price = num(r.price);
    const target = num(r.target_override);
    const dt = num(r.dt_price);
    out.push({
      id, date_inserted: str(r.date_inserted, 40), country: str(r.country, 80), network: str(r.network, 120), mcc_mnc: str(r.mcc_mnc, 40), gateway: str(r.gateway, 120),
      currency: str(r.currency, 8).toUpperCase(), price: price !== null && price >= 0 ? price : null, price_note: str(r.price_note, 200),
      target_override: target !== null && target >= 0 ? target : null, exclusivity: str(r.exclusivity, 300), features: str(r.features, 1000), remarks: str(r.remarks, 1000),
      dt_price: dt !== null && dt >= 0 ? dt : null, dt_gateway: str(r.dt_gateway, 120),
    });
  }
  return { ok: true, value: out };
}
