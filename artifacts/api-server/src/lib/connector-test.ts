/**
 * Runs ONE read-only connection test for an integration. Network access is injectable so the whole path
 * (private-address guard, redirects, retries, body checks, secret scrubbing) is unit-tested with a mocked provider.
 *
 * Safety rules kept from the original Integration Center test:
 *  - https only, private/loopback/metadata addresses refused (unless OPS_ALLOW_PRIVATE_TARGETS=true),
 *  - redirects are never followed, every attempt has a timeout,
 *  - the secret is only placed in a request header and is scrubbed from every message that is returned.
 *
 * Added here: provider-specific request (see connectors.ts), body-level verification for providers that
 * answer HTTP 200 on bad credentials (Slack, Datadog, ...), and bounded retries with exponential backoff
 * for transient answers (429/502/503/504). Only read-only requests are ever retried.
 */
import { DEFAULT_RETRY, joinUrl, testSpecFor, type RetryPolicy, type TestSpec } from "./connectors";
import { buildAuthHeaders, interpretTest, isPrivateAddress, scrubSecret, type AuthMethod, type LastTest } from "./ops-center";

export const TEST_TIMEOUT_MS = 8000;
const MAX_BODY_BYTES = 64 * 1024;

export type TestInput = {
  category: string; endpoint: string; healthPath: string; authMethod: AuthMethod; secret: string; apiKeyHeader: string; allowPrivateTargets: boolean;
};
export type TestDeps = {
  fetch?: (url: URL, init: RequestInit) => Promise<Response>;
  lookup?: (host: string) => Promise<{ address: string }[]>;
  sleep?: (ms: number) => Promise<void>;
  now?: () => number;
  retry?: RetryPolicy;
};

/** Exponential backoff with a cap. A Retry-After header (seconds) wins but is capped too. */
export function backoffDelay(attempt: number, policy: RetryPolicy, retryAfterHeader?: string | null): number {
  const asked = Number(retryAfterHeader);
  if (retryAfterHeader && Number.isFinite(asked) && asked >= 0) return Math.min(asked * 1000, policy.maxDelayMs);
  return Math.min(policy.baseDelayMs * 2 ** attempt, policy.maxDelayMs);
}

async function readJson(res: Response): Promise<any> {
  try {
    const text = (await res.text()).slice(0, MAX_BODY_BYTES);
    return JSON.parse(text);
  } catch {
    return null;
  }
}

export function buildRequest(input: TestInput, spec: TestSpec | undefined): { url: URL; init: RequestInit } {
  const url = spec ? joinUrl(input.endpoint, spec.path) : new URL(input.healthPath || "/", input.endpoint);
  // The provider spec decides how credentials are presented; the stored method is only used for generic tests.
  const method = spec ? spec.authMethod : input.authMethod;
  const header = spec?.apiKeyHeader ?? input.apiKeyHeader ?? "X-API-Key";
  const headers: Record<string, string> = {
    Accept: "application/json, */*;q=0.5",
    "User-Agent": "Digi-Touch-NOC-ConnectionTest/1",
    ...(spec?.headers ?? {}),
    ...buildAuthHeaders(method, input.secret, header),
  };
  const init: RequestInit = { method: spec?.method ?? "GET", redirect: "manual", headers };
  if (spec?.method === "POST") {
    headers["Content-Type"] = headers["Content-Type"] ?? "application/json";
    init.body = JSON.stringify(spec.body ?? {});
  }
  return { url, init };
}

export async function runConnectionTest(input: TestInput, deps: TestDeps = {}): Promise<LastTest> {
  const doFetch = deps.fetch ?? ((u, i) => fetch(u, i));
  const sleep = deps.sleep ?? ((ms) => new Promise<void>((r) => setTimeout(r, ms)));
  const now = deps.now ?? Date.now;
  const policy = deps.retry ?? DEFAULT_RETRY;
  const startedAt = new Date(now()).toISOString();
  const fail = (text: string): LastTest => ({ at: startedAt, ok: false, statusCode: null, latencyMs: null, authenticated: false, error: scrubSecret(`Connection failed: ${text}`, input.secret) });

  try {
    const spec = testSpecFor(input.category);
    const { url, init } = buildRequest(input, spec);
    if (url.protocol !== "https:") throw new Error("Only https:// addresses are tested.");
    if (!input.allowPrivateTargets) {
      const lookup = deps.lookup ?? (async (h: string) => (await import("node:dns/promises")).lookup(h, { all: true }));
      const addresses = await lookup(url.hostname);
      if (!addresses.length || addresses.some((a) => isPrivateAddress(a.address))) throw new Error("The address resolves to a private network address, which is not allowed for tests.");
    }
    const method = spec ? spec.authMethod : input.authMethod;
    let response: Response | null = null;
    let began = now();
    for (let attempt = 0; attempt <= policy.maxRetries; attempt++) {
      began = now();
      response = await doFetch(url, { ...init, signal: AbortSignal.timeout(TEST_TIMEOUT_MS) });
      if (!policy.retryOnStatus.includes(response.status) || attempt === policy.maxRetries) break;
      await sleep(backoffDelay(attempt, policy, response.headers.get("retry-after")));
    }
    const res = response!;
    const result = interpretTest(method, res, now() - began, startedAt);
    if (result.ok && spec?.verify) {
      const problem = spec.verify(await readJson(res));
      if (problem) return { ...result, ok: false, authenticated: false, error: scrubSecret(problem, input.secret) };
    }
    return result;
  } catch (e) {
    const text = e instanceof Error ? (e.name === "TimeoutError" ? `Timed out after ${TEST_TIMEOUT_MS / 1000} seconds.` : e.message) : String(e);
    return fail(text);
  }
}
