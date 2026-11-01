/**
 * Billing & Routing (route /billing-routing).
 *
 * Who: CEO, admin, Senior Operations Manager and Cloud Administrator can open it; only the Senior Operations Manager and
 * the Cloud Administrator can change anything or press Approve & Deploy (the server enforces this, the page just follows it).
 *
 * Data is stored on the server (records store, see api-server/src/lib/billing-router.ts) and loaded every time the page opens.
 * Nothing is hard-coded: a fresh install starts empty. Changes save automatically; other people's changes appear within seconds.
 * Field names match artifacts/schema/noc-platform.sql, and the pricing rules live in src/lib/billing-core.ts.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { ChangeEvent, FormEvent } from "react";
import { Activity, CheckCircle2, Download, Lock, Pencil, Plus, Save, Trash2, Unlock, Upload, Wallet, X } from "lucide-react";
import {
  ENTITY_TYPES, INGEST_TYPES, PROFILE_STATUSES, PROTOCOLS, REGIONS, TIERS, TIER_MARGIN_PCT, CARRIER_ID_RE, MCC_MNC_RE,
  bestRoute, effectiveMarginPct, emptyWorkspace, parseDecimal, pickOne, repriceClientTier, round6, runLcrDaemon, tierOf, uid, unlockRecalc,
} from "@/lib/billing-core";
import type { CarrierProfile, ClientRate, Db, EntityType, IngestType, ProfileStatus, ProtocolPreference, Region, TrafficTier, VendorRate, Workspace } from "@/lib/billing-core";
import { billingApi, downloadExport, saveBlob } from "@/lib/billing-api";
import {
  Field, Pill, SaveBadge, SelectAllBox, SelectionBar, btnCls, cardCls, checkCls, dangerBtnCls, inputCls, primaryBtnCls, tdCls, thCls, useAutosave, useSelection,
} from "./billing-ui";
import type { Notice } from "./billing-ui";
import RateSheets from "./rate-sheets";

type Tab = "profiles" | "matrix" | "sheets";
type ApprovalFilter = "All" | "Staging" | "Deployed";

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

const EMPTY_PROFILE_FORM: ProfileForm = {
  carrier_id: "", company_name: "", entity_type: "CLIENT", region: "UK", protocol_preference: "SMPP", wallet_balance: "0", traffic_tier: "Silver", status: "Staging",
};
const EMPTY_INGEST: IngestForm = { vendor_id: "", mcc_mnc: "", route_cost: "", ingest_type: "AUTOMATED_INGEST" };

const fmtRate = (n: number): string => n.toFixed(6);
const fmtMoney = (n: number): string => n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 6 });
const fmtWhen = (iso: string | undefined): string => {
  if (!iso) return "";
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? "" : d.toLocaleString("en-GB", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" });
};

function statusTone(status: ProfileStatus): "emerald" | "amber" | "red" {
  return status === "Active" ? "emerald" : status === "Staging" ? "amber" : "red";
}

const stripVersion = (w: Workspace): Omit<Workspace, "version"> => ({ profiles: w.profiles, vendor_rates: w.vendor_rates, client_rates: w.client_rates, settings: w.settings });

function Stat({ label, value, tone }: { label: string; value: number; tone: string }) {
  return (
    <div className="rounded-xl border border-border bg-card px-4 py-3">
      <div className="text-[11px] font-bold uppercase tracking-wide text-muted-foreground">{label}</div>
      <div className={`mt-1 text-2xl font-black ${tone}`}>{value}</div>
    </div>
  );
}

export default function CarrierBillingPage() {
  const [loadState, setLoadState] = useState<"loading" | "ready" | "error">("loading");
  const [loadError, setLoadError] = useState("");
  const [canManage, setCanManage] = useState(false);
  const [tab, setTab] = useState<Tab>("profiles");
  const [notice, setNotice] = useState<Notice | null>(null);
  const [form, setForm] = useState<ProfileForm>(EMPTY_PROFILE_FORM);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [ingest, setIngest] = useState<IngestForm>(EMPTY_INGEST);
  const [filter, setFilter] = useState<ApprovalFilter>("All");
  const [rateDrafts, setRateDrafts] = useState<Record<string, string>>({});
  const [downloading, setDownloading] = useState(false);

  const loadRef = useRef<() => void>(() => {});
  const auto = useAutosave<Workspace>({
    save: (w, baseVersion) => billingApi.saveWorkspace(baseVersion, stripVersion(w)),
    onConflict: () => loadRef.current(),
  });
  const ws = auto.value;
  const db: Db = ws ?? emptyWorkspace();
  const base = ws ? ws.settings.base_currency : "EUR";

  const load = useCallback(async () => {
    try {
      const reply = await billingApi.workspace();
      if (reply.workspace) auto.adopt(reply.workspace);
      setCanManage(reply.canManage);
      setLoadError("");
      setLoadState("ready");
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : "Could not load Billing & Routing.");
      setLoadState((s) => (s === "ready" ? s : "error"));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  loadRef.current = () => { void load(); };

  useEffect(() => { void load(); }, [load]);

  // Pick up other people's changes (for example an approval) without a refresh; never while this person has unsaved edits.
  const versionRef = useRef(0);
  versionRef.current = ws ? ws.version : 0;
  const busyRef = useRef(false);
  busyRef.current = auto.dirty || auto.state === "error";
  useEffect(() => {
    const tick = async () => {
      if (busyRef.current || document.hidden) return;
      try {
        const reply = await billingApi.workspace(versionRef.current);
        if (!busyRef.current && !reply.unchanged && reply.workspace) auto.adopt(reply.workspace);
        if (typeof reply.canManage === "boolean") setCanManage(reply.canManage);
      } catch { /* the next tick tries again */ }
    };
    const id = window.setInterval(() => { void tick(); }, 20000);
    const onFocus = () => { void tick(); };
    window.addEventListener("focus", onFocus);
    return () => { window.clearInterval(id); window.removeEventListener("focus", onFocus); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /** Every change goes through here so it is saved automatically. */
  const setDb = (next: Db): void => auto.change((w) => ({ ...w, profiles: next.profiles, vendor_rates: next.vendor_rates, client_rates: next.client_rates }));
  const mutate = (fn: (w: Workspace) => Workspace): void => auto.change(fn);

  const denied = (): boolean => {
    if (canManage) return false;
    setNotice({ tone: "error", text: "View only: the Senior Operations Manager or Cloud Administrator must make and approve changes." });
    return true;
  };

  const nameOf = (carrierId: string): string => db.profiles.find((p) => p.carrier_id === carrierId)?.company_name ?? carrierId;
  const vendors = useMemo(() => db.profiles.filter((p) => p.entity_type === "VENDOR"), [db.profiles]);
  const stagingCount = db.client_rates.filter((r) => r.approval_status === "Staging").length;
  const lockedCount = db.client_rates.filter((r) => r.manual_override_lock).length;
  const visibleRates = useMemo(() => db.client_rates.filter((r) => filter === "All" || r.approval_status === filter), [db.client_rates, filter]);

  const profileIds = useMemo(() => db.profiles.map((p) => p.carrier_id), [db.profiles]);
  const vendorRateIds = useMemo(() => db.vendor_rates.map((v) => v.id), [db.vendor_rates]);
  const clientRateIds = useMemo(() => db.client_rates.map((c) => c.id), [db.client_rates]);
  const visibleClientIds = useMemo(() => visibleRates.map((c) => c.id), [visibleRates]);
  const profileSel = useSelection(profileIds);
  const vendorSel = useSelection(vendorRateIds);
  const clientSel = useSelection(clientRateIds);

  /* ---------------- Carrier profile CRUD ---------------- */

  const setFormField = <K extends keyof ProfileForm>(key: K, value: ProfileForm[K]): void => setForm((prev) => ({ ...prev, [key]: value }));
  const resetForm = (): void => { setForm(EMPTY_PROFILE_FORM); setEditingId(null); };

  const startEdit = (profile: CarrierProfile): void => {
    if (denied()) return;
    setEditingId(profile.carrier_id);
    setForm({
      carrier_id: profile.carrier_id, company_name: profile.company_name, entity_type: profile.entity_type, region: profile.region,
      protocol_preference: profile.protocol_preference, wallet_balance: String(profile.wallet_balance), traffic_tier: profile.traffic_tier, status: profile.status,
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
    if (!CARRIER_ID_RE.test(carrierId)) { setNotice({ tone: "error", text: "carrier_id must be 2-48 characters: letters, digits, dot, dash or underscore, starting with a letter or digit." }); return; }
    if (company === "") { setNotice({ tone: "error", text: "company_name is required." }); return; }
    if (wallet === null) { setNotice({ tone: "error", text: "wallet_balance must be a plain number such as 1250.75." }); return; }
    const walletValue = round6(wallet);

    if (editingId === null) {
      if (db.profiles.some((p) => p.carrier_id.toLowerCase() === carrierId.toLowerCase())) { setNotice({ tone: "error", text: `carrier_id ${carrierId} already exists.` }); return; }
      const created: CarrierProfile = {
        carrier_id: carrierId, company_name: company, entity_type: form.entity_type, region: form.region, protocol_preference: form.protocol_preference,
        wallet_balance: walletValue, traffic_tier: form.traffic_tier, status: form.status,
      };
      setDb({ ...db, profiles: [...db.profiles, created] });
      setNotice({ tone: "ok", text: `Added ${created.entity_type} ${created.carrier_id} (${created.company_name}).` });
      resetForm();
      return;
    }

    const index = db.profiles.findIndex((p) => p.carrier_id === editingId);
    if (index < 0) { setNotice({ tone: "error", text: `${editingId} no longer exists.` }); resetForm(); return; }
    const old = db.profiles[index];
    if (old.entity_type !== form.entity_type) {
      if (form.entity_type !== "VENDOR" && db.vendor_rates.some((v) => v.vendor_id === old.carrier_id)) { setNotice({ tone: "error", text: `${old.carrier_id} still owns vendor_rates; delete them before changing entity_type.` }); return; }
      if (form.entity_type === "VENDOR" && db.client_rates.some((c) => c.client_id === old.carrier_id)) { setNotice({ tone: "error", text: `${old.carrier_id} still owns client_rates; delete them before changing entity_type.` }); return; }
    }
    const updated: CarrierProfile = {
      carrier_id: old.carrier_id, company_name: company, entity_type: form.entity_type, region: form.region, protocol_preference: form.protocol_preference,
      wallet_balance: walletValue, traffic_tier: form.traffic_tier, status: form.status,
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

  const removeProfiles = (ids: string[]): { cascaded: number; vendorRatesLost: boolean } => {
    const profiles = [...db.profiles];
    for (const id of ids) {
      const index = profiles.findIndex((p) => p.carrier_id === id);
      if (index >= 0) profiles.splice(index, 1);
    }
    const gone = new Set(ids);
    const vendor_rates = db.vendor_rates.filter((v) => !gone.has(v.vendor_id));
    const client_rates = db.client_rates.filter((c) => !gone.has(c.client_id));
    const cascaded = db.vendor_rates.length - vendor_rates.length + (db.client_rates.length - client_rates.length);
    setDb({ profiles, vendor_rates, client_rates });
    if (editingId !== null && gone.has(editingId)) resetForm();
    const droppedClientRates = new Set(db.client_rates.filter((c) => gone.has(c.client_id)).map((c) => c.id));
    if (droppedClientRates.size > 0) setRateDrafts((prev) => { const copy = { ...prev }; for (const id of droppedClientRates) delete copy[id]; return copy; });
    return { cascaded, vendorRatesLost: db.vendor_rates.length !== vendor_rates.length };
  };

  const deleteProfile = (carrierId: string): void => {
    if (denied()) return;
    const removed = db.profiles.find((p) => p.carrier_id === carrierId);
    if (!removed) return;
    const { cascaded, vendorRatesLost } = removeProfiles([carrierId]);
    setNotice({
      tone: "warn",
      text: `Deleted ${removed.carrier_id}${cascaded > 0 ? ` and ${cascaded} dependent rate row(s)` : ""}.${vendorRatesLost ? " Client prices were not recalculated (the daemon fires on INSERT/UPDATE); re-ingest a vendor rate to refresh them." : ""}`,
    });
  };

  const deleteSelectedProfiles = (given?: string[]): void => {
    if (denied()) return;
    const ids = given ?? [...profileSel.selected];
    const { cascaded, vendorRatesLost } = removeProfiles(ids);
    profileSel.clear();
    setNotice({ tone: "warn", text: `Deleted ${ids.length} profile(s)${cascaded > 0 ? ` and ${cascaded} dependent rate row(s)` : ""}.${vendorRatesLost ? " Client prices were not recalculated; re-ingest a vendor rate to refresh them." : ""}` });
  };

  /* ---------------- Vendor rate ingest (fires the LCR daemon) ---------------- */

  const ingestVendorId = ingest.vendor_id !== "" && vendors.some((v) => v.carrier_id === ingest.vendor_id) ? ingest.vendor_id : vendors[0]?.carrier_id ?? "";

  const submitIngest = (event: FormEvent<HTMLFormElement>): void => {
    event.preventDefault();
    if (denied()) return;
    const mcc = ingest.mcc_mnc.trim();
    const cost = parseDecimal(ingest.route_cost);
    const vendor = db.profiles.find((p) => p.carrier_id === ingestVendorId && p.entity_type === "VENDOR");
    if (!vendor) { setNotice({ tone: "error", text: "Pick an existing VENDOR profile first." }); return; }
    if (!MCC_MNC_RE.test(mcc)) { setNotice({ tone: "error", text: "mcc_mnc must look like 424-02 (3-digit MCC, dash, 2-3 digit MNC)." }); return; }
    if (cost === null || cost < 0) { setNotice({ tone: "error", text: "route_cost must be a number of 0 or more, e.g. 0.018." }); return; }
    const routeCost = round6(cost);
    const stamp = new Date().toISOString();
    const existing = db.vendor_rates.find((v) => v.vendor_id === vendor.carrier_id && v.mcc_mnc === mcc);
    const vendor_rates: VendorRate[] = existing === undefined
      ? [...db.vendor_rates, { id: uid("vr"), vendor_id: vendor.carrier_id, mcc_mnc: mcc, route_cost: routeCost, ingest_type: ingest.ingest_type, updated_at: stamp }]
      : db.vendor_rates.map((v) => (v.id === existing.id ? { ...v, route_cost: routeCost, ingest_type: ingest.ingest_type, updated_at: stamp } : v));
    const afterIngest: Db = { ...db, vendor_rates };
    const result = runLcrDaemon(afterIngest, [mcc]);
    setDb({ ...afterIngest, client_rates: result.client_rates });
    const inactive = vendor.status !== "Active" ? ` ${vendor.carrier_id} is ${vendor.status}, so this cost is ignored by LCR until it is Active.` : "";
    setNotice({
      tone: vendor.status === "Active" ? "ok" : "warn",
      text: `Ingested ${vendor.carrier_id} ${mcc} @ ${fmtRate(routeCost)}. LCR daemon: ${result.repriced} client route(s) re-priced and sent to Staging, ${result.bypassed} locked route(s) protected.${inactive}`,
    });
  };

  const deleteSelectedVendorRates = (given?: string[]): void => {
    if (denied()) return;
    const gone = new Set(given ?? vendorSel.selected);
    setDb({ ...db, vendor_rates: db.vendor_rates.filter((v) => !gone.has(v.id)) });
    vendorSel.clear();
    setNotice({ tone: "warn", text: `Deleted ${gone.size} vendor rate(s). Client prices were not recalculated; ingest a rate to refresh them.` });
  };

  /* ---------------- Pricing matrix actions ---------------- */

  const updateClientRate = (id: string, change: (row: ClientRate) => ClientRate): void => {
    mutate((w) => ({ ...w, client_rates: w.client_rates.map((r) => (r.id === id ? change(r) : r)) }));
  };
  const clearDraft = (id: string): void => setRateDrafts((prev) => { if (!(id in prev)) return prev; const copy = { ...prev }; delete copy[id]; return copy; });

  const toggleLock = (row: ClientRate): void => {
    if (denied()) return;
    clearDraft(row.id);
    if (!row.manual_override_lock) {
      const best = bestRoute(db, row.mcc_mnc);
      const margin = best === null ? null : effectiveMarginPct(row.custom_rate, best.route_cost);
      updateClientRate(row.id, (r) => ({ ...r, manual_override_lock: true, target_margin_pct: margin === null ? r.target_margin_pct : margin }));
      setNotice({ tone: "ok", text: `Lock ACTIVE on ${nameOf(row.client_id)} ${row.mcc_mnc}: the rate is now editable and the daemon will skip it.` });
      return;
    }
    const restored = unlockRecalc(db, row);
    updateClientRate(row.id, () => restored);
    const best = bestRoute(db, row.mcc_mnc);
    setNotice(best === null
      ? { tone: "warn", text: `Lock released on ${row.mcc_mnc}, but no Active vendor serves it, so the existing rate was kept.` }
      : { tone: "ok", text: `Lock INACTIVE on ${nameOf(row.client_id)} ${row.mcc_mnc}: override wiped, recalculated to ${fmtRate(restored.custom_rate)} (cost ${fmtRate(best.route_cost)} +${restored.target_margin_pct}%).${restored.approval_status === "Staging" && row.approval_status === "Deployed" ? " Sent back to Staging." : ""}` });
  };

  const commitRate = (row: ClientRate): void => {
    if (!canManage) return;
    const draft = rateDrafts[row.id];
    if (draft === undefined) return;
    const parsed = parseDecimal(draft);
    clearDraft(row.id);
    if (parsed === null || parsed < 0) { setNotice({ tone: "error", text: "Custom rate must be a number of 0 or more, e.g. 0.023." }); return; }
    const rate = round6(parsed);
    if (rate === row.custom_rate) return;
    const best = bestRoute(db, row.mcc_mnc);
    const margin = best === null ? null : effectiveMarginPct(rate, best.route_cost);
    updateClientRate(row.id, (r) => ({ ...r, custom_rate: rate, target_margin_pct: margin === null ? r.target_margin_pct : margin, approval_status: "Staging" }));
    setNotice({ tone: margin !== null && margin < 0 ? "warn" : "ok", text: `Override saved: ${nameOf(row.client_id)} ${row.mcc_mnc} = ${fmtRate(rate)}. Needs approval before it goes live.${margin !== null && margin < 0 ? " Warning: this is below vendor cost." : ""}` });
  };

  const approveAndDeploy = (row: ClientRate): void => {
    if (denied()) return;
    updateClientRate(row.id, (r) => ({ ...r, approval_status: "Deployed" }));
    setNotice({ tone: "ok", text: `Deployed ${nameOf(row.client_id)} ${row.mcc_mnc} @ ${fmtRate(row.custom_rate)} to the switch.` });
  };

  const deleteSelectedClientRates = (given?: string[]): void => {
    if (denied()) return;
    const gone = new Set(given ?? clientSel.selected);
    setDb({ ...db, client_rates: db.client_rates.filter((c) => !gone.has(c.id)) });
    clientSel.clear();
    setNotice({ tone: "warn", text: `Deleted ${gone.size} client rate(s).` });
  };

  /* ---------------- Excel download ---------------- */

  const downloadMatrix = async (): Promise<void> => {
    setDownloading(true);
    try {
      const saved = await auto.flush();
      if (!saved) { setNotice({ tone: "error", text: "Your latest changes are not saved yet, so the download was cancelled. Use Retry, then download again." }); return; }
      const file = await downloadExport({ kind: "matrix" });
      saveBlob(file.blob, file.filename);
      setNotice({ tone: "ok", text: `Downloaded ${file.filename}.` });
    } catch (err) {
      setNotice({ tone: "error", text: err instanceof Error ? err.message : "Download failed." });
    } finally {
      setDownloading(false);
    }
  };

  /* ---------------- Render ---------------- */

  if (loadState === "loading") return <div className="rounded-2xl bg-background p-8 text-center text-sm text-muted-foreground" role="status">Loading Billing &amp; Routing…</div>;
  if (loadState === "error" && ws === null) {
    return (
      <div className="rounded-2xl bg-background p-8 text-center text-sm text-foreground" role="alert">
        <p className="mb-3">{loadError}</p>
        <button type="button" className={primaryBtnCls} onClick={() => { setLoadState("loading"); void load(); }}>Try again</button>
      </div>
    );
  }

  const noticeStyle: Record<Notice["tone"], string> = {
    ok: "border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-200",
    warn: "border-amber-500/40 bg-amber-500/10 text-amber-700 dark:text-amber-200",
    error: "border-red-500/40 bg-red-500/10 text-red-700 dark:text-red-200",
  };
  const filters: ApprovalFilter[] = ["All", "Staging", "Deployed"];
  const filterCount = (f: ApprovalFilter): number => (f === "All" ? db.client_rates.length : db.client_rates.filter((r) => r.approval_status === f).length);
  const tabs: [Tab, string][] = [["profiles", "Carrier Profiles"], ["matrix", "Pricing Matrix"], ["sheets", "Rate Sheets"]];

  return (
    <div className="text-foreground">
      <div className="mx-auto max-w-7xl space-y-5">
        <header className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <span className="grid h-10 w-10 place-items-center rounded-lg bg-primary/10 text-primary"><Activity size={20} aria-hidden="true" /></span>
            <div>
              <h1 className="text-xl font-black tracking-tight">Billing &amp; Routing</h1>
              <p className="text-xs text-muted-foreground">Carrier profiles, least-cost routing, rate sheets and staged price releases. Saved on the server.</p>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <SaveBadge state={auto.state} error={auto.error} onRetry={auto.retry} />
            {tab !== "sheets" && (
              <button type="button" className={btnCls} onClick={() => { void downloadMatrix(); }} disabled={downloading}>
                <Download size={13} aria-hidden="true" /> {downloading ? "Preparing…" : "Download Excel"}
              </button>
            )}
            <nav className="flex gap-1 rounded-lg border border-border bg-card p-1" aria-label="Sections">
              {tabs.map(([key, label]) => (
                <button key={key} type="button" onClick={() => setTab(key)} aria-pressed={tab === key}
                  className={`rounded-md px-3 py-1.5 text-xs font-bold ${tab === key ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:bg-muted"}`}>{label}</button>
              ))}
            </nav>
          </div>
        </header>

        <section className="grid grid-cols-2 gap-3 sm:grid-cols-5" aria-label="Summary">
          <Stat label="Profiles" value={db.profiles.length} tone="text-foreground" />
          <Stat label="Vendor routes" value={db.vendor_rates.length} tone="text-primary" />
          <Stat label="Client routes" value={db.client_rates.length} tone="text-foreground" />
          <Stat label="In staging" value={stagingCount} tone="text-amber-700 dark:text-amber-300" />
          <Stat label="Locked overrides" value={lockedCount} tone="text-violet-700 dark:text-violet-300" />
        </section>

        {notice !== null && (
          <div role={notice.tone === "error" ? "alert" : "status"} aria-live="polite" className={`flex items-start justify-between gap-3 rounded-lg border px-3.5 py-2.5 text-xs font-semibold ${noticeStyle[notice.tone]}`}>
            <span>{notice.text}</span>
            <button type="button" onClick={() => setNotice(null)} aria-label="Dismiss message" className="shrink-0 opacity-70 hover:opacity-100"><X size={14} /></button>
          </div>
        )}

        {!canManage && (
          <div role="note" className="rounded-lg border border-border bg-card px-3.5 py-2.5 text-xs font-semibold text-muted-foreground">
            View-only access. Changes and price approvals (Approve &amp; Deploy) are made by the Senior Operations Manager or the Cloud Administrator.
          </div>
        )}

        {tab === "profiles" && (
          <>
            {canManage && (
              <form onSubmit={submitProfile} className={cardCls} aria-label={editingId === null ? "Add carrier profile" : "Edit carrier profile"}>
                <div className="mb-3 flex items-center justify-between">
                  <h2 className="text-sm font-black">{editingId === null ? "Add new carrier" : `Editing ${editingId}`}</h2>
                  {editingId !== null && <button type="button" onClick={resetForm} className={btnCls}><X size={13} aria-hidden="true" /> Cancel edit</button>}
                </div>
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
                  <Field label="carrier_id"><input className={inputCls} value={form.carrier_id} disabled={editingId !== null} placeholder="CLT-ACME-UK" onChange={(e: ChangeEvent<HTMLInputElement>) => setFormField("carrier_id", e.target.value)} /></Field>
                  <Field label="company_name"><input className={inputCls} value={form.company_name} placeholder="Acme Messaging Ltd" onChange={(e: ChangeEvent<HTMLInputElement>) => setFormField("company_name", e.target.value)} /></Field>
                  <Field label="entity_type"><select className={inputCls} value={form.entity_type} onChange={(e: ChangeEvent<HTMLSelectElement>) => setFormField("entity_type", pickOne(ENTITY_TYPES, e.target.value, "CLIENT"))}>{ENTITY_TYPES.map((v) => <option key={v} value={v}>{v}</option>)}</select></Field>
                  <Field label="region"><select className={inputCls} value={form.region} onChange={(e: ChangeEvent<HTMLSelectElement>) => setFormField("region", pickOne(REGIONS, e.target.value, "UK"))}>{REGIONS.map((v) => <option key={v} value={v}>{v}</option>)}</select></Field>
                  <Field label="protocol_preference"><select className={inputCls} value={form.protocol_preference} onChange={(e: ChangeEvent<HTMLSelectElement>) => setFormField("protocol_preference", pickOne(PROTOCOLS, e.target.value, "SMPP"))}>{PROTOCOLS.map((v) => <option key={v} value={v}>{v}</option>)}</select></Field>
                  <Field label="wallet_balance"><input className={inputCls} inputMode="decimal" value={form.wallet_balance} placeholder="0.00" onChange={(e: ChangeEvent<HTMLInputElement>) => setFormField("wallet_balance", e.target.value)} /></Field>
                  <Field label="traffic_tier"><select className={inputCls} value={form.traffic_tier} onChange={(e: ChangeEvent<HTMLSelectElement>) => setFormField("traffic_tier", pickOne(TIERS, e.target.value, "Silver"))}>{TIERS.map((v) => <option key={v} value={v}>{v} (+{TIER_MARGIN_PCT[v]}%)</option>)}</select></Field>
                  <Field label="status"><select className={inputCls} value={form.status} onChange={(e: ChangeEvent<HTMLSelectElement>) => setFormField("status", pickOne(PROFILE_STATUSES, e.target.value, "Staging"))}>{PROFILE_STATUSES.map((v) => <option key={v} value={v}>{v}</option>)}</select></Field>
                </div>
                <div className="mt-4">
                  <button type="submit" className={primaryBtnCls}>
                    {editingId === null ? <Plus size={14} aria-hidden="true" /> : <Save size={14} aria-hidden="true" />}
                    {editingId === null ? "ADD NEW" : "Save changes"}
                  </button>
                </div>
              </form>
            )}

            {canManage && <SelectionBar selection={profileSel} ids={profileIds} noun="profile(s)" canDelete={canManage} onDelete={deleteSelectedProfiles} />}

            <section className={`${cardCls} overflow-x-auto p-0`} aria-label="Carrier profiles">
              <table className="min-w-full divide-y divide-border">
                <thead className="bg-muted/50">
                  <tr>
                    {canManage && <th className={`${thCls} w-10`}><SelectAllBox ids={profileIds} selection={profileSel} label="Select all profiles" /></th>}
                    <th className={thCls}>carrier_id</th><th className={thCls}>company_name</th><th className={thCls}>entity_type</th><th className={thCls}>region</th>
                    <th className={thCls}>protocol</th><th className={`${thCls} text-right`}>wallet_balance</th><th className={thCls}>tier</th><th className={thCls}>status</th>
                    {canManage && <th className={thCls}>actions</th>}
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {db.profiles.length === 0 && (
                    <tr><td colSpan={canManage ? 10 : 8} className="px-3 py-8 text-center text-sm text-muted-foreground">
                      No carriers yet. {canManage ? "Add one with the form above, or upload a rate sheet in the Rate Sheets tab; vendors are created from its gateways." : "The Senior Operations Manager or Cloud Administrator adds them."}
                    </td></tr>
                  )}
                  {db.profiles.map((p) => (
                    <tr key={p.carrier_id} className={editingId === p.carrier_id || profileSel.has(p.carrier_id) ? "bg-primary/5" : "hover:bg-muted/50"}>
                      {canManage && <td className={tdCls}><input type="checkbox" className={checkCls} aria-label={`Select ${p.carrier_id}`} checked={profileSel.has(p.carrier_id)} onChange={() => profileSel.toggle(p.carrier_id)} /></td>}
                      <td className={`${tdCls} font-mono text-xs`}>{p.carrier_id}</td>
                      <td className={tdCls}>{p.company_name}</td>
                      <td className={tdCls}><Pill tone={p.entity_type === "VENDOR" ? "cyan" : p.entity_type === "CLIENT" ? "violet" : "slate"}>{p.entity_type}</Pill></td>
                      <td className={tdCls}>{p.region}</td>
                      <td className={`${tdCls} font-mono text-xs`}>{p.protocol_preference}</td>
                      <td className={`${tdCls} text-right font-mono tabular-nums`}><span className="inline-flex items-center gap-1"><Wallet size={12} className="text-muted-foreground" aria-hidden="true" />{fmtMoney(p.wallet_balance)}</span></td>
                      <td className={tdCls}>{p.traffic_tier}</td>
                      <td className={tdCls}><Pill tone={statusTone(p.status)}>{p.status}</Pill></td>
                      {canManage && (
                        <td className={tdCls}>
                          <div className="flex gap-1.5">
                            <button type="button" className={btnCls} onClick={() => startEdit(p)} aria-label={`Edit ${p.carrier_id}`}><Pencil size={13} aria-hidden="true" /> Edit</button>
                            <button type="button" className={dangerBtnCls} onClick={() => deleteProfile(p.carrier_id)} aria-label={`Delete ${p.carrier_id}`}><Trash2 size={13} aria-hidden="true" /> Delete</button>
                          </div>
                        </td>
                      )}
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
                <p className="mb-3 text-xs text-muted-foreground">
                  Type one supplier rate (or use the Rate Sheets tab for a whole file). The LCR daemon re-prices every unlocked client route on that network from the cheapest Active vendor and tier margin; changed rows go to Staging. Rates are in {base}.
                </p>
                {vendors.length === 0 && <p className="mb-3 text-xs font-semibold text-amber-700 dark:text-amber-300">Add a VENDOR profile first (Carrier Profiles tab), then you can ingest its rates.</p>}
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-5">
                  <Field label="vendor_id">
                    <select className={inputCls} value={ingestVendorId} disabled={vendors.length === 0} onChange={(e: ChangeEvent<HTMLSelectElement>) => setIngest({ ...ingest, vendor_id: e.target.value })}>
                      {vendors.length === 0 && <option value="">No vendors</option>}
                      {vendors.map((v) => <option key={v.carrier_id} value={v.carrier_id}>{v.carrier_id}</option>)}
                    </select>
                  </Field>
                  <Field label="mcc_mnc"><input className={inputCls} value={ingest.mcc_mnc} placeholder="424-02" onChange={(e: ChangeEvent<HTMLInputElement>) => setIngest({ ...ingest, mcc_mnc: e.target.value })} /></Field>
                  <Field label="route_cost"><input className={inputCls} inputMode="decimal" value={ingest.route_cost} placeholder="0.018" onChange={(e: ChangeEvent<HTMLInputElement>) => setIngest({ ...ingest, route_cost: e.target.value })} /></Field>
                  <Field label="ingest_type"><select className={inputCls} value={ingest.ingest_type} onChange={(e: ChangeEvent<HTMLSelectElement>) => setIngest({ ...ingest, ingest_type: pickOne(INGEST_TYPES, e.target.value, "AUTOMATED_INGEST") })}>{INGEST_TYPES.map((v) => <option key={v} value={v}>{v}</option>)}</select></Field>
                  <div className="flex items-end"><button type="submit" className={primaryBtnCls} disabled={vendors.length === 0}><Upload size={14} aria-hidden="true" /> Ingest rate</button></div>
                </div>
              </form>
            )}

            <section className={cardCls} aria-label="Release pipeline">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <h2 className="text-sm font-black">Client pricing matrix</h2>
                <div className="flex gap-1" role="group" aria-label="Filter by approval status">
                  {filters.map((f) => (
                    <button key={f} type="button" onClick={() => setFilter(f)} aria-pressed={filter === f}
                      className={`rounded-md border px-2.5 py-1 text-xs font-bold ${filter === f ? "border-primary bg-primary/15 text-primary" : "border-border text-muted-foreground hover:bg-muted"}`}>{f} ({filterCount(f)})</button>
                  ))}
                </div>
              </div>
              <p className="mt-1 text-xs text-muted-foreground">Lock ON: the rate becomes editable and the daemon skips it. Lock OFF: the override is wiped and the price is recalculated from the cheapest Active vendor plus the tier margin.</p>
              <div className="mt-3">{canManage && <SelectionBar selection={clientSel} ids={visibleClientIds} noun="client route(s)" canDelete={canManage} onDelete={deleteSelectedClientRates} />}</div>
              <div className="-mx-4 mt-3 overflow-x-auto">
                <table className="min-w-full divide-y divide-border">
                  <thead className="bg-muted/50">
                    <tr>
                      {canManage && <th className={`${thCls} w-10`}><SelectAllBox ids={visibleClientIds} selection={clientSel} label="Select all client routes" /></th>}
                      <th className={thCls}>client</th><th className={thCls}>mcc_mnc</th><th className={thCls}>best vendor</th>
                      <th className={`${thCls} text-right`}>vendor cost ({base})</th><th className={`${thCls} text-right`}>custom_rate ({base})</th><th className={`${thCls} text-right`}>margin</th>
                      <th className={thCls}>override lock</th><th className={thCls}>approval_status</th><th className={thCls}>release</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {visibleRates.length === 0 && (
                      <tr><td colSpan={canManage ? 10 : 9} className="px-3 py-8 text-center text-sm text-muted-foreground">
                        {db.client_rates.length === 0 ? "No client routes yet. They appear when you apply a rate sheet as client prices." : "No routes match this filter."}
                      </td></tr>
                    )}
                    {visibleRates.map((row) => {
                      const best = bestRoute(db, row.mcc_mnc);
                      const margin = best === null ? null : effectiveMarginPct(row.custom_rate, best.route_cost);
                      const tier = tierOf(db, row.client_id);
                      const draft = rateDrafts[row.id];
                      return (
                        <tr key={row.id} className={clientSel.has(row.id) ? "bg-primary/5" : "hover:bg-muted/50"}>
                          {canManage && <td className={tdCls}><input type="checkbox" className={checkCls} aria-label={`Select ${row.client_id} ${row.mcc_mnc}`} checked={clientSel.has(row.id)} onChange={() => clientSel.toggle(row.id)} /></td>}
                          <td className={tdCls}><div className="font-semibold">{nameOf(row.client_id)}</div><div className="font-mono text-[11px] text-muted-foreground">{row.client_id} · {tier} +{TIER_MARGIN_PCT[tier]}%</div></td>
                          <td className={`${tdCls} font-mono text-xs`}>{row.mcc_mnc}</td>
                          <td className={tdCls}>{best === null ? <Pill tone="red">No active vendor</Pill> : <span className="font-mono text-xs">{best.vendor_id}</span>}</td>
                          <td className={`${tdCls} text-right font-mono tabular-nums`}>{best === null ? "—" : fmtRate(best.route_cost)}</td>
                          <td className={`${tdCls} text-right`}>
                            {row.manual_override_lock && canManage ? (
                              <input className={`${inputCls} w-28 text-right font-mono tabular-nums`} inputMode="decimal" aria-label={`Custom rate for ${row.client_id} ${row.mcc_mnc}`}
                                value={draft === undefined ? fmtRate(row.custom_rate) : draft}
                                onChange={(e: ChangeEvent<HTMLInputElement>) => setRateDrafts((prev) => ({ ...prev, [row.id]: e.target.value }))}
                                onBlur={() => commitRate(row)}
                                onKeyDown={(e) => { if (e.key === "Enter") e.currentTarget.blur(); if (e.key === "Escape") clearDraft(row.id); }} />
                            ) : <span className="font-mono tabular-nums">{fmtRate(row.custom_rate)}</span>}
                          </td>
                          <td className={`${tdCls} text-right font-mono tabular-nums ${margin !== null && margin < 0 ? "text-red-700 dark:text-red-300" : "text-emerald-700 dark:text-emerald-300"}`}>{margin === null ? `${row.target_margin_pct.toFixed(2)}%` : `${margin.toFixed(2)}%`}</td>
                          <td className={tdCls}>
                            <button type="button" role="switch" aria-checked={row.manual_override_lock} aria-label={`Manual override lock for ${row.client_id} ${row.mcc_mnc}`} onClick={() => toggleLock(row)} disabled={!canManage}
                              className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-bold disabled:cursor-not-allowed disabled:opacity-60 ${row.manual_override_lock ? "border-violet-500/50 bg-violet-500/15 text-violet-700 dark:text-violet-200" : "border-border bg-muted text-muted-foreground hover:bg-accent"}`}>
                              {row.manual_override_lock ? <Lock size={12} aria-hidden="true" /> : <Unlock size={12} aria-hidden="true" />}
                              {row.manual_override_lock ? "Lock Active" : "Lock Inactive"}
                            </button>
                          </td>
                          <td className={tdCls}>
                            <Pill tone={row.approval_status === "Staging" ? "amber" : "emerald"}>{row.approval_status}</Pill>
                            {row.approval_status === "Deployed" && row.approved_by && <div className="mt-0.5 text-[10px] text-muted-foreground">by {row.approved_by} · {fmtWhen(row.approved_at)}</div>}
                          </td>
                          <td className={tdCls}>
                            {row.approval_status === "Staging" ? (
                              canManage ? <button type="button" className={primaryBtnCls} onClick={() => approveAndDeploy(row)}><CheckCircle2 size={13} aria-hidden="true" /> Approve &amp; Deploy</button>
                                : <span className="text-xs font-semibold text-amber-700 dark:text-amber-300">Awaiting approval</span>
                            ) : <span className="text-xs font-semibold text-emerald-700 dark:text-emerald-300">Live on switch</span>}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </section>

            {canManage && <SelectionBar selection={vendorSel} ids={vendorRateIds} noun="vendor rate(s)" canDelete={canManage} onDelete={deleteSelectedVendorRates} />}
            <section className={`${cardCls} overflow-x-auto p-0`} aria-label="Vendor rates">
              <div className="px-4 pt-4 text-sm font-black">Vendor wholesale costs ({base})</div>
              <table className="mt-2 min-w-full divide-y divide-border">
                <thead className="bg-muted/50">
                  <tr>
                    {canManage && <th className={`${thCls} w-10`}><SelectAllBox ids={vendorRateIds} selection={vendorSel} label="Select all vendor rates" /></th>}
                    <th className={thCls}>vendor</th><th className={thCls}>mcc_mnc</th><th className={`${thCls} text-right`}>route_cost</th><th className={thCls}>ingest_type</th><th className={thCls}>used by LCR</th><th className={thCls}>updated</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {db.vendor_rates.length === 0 && <tr><td colSpan={canManage ? 7 : 6} className="px-3 py-8 text-center text-sm text-muted-foreground">No vendor rates yet. Ingest one above, or upload a rate sheet.</td></tr>}
                  {db.vendor_rates.map((v) => {
                    const best = bestRoute(db, v.mcc_mnc);
                    const isBest = best !== null && best.vendor_id === v.vendor_id;
                    return (
                      <tr key={v.id} className={vendorSel.has(v.id) ? "bg-primary/5" : "hover:bg-muted/50"}>
                        {canManage && <td className={tdCls}><input type="checkbox" className={checkCls} aria-label={`Select ${v.vendor_id} ${v.mcc_mnc}`} checked={vendorSel.has(v.id)} onChange={() => vendorSel.toggle(v.id)} /></td>}
                        <td className={tdCls}><div className="font-semibold">{nameOf(v.vendor_id)}</div><div className="font-mono text-[11px] text-muted-foreground">{v.vendor_id}</div></td>
                        <td className={`${tdCls} font-mono text-xs`}>{v.mcc_mnc}</td>
                        <td className={`${tdCls} text-right font-mono tabular-nums`}>{fmtRate(v.route_cost)}</td>
                        <td className={tdCls}><Pill tone={v.ingest_type === "AUTOMATED_INGEST" ? "cyan" : "amber"}>{v.ingest_type}</Pill></td>
                        <td className={tdCls}>{isBest ? <Pill tone="emerald">Cheapest</Pill> : <span className="text-xs text-muted-foreground">—</span>}</td>
                        <td className={`${tdCls} text-xs text-muted-foreground`}>{fmtWhen(v.updated_at)}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </section>
          </>
        )}

        {tab === "sheets" && ws !== null && (
          <RateSheets ws={ws} mutate={mutate} canManage={canManage} notify={setNotice} flushWorkspace={auto.flush} />
        )}
      </div>
    </div>
  );
}
