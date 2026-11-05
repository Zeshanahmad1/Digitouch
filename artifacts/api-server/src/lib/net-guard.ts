/**
 * Safety rules for the Utility Center's server-side network tools (DNS, ping, TCP port check, public IP info).
 *
 *  - a target is a bare host name or IP address: no URLs, user names, ports or paths
 *  - the name is resolved HERE, every address must be public, and the connection then goes to that exact address
 *    (so a name that later points somewhere else, "DNS rebinding", cannot redirect the probe)
 *  - private / loopback / link-local / metadata / carrier-grade NAT / documentation / multicast ranges are refused for everyone,
 *    except an explicit allow-list (NET_TOOLS_INTERNAL_ALLOW, CIDR list, IPv4) that only the Cloud Administrator can use
 *  - only allow-listed ports can be probed, and few at a time
 * Pure helpers are unit-tested; the I/O functions take their dependencies as arguments so they can be tested without a network.
 */
import net from "node:net";

const v4 = (s: string): number | null => {
  const m = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(s);
  if (!m) return null;
  const p = m.slice(1).map(Number);
  return p.some((n) => n > 255) ? null : ((p[0] * 2 ** 24) + (p[1] << 16) + (p[2] << 8) + p[3]) >>> 0;
};
const cidr4 = (s: string): { base: number; mask: number } | null => {
  const [ip, len = "32"] = s.trim().split("/");
  const b = v4(ip), l = Number(len);
  if (b === null || !Number.isInteger(l) || l < 0 || l > 32) return null;
  const mask = l === 0 ? 0 : (0xffffffff << (32 - l)) >>> 0;
  return { base: (b & mask) >>> 0, mask };
};
const NON_PUBLIC_V4 = ["0.0.0.0/8", "10.0.0.0/8", "100.64.0.0/10", "127.0.0.0/8", "169.254.0.0/16", "172.16.0.0/12", "192.0.0.0/24", "192.0.2.0/24", "192.88.99.0/24", "192.168.0.0/16", "198.18.0.0/15", "198.51.100.0/24", "203.0.113.0/24", "224.0.0.0/4", "240.0.0.0/4"].map((c) => cidr4(c)!);

function expandV6(input: string): bigint | null {
  let s = input.toLowerCase().split("%")[0];
  const tail = /(\d+\.\d+\.\d+\.\d+)$/.exec(s);
  if (tail) { const x = v4(tail[1]); if (x === null) return null; s = s.slice(0, -tail[1].length) + (x >>> 16).toString(16) + ":" + (x & 0xffff).toString(16); }
  const parts = s.split("::");
  if (parts.length > 2 || !/^[0-9a-f:]+$/.test(s)) return null;
  const h = parts[0] ? parts[0].split(":") : [], r = parts.length === 2 && parts[1] ? parts[1].split(":") : [];
  const groups = parts.length === 2 ? [...h, ...Array(8 - h.length - r.length).fill("0"), ...r] : h;
  if (groups.length !== 8 || groups.some((g) => !/^[0-9a-f]{1,4}$/.test(g))) return null;
  return groups.reduce((a, g) => (a << 16n) | BigInt(parseInt(g, 16)), 0n);
}

/** True when the address is NOT a normal public internet address. Unparseable input counts as non-public (fails closed). */
export function isNonPublicIp(ip: string): boolean {
  const s = String(ip ?? "").trim();
  if (!s.includes(":")) { const n = v4(s); return n === null || NON_PUBLIC_V4.some((c) => ((n & c.mask) >>> 0) === c.base); }
  const n = expandV6(s);
  if (n === null) return true;
  const top16 = Number(n >> 112n);
  if (n === 0n || n === 1n) return true;                                  // :: and ::1
  if ((n >> 32n) === 0xffffn) return isNonPublicIp(`${(n >> 24n) & 255n}.${(n >> 16n) & 255n}.${(n >> 8n) & 255n}.${n & 255n}`); // ::ffff:a.b.c.d
  if ((n >> 96n) === 0x0064ff9bn) return isNonPublicIp(`${(n >> 24n) & 255n}.${(n >> 16n) & 255n}.${(n >> 8n) & 255n}.${n & 255n}`); // 64:ff9b::/96 NAT64
  if ((top16 & 0xfe00) === 0xfc00) return true;                           // fc00::/7 unique local
  if ((top16 & 0xffc0) === 0xfe80) return true;                           // fe80::/10 link-local
  if ((top16 & 0xff00) === 0xff00) return true;                           // multicast
  if ((n >> 96n) === 0x20010db8n) return true;                            // documentation
  if ((n >> 96n) === 0x20010000n) return true;                            // 2001::/32 Teredo
  if (top16 === 0x2002) return isNonPublicIp(`${(n >> 104n) & 255n}.${(n >> 96n) & 255n}.${(n >> 88n) & 255n}.${(n >> 80n) & 255n}`); // 6to4 embeds an IPv4
  if ((n >> 64n) === 0x0100000000000000n) return true;                    // 100::/64 discard
  return (top16 & 0xe000) !== 0x2000;                                     // anything outside global unicast 2000::/3
}

export type Target = { kind: "ip"; ip: string } | { kind: "host"; host: string };
const HOST = /^(?=.{1,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/i;

/** Accepts only a host name or IP address. URLs, credentials, ports, paths and whitespace are rejected with a plain message. */
export function parseTarget(input: unknown): { ok: true; target: Target } | { ok: false; error: string } {
  const s = String(input ?? "").trim();
  if (!s) return { ok: false, error: "Enter a host name or IP address." };
  if (s.length > 253) return { ok: false, error: "That target is too long." };
  if (/[\s/\\@?#]/.test(s) || s.includes("://")) return { ok: false, error: "Enter only a host name or IP address (no http://, paths, user names or spaces)." };
  const bare = s.replace(/^\[|\]$/g, "");
  if (net.isIP(bare)) return { ok: true, target: { kind: "ip", ip: bare } };
  if (/^\d+(\.\d+)*$/.test(s) || /^0x/i.test(s)) return { ok: false, error: "Write IPv4 addresses in the normal a.b.c.d form." }; // no octal / integer tricks
  if (s.includes(":")) return { ok: false, error: "Ports are not part of the target; choose ports separately." };
  const host = s.toLowerCase().replace(/\.$/, "");
  if (!HOST.test(host)) return { ok: false, error: "That is not a valid host name." };
  return { ok: true, target: { kind: "host", host } };
}

export type Policy = { allowInternal: boolean; internalCidrs: string[] };
export const policyFor = (role: string, env: string | undefined = process.env.NET_TOOLS_INTERNAL_ALLOW): Policy => ({
  allowInternal: role === "superadmin" && Boolean(env?.trim()),
  internalCidrs: role === "superadmin" ? String(env ?? "").split(",").map((x) => x.trim()).filter((x) => cidr4(x)) : [],
});
const inAllowList = (ip: string, cidrs: string[]): boolean => { const n = v4(ip); return n !== null && cidrs.some((c) => { const k = cidr4(c); return k ? ((n & k.mask) >>> 0) === k.base : false; }); };

export type Resolver = (host: string) => Promise<{ address: string; family: number }[]>;
export type Resolved = { ok: true; addresses: string[]; internal: boolean } | { ok: false; error: string; code: "BLOCKED" | "NO_ADDRESS" };

const BLOCK_MSG = "That address is on a private or internal network. Network tools only check public internet addresses.";

/** Resolves a target and applies the public-address rule to EVERY returned address. */
export async function resolveTarget(t: Target, policy: Policy, resolve: Resolver): Promise<Resolved> {
  let list: string[];
  if (t.kind === "ip") list = [t.ip];
  else {
    try { list = (await resolve(t.host)).map((a) => a.address); } catch { return { ok: false, error: "The name did not resolve.", code: "NO_ADDRESS" }; }
    if (!list.length) return { ok: false, error: "The name did not resolve.", code: "NO_ADDRESS" };
  }
  let internal = false;
  for (const a of list) {
    if (!isNonPublicIp(a)) continue;
    if (policy.allowInternal && inAllowList(a, policy.internalCidrs)) { internal = true; continue; }
    return { ok: false, error: BLOCK_MSG, code: "BLOCKED" };
  }
  return { ok: true, addresses: list, internal };
}

/* ------------------------------------ ports ------------------------------------ */
export const DEFAULT_PORTS = [21, 22, 23, 25, 53, 80, 110, 143, 179, 443, 465, 587, 993, 995, 1433, 1521, 2775, 3306, 3389, 5060, 5432, 6379, 8080, 8443, 9200];
export const allowedPorts = (env: string | undefined = process.env.NET_TOOLS_PORTS): number[] => {
  const custom = String(env ?? "").split(",").map((x) => Number(x.trim())).filter((n) => Number.isInteger(n) && n > 0 && n < 65536);
  return custom.length ? custom : DEFAULT_PORTS;
};
export function parsePorts(input: unknown, allowed: number[], max = 5): { ok: true; ports: number[] } | { ok: false; error: string } {
  const raw = Array.isArray(input) ? input : String(input ?? "").split(/[,\s]+/).filter(Boolean);
  const ports = [...new Set(raw.map((x) => Number(x)))];
  if (!ports.length) return { ok: false, error: "Choose at least one port." };
  if (ports.some((p) => !Number.isInteger(p) || p < 1 || p > 65535)) return { ok: false, error: "Ports must be whole numbers from 1 to 65535." };
  if (ports.length > max) return { ok: false, error: `Check at most ${max} ports at a time.` };
  const bad = ports.filter((p) => !allowed.includes(p));
  if (bad.length) return { ok: false, error: `Port ${bad.join(", ")} is not on the approved list (${allowed.join(", ")}). Ask the Cloud Administrator to add it (NET_TOOLS_PORTS).` };
  return { ok: true, ports };
}

/* ------------------------------------ probes ------------------------------------ */
export type TcpResult = { port: number; state: "open" | "closed" | "timeout" | "error"; ms: number | null };
export type Connect = (address: string, port: number, timeoutMs: number) => Promise<TcpResult["state"]>;
export const realConnect: Connect = (address, port, timeoutMs) => new Promise((resolve) => {
  const sock = net.connect({ host: address, port, timeout: timeoutMs });
  const done = (s: TcpResult["state"]) => { sock.destroy(); resolve(s); };
  sock.once("connect", () => done("open"));
  sock.once("timeout", () => done("timeout"));
  sock.once("error", (e: NodeJS.ErrnoException) => done(e.code === "ECONNREFUSED" ? "closed" : e.code === "ETIMEDOUT" ? "timeout" : "error"));
});
export async function tcpCheck(address: string, ports: number[], connect: Connect = realConnect, timeoutMs = 3000, now: () => number = Date.now): Promise<TcpResult[]> {
  return Promise.all(ports.map(async (port) => { const t = now(); const state = await connect(address, port, timeoutMs); return { port, state, ms: state === "open" ? now() - t : null }; }));
}

/** Reads "min/avg/max" and loss from Linux/BSD ping output. Returns null when the output is not recognised. */
export function parsePing(out: string): { sent: number; received: number; lossPct: number; minMs: number | null; avgMs: number | null; maxMs: number | null } | null {
  const tx = /(\d+) packets transmitted, (\d+) (?:packets )?received/.exec(out);
  if (!tx) return null;
  const sent = Number(tx[1]), received = Number(tx[2]);
  const rtt = /= ([\d.]+)\/([\d.]+)\/([\d.]+)/.exec(out);
  return { sent, received, lossPct: sent ? Math.round(((sent - received) / sent) * 1000) / 10 : 0, minMs: rtt ? Number(rtt[1]) : null, avgMs: rtt ? Number(rtt[2]) : null, maxMs: rtt ? Number(rtt[3]) : null };
}

/** DNS record answers are masked for people who may not see internal addresses. */
export function maskInternal<T extends string>(values: T[], canSee: boolean): (T | string)[] {
  return values.map((v) => (!canSee && net.isIP(v) && isNonPublicIp(v) ? "(private address hidden)" : v));
}
