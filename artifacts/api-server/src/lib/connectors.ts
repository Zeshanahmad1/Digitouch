/**
 * Connector framework for the "Advanced Tools" catalog.
 *
 * Pure code (no database, no network) so every rule can be unit-tested.
 *
 * Design rules (they follow the existing Integration Center in `ops-center.ts`):
 *  - A connector is only "Connected" after an AUTHENTICATED connection test succeeded. Saving a form never does that.
 *  - Secrets are referenced by NAME (`INTEGRATION_*`) and read on the server. They are never stored or returned.
 *  - A catalog entry is honest about what exists:
 *      "live_test"  a provider-specific, read-only connection test is implemented (needs credentials to be proven)
 *      "page"       the capability already lives on an existing page; the catalog only links to it
 *      "planned"    nothing is built yet (for example OAuth app flows); the page says exactly what is missing
 *  - Per-user connections are NOT supported: every connection is organization-wide and Cloud-Administrator managed.
 */
import { CATEGORIES, type AuthMethod, type Category } from "./ops-center";

export type GroupId =
  | "project" | "communication" | "monitoring" | "network" | "devops"
  | "automation" | "security" | "data" | "catalog";

export const GROUPS: { id: GroupId; label: string }[] = [
  { id: "project", label: "Project & Work Management" },
  { id: "communication", label: "Communication & Documents" },
  { id: "monitoring", label: "Monitoring & Observability" },
  { id: "network", label: "Network & Infrastructure" },
  { id: "devops", label: "DevOps & Deployment" },
  { id: "automation", label: "Automation & Integration" },
  { id: "security", label: "Security & Audit" },
  { id: "catalog", label: "Integration Catalog" },
];

export type Implementation = "live_test" | "page" | "planned";
export type Access = "desk" | "staff" | "cloud";

export type RetryPolicy = { maxRetries: number; baseDelayMs: number; maxDelayMs: number; retryOnStatus: number[] };
export const DEFAULT_RETRY: RetryPolicy = { maxRetries: 2, baseDelayMs: 300, maxDelayMs: 5000, retryOnStatus: [429, 502, 503, 504] };

/** One read-only request that proves the credentials work. `verify` returns an error text, or null when the answer is acceptable. */
export type TestSpec = {
  method: "GET" | "POST";
  path: string;
  /** Fixed, read-only JSON body (POST only). Never built from user input. */
  body?: unknown;
  headers?: Record<string, string>;
  authMethod: AuthMethod;
  apiKeyHeader?: string;
  /** What the server secret must contain, shown in the setup help. */
  secretFormat: string;
  /** Provider answers HTTP 200 even for bad credentials, so the body has to be checked. */
  verify?: (body: any) => string | null;
};

export type ConnectorDef = {
  id: string;
  name: string;
  group: GroupId;
  provider: string;
  implementation: Implementation;
  /** Integration Center category that stores the configuration (live_test connectors only). */
  category?: Category;
  /** Route in this app (page entries only). */
  href?: string;
  access: Access;
  capabilities: string[];
  /** Provider permissions the token needs. Always the smallest read scope that makes the test pass. */
  requiredPermissions: string[];
  defaultEndpoint?: string;
  test?: TestSpec;
  events: { inbound: string[]; outbound: string[] };
  /** What is missing, in plain words, for planned entries. */
  needs?: string;
  note?: string;
};

const ok = (body: any, field: string) => (body && body[field] === true ? null : "The service answered, but did not accept the credentials.");

const REST: { inbound: string[]; outbound: string[] } = { inbound: [], outbound: [] };

export const CONNECTORS: ConnectorDef[] = [
  /* ---------------- Project & Work Management ---------------- */
  {
    id: "trello", name: "Trello", group: "project", provider: "Atlassian Trello", implementation: "live_test", category: "trello", access: "desk",
    capabilities: ["connection-test"], requiredPermissions: ["read"], defaultEndpoint: "https://api.trello.com", events: REST,
    test: { method: "GET", path: "/1/members/me?fields=id", authMethod: "api_key_header", apiKeyHeader: "Authorization", secretFormat: 'OAuth oauth_consumer_key="<key>", oauth_token="<token>"' },
    note: "Connection test only. Board and card synchronization is not built; field mapping and conflict rules must be agreed first.",
  },
  {
    id: "asana", name: "Asana", group: "project", provider: "Asana", implementation: "live_test", category: "asana", access: "desk",
    capabilities: ["connection-test"], requiredPermissions: ["default (read)"], defaultEndpoint: "https://app.asana.com", events: REST,
    test: { method: "GET", path: "/api/1.0/users/me", authMethod: "bearer", secretFormat: "Personal access token" },
    note: "Connection test only. Task synchronization is not built.",
  },
  {
    id: "jira", name: "Jira", group: "project", provider: "Atlassian Jira Cloud", implementation: "live_test", category: "jira", access: "desk",
    capabilities: ["connection-test"], requiredPermissions: ["read:jira-user"], defaultEndpoint: "https://your-site.atlassian.net", events: REST,
    test: { method: "GET", path: "/rest/api/3/myself", authMethod: "basic", secretFormat: "account-email:api-token" },
  },
  {
    id: "linear", name: "Linear", group: "project", provider: "Linear", implementation: "live_test", category: "linear", access: "desk",
    capabilities: ["connection-test"], requiredPermissions: ["read"], defaultEndpoint: "https://api.linear.app", events: REST,
    test: {
      method: "POST", path: "/graphql", body: { query: "{ viewer { id } }" }, authMethod: "api_key_header", apiKeyHeader: "Authorization", secretFormat: "Personal API key (sent without the word Bearer)",
      verify: (b) => (b?.errors?.length ? "Linear rejected the request." : b?.data?.viewer?.id ? null : "The service answered, but did not accept the credentials."),
    },
  },
  {
    id: "clickup", name: "ClickUp", group: "project", provider: "ClickUp", implementation: "live_test", category: "clickup", access: "desk",
    capabilities: ["connection-test"], requiredPermissions: ["read"], defaultEndpoint: "https://api.clickup.com", events: REST,
    test: { method: "GET", path: "/api/v2/user", authMethod: "api_key_header", apiKeyHeader: "Authorization", secretFormat: "Personal API token (sent without the word Bearer)" },
  },

  /* ---------------- Communication & Documents ---------------- */
  {
    id: "slack", name: "Slack", group: "communication", provider: "Slack", implementation: "live_test", category: "slack", access: "desk",
    capabilities: ["connection-test", "incident-notifications"], requiredPermissions: ["chat:write"], defaultEndpoint: "https://slack.com/api",
    events: { inbound: [], outbound: ["alarm.firing (P1, P2)", "alarm.resolved (P1, P2)"] },
    test: { method: "POST", path: "/auth.test", authMethod: "bearer", secretFormat: "Bot token (xoxb-…)", verify: (b) => (b?.ok === true ? null : `Slack rejected the token${b?.error ? ` (${String(b.error).slice(0, 60)})` : ""}.`) },
    note: "Posts one message when a P1/P2 alarm starts and one when it resolves, to the channel set on the integration. Inbound Slack events are not built.",
  },
  {
    id: "notion", name: "Notion", group: "communication", provider: "Notion", implementation: "live_test", category: "notion", access: "desk",
    capabilities: ["connection-test"], requiredPermissions: ["read content"], defaultEndpoint: "https://api.notion.com", events: REST,
    test: { method: "GET", path: "/v1/users/me", headers: { "Notion-Version": "2022-06-28" }, authMethod: "bearer", secretFormat: "Internal integration secret" },
  },

  /* ---------------- Monitoring & Observability ---------------- */
  {
    id: "grafana", name: "Grafana", group: "monitoring", provider: "Grafana", implementation: "live_test", category: "grafana", access: "desk",
    capabilities: ["connection-test", "alarm-webhook"], requiredPermissions: ["Viewer service account"], defaultEndpoint: "https://your-grafana.example.com",
    events: { inbound: ["alert webhook → /api/v1/alarms/webhook/grafana"], outbound: [] },
    test: { method: "GET", path: "/api/org", authMethod: "bearer", secretFormat: "Service account token" },
    note: "Alerts already arrive through the existing alarm webhook. This connector only proves that the Grafana API accepts a token.",
  },
  {
    id: "prometheus", name: "Prometheus", group: "monitoring", provider: "Prometheus", implementation: "live_test", category: "prometheus", access: "desk",
    capabilities: ["connection-test", "alarm-webhook"], requiredPermissions: ["HTTP read access (behind your proxy)"], defaultEndpoint: "https://your-prometheus.example.com",
    events: { inbound: ["Alertmanager webhook → /api/v1/alarms/webhook/alertmanager"], outbound: [] },
    test: { method: "GET", path: "/api/v1/status/buildinfo", authMethod: "bearer", secretFormat: "Bearer token for your reverse proxy", verify: (b) => (b?.status === "success" ? null : "The endpoint did not answer like a Prometheus server.") },
    note: "Stock Prometheus has no authentication of its own; Connected here means the proxy in front of it accepted the token.",
  },
  {
    id: "zabbix", name: "Zabbix", group: "monitoring", provider: "Zabbix", implementation: "live_test", category: "zabbix", access: "desk",
    capabilities: ["connection-test", "alarm-webhook"], requiredPermissions: ["API token, read-only user role"], defaultEndpoint: "https://your-zabbix.example.com",
    events: { inbound: ["media-type webhook → /api/v1/alarms/webhook/zabbix"], outbound: [] },
    test: {
      method: "POST", path: "/api_jsonrpc.php", headers: { "Content-Type": "application/json-rpc" }, authMethod: "bearer", secretFormat: "Zabbix API token",
      body: { jsonrpc: "2.0", method: "host.get", params: { output: ["hostid"], limit: 1 }, id: 1 },
      verify: (b) => (b?.error ? "Zabbix rejected the token." : Array.isArray(b?.result) ? null : "The endpoint did not answer like the Zabbix API."),
    },
  },
  {
    id: "sentry", name: "Sentry", group: "monitoring", provider: "Sentry", implementation: "live_test", category: "sentry", access: "desk",
    capabilities: ["connection-test"], requiredPermissions: ["org:read"], defaultEndpoint: "https://sentry.io", events: REST,
    test: { method: "GET", path: "/api/0/organizations/", authMethod: "bearer", secretFormat: "Auth token" },
  },
  {
    id: "datadog", name: "Datadog", group: "monitoring", provider: "Datadog", implementation: "live_test", category: "datadog", access: "desk",
    capabilities: ["connection-test"], requiredPermissions: ["API key"], defaultEndpoint: "https://api.datadoghq.com", events: REST,
    test: { method: "GET", path: "/api/v1/validate", authMethod: "api_key_header", apiKeyHeader: "DD-API-KEY", secretFormat: "API key (use the site-specific endpoint, e.g. api.datadoghq.eu)", verify: (b) => ok(b, "valid") },
  },

  /* ---------------- Network & Infrastructure ---------------- */
  { id: "prtg", name: "PRTG", group: "network", provider: "Paessler", implementation: "live_test", category: "prtg", access: "desk",
    capabilities: ["connection-test", "alarm-webhook"], requiredPermissions: ["read-only user"], events: { inbound: ["notification webhook → /api/v1/alarms/webhook/prtg"], outbound: [] },
    note: "Uses the generic Integration Center test (a GET on the health path you set)." },
  { id: "solarwinds", name: "SolarWinds", group: "network", provider: "SolarWinds", implementation: "live_test", category: "solarwinds", access: "desk",
    capabilities: ["connection-test", "alarm-webhook"], requiredPermissions: ["read-only user"], events: { inbound: ["alert webhook → /api/v1/alarms/webhook/solarwinds"], outbound: [] },
    note: "Uses the generic Integration Center test (a GET on the health path you set)." },
  {
    id: "netbox", name: "NetBox", group: "network", provider: "NetBox", implementation: "live_test", category: "netbox", access: "desk",
    capabilities: ["connection-test"], requiredPermissions: ["read-only token"], defaultEndpoint: "https://your-netbox.example.com", events: REST,
    test: { method: "GET", path: "/api/status/", authMethod: "api_key_header", apiKeyHeader: "Authorization", secretFormat: "The full header value, e.g. Token <your-token>" },
    note: "Inventory import and topology are not built. NetBox would be the natural topology source for root-cause analysis later.",
  },
  {
    id: "librenms", name: "LibreNMS", group: "network", provider: "LibreNMS", implementation: "live_test", category: "librenms", access: "desk",
    capabilities: ["connection-test"], requiredPermissions: ["read-only API token"], defaultEndpoint: "https://your-librenms.example.com", events: REST,
    test: { method: "GET", path: "/api/v0/system", authMethod: "api_key_header", apiKeyHeader: "X-Auth-Token", secretFormat: "API token", verify: (b) => (b?.status === "ok" ? null : "The service answered, but did not accept the credentials.") },
  },

  /* ---------------- DevOps & Deployment ---------------- */
  {
    id: "github", name: "GitHub", group: "devops", provider: "GitHub", implementation: "live_test", category: "github", access: "desk",
    capabilities: ["connection-test"], requiredPermissions: ["read-only fine-grained token"], defaultEndpoint: "https://api.github.com", events: REST,
    test: { method: "GET", path: "/user", headers: { Accept: "application/vnd.github+json", "X-GitHub-Api-Version": "2022-11-28" }, authMethod: "bearer", secretFormat: "Personal access token" },
  },
  {
    id: "gitlab", name: "GitLab", group: "devops", provider: "GitLab", implementation: "live_test", category: "gitlab", access: "desk",
    capabilities: ["connection-test"], requiredPermissions: ["read_api"], defaultEndpoint: "https://gitlab.com", events: REST,
    test: { method: "GET", path: "/api/v4/user", authMethod: "api_key_header", apiKeyHeader: "PRIVATE-TOKEN", secretFormat: "Personal access token" },
  },

  /* ---------------- Automation & Integration ---------------- */
  {
    id: "n8n", name: "n8n", group: "automation", provider: "n8n", implementation: "live_test", category: "n8n", access: "desk",
    capabilities: ["connection-test"], requiredPermissions: ["API key"], defaultEndpoint: "https://your-n8n.example.com", events: REST,
    test: { method: "GET", path: "/api/v1/workflows?limit=1", authMethod: "api_key_header", apiKeyHeader: "X-N8N-API-KEY", secretFormat: "n8n API key" },
  },
  { id: "webhooks", name: "Webhooks", group: "automation", provider: "This application", implementation: "page", href: "/advanced-tools/webhooks", access: "desk",
    capabilities: ["alarm-webhook"], requiredPermissions: [], events: { inbound: ["POST /api/v1/alarms/webhook/:source"], outbound: [] } },

  /* ---------------- Security & Audit ---------------- */
  { id: "audit_explorer", name: "Audit Explorer", group: "security", provider: "This application", implementation: "page", href: "/advanced-tools/audit", access: "staff", capabilities: ["audit-log"], requiredPermissions: [], events: REST },
  { id: "secret_references", name: "Secret References", group: "security", provider: "This application", implementation: "page", href: "/advanced-tools/secrets", access: "cloud", capabilities: ["secret-names"], requiredPermissions: [], events: REST },

  /* ---------------- Data & Reporting ---------------- */
];

/** Entries of the "Integration Catalog" group are views over the same data, not connectors of their own. */
export const CATALOG_VIEWS = [
  { id: "browse", label: "Browse Integrations", href: "/advanced-tools/catalog" },
  { id: "connected", label: "Connected Tools", href: "/advanced-tools/connected" },
  { id: "health", label: "Connection Health", href: "/advanced-tools/health" },
  { id: "settings", label: "Integration Settings", href: "/operations-center" },
] as const;

export const connectorById = (id: string) => CONNECTORS.find((c) => c.id === id);
export const connectorForCategory = (category: string) => CONNECTORS.find((c) => c.category === category);
export const testSpecFor = (category: string): TestSpec | undefined => connectorForCategory(category)?.test;

/* ------------------------------- state ------------------------------- */
export type ConnectorState = "connected" | "degraded" | "failed" | "simulated" | "requires_setup" | "not_configured" | "not_available";
export const STATE_LABEL: Record<ConnectorState, string> = {
  connected: "Connected", degraded: "Degraded", failed: "Error", simulated: "Simulated",
  requires_setup: "Requires setup", not_configured: "Not configured", not_available: "Not available yet",
};
/** Worst-first so a failing instance is never hidden behind a healthy one. */
const RANK: ConnectorState[] = ["failed", "degraded", "requires_setup", "simulated", "connected"];

export type InstanceState = { status: string; enabled: boolean };

/** Rolls the recorded instances of one connector up into the single state the catalog shows. Never invents "connected". */
export function rollUpState(def: Pick<ConnectorDef, "implementation">, instances: InstanceState[]): ConnectorState {
  if (def.implementation === "planned") return "not_available";
  if (def.implementation === "page") return "connected";
  const live = instances.filter((i) => i.enabled);
  if (!instances.length) return "not_configured";
  if (!live.length) return "requires_setup";
  const mapped: ConnectorState[] = live.map((i) => (i.status === "connected" ? "connected" : i.status === "degraded" ? "degraded" : i.status === "failed" ? "failed" : i.status === "simulated" ? "simulated" : "requires_setup"));
  return RANK.find((r) => mapped.includes(r)) ?? "requires_setup";
}

/** Role gate used by the server. The sidebar hides entries too, but this is the real boundary. */
export function canSee(access: Access, role: string, isDeskUser: boolean): boolean {
  if (role === "read_only_member") return false;
  if (access === "cloud") return role === "superadmin";
  if (access === "staff") return role === "superadmin" || role === "super_admin" || role === "admin";
  return isDeskUser;
}

/* ------------------------------- categories ------------------------------- */
/** Integration Center categories every connector with a stored configuration needs. Kept here so the two files cannot drift. */
export const CONNECTOR_CATEGORIES: Category[] = CONNECTORS.flatMap((c) => (c.category ? [c.category] : []));
export const allCategoryKeys = () => Object.keys(CATEGORIES) as Category[];

/** Joins a base URL and a path while keeping any sub-path of the base (new URL("/x", base) would drop it). */
export function joinUrl(base: string, path: string): URL {
  const b = new URL(base);
  const [p, q = ""] = path.split("?");
  b.pathname = `${b.pathname.replace(/\/+$/, "")}/${p.replace(/^\/+/, "")}`;
  b.search = q ? `?${q}` : "";
  return b;
}

/**
 * A provider with a built-in test decides how credentials are presented, so a saved record can never
 * disagree with it (for example "None" for Slack, which would make the test meaningless).
 */
export function applyProviderAuth<T extends { category: string; authMethod: AuthMethod; apiKeyHeader: string }>(value: T): T {
  const spec = testSpecFor(value.category);
  return spec ? { ...value, authMethod: spec.authMethod, apiKeyHeader: spec.apiKeyHeader ?? value.apiKeyHeader } : value;
}
