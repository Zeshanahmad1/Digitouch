/**
 * Wholesale SMS Carrier Billing console (mock, runs fully on local React state).
 *
 * Every field name below matches a column in artifacts/schema/noc-platform.sql:
 *   customer_vendor_profiles  -> CarrierProfile
 *   vendor_rates              -> VendorRate
 *   client_rates              -> ClientRate
 * The functions runLcrDaemon / repriceClientTier / unlockRecalc are the in-browser twins of the
 * PL/pgSQL objects fn_process_lcr_margin, fn_process_profile_change and fn_client_rate_sync.
 *
 * Preview route in the sandbox:  /preview/WorkTools
 */
import { useMemo, useRef, useState } from "react";
import type { ChangeEvent, FormEvent, ReactNode } from "react";
import {
  Activity,
  CheckCircle2,
  Lock,
  Pencil,
  Plus,
  Save,
  Trash2,
  Unlock,
  Upload,
  Wallet,
  X,
} from "lucide-react";

/* ------------------------------------------------------------------ */
/* Types (1:1 with the SQL CHECK constraints)                          */
/* ------------------------------------------------------------------ */

const ENTITY_TYPES = ["CUSTOMER", "VENDOR", "CLIENT"] as const;
const REGIONS = ["UK", "UAE", "Asia", "Global"] as const;
const PROTOCOLS = ["SMPP", "HTTP_API", "IP_BIND", "SSL_TLS"] as const;
const TIERS = ["Silver", "Gold", "Platinum"] as const;
const PROFILE_STATUSES = ["Active", "Suspended", "Staging"] as const;
const INGEST_TYPES = ["AUTOMATED_INGEST", "MANUAL_OVERRIDE"] as const;

export type EntityType = (typeof ENTITY_TYPES)[number];
export type Region = (typeof REGIONS)[number];
export type ProtocolPreference = (typeof PROTOCOLS)[number];
export type TrafficTier = (typeof TIERS)[number];
export type ProfileStatus = (typeof PROFILE_STATUSES)[number];
export type IngestType = (typeof INGEST_TYPES)[number];
export type ApprovalStatus = "Staging" | "Deployed";
type ApprovalFilter = "All" | ApprovalStatus;
type Tab = "profiles" | "matrix";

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
}

interface Db {
  profiles: CarrierProfile[];
  vendor_rates: VendorRate[];
  client_rates: ClientRate[];
}

interface ProfileForm {
  carrier_id: string;
  company_name: string;
  entity_type: EntityType;
  region: Region;
  protocol_preference: ProtocolPreference;
  wallet_balance: string;
  traffic_tier: TrafficTier;
  status: ProfileStatus;
}

interface IngestForm {
  vendor_id: string;
  mcc_mnc: string;
  route_cost: string;
  ingest_type: IngestType;
}

interface Notice {
  tone: "ok" | "warn" | "error";
  text: string;
}

interface BestRoute {
  vendor_id: string;
  route_cost: number;
}

/* ------------------------------------------------------------------ */
/* Pure billing logic                                                  */
/* ------------------------------------------------------------------ */

/** Margin on top of the cheapest active vendor route. Mirrors fn_lcr_tier_margin_pct(). */
export const TIER_MARGIN_PCT: Record<TrafficTier, number> = { Silver: 20, Gold: 12, Platinum: 5 };

const MICRO = 1_000_000;
const CARRIER_ID_RE = /^[A-Za-z0-9][A-Za-z0-9._-]{1,47}$/;
const MCC_MNC_RE = /^[0-9]{3}-[0-9]{2,3}$/;

const toMicro = (n: number): number => Math.round(n * MICRO);
const round6 = (n: number): number => toMicro(n) / MICRO;
const round2 = (n: number): number => Math.round(n * 100) / 100;

/** Integer micro-unit maths so 6-decimal prices never drift (same rounding as NUMERIC(12,6)). */
export function priceFromCost(cost: number, tier: TrafficTier): number {
  return Math.round((toMicro(cost) * (100 + TIER_MARGIN_PCT[tier])) / 100) / MICRO;
}

export function effectiveMarginPct(rate: number, cost: number): number | null {
  if (!(cost > 0)) return null;
  return round2(((rate - cost) / cost) * 100);
}

function pick<T extends string>(list: readonly T[], value: string, fallback: T): T {
  const found = list.find((item) => item === value);
  return found === undefined ? fallback : found;
}

function parseDecimal(raw: string): number | null {
  const text = raw.trim();
  if (!/^-?\d+(\.\d+)?$/.test(text)) return null;
  const n = Number(text);
  return Number.isFinite(n) ? n : null;
}

function tierOf(db: Db, clientId: string): TrafficTier {
  const profile = db.profiles.find((p) => p.carrier_id === clientId);
  return profile ? profile.traffic_tier : "Silver";
}

/** Cheapest cost among ACTIVE vendors for one network. Mirrors fn_lcr_best_cost(). */
export function bestRoute(db: Db, mccMnc: string): BestRoute | null {
  let best: BestRoute | null = null;
  for (const rate of db.vendor_rates) {
    if (rate.mcc_mnc !== mccMnc) continue;
    const vendor = db.profiles.find((p) => p.carrier_id === rate.vendor_id);
    if (!vendor || vendor.entity_type !== "VENDOR" || vendor.status !== "Active") continue;
    if (
      best === null ||
      rate.route_cost < best.route_cost ||
      (rate.route_cost === best.route_cost && rate.vendor_id < best.vendor_id)
    ) {
      best = { vendor_id: rate.vendor_id, route_cost: rate.route_cost };
    }
  }
  return best;
}

interface DaemonResult {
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
    return {
      ...row,
      custom_rate: rate,
      target_margin_pct: pct,
      approval_status: rate !== row.custom_rate ? "Staging" : row.approval_status,
    };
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
    return {
      ...row,
      custom_rate: rate,
      target_margin_pct: pct,
      approval_status: rate !== row.custom_rate ? "Staging" : row.approval_status,
    };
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
  return {
    ...unlocked,
    custom_rate: rate,
    target_margin_pct: TIER_MARGIN_PCT[tier],
    approval_status: rate !== row.custom_rate ? "Staging" : row.approval_status,
  };
}

/* ------------------------------------------------------------------ */
/* Seed data (same records as the SQL seed block)                      */
/* ------------------------------------------------------------------ */

const NOW_ISO = new Date().toISOString();

function buildSeed(): Db {
  const profiles: CarrierProfile[] = [
    { carrier_id: "VND-GULFLINK-UAE", company_name: "GulfLink Telecom FZ-LLC", entity_type: "VENDOR", region: "UAE", protocol_preference: "SMPP", wallet_balance: 25000, traffic_tier: "Platinum", status: "Active" },
    { carrier_id: "VND-BRITWAVE-UK", company_name: "BritWave Messaging Ltd", entity_type: "VENDOR", region: "UK", protocol_preference: "SMPP", wallet_balance: 18000, traffic_tier: "Gold", status: "Active" },
    { carrier_id: "VND-ASIAGATE-ASIA", company_name: "AsiaGate Carrier Hub", entity_type: "VENDOR", region: "Asia", protocol_preference: "SSL_TLS", wallet_balance: 12000, traffic_tier: "Silver", status: "Active" },
    { carrier_id: "VND-ORBITX-GLB", company_name: "OrbitX Global Routes", entity_type: "VENDOR", region: "Global", protocol_preference: "HTTP_API", wallet_balance: 40000, traffic_tier: "Gold", status: "Active" },
    { carrier_id: "CLT-DT-RETAIL", company_name: "Digi-Touch Retail Alerts", entity_type: "CLIENT", region: "UK", protocol_preference: "IP_BIND", wallet_balance: 5400.5, traffic_tier: "Gold", status: "Active" },
    { carrier_id: "CLT-PAYGATE-UAE", company_name: "PayGate Verify", entity_type: "CLIENT", region: "UAE", protocol_preference: "HTTP_API", wallet_balance: 9800, traffic_tier: "Platinum", status: "Active" },
    { carrier_id: "CUS-QUICKCART-ASIA", company_name: "QuickCart Commerce", entity_type: "CUSTOMER", region: "Asia", protocol_preference: "SMPP", wallet_balance: 1250.75, traffic_tier: "Silver", status: "Active" },
    { carrier_id: "CUS-HEALTHLINE-UK", company_name: "HealthLine Reminders", entity_type: "CUSTOMER", region: "UK", protocol_preference: "SSL_TLS", wallet_balance: 300, traffic_tier: "Silver", status: "Staging" },
  ];

  const vr = (n: number, vendor_id: string, mcc_mnc: string, route_cost: number, ingest_type: IngestType): VendorRate => ({
    id: `vr-${n}`,
    vendor_id,
    mcc_mnc,
    route_cost,
    ingest_type,
    updated_at: NOW_ISO,
  });
  const vendor_rates: VendorRate[] = [
    vr(1, "VND-GULFLINK-UAE", "424-02", 0.021, "AUTOMATED_INGEST"),
    vr(2, "VND-GULFLINK-UAE", "424-03", 0.0195, "AUTOMATED_INGEST"),
    vr(3, "VND-BRITWAVE-UK", "234-10", 0.031, "AUTOMATED_INGEST"),
    vr(4, "VND-BRITWAVE-UK", "234-15", 0.0295, "AUTOMATED_INGEST"),
    vr(5, "VND-ASIAGATE-ASIA", "410-01", 0.0042, "AUTOMATED_INGEST"),
    vr(6, "VND-ASIAGATE-ASIA", "424-02", 0.0225, "MANUAL_OVERRIDE"),
    vr(7, "VND-ORBITX-GLB", "424-02", 0.02, "AUTOMATED_INGEST"),
    vr(8, "VND-ORBITX-GLB", "234-10", 0.033, "AUTOMATED_INGEST"),
    vr(9, "VND-ORBITX-GLB", "410-01", 0.0048, "AUTOMATED_INGEST"),
  ];

  const base: Db = { profiles, vendor_rates, client_rates: [] };
  const cr = (
    n: number,
    client_id: string,
    mcc_mnc: string,
    approval_status: ApprovalStatus,
    lockedRate: number | null,
  ): ClientRate => {
    const tier = tierOf(base, client_id);
    const best = bestRoute(base, mcc_mnc);
    const auto = best === null ? 0 : priceFromCost(best.route_cost, tier);
    const rate = lockedRate === null ? auto : lockedRate;
    const margin = lockedRate === null || best === null ? TIER_MARGIN_PCT[tier] : effectiveMarginPct(rate, best.route_cost) ?? TIER_MARGIN_PCT[tier];
    return {
      id: `cr-${n}`,
      client_id,
      mcc_mnc,
      custom_rate: rate,
      target_margin_pct: margin,
      manual_override_lock: lockedRate !== null,
      approval_status,
    };
  };
  const client_rates: ClientRate[] = [
    cr(1, "CLT-DT-RETAIL", "234-10", "Deployed", null),
    cr(2, "CLT-DT-RETAIL", "234-15", "Deployed", null),
    cr(3, "CLT-PAYGATE-UAE", "424-02", "Staging", null),
    cr(4, "CLT-PAYGATE-UAE", "424-03", "Deployed", 0.023),
    cr(5, "CUS-QUICKCART-ASIA", "410-01", "Staging", null),
    cr(6, "CUS-QUICKCART-ASIA", "424-02", "Deployed", null),
  ];
  return { profiles, vendor_rates, client_rates };
}

const EMPTY_PROFILE_FORM: ProfileForm = {
  carrier_id: "",
  company_name: "",
  entity_type: "CLIENT",
  region: "UK",
  protocol_preference: "SMPP",
  wallet_balance: "0",
  traffic_tier: "Silver",
  status: "Staging",
};

/* ------------------------------------------------------------------ */
/* Presentation helpers                                                */
/* ------------------------------------------------------------------ */

const inputCls =
  "w-full rounded-md border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-sm text-slate-100 placeholder:text-slate-500 outline-none focus:border-cyan-500 focus:ring-1 focus:ring-cyan-500 disabled:opacity-50";
const btnCls =
  "inline-flex items-center gap-1.5 rounded-md border border-slate-700 bg-slate-800 px-3 py-1.5 text-xs font-semibold text-slate-100 hover:bg-slate-700 disabled:opacity-50";
const primaryBtnCls =
  "inline-flex items-center gap-1.5 rounded-md bg-cyan-600 px-3 py-1.5 text-xs font-bold text-white hover:bg-cyan-500 disabled:opacity-50";
const cardCls = "rounded-xl border border-slate-800 bg-slate-900 p-4";
const thCls = "whitespace-nowrap px-3 py-2 text-left text-[11px] font-bold uppercase tracking-wide text-slate-400";
const tdCls = "px-3 py-2 align-middle text-sm text-slate-200";

const fmtRate = (n: number): string => n.toFixed(6);
const fmtMoney = (n: number): string =>
  n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 6 });

function Pill({ tone, children }: { tone: "emerald" | "amber" | "red" | "cyan" | "slate" | "violet"; children: ReactNode }) {
  const map: Record<string, string> = {
    emerald: "border-emerald-500/40 bg-emerald-500/10 text-emerald-300",
    amber: "border-amber-500/40 bg-amber-500/10 text-amber-300",
    red: "border-red-500/40 bg-red-500/10 text-red-300",
    cyan: "border-cyan-500/40 bg-cyan-500/10 text-cyan-300",
    violet: "border-violet-500/40 bg-violet-500/10 text-violet-300",
    slate: "border-slate-600 bg-slate-800 text-slate-300",
  };
  return (
    <span className={`inline-block whitespace-nowrap rounded-full border px-2 py-0.5 text-[11px] font-bold ${map[tone]}`}>
      {children}
    </span>
  );
}

function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label className="block text-[11px] font-bold uppercase tracking-wide text-slate-400">
      {label}
      <div className="mt-1 normal-case tracking-normal">{children}</div>
    </label>
  );
}

function Stat({ label, value, tone }: { label: string; value: number; tone: string }) {
  return (
    <div className="rounded-xl border border-slate-800 bg-slate-900 px-4 py-3">
      <div className="text-[11px] font-bold uppercase tracking-wide text-slate-400">{label}</div>
      <div className={`mt-1 text-2xl font-black ${tone}`}>{value}</div>
    </div>
  );
}

function statusTone(status: ProfileStatus): "emerald" | "amber" | "red" {
  if (status === "Active") return "emerald";
  if (status === "Staging") return "amber";
  return "red";
}

/* ------------------------------------------------------------------ */
/* Component                                                           */
/* ------------------------------------------------------------------ */

/**
 * canManage=false gives a view-only console: nobody can add, edit, delete, lock, ingest or approve.
 * The live app passes true only for the Senior Operations Manager and the Cloud Administrator.
 */
export default function WorkTools({ canManage = true }: { canManage?: boolean }) {
  const [db, setDb] = useState<Db>(buildSeed);
  const [tab, setTab] = useState<Tab>("profiles");
  const [notice, setNotice] = useState<Notice | null>(null);
  const [form, setForm] = useState<ProfileForm>(EMPTY_PROFILE_FORM);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [ingest, setIngest] = useState<IngestForm>({
    vendor_id: "VND-ORBITX-GLB",
    mcc_mnc: "424-02",
    route_cost: "0.018",
    ingest_type: "AUTOMATED_INGEST",
  });
  const [filter, setFilter] = useState<ApprovalFilter>("All");
  const [rateDrafts, setRateDrafts] = useState<Record<string, string>>({});
  const idCounter = useRef<number>(1000);

  const nextId = (prefix: string): string => {
    idCounter.current += 1;
    return `${prefix}-${idCounter.current}`;
  };

  /** Returns true (and tells the user) when this person may not change anything. */
  const denied = (): boolean => {
    if (canManage) return false;
    setNotice({ tone: "error", text: "View only: the Senior Operations Manager or Cloud Administrator must make and approve changes." });
    return true;
  };

  const nameOf = (carrierId: string): string => {
    const p = db.profiles.find((x) => x.carrier_id === carrierId);
    return p ? p.company_name : carrierId;
  };

  const vendors = useMemo(() => db.profiles.filter((p) => p.entity_type === "VENDOR"), [db.profiles]);

  const stagingCount = db.client_rates.filter((r) => r.approval_status === "Staging").length;
  const deployedCount = db.client_rates.length - stagingCount;
  const lockedCount = db.client_rates.filter((r) => r.manual_override_lock).length;

  const visibleRates = useMemo(
    () => db.client_rates.filter((r) => filter === "All" || r.approval_status === filter),
    [db.client_rates, filter],
  );

  /* ---------------- Carrier profile CRUD ---------------- */

  const setFormField = <K extends keyof ProfileForm>(key: K, value: ProfileForm[K]): void =>
    setForm((prev) => ({ ...prev, [key]: value }));

  const resetForm = (): void => {
    setForm(EMPTY_PROFILE_FORM);
    setEditingId(null);
  };

  const startEdit = (profile: CarrierProfile): void => {
    if (denied()) return;
    setEditingId(profile.carrier_id);
    setForm({
      carrier_id: profile.carrier_id,
      company_name: profile.company_name,
      entity_type: profile.entity_type,
      region: profile.region,
      protocol_preference: profile.protocol_preference,
      wallet_balance: String(profile.wallet_balance),
      traffic_tier: profile.traffic_tier,
      status: profile.status,
    });
    setTab("profiles");
    setNotice(null);
  };

  const submitProfile = (event: FormEvent<HTMLFormElement>): void => {
    event.preventDefault();
    if (denied()) return;
    const carrierId = form.carrier_id.trim();
    const company = form.company_name.trim();
    const wallet = form.wallet_balance.trim() === "" ? 0 : parseDecimal(form.wallet_balance);

    if (!CARRIER_ID_RE.test(carrierId)) {
      setNotice({ tone: "error", text: "carrier_id must be 2-48 characters: letters, digits, dot, dash or underscore, starting with a letter or digit." });
      return;
    }
    if (company === "") {
      setNotice({ tone: "error", text: "company_name is required." });
      return;
    }
    if (wallet === null) {
      setNotice({ tone: "error", text: "wallet_balance must be a plain number such as 1250.75." });
      return;
    }
    const walletValue = round6(wallet);

    if (editingId === null) {
      const clash = db.profiles.some((p) => p.carrier_id.toLowerCase() === carrierId.toLowerCase());
      if (clash) {
        setNotice({ tone: "error", text: `carrier_id ${carrierId} already exists.` });
        return;
      }
      const created: CarrierProfile = {
        carrier_id: carrierId,
        company_name: company,
        entity_type: form.entity_type,
        region: form.region,
        protocol_preference: form.protocol_preference,
        wallet_balance: walletValue,
        traffic_tier: form.traffic_tier,
        status: form.status,
      };
      setDb({ ...db, profiles: [...db.profiles, created] });
      setNotice({ tone: "ok", text: `Added ${created.entity_type} ${created.carrier_id} (${created.company_name}).` });
      resetForm();
      return;
    }

    const index = db.profiles.findIndex((p) => p.carrier_id === editingId);
    if (index < 0) {
      setNotice({ tone: "error", text: `${editingId} no longer exists.` });
      resetForm();
      return;
    }
    const old = db.profiles[index];
    if (old.entity_type !== form.entity_type) {
      const ownsVendorRates = db.vendor_rates.some((v) => v.vendor_id === old.carrier_id);
      const ownsClientRates = db.client_rates.some((c) => c.client_id === old.carrier_id);
      if (form.entity_type !== "VENDOR" && ownsVendorRates) {
        setNotice({ tone: "error", text: `${old.carrier_id} still owns vendor_rates; delete them before changing entity_type.` });
        return;
      }
      if (form.entity_type === "VENDOR" && ownsClientRates) {
        setNotice({ tone: "error", text: `${old.carrier_id} still owns client_rates; delete them before changing entity_type.` });
        return;
      }
    }
    const updated: CarrierProfile = {
      carrier_id: old.carrier_id,
      company_name: company,
      entity_type: form.entity_type,
      region: form.region,
      protocol_preference: form.protocol_preference,
      wallet_balance: walletValue,
      traffic_tier: form.traffic_tier,
      status: form.status,
    };
    let next: Db = { ...db, profiles: db.profiles.map((p, i) => (i === index ? updated : p)) };
    const extras: string[] = [];

    if (updated.entity_type === "VENDOR" && old.status !== updated.status) {
      const codes = db.vendor_rates.filter((v) => v.vendor_id === updated.carrier_id).map((v) => v.mcc_mnc);
      const result = runLcrDaemon(next, codes);
      next = { ...next, client_rates: result.client_rates };
      extras.push(`LCR re-run: ${result.repriced} client route(s) re-priced, ${result.bypassed} locked route(s) protected.`);
    }
    if (updated.entity_type !== "VENDOR" && old.traffic_tier !== updated.traffic_tier) {
      const result = repriceClientTier(next, updated.carrier_id);
      next = { ...next, client_rates: result.client_rates };
      extras.push(`Tier ${old.traffic_tier} to ${updated.traffic_tier}: ${result.repriced} unlocked route(s) re-priced at +${TIER_MARGIN_PCT[updated.traffic_tier]}%.`);
    }
    setDb(next);
    setNotice({ tone: "ok", text: [`Updated ${updated.carrier_id}.`, ...extras].join(" ") });
    resetForm();
  };

  const deleteProfile = (carrierId: string): void => {
    if (denied()) return;
    const index = db.profiles.findIndex((p) => p.carrier_id === carrierId);
    if (index < 0) return;
    const removed = db.profiles[index];
    const profiles = [...db.profiles];
    profiles.splice(index, 1);
    const vendor_rates = db.vendor_rates.filter((v) => v.vendor_id !== carrierId);
    const client_rates = db.client_rates.filter((c) => c.client_id !== carrierId);
    const cascaded = db.vendor_rates.length - vendor_rates.length + (db.client_rates.length - client_rates.length);
    setDb({ profiles, vendor_rates, client_rates });
    if (editingId === carrierId) resetForm();
    const droppedIds = db.client_rates.filter((c) => c.client_id === carrierId).map((c) => c.id);
    if (droppedIds.length > 0) {
      setRateDrafts((prev) => {
        const copy = { ...prev };
        for (const id of droppedIds) delete copy[id];
        return copy;
      });
    }
    const vendorNote =
      removed.entity_type === "VENDOR" && db.vendor_rates.some((v) => v.vendor_id === carrierId)
        ? " Client prices were not recalculated (the daemon fires on INSERT/UPDATE); re-ingest a vendor rate to refresh them."
        : "";
    setNotice({
      tone: "warn",
      text: `Deleted ${removed.carrier_id}${cascaded > 0 ? ` and ${cascaded} dependent rate row(s)` : ""}.${vendorNote}`,
    });
  };

  /* ---------------- Vendor rate ingest (fires the LCR daemon) ---------------- */

  const submitIngest = (event: FormEvent<HTMLFormElement>): void => {
    event.preventDefault();
    if (denied()) return;
    const mcc = ingest.mcc_mnc.trim();
    const cost = parseDecimal(ingest.route_cost);
    const vendor = db.profiles.find((p) => p.carrier_id === ingest.vendor_id && p.entity_type === "VENDOR");
    if (!vendor) {
      setNotice({ tone: "error", text: "Pick an existing VENDOR profile first." });
      return;
    }
    if (!MCC_MNC_RE.test(mcc)) {
      setNotice({ tone: "error", text: "mcc_mnc must look like 424-02 (3-digit MCC, dash, 2-3 digit MNC)." });
      return;
    }
    if (cost === null || cost < 0) {
      setNotice({ tone: "error", text: "route_cost must be a number of 0 or more, e.g. 0.018." });
      return;
    }
    const routeCost = round6(cost);
    const stamp = new Date().toISOString();
    const existing = db.vendor_rates.find((v) => v.vendor_id === vendor.carrier_id && v.mcc_mnc === mcc);
    const vendor_rates: VendorRate[] =
      existing === undefined
        ? [
            ...db.vendor_rates,
            { id: nextId("vr"), vendor_id: vendor.carrier_id, mcc_mnc: mcc, route_cost: routeCost, ingest_type: ingest.ingest_type, updated_at: stamp },
          ]
        : db.vendor_rates.map((v) =>
            v.id === existing.id ? { ...v, route_cost: routeCost, ingest_type: ingest.ingest_type, updated_at: stamp } : v,
          );
    const afterIngest: Db = { ...db, vendor_rates };
    const result = runLcrDaemon(afterIngest, [mcc]);
    setDb({ ...afterIngest, client_rates: result.client_rates });
    const inactive = vendor.status !== "Active" ? ` ${vendor.carrier_id} is ${vendor.status}, so this cost is ignored by LCR until it is Active.` : "";
    setNotice({
      tone: vendor.status === "Active" ? "ok" : "warn",
      text: `Ingested ${vendor.carrier_id} ${mcc} @ ${fmtRate(routeCost)}. LCR daemon: ${result.repriced} client route(s) re-priced and sent to Staging, ${result.bypassed} locked route(s) protected.${inactive}`,
    });
  };

  /* ---------------- Pricing matrix actions ---------------- */

  const updateClientRate = (id: string, change: (row: ClientRate) => ClientRate): void => {
    setDb((prev) => ({ ...prev, client_rates: prev.client_rates.map((r) => (r.id === id ? change(r) : r)) }));
  };

  const clearDraft = (id: string): void => {
    setRateDrafts((prev) => {
      if (!(id in prev)) return prev;
      const copy = { ...prev };
      delete copy[id];
      return copy;
    });
  };

  const toggleLock = (row: ClientRate): void => {
    if (denied()) return;
    clearDraft(row.id);
    if (!row.manual_override_lock) {
      const best = bestRoute(db, row.mcc_mnc);
      const margin = best === null ? null : effectiveMarginPct(row.custom_rate, best.route_cost);
      updateClientRate(row.id, (r) => ({
        ...r,
        manual_override_lock: true,
        target_margin_pct: margin === null ? r.target_margin_pct : margin,
      }));
      setNotice({ tone: "ok", text: `Lock ACTIVE on ${nameOf(row.client_id)} ${row.mcc_mnc}: the rate is now editable and the daemon will skip it.` });
      return;
    }
    const restored = unlockRecalc(db, row);
    updateClientRate(row.id, () => restored);
    const best = bestRoute(db, row.mcc_mnc);
    setNotice(
      best === null
        ? { tone: "warn", text: `Lock released on ${row.mcc_mnc}, but no Active vendor serves it, so the existing rate was kept.` }
        : {
            tone: "ok",
            text: `Lock INACTIVE on ${nameOf(row.client_id)} ${row.mcc_mnc}: override wiped, recalculated to ${fmtRate(restored.custom_rate)} (cost ${fmtRate(best.route_cost)} +${restored.target_margin_pct}%).${restored.approval_status === "Staging" && row.approval_status === "Deployed" ? " Sent back to Staging." : ""}`,
          },
    );
  };

  const commitRate = (row: ClientRate): void => {
    if (!canManage) return;
    const draft = rateDrafts[row.id];
    if (draft === undefined) return;
    const parsed = parseDecimal(draft);
    if (parsed === null || parsed < 0) {
      setNotice({ tone: "error", text: "Custom rate must be a number of 0 or more, e.g. 0.023." });
      clearDraft(row.id);
      return;
    }
    const rate = round6(parsed);
    clearDraft(row.id);
    if (rate === row.custom_rate) return;
    const best = bestRoute(db, row.mcc_mnc);
    const margin = best === null ? null : effectiveMarginPct(rate, best.route_cost);
    updateClientRate(row.id, (r) => ({
      ...r,
      custom_rate: rate,
      target_margin_pct: margin === null ? r.target_margin_pct : margin,
      approval_status: "Staging",
    }));
    setNotice({
      tone: margin !== null && margin < 0 ? "warn" : "ok",
      text: `Override saved: ${nameOf(row.client_id)} ${row.mcc_mnc} = ${fmtRate(rate)}. Needs approval before it goes live.${margin !== null && margin < 0 ? " Warning: this is below vendor cost." : ""}`,
    });
  };

  const approveAndDeploy = (row: ClientRate): void => {
    if (denied()) return;
    updateClientRate(row.id, (r) => ({ ...r, approval_status: "Deployed" }));
    setNotice({ tone: "ok", text: `Deployed ${nameOf(row.client_id)} ${row.mcc_mnc} @ ${fmtRate(row.custom_rate)} to the switch.` });
  };

  /* ---------------- Render ---------------- */

  const noticeStyle: Record<Notice["tone"], string> = {
    ok: "border-emerald-500/40 bg-emerald-500/10 text-emerald-200",
    warn: "border-amber-500/40 bg-amber-500/10 text-amber-200",
    error: "border-red-500/40 bg-red-500/10 text-red-200",
  };

  const filters: ApprovalFilter[] = ["All", "Staging", "Deployed"];
  const filterCount = (f: ApprovalFilter): number =>
    f === "All" ? db.client_rates.length : f === "Staging" ? stagingCount : deployedCount;

  return (
    <div className="min-h-screen bg-slate-950 p-4 text-slate-100 sm:p-6">
      <div className="mx-auto max-w-7xl space-y-5">
        <header className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <span className="grid h-10 w-10 place-items-center rounded-lg bg-cyan-500/15 text-cyan-300">
              <Activity size={20} aria-hidden="true" />
            </span>
            <div>
              <h1 className="text-xl font-black tracking-tight">Carrier Billing and LCR Console</h1>
              <p className="text-xs text-slate-400">
                Customer / vendor / client profiles, least-cost routing and staged price releases. Mock data, nothing is sent to a switch.
              </p>
            </div>
          </div>
          <nav className="flex gap-1 rounded-lg border border-slate-800 bg-slate-900 p-1" aria-label="Sections">
            {(
              [
                ["profiles", "Carrier Profiles"],
                ["matrix", "Pricing Matrix"],
              ] as const
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                onClick={() => setTab(key)}
                aria-pressed={tab === key}
                className={`rounded-md px-3 py-1.5 text-xs font-bold ${tab === key ? "bg-cyan-600 text-white" : "text-slate-300 hover:bg-slate-800"}`}
              >
                {label}
              </button>
            ))}
          </nav>
        </header>

        <section className="grid grid-cols-2 gap-3 sm:grid-cols-5" aria-label="Summary">
          <Stat label="Profiles" value={db.profiles.length} tone="text-slate-100" />
          <Stat label="Vendor routes" value={db.vendor_rates.length} tone="text-cyan-300" />
          <Stat label="Client routes" value={db.client_rates.length} tone="text-slate-100" />
          <Stat label="In staging" value={stagingCount} tone="text-amber-300" />
          <Stat label="Locked overrides" value={lockedCount} tone="text-violet-300" />
        </section>

        {notice !== null && (
          <div
            role={notice.tone === "error" ? "alert" : "status"}
            aria-live="polite"
            className={`flex items-start justify-between gap-3 rounded-lg border px-3.5 py-2.5 text-xs font-semibold ${noticeStyle[notice.tone]}`}
          >
            <span>{notice.text}</span>
            <button type="button" onClick={() => setNotice(null)} aria-label="Dismiss message" className="shrink-0 opacity-70 hover:opacity-100">
              <X size={14} />
            </button>
          </div>
        )}

        {!canManage && (
          <div role="note" className="rounded-lg border border-slate-700 bg-slate-900 px-3.5 py-2.5 text-xs font-semibold text-slate-300">
            View-only access. Changes and price approvals (Approve &amp; Deploy) are made by the Senior Operations Manager or the Cloud Administrator.
          </div>
        )}

        {tab === "profiles" && (
          <>
            {canManage && (
            <form onSubmit={submitProfile} className={cardCls} aria-label={editingId === null ? "Add carrier profile" : "Edit carrier profile"}>
              <div className="mb-3 flex items-center justify-between">
                <h2 className="text-sm font-black">{editingId === null ? "Add new carrier" : `Editing ${editingId}`}</h2>
                {editingId !== null && (
                  <button type="button" onClick={resetForm} className={btnCls}>
                    <X size={13} aria-hidden="true" /> Cancel edit
                  </button>
                )}
              </div>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
                <Field label="carrier_id">
                  <input
                    className={inputCls}
                    value={form.carrier_id}
                    disabled={editingId !== null}
                    placeholder="CLT-ACME-UK"
                    onChange={(e: ChangeEvent<HTMLInputElement>) => setFormField("carrier_id", e.target.value)}
                  />
                </Field>
                <Field label="company_name">
                  <input
                    className={inputCls}
                    value={form.company_name}
                    placeholder="Acme Messaging Ltd"
                    onChange={(e: ChangeEvent<HTMLInputElement>) => setFormField("company_name", e.target.value)}
                  />
                </Field>
                <Field label="entity_type">
                  <select
                    className={inputCls}
                    value={form.entity_type}
                    onChange={(e: ChangeEvent<HTMLSelectElement>) => setFormField("entity_type", pick(ENTITY_TYPES, e.target.value, "CLIENT"))}
                  >
                    {ENTITY_TYPES.map((v) => (
                      <option key={v} value={v}>{v}</option>
                    ))}
                  </select>
                </Field>
                <Field label="region">
                  <select
                    className={inputCls}
                    value={form.region}
                    onChange={(e: ChangeEvent<HTMLSelectElement>) => setFormField("region", pick(REGIONS, e.target.value, "UK"))}
                  >
                    {REGIONS.map((v) => (
                      <option key={v} value={v}>{v}</option>
                    ))}
                  </select>
                </Field>
                <Field label="protocol_preference">
                  <select
                    className={inputCls}
                    value={form.protocol_preference}
                    onChange={(e: ChangeEvent<HTMLSelectElement>) => setFormField("protocol_preference", pick(PROTOCOLS, e.target.value, "SMPP"))}
                  >
                    {PROTOCOLS.map((v) => (
                      <option key={v} value={v}>{v}</option>
                    ))}
                  </select>
                </Field>
                <Field label="wallet_balance">
                  <input
                    className={inputCls}
                    inputMode="decimal"
                    value={form.wallet_balance}
                    placeholder="0.00"
                    onChange={(e: ChangeEvent<HTMLInputElement>) => setFormField("wallet_balance", e.target.value)}
                  />
                </Field>
                <Field label="traffic_tier">
                  <select
                    className={inputCls}
                    value={form.traffic_tier}
                    onChange={(e: ChangeEvent<HTMLSelectElement>) => setFormField("traffic_tier", pick(TIERS, e.target.value, "Silver"))}
                  >
                    {TIERS.map((v) => (
                      <option key={v} value={v}>{v} (+{TIER_MARGIN_PCT[v]}%)</option>
                    ))}
                  </select>
                </Field>
                <Field label="status">
                  <select
                    className={inputCls}
                    value={form.status}
                    onChange={(e: ChangeEvent<HTMLSelectElement>) => setFormField("status", pick(PROFILE_STATUSES, e.target.value, "Staging"))}
                  >
                    {PROFILE_STATUSES.map((v) => (
                      <option key={v} value={v}>{v}</option>
                    ))}
                  </select>
                </Field>
              </div>
              <div className="mt-4">
                <button type="submit" className={primaryBtnCls}>
                  {editingId === null ? <Plus size={14} aria-hidden="true" /> : <Save size={14} aria-hidden="true" />}
                  {editingId === null ? "ADD NEW" : "Save changes"}
                </button>
              </div>
            </form>
            )}

            <section className={`${cardCls} overflow-x-auto p-0`} aria-label="Carrier profiles">
              <table className="min-w-full divide-y divide-slate-800">
                <thead className="bg-slate-900/80">
                  <tr>
                    <th className={thCls}>carrier_id</th>
                    <th className={thCls}>company_name</th>
                    <th className={thCls}>entity_type</th>
                    <th className={thCls}>region</th>
                    <th className={thCls}>protocol</th>
                    <th className={`${thCls} text-right`}>wallet_balance</th>
                    <th className={thCls}>tier</th>
                    <th className={thCls}>status</th>
                    <th className={thCls}>actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800">
                  {db.profiles.length === 0 && (
                    <tr>
                      <td colSpan={9} className="px-3 py-8 text-center text-sm text-slate-500">No profiles yet. Use the form above to add one.</td>
                    </tr>
                  )}
                  {db.profiles.map((p) => (
                    <tr key={p.carrier_id} className={editingId === p.carrier_id ? "bg-cyan-500/5" : "hover:bg-slate-800/40"}>
                      <td className={`${tdCls} font-mono text-xs`}>{p.carrier_id}</td>
                      <td className={tdCls}>{p.company_name}</td>
                      <td className={tdCls}>
                        <Pill tone={p.entity_type === "VENDOR" ? "cyan" : p.entity_type === "CLIENT" ? "violet" : "slate"}>{p.entity_type}</Pill>
                      </td>
                      <td className={tdCls}>{p.region}</td>
                      <td className={`${tdCls} font-mono text-xs`}>{p.protocol_preference}</td>
                      <td className={`${tdCls} text-right font-mono tabular-nums`}>
                        <span className="inline-flex items-center gap-1"><Wallet size={12} className="text-slate-500" aria-hidden="true" />{fmtMoney(p.wallet_balance)}</span>
                      </td>
                      <td className={tdCls}>{p.traffic_tier}</td>
                      <td className={tdCls}><Pill tone={statusTone(p.status)}>{p.status}</Pill></td>
                      <td className={tdCls}>
                        {canManage ? (
                        <div className="flex gap-1.5">
                          <button type="button" className={btnCls} onClick={() => startEdit(p)} aria-label={`Edit ${p.carrier_id}`}>
                            <Pencil size={13} aria-hidden="true" /> Edit
                          </button>
                          <button
                            type="button"
                            className="inline-flex items-center gap-1.5 rounded-md border border-red-500/40 bg-red-500/10 px-3 py-1.5 text-xs font-semibold text-red-300 hover:bg-red-500/20"
                            onClick={() => deleteProfile(p.carrier_id)}
                            aria-label={`Delete ${p.carrier_id}`}
                          >
                            <Trash2 size={13} aria-hidden="true" /> Delete
                          </button>
                        </div>
                        ) : (
                          <span className="text-xs text-slate-500">View only</span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </section>
          </>
        )}

        {tab === "matrix" && (
          <>
            {canManage && (
            <form onSubmit={submitIngest} className={cardCls} aria-label="Vendor rate ingest">
              <h2 className="mb-1 text-sm font-black">Vendor rate ingest</h2>
              <p className="mb-3 text-xs text-slate-400">
                Simulates a supplier rate file change. The LCR daemon re-prices every unlocked client route on that network from the cheapest Active vendor and tier margin; changed rows go to Staging.
              </p>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-5">
                <Field label="vendor_id">
                  <select
                    className={inputCls}
                    value={ingest.vendor_id}
                    onChange={(e: ChangeEvent<HTMLSelectElement>) => setIngest({ ...ingest, vendor_id: e.target.value })}
                  >
                    {vendors.length === 0 && <option value="">No vendors</option>}
                    {vendors.map((v) => (
                      <option key={v.carrier_id} value={v.carrier_id}>{v.carrier_id}</option>
                    ))}
                  </select>
                </Field>
                <Field label="mcc_mnc">
                  <input
                    className={inputCls}
                    value={ingest.mcc_mnc}
                    placeholder="424-02"
                    onChange={(e: ChangeEvent<HTMLInputElement>) => setIngest({ ...ingest, mcc_mnc: e.target.value })}
                  />
                </Field>
                <Field label="route_cost">
                  <input
                    className={inputCls}
                    inputMode="decimal"
                    value={ingest.route_cost}
                    placeholder="0.018"
                    onChange={(e: ChangeEvent<HTMLInputElement>) => setIngest({ ...ingest, route_cost: e.target.value })}
                  />
                </Field>
                <Field label="ingest_type">
                  <select
                    className={inputCls}
                    value={ingest.ingest_type}
                    onChange={(e: ChangeEvent<HTMLSelectElement>) => setIngest({ ...ingest, ingest_type: pick(INGEST_TYPES, e.target.value, "AUTOMATED_INGEST") })}
                  >
                    {INGEST_TYPES.map((v) => (
                      <option key={v} value={v}>{v}</option>
                    ))}
                  </select>
                </Field>
                <div className="flex items-end">
                  <button type="submit" className={primaryBtnCls} disabled={vendors.length === 0}>
                    <Upload size={14} aria-hidden="true" /> Ingest rate
                  </button>
                </div>
              </div>
            </form>
            )}

            <section className={cardCls} aria-label="Release pipeline">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <h2 className="text-sm font-black">Client pricing matrix</h2>
                <div className="flex gap-1" role="group" aria-label="Filter by approval status">
                  {filters.map((f) => (
                    <button
                      key={f}
                      type="button"
                      onClick={() => setFilter(f)}
                      aria-pressed={filter === f}
                      className={`rounded-md border px-2.5 py-1 text-xs font-bold ${filter === f ? "border-cyan-500 bg-cyan-600/20 text-cyan-200" : "border-slate-700 text-slate-300 hover:bg-slate-800"}`}
                    >
                      {f} ({filterCount(f)})
                    </button>
                  ))}
                </div>
              </div>
              <p className="mt-1 text-xs text-slate-400">
                Lock ON: the rate becomes editable and the daemon skips it. Lock OFF: the override is wiped and the price is recalculated from the cheapest Active vendor plus the tier margin.
              </p>

              <div className="-mx-4 mt-3 overflow-x-auto">
                <table className="min-w-full divide-y divide-slate-800">
                  <thead className="bg-slate-900/80">
                    <tr>
                      <th className={thCls}>client</th>
                      <th className={thCls}>mcc_mnc</th>
                      <th className={thCls}>best vendor</th>
                      <th className={`${thCls} text-right`}>vendor cost</th>
                      <th className={`${thCls} text-right`}>custom_rate</th>
                      <th className={`${thCls} text-right`}>margin</th>
                      <th className={thCls}>override lock</th>
                      <th className={thCls}>approval_status</th>
                      <th className={thCls}>release</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800">
                    {visibleRates.length === 0 && (
                      <tr>
                        <td colSpan={9} className="px-3 py-8 text-center text-sm text-slate-500">No routes match this filter.</td>
                      </tr>
                    )}
                    {visibleRates.map((row) => {
                      const best = bestRoute(db, row.mcc_mnc);
                      const margin = best === null ? null : effectiveMarginPct(row.custom_rate, best.route_cost);
                      const tier = tierOf(db, row.client_id);
                      const draft = rateDrafts[row.id];
                      return (
                        <tr key={row.id} className="hover:bg-slate-800/40">
                          <td className={tdCls}>
                            <div className="font-semibold">{nameOf(row.client_id)}</div>
                            <div className="font-mono text-[11px] text-slate-500">{row.client_id} · {tier} +{TIER_MARGIN_PCT[tier]}%</div>
                          </td>
                          <td className={`${tdCls} font-mono text-xs`}>{row.mcc_mnc}</td>
                          <td className={tdCls}>
                            {best === null ? <Pill tone="red">No active vendor</Pill> : <span className="font-mono text-xs">{best.vendor_id}</span>}
                          </td>
                          <td className={`${tdCls} text-right font-mono tabular-nums`}>{best === null ? "—" : fmtRate(best.route_cost)}</td>
                          <td className={`${tdCls} text-right`}>
                            {row.manual_override_lock && canManage ? (
                              <input
                                className={`${inputCls} w-28 text-right font-mono tabular-nums`}
                                inputMode="decimal"
                                aria-label={`Custom rate for ${row.client_id} ${row.mcc_mnc}`}
                                value={draft === undefined ? fmtRate(row.custom_rate) : draft}
                                onChange={(e: ChangeEvent<HTMLInputElement>) => setRateDrafts((prev) => ({ ...prev, [row.id]: e.target.value }))}
                                onBlur={() => commitRate(row)}
                                onKeyDown={(e) => {
                                  if (e.key === "Enter") e.currentTarget.blur();
                                  if (e.key === "Escape") clearDraft(row.id);
                                }}
                              />
                            ) : (
                              <span className="font-mono tabular-nums">{fmtRate(row.custom_rate)}</span>
                            )}
                          </td>
                          <td className={`${tdCls} text-right font-mono tabular-nums ${margin !== null && margin < 0 ? "text-red-300" : "text-emerald-300"}`}>
                            {margin === null ? `${row.target_margin_pct.toFixed(2)}%` : `${margin.toFixed(2)}%`}
                          </td>
                          <td className={tdCls}>
                            <button
                              type="button"
                              role="switch"
                              aria-checked={row.manual_override_lock}
                              aria-label={`Manual override lock for ${row.client_id} ${row.mcc_mnc}`}
                              onClick={() => toggleLock(row)}
                              disabled={!canManage}
                              className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-bold disabled:cursor-not-allowed disabled:opacity-60 ${
                                row.manual_override_lock
                                  ? "border-violet-500/50 bg-violet-500/15 text-violet-200"
                                  : "border-slate-600 bg-slate-800 text-slate-300 hover:bg-slate-700"
                              }`}
                            >
                              {row.manual_override_lock ? <Lock size={12} aria-hidden="true" /> : <Unlock size={12} aria-hidden="true" />}
                              {row.manual_override_lock ? "Lock Active" : "Lock Inactive"}
                            </button>
                          </td>
                          <td className={tdCls}>
                            <Pill tone={row.approval_status === "Staging" ? "amber" : "emerald"}>{row.approval_status}</Pill>
                          </td>
                          <td className={tdCls}>
                            {row.approval_status === "Staging" ? (
                              canManage ? (
                                <button type="button" className={primaryBtnCls} onClick={() => approveAndDeploy(row)}>
                                  <CheckCircle2 size={13} aria-hidden="true" /> Approve &amp; Deploy
                                </button>
                              ) : (
                                <span className="text-xs font-semibold text-amber-300">Awaiting approval</span>
                              )
                            ) : (
                              <span className="text-xs font-semibold text-emerald-300">Live on switch</span>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </section>

            <section className={`${cardCls} overflow-x-auto p-0`} aria-label="Vendor rates">
              <div className="px-4 pt-4 text-sm font-black">Vendor wholesale costs</div>
              <table className="mt-2 min-w-full divide-y divide-slate-800">
                <thead className="bg-slate-900/80">
                  <tr>
                    <th className={thCls}>vendor</th>
                    <th className={thCls}>mcc_mnc</th>
                    <th className={`${thCls} text-right`}>route_cost</th>
                    <th className={thCls}>ingest_type</th>
                    <th className={thCls}>used by LCR</th>
                    <th className={thCls}>updated</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800">
                  {db.vendor_rates.length === 0 && (
                    <tr>
                      <td colSpan={6} className="px-3 py-8 text-center text-sm text-slate-500">No vendor rates ingested yet.</td>
                    </tr>
                  )}
                  {db.vendor_rates.map((v) => {
                    const best = bestRoute(db, v.mcc_mnc);
                    const isBest = best !== null && best.vendor_id === v.vendor_id;
                    return (
                      <tr key={v.id} className="hover:bg-slate-800/40">
                        <td className={tdCls}>
                          <div className="font-semibold">{nameOf(v.vendor_id)}</div>
                          <div className="font-mono text-[11px] text-slate-500">{v.vendor_id}</div>
                        </td>
                        <td className={`${tdCls} font-mono text-xs`}>{v.mcc_mnc}</td>
                        <td className={`${tdCls} text-right font-mono tabular-nums`}>{fmtRate(v.route_cost)}</td>
                        <td className={tdCls}><Pill tone={v.ingest_type === "AUTOMATED_INGEST" ? "cyan" : "amber"}>{v.ingest_type}</Pill></td>
                        <td className={tdCls}>{isBest ? <Pill tone="emerald">Cheapest</Pill> : <span className="text-xs text-slate-500">—</span>}</td>
                        <td className={`${tdCls} text-xs text-slate-400`}>{new Date(v.updated_at).toLocaleTimeString()}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </section>
          </>
        )}
      </div>
    </div>
  );
}
