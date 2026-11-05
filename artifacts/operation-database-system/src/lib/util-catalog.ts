/**
 * Registry of Utility Center tools. One list drives the page, the header quick-access panel, search, favorites and role gating,
 * so there is no second navigation system. `access` mirrors what the API enforces for the tools that call the server.
 *   all    every signed-in person (calculators and reference tools that touch no business data)
 *   desk   Admin and above, and any NOC-level agent (network diagnostics, QR for tickets/assets)
 *   staff  Admin, Super Admin, Cloud Administrator (system status)
 *   cloud  Cloud Administrator only (provider settings view)
 */
export type Access = "all" | "desk" | "staff" | "cloud";
export type Category = "network" | "time" | "money" | "convert" | "telecom" | "sla" | "security" | "data" | "status" | "qr" | "docs";
export type Tool = { id: string; title: string; blurb: string; category: Category; access: Access; keywords: string[]; server?: boolean };

export const CATEGORY_LABEL: Record<Category, string> = { network: "Network", time: "Clocks & time zones", money: "Currency", convert: "Units & data", telecom: "Telecom", sla: "SLA & operations", security: "Security", data: "Data & API", status: "Uptime & status", qr: "QR & inventory", docs: "Documents" };

export const TOOLS: Tool[] = [
  { id: "subnet", title: "IPv4 subnet & CIDR calculator", blurb: "Network, mask, hosts, split, ranges, overlap", category: "network", access: "all", keywords: ["ip", "cidr", "mask", "subnet", "range", "wildcard", "vlsm"] },
  { id: "ipv6", title: "IPv6 utilities", blurb: "Expand, compress, prefix, type", category: "network", access: "all", keywords: ["ipv6", "prefix", "compress", "expand"] },
  { id: "mac", title: "MAC address formats", blurb: "Colon, hyphen, Cisco and bare formats", category: "network", access: "all", keywords: ["mac", "oui", "ethernet"] },
  { id: "diagnostics", title: "Network diagnostics", blurb: "DNS lookup, ping, TCP port check, public IP info", category: "network", access: "desk", keywords: ["dns", "ping", "port", "tcp", "whois", "rdap", "public ip", "lookup"], server: true },
  { id: "clock", title: "World clock", blurb: "Pakistan pinned, city clocks, meeting planner", category: "time", access: "all", keywords: ["time", "zone", "clock", "timezone", "meeting", "utc", "dst"] },
  { id: "currency", title: "Currency converter", blurb: "Provider rates, PKR default, history", category: "money", access: "all", keywords: ["fx", "exchange", "rate", "pkr", "usd", "convert", "money"], server: true },
  { id: "units", title: "Unit & data converter", blurb: "Mbps/Gbps, MB/GB/TB, time, temperature, percent", category: "convert", access: "all", keywords: ["mbps", "gbps", "bytes", "bits", "celsius", "percent", "ratio", "gib"] },
  { id: "sms", title: "SMS segment calculator", blurb: "GSM-7 / UCS-2 aware", category: "telecom", access: "all", keywords: ["sms", "segment", "gsm", "unicode", "ucs2", "characters"] },
  { id: "telecom", title: "Telecom calculators", blurb: "TPS, delivery rate, traffic, revenue, vendors, bandwidth", category: "telecom", access: "all", keywords: ["tps", "delivery", "dlr", "revenue", "vendor", "rate", "bandwidth", "traffic"] },
  { id: "sla", title: "SLA & operations calculator", blurb: "Durations, deadlines, business hours, margin", category: "sla", access: "all", keywords: ["sla", "downtime", "incident", "shift", "breach", "uptime", "margin", "business hours"] },
  { id: "password", title: "Password generator & checker", blurb: "Secure random, strength estimate", category: "security", access: "all", keywords: ["password", "passphrase", "strength", "random"] },
  { id: "hash", title: "SHA-256, tokens & encoding", blurb: "Hash, random token, Base64, URL, hex, HTML", category: "security", access: "all", keywords: ["sha256", "hash", "token", "base64", "url", "encode", "decode", "hex"] },
  { id: "json", title: "JSON & XML formatter", blurb: "Format, validate, minify", category: "data", access: "all", keywords: ["json", "xml", "format", "validate", "pretty", "minify"] },
  { id: "csv", title: "CSV viewer", blurb: "Paste or open a CSV and browse it", category: "data", access: "all", keywords: ["csv", "table", "delimiter"] },
  { id: "api", title: "API response & HTTP status", blurb: "Explain codes, format pasted responses", category: "data", access: "all", keywords: ["http", "status", "api", "response", "headers", "404", "500"] },
  { id: "status", title: "Uptime & status center", blurb: "API, database, connectors, monitoring sources", category: "status", access: "staff", keywords: ["uptime", "health", "status", "connectors", "database", "monitoring"], server: true },
  { id: "qr", title: "QR labels & verification", blurb: "Ticket and device QR, signed and verifiable", category: "qr", access: "desk", keywords: ["qr", "label", "asset", "device", "ticket", "scan", "verify"], server: true },
  { id: "pdf", title: "PDF merge, split & compress", blurb: "Done in your browser; files are not uploaded", category: "docs", access: "all", keywords: ["pdf", "merge", "split", "compress", "image to pdf"] },
  { id: "sheet", title: "CSV / Excel preview", blurb: "Look inside a spreadsheet without opening Excel", category: "docs", access: "all", keywords: ["excel", "xlsx", "csv", "preview", "spreadsheet"], server: true },
];

export type Ctx = { role: string; isDesk: boolean };
export function canUse(access: Access, ctx: Ctx): boolean {
  const r = ctx.role;
  if (!r) return false;
  if (access === "all") return true;
  if (access === "cloud") return r === "superadmin";
  if (access === "staff") return r === "superadmin" || r === "super_admin" || r === "admin";
  // desk: read-only accounts never use tools that touch records or probe the network
  return r !== "read_only_member" && (r === "superadmin" || r === "super_admin" || r === "admin" || ctx.isDesk);
}
export const allowedTools = (ctx: Ctx): Tool[] => TOOLS.filter((t) => canUse(t.access, ctx));

export function searchTools(list: Tool[], q: string): Tool[] {
  const words = q.toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return list;
  return list.filter((t) => { const hay = `${t.title} ${t.blurb} ${CATEGORY_LABEL[t.category]} ${t.keywords.join(" ")}`.toLowerCase(); return words.every((w) => hay.includes(w)); });
}

/* favorites and recently used: per person, per browser (same convention as "recent pages"). Never throws when storage is blocked. */
const key = (kind: "fav" | "recent", uid: string) => `ops-util-${kind}-${uid || "anon"}`;
export function readList(kind: "fav" | "recent", uid: string): string[] {
  try { const v = JSON.parse(localStorage.getItem(key(kind, uid)) ?? "[]"); return Array.isArray(v) ? v.filter((x) => typeof x === "string" && TOOLS.some((t) => t.id === x)) : []; } catch { return []; }
}
function save(kind: "fav" | "recent", uid: string, list: string[]) { try { localStorage.setItem(key(kind, uid), JSON.stringify(list)); } catch { /* storage unavailable */ } }
export const pushRecentTool = (list: string[], id: string, max = 8): string[] => [id, ...list.filter((x) => x !== id)].slice(0, max);
export const toggleFav = (list: string[], id: string): string[] => (list.includes(id) ? list.filter((x) => x !== id) : [...list, id]);
export const writeList = save;
export const toolHref = (id: string) => `/utility-center?tool=${encodeURIComponent(id)}`;
