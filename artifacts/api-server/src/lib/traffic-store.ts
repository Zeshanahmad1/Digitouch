/**
 * Shared foundation of the Traffic & Money service: the record store contract, roles, settings, access to the billing workspace,
 * the tamper-evident audit trail and small result helpers. Data lives in the generic records store (no new tables).
 */
import { sanitizeWorkspace, emptyWorkspace } from "./billing-core";
import type { Workspace } from "./billing-core";
import { DEFAULT_POLICY, sanitizePolicy } from "./route-quality";
import type { QualityPolicy } from "./route-quality";
import { DEFAULT_FRAUD_POLICY, sanitizeFraudPolicy } from "./fraud-shield";
import type { FraudPolicy } from "./fraud-shield";
import { DEFAULT_CHAIN, sanitizeRota, EMPTY_ROTA } from "./oncall-pager";
import type { Rota, Step, Adapters } from "./oncall-pager";
import { DEFAULT_SELLER } from "./invoice-pdf";
import type { Seller } from "./invoice-pdf";
import { appendAudit } from "./traffic-hardening";
import type { AuditEntry } from "./traffic-hardening";
import type { BillOn } from "./traffic-billing";
import type { Actor } from "./approvals";

/** Same fields as the NOC alarm (routes/nms.ts NormalizedAlarm); the route file casts it when it hands it to ingest(). */
export interface NormalizedAlarmLike { source: string; externalId: string; dedupeKey: string; status: "firing" | "resolved"; severity: "P1" | "P2" | "P3" | "P4"; host: string; summary: string; startedAt: string; labels: Record<string, string> }

export type StoredLike = { id: number; payload: Record<string, unknown>; createdAt: Date; updatedAt: Date };
export interface TrafficStore {
  records(entity: string): Promise<StoredLike[]>;
  one(entity: string, id: number): Promise<StoredLike | undefined>;
  create(entity: string, payload: Record<string, unknown>): Promise<StoredLike>;
  update(entity: string, id: number, payload: Record<string, unknown>): Promise<StoredLike | undefined>;
  remove(entity: string, id: number): Promise<boolean>;
}

export const E = {
  day: "traffic-day", trace: "traffic-trace", imports: "traffic-import", settings: "traffic-settings", invoice: "traffic-invoice", client: "traffic-client",
  history: "traffic-rate-history", notice: "traffic-rate-notice", recon: "traffic-recon", dispute: "traffic-dispute", probe: "traffic-probe", fraud: "traffic-fraud",
  block: "traffic-block", approval: "traffic-approval", beat: "traffic-heartbeat", page: "traffic-page", audit: "traffic-audit", workspace: "billing-workspace",
} as const;
/** Everything the Backup export should include for this module (the Ops backup screen reads this list). */
export const TRAFFIC_ENTITIES: string[] = Object.values(E).filter((e) => e !== E.workspace && e !== E.trace);

export interface Deps {
  store: TrafficStore;
  now: () => Date;
  env: Record<string, string | undefined>;
  raiseAlarm: (a: NormalizedAlarmLike) => Promise<number | undefined>;
  notifyApp: (memberId: number, title: string, body: string) => Promise<void>;
  sendMail: (to: string[], subject: string, text: string) => Promise<{ ok: boolean; message: string }>;
  members: () => Promise<Array<{ id: number; name: string; role: string; phone: string | null; email: string }>>;
  adapters: () => Adapters;
  log: (message: string, err?: unknown) => void;
  newId: () => string;
}

/* ------------------------------ roles ------------------------------ */
const set = (...r: string[]) => new Set(r);
export const FIN_VIEW = set("ceo", "director", "admin", "manager", "super_admin", "superadmin", "finance_manager");
export const FIN_MANAGE = set("ceo", "director", "super_admin", "superadmin", "finance_manager");
/** Staging route changes stay with the executive and operations roles; the Finance Manager does not get them. */
export const ROUTE_MANAGE = set("ceo", "director", "super_admin", "superadmin");
export const NOC_VIEW = set("ceo", "director", "admin", "manager", "super_admin", "superadmin", "member");
export const NOC_MANAGE = set("ceo", "director", "admin", "manager", "super_admin", "superadmin");

export interface Res { status: number; body?: unknown; file?: { name: string; type: string; data: Buffer } }
export const ok = (body: unknown, status = 200): Res => ({ status, body });
export const bad = (error: string, status = 400): Res => ({ status, body: { error } });
export const forbid = (what: string): Res => ({ status: 403, body: { error: `${what} is not available for your role.` } });
export const allowed = (a: Actor, roles: Set<string>): boolean => roles.has(a.role);
export const clean = (v: unknown, max = 200): string => String(v ?? "").trim().slice(0, max);
export const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

/* ------------------------------ settings ------------------------------ */
export interface Settings {
  bill_on: BillOn; vendor_bills_on: BillOn; vat_pct: number; due_days: number; min_notice_days: number; margin_floor_pct: number; trace_keep_days: number; auto_credit_enforce: boolean;
  seller: Seller; quality: QualityPolicy; fraud: FraudPolicy; rota: Rota; chain: Step[]; board_pack_to: string[];
}
export const DEFAULT_SETTINGS: Settings = {
  bill_on: "delivered", vendor_bills_on: "submitted", vat_pct: 0, due_days: 30, min_notice_days: 14, margin_floor_pct: 3, trace_keep_days: 14, auto_credit_enforce: false,
  seller: DEFAULT_SELLER, quality: DEFAULT_POLICY, fraud: DEFAULT_FRAUD_POLICY, rota: EMPTY_ROTA, chain: DEFAULT_CHAIN, board_pack_to: [],
};
const num = (v: unknown, d: number, lo: number, hi: number) => { const x = Number(v); return Number.isFinite(x) && x >= lo && x <= hi ? x : d; };
const strList = (v: unknown, max: number) => (Array.isArray(v) ? v.map((x) => clean(x, 120)).filter(Boolean).slice(0, max) : []);

export function sanitizeSettings(raw: unknown, base: Settings = DEFAULT_SETTINGS): Settings {
  const o = isObj(raw) ? raw : {};
  const s = isObj(o.seller) ? o.seller : {};
  const chain = Array.isArray(o.chain)
    ? o.chain.slice(0, 12).map((x): Step | null => {
        const c = isObj(x) ? x : {};
        const target = ["primary", "secondary", "manager", "director"].includes(String(c.target)) ? (c.target as Step["target"]) : null;
        const channels = (Array.isArray(c.channels) ? c.channels : []).filter((ch) => ["sms", "voice", "app"].includes(String(ch))) as Step["channels"];
        return target && channels.length && Number(c.after_min) >= 0 && Number(c.after_min) <= 240 ? { after_min: Number(c.after_min), target, channels } : null;
      }).filter((x): x is Step => x !== null)
    : base.chain;
  return {
    bill_on: o.bill_on === "submitted" ? "submitted" : o.bill_on === "delivered" ? "delivered" : base.bill_on,
    vendor_bills_on: o.vendor_bills_on === "delivered" ? "delivered" : o.vendor_bills_on === "submitted" ? "submitted" : base.vendor_bills_on,
    vat_pct: num(o.vat_pct, base.vat_pct, 0, 100), due_days: num(o.due_days, base.due_days, 0, 365), min_notice_days: num(o.min_notice_days, base.min_notice_days, 0, 365),
    margin_floor_pct: num(o.margin_floor_pct, base.margin_floor_pct, -100, 1000), trace_keep_days: num(o.trace_keep_days, base.trace_keep_days, 1, 90),
    auto_credit_enforce: typeof o.auto_credit_enforce === "boolean" ? o.auto_credit_enforce : base.auto_credit_enforce,
    seller: isObj(o.seller) ? { name: clean(s.name, 120) || base.seller.name, address: strList(s.address, 6), vat_no: clean(s.vat_no, 40), email: clean(s.email, 120), bank: strList(s.bank, 6) } : base.seller,
    quality: o.quality !== undefined ? sanitizePolicy(o.quality) : base.quality, fraud: o.fraud !== undefined ? sanitizeFraudPolicy(o.fraud) : base.fraud,
    rota: o.rota !== undefined ? sanitizeRota(o.rota) : base.rota, chain: chain.length ? chain : base.chain,
    board_pack_to: o.board_pack_to !== undefined ? strList(o.board_pack_to, 20).filter((e) => /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(e)) : base.board_pack_to,
  };
}

/* ------------------------------ store helpers ------------------------------ */
export class Kit {
  private chain: Promise<unknown> = Promise.resolve();
  private auditChain: Promise<unknown> = Promise.resolve();
  d: Deps;
  constructor(d: Deps) { this.d = d; }
  get store(): TrafficStore { return this.d.store; }
  /** One write at a time inside this server (invoice numbers, audit chain). Several server copies would need a database lock: see docs. */
  serial<T>(fn: () => Promise<T>): Promise<T> {
    const run = this.chain.then(fn, fn);
    this.chain = run.catch(() => undefined);
    return run;
  }
  async single(entity: string): Promise<StoredLike | undefined> { return (await this.store.records(entity)).sort((a, b) => a.id - b.id)[0]; }
  async saveSingle(entity: string, payload: Record<string, unknown>): Promise<void> {
    const cur = await this.single(entity);
    if (cur) await this.store.update(entity, cur.id, payload); else await this.store.create(entity, payload);
  }
  async settings(): Promise<Settings> { const r = await this.single(E.settings); return r ? sanitizeSettings(r.payload) : DEFAULT_SETTINGS; }
  async saveSettings(s: Settings): Promise<void> { await this.saveSingle(E.settings, s as unknown as Record<string, unknown>); }
  async workspace(): Promise<{ rec: StoredLike | undefined; ws: Workspace }> {
    const rec = await this.single(E.workspace);
    if (!rec) return { rec, ws: emptyWorkspace() };
    const checked = sanitizeWorkspace(rec.payload);
    const version = typeof rec.payload.version === "number" ? rec.payload.version : 0;
    return { rec, ws: checked.ok ? { ...checked.value, version } : emptyWorkspace() };
  }
  /** Writes the billing workspace back with a new version (same shape the Billing screen uses). */
  async saveWorkspace(ws: Workspace): Promise<void> {
    const rec = await this.single(E.workspace);
    const payload = { ...ws, version: (rec && typeof rec.payload.version === "number" ? rec.payload.version : ws.version) + 1 } as unknown as Record<string, unknown>;
    if (rec) await this.store.update(E.workspace, rec.id, payload); else await this.store.create(E.workspace, payload);
  }
  secret(): string | null { const s = clean(this.d.env.TRAFFIC_HASH_SECRET, 200); return s.length >= 16 ? s : null; }

  /** Appends to the hash chain. */
  audit(actor: Actor | string, action: string, detail: Record<string, unknown> = {}): Promise<AuditEntry> {
    // its own queue: audit is called from inside serial() sections and must not wait for them
    const run = this.auditChain.then(async () => {
      const all = (await this.store.records(E.audit)).map((r) => r.payload as unknown as AuditEntry);
      const last = all.sort((a, b) => b.seq - a.seq)[0] ?? null;
      const by = typeof actor === "string" ? actor : `${actor.name} (#${actor.id}, ${actor.role})`;
      const entry = appendAudit(last, { at: this.d.now().toISOString(), by, action, detail });
      await this.store.create(E.audit, entry as unknown as Record<string, unknown>);
      return entry;
    });
    this.auditChain = run.catch(() => undefined);
    return run;
  }
}
