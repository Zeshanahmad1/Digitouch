import { useQuery } from "@tanstack/react-query";
import { apiFetch } from "@/lib/api-fetch";
import { poll } from "@/lib/poll";

export type ConnectorInstance = {
  id: number; name: string; environment: string; status: string; stage: string; enabled: boolean; lastSuccessAt: string | null; reason: string;
};
export type ConnectorState = "connected" | "degraded" | "failed" | "simulated" | "requires_setup" | "not_configured" | "not_available";
export type CatalogEntry = {
  id: string; name: string; provider: string; implementation: "live_test" | "page" | "planned"; href: string | null;
  capabilities: string[]; requiredPermissions: string[]; events: { inbound: string[]; outbound: string[] };
  needs: string | null; note: string | null; category: string | null; defaultEndpoint: string | null; secretFormat: string | null;
  authMethod: string | null; apiKeyHeader: string | null; scope: "organization"; state: ConnectorState; stateLabel: string; instances: ConnectorInstance[];
};
export type CatalogGroup = { id: string; label: string; entries: CatalogEntry[] };
export type Catalog = {
  generatedAt: string; role: string; groups: CatalogGroup[];
  views: readonly { id: string; label: string; href: string }[];
  categories: [string, string][];
};

/** One query key for every consumer (sidebar, catalog pages, Integration Center form). The server filters it by role. */
export const CATALOG_KEY = ["connector-catalog"] as const;

export function useConnectorCatalog(enabled = true) {
  return useQuery<Catalog>({ queryKey: CATALOG_KEY, queryFn: () => apiFetch<Catalog>("/connectors/catalog"), enabled, staleTime: 15_000, refetchInterval: poll(60_000) });
}

/** Per-category provider rules the registration form follows (the server enforces the same rules). */
export function specsByCategory(catalog?: Catalog) {
  const map: Record<string, { authMethod: string; apiKeyHeader: string | null; defaultEndpoint: string | null; secretFormat: string | null; channel: boolean }> = {};
  for (const g of catalog?.groups ?? []) for (const e of g.entries) {
    if (e.category && e.authMethod) map[e.category] = { authMethod: e.authMethod, apiKeyHeader: e.apiKeyHeader, defaultEndpoint: e.defaultEndpoint, secretFormat: e.secretFormat, channel: e.id === "slack" };
  }
  return map;
}

export const ROOT = "/advanced-tools";
export const entryHref = (e: Pick<CatalogEntry, "id" | "implementation" | "href">) => (e.implementation === "page" && e.href ? e.href : `${ROOT}/c/${e.id}`);
export const activeFor = (location: string, e: Pick<CatalogEntry, "id" | "implementation" | "href">) => location === entryHref(e) || (e.implementation !== "page" && location.startsWith(`${ROOT}/c/${e.id}`));
export const STATE_TONE: Record<ConnectorState, string> = { connected: "green", degraded: "amber", failed: "red", simulated: "blue", requires_setup: "amber", not_configured: "grey", not_available: "grey" };
export const STATE_TEXT: Record<ConnectorState, string> = { connected: "Connected", degraded: "Degraded", failed: "Error", simulated: "Simulated", requires_setup: "Requires setup", not_configured: "Not configured", not_available: "Not available yet" };
