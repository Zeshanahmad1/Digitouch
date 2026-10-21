/**
 * Cloud Operations Center rules: integrations and devices.
 * Pure code (no database, no network) so the safety rules can be tested on their own.
 *
 * Two rules matter most:
 *  1. An integration is only "Connected" after a real, AUTHENTICATED connection test succeeded.
 *  2. Secrets never live in the record. A record only names a server secret (INTEGRATION_*); the value is
 *     read on the server at test time and is never returned, logged or stored.
 */
export const CATEGORIES = {
  alaris: { label: "Alaris Labs / SMS & telecom platform", testable: true },
  palo_alto: { label: "Palo Alto Networks firewall", testable: true },
  extreme: { label: "Extreme Networks switch", testable: true },
  network_device: { label: "Other switch / router", testable: false },
  snmp: { label: "SNMP-compatible device", testable: false },
  rest: { label: "REST API", testable: true },
  webhook: { label: "Webhook (inbound)", testable: false },
  zabbix: { label: "Zabbix", testable: true },
  grafana: { label: "Grafana", testable: true },
  prometheus: { label: "Prometheus", testable: true },
  prtg: { label: "PRTG", testable: true },
  solarwinds: { label: "SolarWinds", testable: true },
  // Advanced Tools connectors (provider-specific read-only tests live in connectors.ts)
  slack: { label: "Slack", testable: true },
  trello: { label: "Trello", testable: true },
  asana: { label: "Asana", testable: true },
  jira: { label: "Jira", testable: true },
  linear: { label: "Linear", testable: true },
  clickup: { label: "ClickUp", testable: true },
  notion: { label: "Notion", testable: true },
  sentry: { label: "Sentry", testable: true },
  datadog: { label: "Datadog", testable: true },
  netbox: { label: "NetBox", testable: true },
  librenms: { label: "LibreNMS", testable: true },
  github: { label: "GitHub", testable: true },
  gitlab: { label: "GitLab", testable: true },
  n8n: { label: "n8n", testable: true },
  other: { label: "Other service (ticketing, cloud, reporting…)", testable: true },
} as const;
export type Category = keyof typeof CATEGORIES;
export const isCategory = (v: unknown): v is Category => typeof v === "string" && v in CATEGORIES;
export const ENVIRONMENTS = ["production", "staging", "lab"] as const;
export const AUTH_METHODS = ["none", "bearer", "basic", "api_key_header"] as const;
export type AuthMethod = (typeof AUTH_METHODS)[number];

export type Status = "unconfigured" | "testing" | "simulated" | "connected" | "degraded" | "failed";
/** Honest maturity of one connector (what is really true about it). */
export type Stage = "ui_only" | "simulation" | "implemented_unconfigured" | "configured_unverified" | "authenticated_tested" | "verified_real";
export const STAGE_LABEL: Record<Stage, string> = {
  ui_only: "UI only (cannot be tested from here)",
  simulation: "Simulation only",
  implemented_unconfigured: "Implemented, not configured",
  configured_unverified: "Configured, not yet verified",
  authenticated_tested: "Authenticated and tested",
  verified_real: "Verified against a real environment",
};

export type LastTest = { at: string; ok: boolean; statusCode: number | null; latencyMs: number | null; authenticated: boolean; error?: string; note?: string };
export type IntegrationRecord = {
  category?: string; channel?: string; endpoint?: string; authMethod?: string; secretRef?: string; simulation?: boolean; enabled?: boolean;
  lastTest?: LastTest | null; lastSuccessAt?: string | null; verifiedReal?: boolean;
};

const SLOW_MS = 3000;
const STALE_MS = 24 * 3600_000;

export function integrationState(p: IntegrationRecord, now: number): { status: Status; stage: Stage; reason: string } {
  const cat = isCategory(p.category) ? p.category : "other";
  if (p.simulation === true) return { status: "simulated", stage: "simulation", reason: "Simulation mode: no live system is contacted and results are not real." };
  if (!CATEGORIES[cat].testable) return { status: "unconfigured", stage: "ui_only", reason: "This connector type needs a secured device gateway that is not built yet, so it cannot be tested from here." };
  const auth = (AUTH_METHODS as readonly string[]).includes(String(p.authMethod)) ? String(p.authMethod) : "none";
  const configured = Boolean(p.endpoint) && (auth === "none" || Boolean(p.secretRef));
  if (!configured) return { status: "unconfigured", stage: "implemented_unconfigured", reason: !p.endpoint ? "No endpoint set." : "A server secret name is required for this authentication method." };
  const t = p.lastTest;
  if (!t) return { status: "unconfigured", stage: "configured_unverified", reason: "Configured but never tested. Run a connection test." };
  if (!t.ok) return { status: "failed", stage: "configured_unverified", reason: t.error || "The last connection test failed." };
  if (!t.authenticated) return { status: "degraded", stage: "configured_unverified", reason: auth === "none" ? "The endpoint answered, but no authentication is configured, so a live authenticated connection is not proven." : "The endpoint answered but did not accept the credentials." };
  const lastOk = Date.parse(String(p.lastSuccessAt ?? t.at));
  if ((t.latencyMs ?? 0) > SLOW_MS) return { status: "degraded", stage: "authenticated_tested", reason: `Authenticated, but slow (${t.latencyMs} ms).` };
  if (Number.isFinite(lastOk) && now - lastOk > STALE_MS) return { status: "degraded", stage: "authenticated_tested", reason: "Last successful test is older than 24 hours. Test again." };
  return { status: "connected", stage: p.verifiedReal === true ? "verified_real" : "authenticated_tested", reason: "Authenticated connection test succeeded." };
}

/* ------------------------------- input rules ------------------------------- */
const clean = (v: unknown) => String(v ?? "").replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, " ").trim();
export const SECRET_REF = /^INTEGRATION_[A-Z0-9_]{2,56}$/;
const HEADER_NAME = /^[A-Za-z0-9-]{1,60}$/;

export type IntegrationInput = {
  name: string; category: Category; vendor: string; environment: string; endpoint: string; healthPath: string;
  authMethod: AuthMethod; secretRef: string; apiKeyHeader: string; simulation: boolean; enabled: boolean; notes: string;
  /** Slack only: where incident notifications are posted (channel ID such as C0123ABCD, or #name). */
  channel: string;
};

export function validateIntegration(body: Record<string, unknown>, existing?: Partial<IntegrationInput>): { ok: true; value: IntegrationInput } | { ok: false; error: string } {
  const pick = <T,>(k: string, fallback: T) => (body[k] === undefined ? (existing as any)?.[k] ?? fallback : (body as any)[k]);
  const name = clean(pick("name", ""));
  if (name.length < 2 || name.length > 80) return { ok: false, error: "Name must be 2 to 80 characters." };
  const category = pick("category", "other");
  if (!isCategory(category)) return { ok: false, error: "Choose a supported integration type." };
  const environment = clean(pick("environment", "production")).toLowerCase();
  if (!(ENVIRONMENTS as readonly string[]).includes(environment)) return { ok: false, error: "Environment must be production, staging or lab." };
  const authMethod = clean(pick("authMethod", "none")) as AuthMethod;
  if (!AUTH_METHODS.includes(authMethod)) return { ok: false, error: "Unsupported authentication method." };
  const endpoint = clean(pick("endpoint", ""));
  if (endpoint) {
    let u: URL;
    try { u = new URL(endpoint); } catch { return { ok: false, error: "The endpoint must be a full https:// address." }; }
    if (u.protocol !== "https:") return { ok: false, error: "Only https:// endpoints are allowed." };
    if (u.username || u.password) return { ok: false, error: "Do not put a user name or password in the endpoint. Use a server secret." };
    if (endpoint.length > 300) return { ok: false, error: "The endpoint is too long." };
  }
  const secretRef = clean(pick("secretRef", "")).toUpperCase();
  if (authMethod !== "none" && !SECRET_REF.test(secretRef)) return { ok: false, error: "Authentication needs the NAME of a server secret that starts with INTEGRATION_ (for example INTEGRATION_ALARIS_TOKEN). Never paste the secret itself." };
  if (authMethod === "none" && secretRef && !SECRET_REF.test(secretRef)) return { ok: false, error: "Secret names must start with INTEGRATION_." };
  const apiKeyHeader = clean(pick("apiKeyHeader", "X-API-Key"));
  if (authMethod === "api_key_header" && !HEADER_NAME.test(apiKeyHeader)) return { ok: false, error: "The API key header name is not valid." };
  const healthPath = clean(pick("healthPath", "/")) || "/";
  if (!healthPath.startsWith("/") || healthPath.length > 120 || /\s/.test(healthPath)) return { ok: false, error: "The health path must start with / and contain no spaces." };
  const notes = clean(pick("notes", ""));
  if (notes.length > 500) return { ok: false, error: "Notes must be 500 characters or fewer." };
  const channel = clean(pick("channel", ""));
  if (channel && !/^(#[a-z0-9._-]{1,80}|[CGD][A-Z0-9]{8,20})$/.test(channel)) return { ok: false, error: "The channel must be a Slack channel ID (like C0123ABCD) or a #channel-name." };
  const vendor = clean(pick("vendor", ""));
  if (vendor.length > 80) return { ok: false, error: "Vendor must be 80 characters or fewer." };
  return { ok: true, value: { name, category, vendor, environment, endpoint, healthPath, authMethod, secretRef, apiKeyHeader, simulation: pick("simulation", false) === true, enabled: pick("enabled", true) !== false, notes, channel } };
}

/* ------------------------------- network safety ------------------------------- */
/** True for loopback, private, link-local, carrier-grade NAT and other non-public addresses (IPv4 and IPv6). */
export function isPrivateAddress(ip: string): boolean {
  const v = ip.trim().toLowerCase();
  if (v.includes(":")) {
    if (v === "::1" || v === "::" ) return true;
    if (v.startsWith("::ffff:")) return isPrivateAddress(v.slice(7));
    return /^(fc|fd|fe[89ab])/.test(v);
  }
  const p = v.split(".").map(Number);
  if (p.length !== 4 || p.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) return true;
  const [a, b] = p;
  return a === 0 || a === 10 || a === 127 || (a === 100 && b >= 64 && b <= 127) || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 192 && b === 0) || a >= 224;
}

/** Builds read-only request headers from a secret that was read from the server environment. */
export function buildAuthHeaders(method: AuthMethod, secret: string, apiKeyHeader = "X-API-Key"): Record<string, string> {
  if (method === "bearer") return { Authorization: `Bearer ${secret}` };
  if (method === "basic") return { Authorization: `Basic ${Buffer.from(secret).toString("base64")}` };
  if (method === "api_key_header") return { [apiKeyHeader]: secret };
  return {};
}

/** Removes any secret value (and common header forms of it) from text before it is stored or shown. */
export function scrubSecret(text: string, secret: string): string {
  let out = String(text ?? "");
  if (secret) {
    for (const form of [secret, Buffer.from(secret).toString("base64")]) if (form) out = out.split(form).join("[hidden]");
  }
  return out.slice(0, 300);
}

/** Decides the result of a test from the HTTP answer. Redirects are never followed. */
export function interpretTest(method: AuthMethod, res: { status: number }, latencyMs: number, at: string): LastTest {
  const s = res.status;
  const ok = s >= 200 && s < 300;
  const authenticated = method !== "none" && ok;
  let error: string | undefined;
  if (s === 401 || s === 403) error = "The system rejected the credentials (HTTP " + s + ").";
  else if (s >= 300 && s < 400) error = `The endpoint redirected (HTTP ${s}). Redirects are not followed; use the final address.`;
  else if (!ok) error = `The endpoint answered HTTP ${s}.`;
  return { at, ok, statusCode: s, latencyMs, authenticated, ...(error ? { error } : {}) };
}

/* ------------------------------- devices ------------------------------- */
export const DEVICE_KINDS = ["switch", "firewall", "router", "nms", "other"] as const;
export const DEVICE_STATUSES = ["unknown", "up", "degraded", "down"] as const;
export type DeviceInput = { name: string; kind: string; vendor: string; model: string; endpoint: string; environment: string; site: string; capabilities: string[]; notes: string };

export function validateDevice(body: Record<string, unknown>, existing?: Partial<DeviceInput>): { ok: true; value: DeviceInput } | { ok: false; error: string } {
  const pick = (k: string, fb: unknown) => (body[k] === undefined ? (existing as any)?.[k] ?? fb : body[k]);
  const name = clean(pick("name", ""));
  if (name.length < 2 || name.length > 80) return { ok: false, error: "Name must be 2 to 80 characters." };
  const kind = clean(pick("kind", "other")).toLowerCase();
  if (!(DEVICE_KINDS as readonly string[]).includes(kind)) return { ok: false, error: "Choose a device type." };
  const environment = clean(pick("environment", "production")).toLowerCase();
  if (!(ENVIRONMENTS as readonly string[]).includes(environment)) return { ok: false, error: "Environment must be production, staging or lab." };
  const endpoint = clean(pick("endpoint", ""));
  if (endpoint.length > 200 || /[\s@]/.test(endpoint)) return { ok: false, error: "Management endpoint must be a host name, IP or URL without spaces or credentials." };
  const capsRaw = pick("capabilities", []);
  const capabilities = (Array.isArray(capsRaw) ? capsRaw : String(capsRaw).split(",")).map((c) => clean(c)).filter(Boolean).slice(0, 12);
  if (capabilities.some((c) => c.length > 40)) return { ok: false, error: "Each capability must be 40 characters or fewer." };
  const notes = clean(pick("notes", ""));
  if (notes.length > 500) return { ok: false, error: "Notes must be 500 characters or fewer." };
  const f = (k: string, max: number) => { const v = clean(pick(k, "")); return v.length > max ? null : v; };
  const vendor = f("vendor", 80), model = f("model", 80), site = f("site", 120);
  if (vendor === null || model === null || site === null) return { ok: false, error: "Vendor, model and site are too long." };
  return { ok: true, value: { name, kind, vendor, model, endpoint, environment, site, capabilities, notes } };
}
