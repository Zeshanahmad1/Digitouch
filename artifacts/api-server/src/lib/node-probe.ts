/**
 * Reachability checks made by this server: a TCP connect or an HTTPS request, with a timeout.
 * Only the Cloud Administrator can set the target. A target that resolves to a private / loopback address is refused
 * unless that node was explicitly marked "allowPrivate", so the check cannot be used to scan the internal network.
 */
import net from "node:net";
import { lookup as dnsLookup } from "node:dns/promises";
import { isPrivateAddress } from "./ops-center";
import type { HealthSample, NodeInput } from "./gateway-health";

export type ProbeDeps = { lookup?: (host: string) => Promise<{ address: string }[]>; now?: () => number };
const TIMEOUT_MS = 5000;

async function resolveSafe(host: string, allowPrivate: boolean, deps: ProbeDeps): Promise<{ ok: true; address: string } | { ok: false; error: string }> {
  try {
    const list = net.isIP(host) ? [{ address: host }] : await (deps.lookup ?? ((h) => dnsLookup(h, { all: true })))(host);
    if (!list.length) return { ok: false, error: "The host name did not resolve." };
    if (!allowPrivate && list.some((a) => isPrivateAddress(a.address))) return { ok: false, error: "Blocked: the address is private or internal. Mark the node 'private address allowed' to check it." };
    return { ok: true, address: list[0]!.address };
  } catch {
    return { ok: false, error: "The host name did not resolve." };
  }
}

export async function tcpProbe(n: Pick<NodeInput, "host" | "port" | "allowPrivate">, deps: ProbeDeps = {}): Promise<HealthSample> {
  const now = deps.now ?? Date.now;
  const at = now();
  const r = await resolveSafe(n.host, n.allowPrivate, deps);
  if (!r.ok) return { ok: false, latencyMs: null, error: r.error, at };
  return new Promise<HealthSample>((resolve) => {
    const started = now();
    const sock = net.connect({ host: r.address, port: n.port });
    let done = false;
    const finish = (s: Omit<HealthSample, "at">) => { if (done) return; done = true; sock.destroy(); resolve({ ...s, at }); };
    sock.setTimeout(TIMEOUT_MS, () => finish({ ok: false, latencyMs: null, error: `No answer within ${TIMEOUT_MS / 1000} s` }));
    sock.once("connect", () => finish({ ok: true, latencyMs: Math.max(1, now() - started) }));
    sock.once("error", (e: NodeJS.ErrnoException) => finish({ ok: false, latencyMs: null, error: e.code === "ECONNREFUSED" ? "Connection refused" : e.code === "EHOSTUNREACH" || e.code === "ENETUNREACH" ? "Host unreachable" : `Connection failed (${e.code ?? "error"})` }));
  });
}

export async function httpsProbe(n: Pick<NodeInput, "host" | "port" | "path" | "allowPrivate">, deps: ProbeDeps & { fetch?: typeof fetch } = {}): Promise<HealthSample> {
  const now = deps.now ?? Date.now;
  const at = now();
  const r = await resolveSafe(n.host, n.allowPrivate, deps);
  if (!r.ok) return { ok: false, latencyMs: null, error: r.error, at };
  const hostPart = n.host.includes(":") ? `[${n.host}]` : n.host;
  const url = `https://${hostPart}${n.port === 443 ? "" : `:${n.port}`}${n.path}`;
  const started = now();
  try {
    const res = await (deps.fetch ?? fetch)(url, { method: "GET", redirect: "manual", signal: AbortSignal.timeout(TIMEOUT_MS), headers: { "user-agent": "NOC-gateway-check/1.0" } });
    void res.body?.cancel().catch(() => undefined);
    const latencyMs = Math.max(1, now() - started);
    // Any answer below 500 proves the gateway is up (a login page or 404 is still an answer); 5xx means the service itself is failing.
    return res.status < 500 ? { ok: true, latencyMs, at } : { ok: false, latencyMs, error: `The gateway answered HTTP ${res.status}`, at };
  } catch (e) {
    const name = (e as Error)?.name;
    return { ok: false, latencyMs: null, error: name === "TimeoutError" || name === "AbortError" ? `No answer within ${TIMEOUT_MS / 1000} s` : "Connection failed", at };
  }
}

export const runProbe = (n: NodeInput, deps: ProbeDeps = {}): Promise<HealthSample | null> =>
  n.probe === "tcp" ? tcpProbe(n, deps) : n.probe === "https" ? httpsProbe(n, deps) : Promise.resolve(null);
