/**
 * Network calculators for the Utility Center: IPv4 subnet / CIDR / range maths, IPv6 helpers and MAC formatting.
 * Pure functions, no network access, no dependencies. Unit-tested against well-known examples.
 */

/* ------------------------------------ IPv4 ------------------------------------ */
export function parseIPv4(s: string): number | null {
  const m = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(String(s ?? "").trim());
  if (!m) return null;
  const p = m.slice(1).map(Number);
  if (p.some((n) => n > 255)) return null;
  // Reject leading zeros ("010") so an octal reading can never be confused with decimal.
  if (m.slice(1).some((x) => x.length > 1 && x.startsWith("0"))) return null;
  return ((p[0] * 2 ** 24) + (p[1] << 16) + (p[2] << 8) + p[3]) >>> 0;
}
export const ipv4ToString = (n: number): string => [n >>> 24, (n >>> 16) & 255, (n >>> 8) & 255, n & 255].join(".");
const maskOf = (prefix: number): number => (prefix === 0 ? 0 : (0xffffffff << (32 - prefix)) >>> 0);

export type Subnet = {
  input: string; address: string; prefix: number; mask: string; wildcard: string; network: string; broadcast: string | null;
  firstHost: string | null; lastHost: string | null; totalAddresses: number; usableHosts: number; cidr: string;
  kind: string; binaryMask: string; ipClass: string; isPrivate: boolean;
};

/** Accepts "192.168.1.10/24", "192.168.1.10 255.255.255.0" or "10.0.0.1" (treated as /32). */
export function subnet(input: string): Subnet | { error: string } {
  const raw = String(input ?? "").trim();
  const parts = raw.split(/[\s/]+/).filter(Boolean);
  if (!parts.length || parts.length > 2) return { error: "Enter an address like 192.168.1.10/24 or 192.168.1.10 255.255.255.0." };
  const ip = parseIPv4(parts[0]);
  if (ip === null) return { error: "That is not a valid IPv4 address." };
  let prefix = 32;
  if (parts[1] !== undefined) {
    if (/^\d{1,2}$/.test(parts[1])) prefix = Number(parts[1]);
    else {
      const mk = parseIPv4(parts[1]);
      if (mk === null) return { error: "That is not a valid prefix length or subnet mask." };
      const bits = mk.toString(2).padStart(32, "0");
      if (!/^1*0*$/.test(bits)) return { error: "That subnet mask is not contiguous (it must be ones followed by zeros)." };
      prefix = bits.indexOf("0") === -1 ? 32 : bits.indexOf("0");
    }
  }
  if (!Number.isInteger(prefix) || prefix < 0 || prefix > 32) return { error: "The prefix length must be between 0 and 32." };
  const mask = maskOf(prefix);
  const network = (ip & mask) >>> 0;
  const broadcast = (network | (~mask >>> 0)) >>> 0;
  const total = 2 ** (32 - prefix);
  const p2p = prefix === 31, host = prefix === 32;
  const usable = host ? 1 : p2p ? 2 : Math.max(total - 2, 0);
  const first = host ? network : p2p ? network : total > 2 ? network + 1 : null;
  const last = host ? network : p2p ? broadcast : total > 2 ? broadcast - 1 : null;
  const a = ip >>> 24;
  const ipClass = a < 128 ? "A" : a < 192 ? "B" : a < 224 ? "C" : a < 240 ? "D (multicast)" : "E (reserved)";
  const b = (ip >>> 16) & 255;
  const isPrivate = a === 10 || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168);
  return {
    input: raw, address: ipv4ToString(ip), prefix, mask: ipv4ToString(mask), wildcard: ipv4ToString(~mask >>> 0), network: ipv4ToString(network),
    broadcast: host || p2p ? null : ipv4ToString(broadcast), firstHost: first === null ? null : ipv4ToString(first), lastHost: last === null ? null : ipv4ToString(last),
    totalAddresses: total, usableHosts: usable, cidr: `${ipv4ToString(network)}/${prefix}`,
    kind: host ? "Single host (/32)" : p2p ? "Point-to-point link (/31, RFC 3021)" : "Network",
    binaryMask: mask.toString(2).padStart(32, "0").replace(/(.{8})(?=.)/g, "$1."), ipClass, isPrivate,
  };
}

/** Splits a network into equal subnets of a longer prefix. Capped so the page never builds a huge list. */
export function splitSubnet(cidr: string, newPrefix: number, limit = 256): { cidr: string; first: string; last: string }[] | { error: string } {
  const s = subnet(cidr);
  if ("error" in s) return s;
  if (!Number.isInteger(newPrefix) || newPrefix < s.prefix || newPrefix > 32) return { error: `The new prefix must be between /${s.prefix} and /32.` };
  const count = 2 ** (newPrefix - s.prefix);
  if (count > limit) return { error: `That would create ${count.toLocaleString()} subnets. Pick a prefix that creates at most ${limit}.` };
  const base = parseIPv4(s.network) as number, size = 2 ** (32 - newPrefix);
  return Array.from({ length: count }, (_, i) => { const start = base + i * size; return { cidr: `${ipv4ToString(start)}/${newPrefix}`, first: ipv4ToString(start), last: ipv4ToString(start + size - 1) }; });
}

/** Smallest list of CIDR blocks that exactly covers first..last (inclusive). */
export function rangeToCidrs(startIp: string, endIp: string): string[] | { error: string } {
  const a = parseIPv4(startIp), b = parseIPv4(endIp);
  if (a === null || b === null) return { error: "Both ends must be valid IPv4 addresses." };
  if (a > b) return { error: "The start address must not be higher than the end address." };
  const out: string[] = [];
  let cur = a;
  while (cur <= b) {
    let size = cur === 0 ? 2 ** 32 : cur & -cur; // largest block aligned at cur
    while (cur + size - 1 > b) size /= 2;
    out.push(`${ipv4ToString(cur)}/${32 - Math.log2(size)}`);
    cur += size;
    if (cur > 0xffffffff) break;
  }
  return out;
}

export function rangeInfo(startIp: string, endIp: string) {
  const a = parseIPv4(startIp), b = parseIPv4(endIp);
  if (a === null || b === null) return { error: "Both ends must be valid IPv4 addresses." };
  if (a > b) return { error: "The start address must not be higher than the end address." };
  const cidrs = rangeToCidrs(startIp, endIp);
  return { count: b - a + 1, cidrs: cidrs as string[] };
}

export function ipInCidr(ip: string, cidr: string): boolean | null {
  const s = subnet(cidr), x = parseIPv4(ip);
  if ("error" in s || x === null) return null;
  const mask = maskOf(s.prefix);
  return ((x & mask) >>> 0) === (parseIPv4(s.network) as number);
}

/** True when two CIDR blocks share at least one address. */
export function cidrOverlap(a: string, b: string): boolean | null {
  const x = subnet(a), y = subnet(b);
  if ("error" in x || "error" in y) return null;
  const p = Math.min(x.prefix, y.prefix), m = maskOf(p);
  return (((parseIPv4(x.network) as number) & m) >>> 0) === (((parseIPv4(y.network) as number) & m) >>> 0);
}

/* ------------------------------------ IPv6 ------------------------------------ */
const V6_MAX = (1n << 128n) - 1n;

export function parseIPv6(input: string): bigint | null {
  let s = String(input ?? "").trim().toLowerCase().replace(/^\[|\]$/g, "");
  if (!s || s.includes("%")) s = s.split("%")[0];
  if (!s || !/^[0-9a-f:.]+$/.test(s)) return null;
  // Embedded IPv4 tail (::ffff:1.2.3.4)
  const tail = /(\d+\.\d+\.\d+\.\d+)$/.exec(s);
  if (tail) {
    const v4 = parseIPv4(tail[1]);
    if (v4 === null) return null;
    s = s.slice(0, -tail[1].length) + ((v4 >>> 16).toString(16)) + ":" + ((v4 & 0xffff).toString(16));
  }
  const dbl = s.split("::");
  if (dbl.length > 2) return null;
  const toGroups = (x: string) => (x ? x.split(":") : []);
  const head = toGroups(dbl[0]), rest = dbl.length === 2 ? toGroups(dbl[1]) : [];
  let groups: string[];
  if (dbl.length === 2) {
    const missing = 8 - head.length - rest.length;
    if (missing < 1) return null;
    groups = [...head, ...Array(missing).fill("0"), ...rest];
  } else groups = head;
  if (groups.length !== 8 || groups.some((g) => !/^[0-9a-f]{1,4}$/.test(g))) return null;
  return groups.reduce((acc, g) => (acc << 16n) | BigInt(parseInt(g, 16)), 0n);
}

export const ipv6Expanded = (n: bigint): string => Array.from({ length: 8 }, (_, i) => Number((n >> BigInt(112 - 16 * i)) & 0xffffn).toString(16).padStart(4, "0")).join(":");

/** RFC 5952 compression: lower case, longest run of zero groups (length >= 2) becomes "::". */
export function ipv6Compressed(n: bigint): string {
  const g = Array.from({ length: 8 }, (_, i) => Number((n >> BigInt(112 - 16 * i)) & 0xffffn).toString(16));
  let bestStart = -1, bestLen = 0;
  for (let i = 0; i < 8;) {
    if (g[i] !== "0") { i++; continue; }
    let j = i; while (j < 8 && g[j] === "0") j++;
    if (j - i > bestLen) { bestStart = i; bestLen = j - i; }
    i = j;
  }
  if (bestLen < 2) return g.join(":");
  return `${g.slice(0, bestStart).join(":")}::${g.slice(bestStart + bestLen).join(":")}`;
}

export function ipv6Type(n: bigint): string {
  if (n === 0n) return "Unspecified (::)";
  if (n === 1n) return "Loopback (::1)";
  if ((n >> 32n) === 0xffffn) return "IPv4-mapped (::ffff:0:0/96)";
  const top = Number(n >> 112n);
  if ((top & 0xffc0) === 0xfe80) return "Link-local (fe80::/10)";
  if ((top & 0xfe00) === 0xfc00) return "Unique local (fc00::/7), private";
  if ((top & 0xff00) === 0xff00) return "Multicast (ff00::/8)";
  if ((top & 0xe000) === 0x2000) return (n >> 96n) === 0x20010db8n ? "Documentation (2001:db8::/32)" : "Global unicast (2000::/3)";
  return "Reserved / other";
}

export function ipv6Info(input: string) {
  const [addr, pfx] = String(input ?? "").trim().split("/");
  const n = parseIPv6(addr);
  if (n === null) return { error: "That is not a valid IPv6 address." } as const;
  const prefix = pfx === undefined ? 128 : /^\d{1,3}$/.test(pfx) ? Number(pfx) : NaN;
  if (!Number.isInteger(prefix) || prefix < 0 || prefix > 128) return { error: "The prefix length must be between 0 and 128." } as const;
  const hostBits = BigInt(128 - prefix);
  const mask = (V6_MAX >> hostBits) << hostBits & V6_MAX;
  const network = n & mask, last = network | (~mask & V6_MAX);
  return {
    expanded: ipv6Expanded(n), compressed: ipv6Compressed(n), type: ipv6Type(n), prefix,
    network: ipv6Compressed(network), first: ipv6Compressed(network), last: ipv6Compressed(last),
    totalAddresses: (1n << hostBits).toString(), subnets64: prefix <= 64 ? (1n << BigInt(64 - prefix)).toString() : "0 (prefix is longer than /64)",
    reverseDns: ipv6Expanded(n).replace(/:/g, "").split("").reverse().join(".") + ".ip6.arpa",
  } as const;
}

/* ------------------------------------- MAC ------------------------------------ */
export function macInfo(input: string) {
  const cleaned = String(input ?? "").trim();
  const hex = cleaned.replace(/[:.\-\s]/g, "").toLowerCase();
  if (!/^[0-9a-fA-F:.\-\s]+$/.test(cleaned) || !/^[0-9a-f]{12}$/.test(hex)) return { error: "A MAC address has 12 hexadecimal digits (for example 00:1A:2B:3C:4D:5E)." } as const;
  const pairs = hex.match(/../g) as string[];
  const first = parseInt(hex.slice(0, 2), 16);
  return {
    colon: pairs.join(":"), colonUpper: pairs.join(":").toUpperCase(), hyphen: pairs.join("-").toUpperCase(),
    cisco: (hex.match(/.{4}/g) as string[]).join("."), bare: hex.toUpperCase(), oui: pairs.slice(0, 3).join(":").toUpperCase(),
    multicast: (first & 1) === 1, locallyAdministered: (first & 2) === 2, broadcast: hex === "ffffffffffff",
  } as const;
}
