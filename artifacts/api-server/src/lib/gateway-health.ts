/**
 * Gateway node health rules. Pure code (no database, no network).
 *
 * A node is a point of presence (London, Dubai, New York ...). Its status comes from probe results (TCP connect or HTTPS
 * request made by this server) or from heartbeats the node sends itself:
 *   up        reachable and fast
 *   degraded  reachable but slow, or ONE failed check
 *   down      two failed checks in a row, or no heartbeat for three intervals
 *   unknown   never checked
 * ICMP ping is not available from a hosted web app, so "ping" here means a TCP connect or HTTPS request.
 */
export type NodeStatus = "unknown" | "up" | "degraded" | "down";
export const NODE_STATUSES: NodeStatus[] = ["unknown", "up", "degraded", "down"];
export const PROBES = ["tcp", "https", "heartbeat"] as const;
export type Probe = (typeof PROBES)[number];

export type NodeInput = {
  name: string; city: string; country: string; lat: number; lng: number;
  host: string; port: number; probe: Probe; path: string; degradedMs: number; heartbeatSec: number; allowPrivate: boolean; publicStatus: boolean; notes: string;
};

const HOST = /^(?:[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?(?:\.[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?)*|[0-9A-Fa-f:]{2,39})$/;
const clean = (v: unknown) => String(v ?? "").trim();

export function validateNode(body: Record<string, unknown>, existing?: Partial<NodeInput>): { ok: true; value: NodeInput } | { ok: false; error: string } {
  const pick = (k: keyof NodeInput, fb: unknown) => (body[k] === undefined ? (existing?.[k] ?? fb) : body[k]);
  const name = clean(pick("name", ""));
  if (name.length < 2 || name.length > 80) return { ok: false, error: "Name must be 2 to 80 characters." };
  const city = clean(pick("city", ""));
  const country = clean(pick("country", ""));
  if (city.length > 80 || country.length > 80) return { ok: false, error: "City and country must be 80 characters or fewer." };
  const lat = Number(pick("lat", NaN)), lng = Number(pick("lng", NaN));
  if (!Number.isFinite(lat) || lat < -90 || lat > 90) return { ok: false, error: "Latitude must be between -90 and 90." };
  if (!Number.isFinite(lng) || lng < -180 || lng > 180) return { ok: false, error: "Longitude must be between -180 and 180." };
  const probe = clean(pick("probe", "tcp")).toLowerCase() as Probe;
  if (!PROBES.includes(probe)) return { ok: false, error: "Check type must be tcp, https or heartbeat." };
  const host = clean(pick("host", ""));
  if (probe !== "heartbeat" && !HOST.test(host)) return { ok: false, error: "Enter the host name or IP address to check (no http://, no path)." };
  if (probe === "heartbeat" && host && !HOST.test(host)) return { ok: false, error: "Host must be a host name or IP address." };
  const port = Number(pick("port", probe === "https" ? 443 : 443));
  if (!Number.isInteger(port) || port < 1 || port > 65535) return { ok: false, error: "Port must be 1 to 65535." };
  let path = clean(pick("path", "/"));
  if (!path.startsWith("/")) path = `/${path}`;
  if (path.length > 200 || /\s/.test(path)) return { ok: false, error: "Path must not contain spaces." };
  const degradedMs = Number(pick("degradedMs", 400));
  if (!Number.isInteger(degradedMs) || degradedMs < 20 || degradedMs > 60_000) return { ok: false, error: "Slow threshold must be 20 to 60000 ms." };
  const heartbeatSec = Number(pick("heartbeatSec", 60));
  if (!Number.isInteger(heartbeatSec) || heartbeatSec < 10 || heartbeatSec > 3600) return { ok: false, error: "Heartbeat interval must be 10 to 3600 seconds." };
  const notes = clean(pick("notes", ""));
  if (notes.length > 500) return { ok: false, error: "Notes must be 500 characters or fewer." };
  return { ok: true, value: { name, city, country, lat, lng, host, port, probe, path, degradedMs, heartbeatSec, allowPrivate: pick("allowPrivate", false) === true, publicStatus: pick("publicStatus", false) === true, notes } };
}

export type HealthState = {
  status: NodeStatus;
  latencyMs: number | null;
  avgLatencyMs: number | null;
  consecutiveFails: number;
  lastOkAt: string | null;
  lastCheckAt: string | null;
  lastError: string;
};
export const EMPTY_HEALTH: HealthState = { status: "unknown", latencyMs: null, avgLatencyMs: null, consecutiveFails: 0, lastOkAt: null, lastCheckAt: null, lastError: "" };
export type HealthSample = { ok: boolean; latencyMs: number | null; error?: string; at: number };
export const FAILURES_TO_DOWN = 2;

export function applyHealth(prev: Partial<HealthState> | null, s: HealthSample, degradedMs: number): { state: HealthState; changed: boolean; from: NodeStatus; to: NodeStatus } {
  const p: HealthState = { ...EMPTY_HEALTH, ...(prev ?? {}) };
  const at = new Date(s.at).toISOString();
  let next: HealthState;
  if (s.ok) {
    const lat = s.latencyMs === null ? p.latencyMs : Math.round(s.latencyMs);
    const avg = lat === null ? p.avgLatencyMs : p.avgLatencyMs === null ? lat : Math.round(p.avgLatencyMs * 0.7 + lat * 0.3);
    next = { status: lat !== null && lat > degradedMs ? "degraded" : "up", latencyMs: lat, avgLatencyMs: avg, consecutiveFails: 0, lastOkAt: at, lastCheckAt: at, lastError: "" };
  } else {
    const fails = p.consecutiveFails + 1;
    next = { ...p, status: fails >= FAILURES_TO_DOWN ? "down" : "degraded", latencyMs: null, consecutiveFails: fails, lastCheckAt: at, lastError: clean(s.error).slice(0, 200) || "No answer" };
  }
  return { state: next, changed: next.status !== p.status, from: p.status, to: next.status };
}

/** Heartbeat nodes: no beat for three intervals counts as two failed checks. Returns null when nothing should change. */
export function staleHeartbeat(state: Partial<HealthState> | null, lastBeatAt: number | null, heartbeatSec: number, now: number): HealthSample | null {
  if (lastBeatAt === null) return null; // never beat yet: stays "unknown"
  if (now - lastBeatAt <= heartbeatSec * 3000) return null;
  if (state?.status === "down") return null;
  return { ok: false, latencyMs: null, error: `No heartbeat for ${Math.round((now - lastBeatAt) / 1000)} s`, at: now };
}

export const STATUS_LABEL: Record<NodeStatus, string> = { unknown: "Not checked yet", up: "Online", degraded: "Degraded", down: "Offline" };
