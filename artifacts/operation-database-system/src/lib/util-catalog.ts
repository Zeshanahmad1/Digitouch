export type Category =
  | "network"
  | "time"
  | "money"
  | "convert"
  | "telecom"
  | "sla"
  | "security"
  | "data"
  | "status"
  | "qr"
  | "docs";

export type ToolAccess = "all" | "desk" | "staff" | "cloud";

export type Tool = {
  id: string;
  title: string;
  blurb: string;
  category: Category;
  access: ToolAccess;
  keywords?: string[];
};

export const CATEGORY_LABEL: Record<Category, string> = {
  network: "Network",
  time: "Time",
  money: "Currency",
  convert: "Converters",
  telecom: "Telecom",
  sla: "SLA",
  security: "Security",
  data: "Data & API",
  status: "Status",
  qr: "QR Labels",
  docs: "Documents",
};

export const TOOLS: Tool[] = [
  { id: "clock", title: "World Clock & Converter", blurb: "Live NOC shift timezones and meeting time overlap", category: "time", access: "all", keywords: ["utc", "pkt", "timezone"] },
  { id: "currency", title: "FX Currency Converter", blurb: "Live indicative exchange rates and historical trends", category: "money", access: "all", keywords: ["fx", "usd", "pkr", "eur", "rates"] },
  { id: "subnet", title: "IPv4 Subnet Calculator", blurb: "CIDR range, netmask, broadcast and usable host bounds", category: "network", access: "all", keywords: ["cidr", "ip", "mask", "net"] },
  { id: "ipv6", title: "IPv6 Prefix & Notation", blurb: "Expand, compress and inspect IPv6 blocks and prefixes", category: "network", access: "all", keywords: ["v6", "hextet", "address"] },
  { id: "mac", title: "MAC Address Inspector", blurb: "Format MACs, detect OUI scope and compute EUI-64 link-local", category: "network", access: "all", keywords: ["oui", "eui64", "ethernet"] },
  { id: "diagnostics", title: "Live Network Diagnostics", blurb: "Server-run DNS, ICMP ping, TCP port checks and RDAP IP info", category: "network", access: "desk", keywords: ["dns", "ping", "tcp", "rdap", "whois"] },
  { id: "sms", title: "SMS Segment & Encoding", blurb: "GSM-7 vs UCS-2 charset check and concatenated part count", category: "telecom", access: "all", keywords: ["smpp", "gsm", "ucs2", "characters"] },
  { id: "telecom", title: "VoIP & Erlang-B Sizing", blurb: "Codec bandwidth overhead and trunk blocking probability", category: "telecom", access: "all", keywords: ["sip", "rtp", "g711", "g729", "opus", "erlang"] },
  { id: "sla", title: "SLA Downtime Calculator", blurb: "Availability percentage to outage budget across intervals", category: "sla", access: "all", keywords: ["uptime", "99.9", "nines", "budget"] },
  { id: "units", title: "Data & Bandwidth Units", blurb: "Bitrate, binary/decimal storage and transfer time converter", category: "convert", access: "all", keywords: ["mbps", "gbps", "gib", "mib"] },
  { id: "password", title: "Password & Token Generator", blurb: "Cryptographic browser password and entropy builder", category: "security", access: "all", keywords: ["secret", "random", "entropy"] },
  { id: "hash", title: "Hash, HMAC & Encoding", blurb: "SHA-256/512 digest, HMAC signature, Base64 and URL codec", category: "security", access: "all", keywords: ["sha256", "base64", "digest"] },
  { id: "json", title: "JSON & XML Formatter", blurb: "Pretty-print, validate, minify JSON and convert to XML", category: "data", access: "all", keywords: ["format", "pretty", "xml", "lint"] },
  { id: "csv", title: "CSV Inspector & JSON Export", blurb: "Parse delimited tables cleanly and convert rows to JSON", category: "data", access: "all", keywords: ["table", "delimiter", "tsv"] },
  { id: "api", title: "HTTP, URL & JWT Inspector", blurb: "Status code guide, query string builder and JWT claim view", category: "data", access: "all", keywords: ["jwt", "http", "url", "status"] },
  { id: "status", title: "Platform Status Center", blurb: "Live API latency, database check, connectors and active alarms", category: "status", access: "staff", keywords: ["health", "db", "uptime"] },
  { id: "qr", title: "Signed QR Labels", blurb: "Issue and verify HMAC-signed QR labels for tickets and assets", category: "qr", access: "desk", keywords: ["label", "verify", "asset", "ticket"] },
  { id: "pdf", title: "PDF Merge & Page Tools", blurb: "Merge, split, rotate and inspect PDF documents in-browser", category: "docs", access: "all", keywords: ["merge", "split", "rotate", "pdf"] },
  { id: "sheet", title: "Spreadsheet Previewer", blurb: "Inspect .xlsx and .csv sheets safely in memory", category: "docs", access: "all", keywords: ["xlsx", "excel", "workbook"] },
];

export function canUse(access: ToolAccess, ctx: { role: string; isDesk: boolean }): boolean {
  if (access === "all") return Boolean(ctx.role);
  if (access === "cloud") return ctx.role === "superadmin";
  if (access === "staff") return ["superadmin", "super_admin", "admin"].includes(ctx.role);
  return ctx.isDesk;
}

export function allowedTools(ctx: { role: string; isDesk: boolean }): Tool[] {
  return TOOLS.filter((t) => canUse(t.access, ctx));
}

export function searchTools(tools: Tool[], q: string): Tool[] {
  const s = q.trim().toLowerCase();
  if (!s) return tools;
  return tools.filter(
    (t) =>
      t.title.toLowerCase().includes(s) ||
      t.blurb.toLowerCase().includes(s) ||
      CATEGORY_LABEL[t.category].toLowerCase().includes(s) ||
      (t.keywords ?? []).some((k) => k.includes(s)),
  );
}

export function toolHref(id: string): string {
  return `/utility-center?tool=${encodeURIComponent(id)}`;
}

const listKey = (kind: "fav" | "recent", userId: string) => `ops-util-${kind}-${userId || "anon"}`;

export function readList(kind: "fav" | "recent", userId: string): string[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = localStorage.getItem(listKey(kind, userId));
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === "string") : [];
  } catch {
    return [];
  }
}

export function writeList(kind: "fav" | "recent", userId: string, list: string[]): void {
  if (typeof window === "undefined") return;
  try {
    localStorage.setItem(listKey(kind, userId), JSON.stringify(list));
  } catch {
    /* ignore */
  }
}

export function toggleFav(list: string[], id: string): string[] {
  return list.includes(id) ? list.filter((x) => x !== id) : [...list, id];
}

export function pushRecentTool(list: string[], id: string): string[] {
  return [id, ...list.filter((x) => x !== id)].slice(0, 12);
}
