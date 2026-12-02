import { useQuery } from "@tanstack/react-query";
import { apiFetch } from "@/lib/api-fetch";

export const ROOT = "/advanced-tools";
export const CATALOG_KEY = ["connector-catalog"] as const;

export type ConnectorState =
  | "connected"
  | "degraded"
  | "failed"
  | "simulated"
  | "requires_setup"
  | "not_configured"
  | "not_available";

export type CatalogInstance = {
  id: number;
  name: string;
  environment: string;
  status: string;
  stage: string;
  enabled: boolean;
  lastSuccessAt: string | null;
  reason: string;
};

export type CatalogEntry = {
  id: string;
  name: string;
  provider: string;
  implementation: "live_test" | "page" | "planned";
  href: string | null;
  capabilities: string[];
  requiredPermissions: string[];
  events: { inbound: string[]; outbound: string[] };
  needs: string | null;
  note: string | null;
  category: string | null;
  defaultEndpoint: string | null;
  secretFormat: string | null;
  authMethod: string | null;
  apiKeyHeader: string | null;
  scope: "organization";
  state: ConnectorState;
  stateLabel: string;
  instances: CatalogInstance[];
};

export type CatalogGroup = {
  id: string;
  label: string;
  entries: CatalogEntry[];
};

export type CatalogData = {
  generatedAt: string;
  role: string;
  groups: CatalogGroup[];
  views: ReadonlyArray<{ id: string; label: string; href: string }>;
  categories: Array<[string, string]>;
};

export const STATE_TEXT: Record<ConnectorState, string> = {
  connected: "Connected",
  degraded: "Degraded",
  failed: "Error",
  simulated: "Simulated",
  requires_setup: "Requires setup",
  not_configured: "Not configured",
  not_available: "Not available yet",
};

export const STATE_TONE: Record<ConnectorState, "green" | "amber" | "red" | "blue" | "grey"> = {
  connected: "green",
  degraded: "amber",
  failed: "red",
  simulated: "blue",
  requires_setup: "amber",
  not_configured: "grey",
  not_available: "grey",
};

export function useConnectorCatalog() {
  return useQuery({
    queryKey: CATALOG_KEY,
    queryFn: () => apiFetch<CatalogData>("/connectors/catalog"),
  });
}

export function entryHref(entry: Pick<CatalogEntry, "id" | "href">): string {
  return entry.href || `${ROOT}/c/${entry.id}`;
}

export type CategorySpec = {
  authMethod: string | null;
  apiKeyHeader: string | null;
  defaultEndpoint: string | null;
  secretFormat: string | null;
  channel: boolean;
};

export function specsByCategory(data?: CatalogData): Record<string, CategorySpec> {
  const out: Record<string, CategorySpec> = {};
  if (!data?.groups) return out;
  for (const g of data.groups) {
    for (const e of g.entries) {
      if (!e.category) continue;
      out[e.category] = {
        authMethod: e.authMethod,
        apiKeyHeader: e.apiKeyHeader,
        defaultEndpoint: e.defaultEndpoint,
        secretFormat: e.secretFormat,
        channel: e.category === "slack",
      };
    }
  }
  return out;
}
