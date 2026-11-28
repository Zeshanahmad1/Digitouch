/**
 * Messaging Assurance: access model, authorized test scope, integration registry and settings. Pure (no database, no network).
 *
 * Roles. The application keeps one role list; this module reads it and adds two optional per-person profiles that an administrator grants
 * (NOC Supervisor, Security / Fraud Analyst). No second account system, no new roles in the app.
 *   NOC L1 / L2 / L3   role "member" with a NOC level (rank 1, 2, 3+)
 *   NOC Supervisor     role "member" at level Senior Engineer / Supervisor (rank 4) or above, or a granted profile
 *   Security / Fraud   role "member" + granted profile
 *   Operations Manager role "admin"            Admin: "super_admin"          Cloud Admin: "superadmin"
 *   CEO / Owner        role "ceo" (Director shares the executive view)
 */
export const PERMISSIONS = ["view", "create", "execute", "approve", "investigate", "configure", "export", "integrations", "users", "financial", "emergency"] as const;
export type Permission = (typeof PERMISSIONS)[number];

export const PROFILES = ["noc_l1", "noc_l2", "noc_l3", "noc_supervisor", "fraud_analyst", "ops_manager", "admin", "cloud_admin", "director", "ceo"] as const;
export type Profile = (typeof PROFILES)[number];
export const GRANTABLE: Profile[] = ["noc_supervisor", "fraud_analyst"];

export const PROFILE_LABEL: Record<Profile, string> = {
  noc_l1: "NOC L1", noc_l2: "NOC L2", noc_l3: "NOC L3", noc_supervisor: "NOC Supervisor", fraud_analyst: "Security / Fraud Analyst",
  ops_manager: "Operations Manager", admin: "Admin", cloud_admin: "Cloud Admin", director: "Director", ceo: "CEO / Owner",
};

const P = (...p: Permission[]) => new Set<Permission>(p);
export const MATRIX: Record<Profile, Set<Permission>> = {
  noc_l1: P("view", "create", "execute"),
  noc_l2: P("view", "create", "execute", "investigate"),
  noc_l3: P("view", "create", "execute", "investigate", "export"),
  noc_supervisor: P("view", "create", "execute", "investigate", "export", "approve"),
  fraud_analyst: P("view", "create", "investigate", "export", "financial"),
  ops_manager: P("view", "create", "execute", "approve", "investigate", "configure", "export", "financial"),
  admin: P("view", "create", "execute", "approve", "investigate", "configure", "export", "integrations", "users", "financial"),
  cloud_admin: P(...PERMISSIONS),
  director: P("view", "approve", "investigate", "export", "financial"),
  ceo: P("view", "approve", "export", "financial", "emergency"),
};

export const can = (profile: Profile | null, perm: Permission): boolean => Boolean(profile && MATRIX[profile].has(perm));
export const permsOf = (profile: Profile | null): Permission[] => (profile ? PERMISSIONS.filter((p) => MATRIX[profile].has(p)) : []);

export type MemberLike = { role?: unknown; nocLevel?: unknown; levelRank?: unknown };
/** Picks the profile. A granted profile only applies to a NOC member; managers keep their own. Returns null when the person has no access. */
export function profileOf(m: MemberLike, granted: Profile | null, levelRank = 0): Profile | null {
  const role = String(m.role ?? "");
  if (role === "superadmin") return "cloud_admin";
  if (role === "super_admin") return "admin";
  if (role === "admin") return "ops_manager";
  if (role === "ceo") return "ceo";
  if (role === "director") return "director";
  if (role === "member") {
    if (granted && GRANTABLE.includes(granted)) return granted;
    const n = Number(levelRank) || 1;
    // Senior Engineer / Supervisor (rank 4) and above act as NOC Supervisors, so they can approve.
    return n >= 4 ? "noc_supervisor" : n >= 3 ? "noc_l3" : n >= 2 ? "noc_l2" : "noc_l1";
  }
  return null; // read-only, finance, HR, customers: no access
}

/* ------------------------- authorized test scope ------------------------- */
export const ASSET_KINDS = ["msisdn", "sim", "endpoint", "sender", "environment", "chat", "callerid"] as const;
export type AssetKind = (typeof ASSET_KINDS)[number];
export type Asset = { id: number; kind: AssetKind; value: string; label: string; approvedBy: string; expiresAt: string; revoked: boolean; at?: string; bulk?: boolean; withdrawnBy?: string; withdrawnAt?: string };

const digits = (v: string) => v.replace(/[^\d]/g, "");
export function normAsset(kind: AssetKind, value: string): string {
  const v = String(value ?? "").trim();
  if (kind === "msisdn" || kind === "callerid") return digits(v);
  if (kind === "sim") return v.replace(/\s+/g, "").toUpperCase();
  if (kind === "chat") return v.replace(/\s+/g, "");
  if (kind === "endpoint") return v.toLowerCase().replace(/\/+$/, "");
  return v.toLowerCase();
}
export function validateAsset(kind: unknown, value: unknown, expiresAt?: unknown): { ok: true; kind: AssetKind; value: string; expiresAt: string } | { ok: false; error: string } {
  if (!ASSET_KINDS.includes(kind as AssetKind)) return { ok: false, error: "Choose what is being approved: number, SIM, endpoint, sender or environment." };
  const k = kind as AssetKind;
  const v = normAsset(k, String(value ?? ""));
  if (!v) return { ok: false, error: "Enter the value to approve." };
  if (k === "msisdn" && (v.length < 7 || v.length > 15)) return { ok: false, error: "A test number needs 7 to 15 digits (with country code)." };
  if (k === "callerid" && (v.length < 7 || v.length > 15)) return { ok: false, error: "A caller ID needs 7 to 15 digits (with country code)." };
  if (k === "chat" && !/^(-?\d{3,20}|@[A-Za-z0-9_]{4,32})$/.test(v)) return { ok: false, error: "A Telegram chat is a numeric chat id or @username." };
  if (k === "endpoint" && !/^https?:\/\/[^\s/]+/.test(v)) return { ok: false, error: "An endpoint must start with http:// or https://." };
  if (k === "sender" && (v.length > 11 && !/^\d+$/.test(v))) return { ok: false, error: "A sender ID is at most 11 characters (or a number)." };
  let exp = "";
  if (expiresAt) { const raw = String(expiresAt); const d = new Date(/^\d{4}-\d{2}-\d{2}$/.test(raw) ? `${raw}T23:59:59.999Z` : raw); if (Number.isNaN(d.getTime())) return { ok: false, error: "The expiry date is not valid." }; exp = d.toISOString(); }
  return { ok: true, kind: k, value: v, expiresAt: exp };
}
/** Only approved, un-revoked, un-expired assets may be tested. Anything else is refused: testing is limited to authorized targets. */
export function inScope(assets: Asset[], kind: AssetKind, value: string, now = new Date()): boolean {
  const v = normAsset(kind, value);
  return assets.some((a) => a.kind === kind && a.value === v && !a.revoked && (!a.expiresAt || a.expiresAt > now.toISOString()));
}

/** Active (approved, not withdrawn, not expired) values of one kind, in a stable order. Used for the caller ID and sender ID pools. */
export function poolOf(assets: Asset[], kind: AssetKind, now = new Date()): string[] {
  return [...new Set(assets.filter((a) => a.kind === kind && !a.revoked && (!a.expiresAt || a.expiresAt > now.toISOString())).map((a) => a.value))].sort();
}

export const BULK_MAX = 500;
/** Bulk approval: one value per line (or comma / semicolon). Returns what is valid, what is already approved, and what was rejected and why. */
export function parseBulk(kind: unknown, raw: unknown, existing: Asset[], expiresAt?: unknown): { ok: true; kind: AssetKind; fresh: string[]; already: string[]; invalid: { value: string; error: string }[]; expiresAt: string } | { ok: false; error: string } {
  if (!ASSET_KINDS.includes(kind as AssetKind)) return { ok: false, error: "Choose what is being approved." };
  const lines = (Array.isArray(raw) ? raw.map(String) : String(raw ?? "").split(/[\n\r,;]+/)).map((x) => x.trim()).filter(Boolean);
  if (!lines.length) return { ok: false, error: "Paste at least one value." };
  if (lines.length > BULK_MAX) return { ok: false, error: `At most ${BULK_MAX} items at a time.` };
  const fresh: string[] = [], already: string[] = [], invalid: { value: string; error: string }[] = []; const seen = new Set<string>(); let exp = "";
  for (const l of lines) {
    const v = validateAsset(kind, l, expiresAt);
    if (!v.ok) { if (/expiry/i.test(v.error)) return { ok: false, error: v.error }; if (invalid.length < 20) invalid.push({ value: l.slice(0, 60), error: v.error }); continue; }
    exp = v.expiresAt;
    if (seen.has(v.value)) continue; seen.add(v.value);
    if (existing.some((x) => x.kind === v.kind && x.value === v.value && !x.revoked)) already.push(v.value); else fresh.push(v.value);
  }
  return { ok: true, kind: kind as AssetKind, fresh, already, invalid, expiresAt: exp };
}

/* ------------------------- integration registry ------------------------- */
export type AdapterId = "smpp_gateway" | "sms_http" | "whatsapp" | "telegram" | "viber" | "sip" | "voice_call" | "rcs" | "ip_api" | "android_nodes" | "sms_firewall" | "edr_cdr" | "operator_api";
export type Adapter = { id: AdapterId; label: string; channel: string; env: string[]; optionalEnv?: string[]; how: string; live: boolean; note: string };

/**
 * Credentials live in the server environment (Replit Secrets); the app only ever stores the NAMES and whether they are set, never the values.
 * `live` = this app can really test it from the server. Others are fed by their own data (nodes, imports, webhooks).
 */
export const ADAPTERS: Adapter[] = [
  { id: "smpp_gateway", label: "SMSC / SMPP gateway", channel: "sms", env: [], how: "Traffic arrives through Traffic & Money (gateway ingest). Nothing to configure here.", live: false, note: "Existing Traffic ingest feeds the analytics." },
  { id: "sms_http", label: "SMS HTTP gateway (test sends)", channel: "sms", env: ["ASSURANCE_SMS_URL", "ASSURANCE_SMS_TOKEN"], optionalEnv: ["ASSURANCE_SMS_BODY"], how: "POST to your provider's HTTP API. Body template placeholders: {to} {from} {text} {ref}.", live: true, note: "Needs your provider's send URL and token." },
  { id: "whatsapp", label: "WhatsApp Business Platform", channel: "whatsapp", env: ["WHATSAPP_ACCESS_TOKEN", "WHATSAPP_PHONE_NUMBER_ID"], optionalEnv: ["WHATSAPP_APP_SECRET", "WHATSAPP_VERIFY_TOKEN"], how: "Meta Cloud API. Approved templates only. Delivery and read status arrive on the webhook.", live: true, note: "Needs a verified Meta business account." },
  { id: "telegram", label: "Telegram Bot API", channel: "telegram", env: ["TELEGRAM_BOT_TOKEN"], optionalEnv: ["TELEGRAM_WEBHOOK_SECRET"], how: "Bot created with @BotFather; the test chat must have started the bot.", live: true, note: "Free." },
  { id: "viber", label: "Viber Business Messaging", channel: "viber", env: ["VIBER_AUTH_TOKEN"], optionalEnv: ["VIBER_SENDER_NAME"], how: "Viber bot / business account token.", live: true, note: "Needs a Viber partner account." },
  { id: "sip", label: "SIP / Voice gateway", channel: "voice", env: ["SIP_TEST_HOST"], optionalEnv: ["SIP_TEST_PORT", "SIP_TEST_FROM"], how: "SIP OPTIONS reachability and response time to your gateway. Placing calls needs your carrier's API (not included).", live: true, note: "Checks connectivity; call completion needs a provider." },
  { id: "voice_call", label: "Voice calls (test calls and flash calls)", channel: "voice", env: [], optionalEnv: ["TWILIO_ACCOUNT_SID", "TWILIO_AUTH_TOKEN", "ASSURANCE_VOICE_URL", "ASSURANCE_VOICE_TOKEN", "ASSURANCE_VOICE_BODY", "PUBLIC_APP_URL"], how: "Set TWILIO_ACCOUNT_SID + TWILIO_AUTH_TOKEN, or ASSURANCE_VOICE_URL + ASSURANCE_VOICE_TOKEN for another provider (body placeholders {to} {from} {ref} {ring}). Caller IDs come from the approved Caller ID list. Call progress arrives on /api/v1/assurance/webhook/voice (set PUBLIC_APP_URL).", live: true, note: "Calls only approved test numbers, only from approved caller IDs." },
  { id: "rcs", label: "RCS Business Messaging", channel: "rcs", env: ["RCS_API_URL", "RCS_API_TOKEN"], how: "Your RCS provider's REST API (agent id and token).", live: true, note: "Needs an RCS provider." },
  { id: "ip_api", label: "IP / API endpoint checks", channel: "api", env: [], how: "Checks only endpoints you approved under Test scope. Blocks private and internal addresses.", live: true, note: "No credentials needed." },
  { id: "android_nodes", label: "Android SIM test nodes", channel: "sms", env: [], how: "Devices register with a token you issue here and send signed events.", live: false, note: "Node agent runs on the phone." },
  { id: "sms_firewall", label: "SMS Firewall", channel: "sms", env: [], how: "Firewall logs are imported or sent to the webhook (Phase 5).", live: false, note: "Log source." },
  { id: "edr_cdr", label: "EDR / CDR / DLR sources", channel: "sms", env: [], how: "Existing Traffic & Money imports and gateway ingest.", live: false, note: "Existing data." },
  { id: "operator_api", label: "Operator APIs / monitoring", channel: "network", env: [], how: "Alarms arrive on the existing alarm webhook (Grafana, Zabbix, ...).", live: false, note: "Existing alarm webhook." },
];

export type Health = { ok: boolean; at: string; detail: string; ms?: number };
export type AdapterState = "not_applicable" | "pending_credentials" | "configured_untested" | "connected" | "failed";
export const STATE_LABEL: Record<AdapterState, string> = { not_applicable: "Fed by its own data", pending_credentials: "Pending credentials", configured_untested: "Configured, not tested", connected: "Connected", failed: "Failed" };

const isSet = (env: Record<string, string | undefined>, k: string) => String(env[k] ?? "").trim().length > 0;
/** Honest status. "Connected" only when the latest real health check passed. Never invented. */
export function adapterState(a: Adapter, env: Record<string, string | undefined>, last?: Health | null): AdapterState {
  if (!a.live && !a.env.length) return "not_applicable";
  if (a.env.length && !a.env.every((k) => isSet(env, k))) return "pending_credentials";
  if (a.id === "voice_call" && !((isSet(env, "TWILIO_ACCOUNT_SID") && isSet(env, "TWILIO_AUTH_TOKEN")) || (isSet(env, "ASSURANCE_VOICE_URL") && isSet(env, "ASSURANCE_VOICE_TOKEN")))) return "pending_credentials";
  if (!last) return "configured_untested";
  return last.ok ? "connected" : "failed";
}
export function adapterView(a: Adapter, env: Record<string, string | undefined>, last?: Health | null) {
  const state = adapterState(a, env, last);
  return {
    id: a.id, label: a.label, channel: a.channel, how: a.how, note: a.note, live: a.live, state, stateLabel: STATE_LABEL[state],
    env: a.env.map((k) => ({ name: k, set: isSet(env, k) })), optionalEnv: (a.optionalEnv ?? []).map((k) => ({ name: k, set: isSet(env, k) })),
    lastCheck: last ? { ok: last.ok, at: last.at, detail: last.detail.slice(0, 300), ms: last.ms ?? null } : null,
  };
}

/* ------------------------- settings ------------------------- */
export type Settings = { productionNeedsApproval: boolean; retentionDays: number; maxRetries: number; retryDelayMinutes: number; delayedAfterSeconds: number; maxBulk: number; timeoutMinutes: number };
export const DEFAULT_SETTINGS: Settings = { productionNeedsApproval: true, retentionDays: 365, maxRetries: 2, retryDelayMinutes: 10, delayedAfterSeconds: 60, maxBulk: 50, timeoutMinutes: 15 };
const num = (v: unknown, lo: number, hi: number, d: number) => { const n = Number(v); return Number.isFinite(n) ? Math.min(hi, Math.max(lo, Math.round(n))) : d; };
export function sanitizeSettings(raw: unknown, base: Settings = DEFAULT_SETTINGS): Settings {
  const r = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  return {
    productionNeedsApproval: r.productionNeedsApproval === undefined ? base.productionNeedsApproval : r.productionNeedsApproval === true,
    retentionDays: num(r.retentionDays ?? base.retentionDays, 30, 3650, base.retentionDays),
    maxRetries: num(r.maxRetries ?? base.maxRetries, 0, 5, base.maxRetries),
    retryDelayMinutes: num(r.retryDelayMinutes ?? base.retryDelayMinutes, 1, 1440, base.retryDelayMinutes),
    delayedAfterSeconds: num(r.delayedAfterSeconds ?? base.delayedAfterSeconds, 5, 3600, base.delayedAfterSeconds),
    maxBulk: num(r.maxBulk ?? base.maxBulk, 1, 500, base.maxBulk),
    timeoutMinutes: num(r.timeoutMinutes ?? base.timeoutMinutes, 1, 1440, base.timeoutMinutes),
  };
}
