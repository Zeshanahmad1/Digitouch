/**
 * Universal Quick Tools — pure, offline calculators.
 *
 * Everything here is real maths over real inputs: no measured/production data is
 * fabricated, and no tool stores generated passwords, tokens or secrets
 * (generation happens client-side and is never logged or persisted).
 *
 * Covered daily tools:
 *  - Network: IPv4 subnet/CIDR calculator, mask ↔ prefix, IP range maths, MAC formatting.
 *  - Telecom: SMS segment calculator (GSM-7 vs UCS-2 encoding aware), TPS,
 *    delivery ratio, bandwidth requirement.
 *  - Time/SLA: incident duration, SLA remaining/breach estimation, percentage, margin.
 *  - Data: JSON formatter/validator (pretty print with error position).
 */

/* --------------------------------------------------------------- network */

export type SubnetInfo = {
  ip: string;
  cidr: number;
  mask: string;
  network: string;
  broadcast: string;
  firstHost: string | null;
  lastHost: string | null;
  totalAddresses: number;
  usableHosts: number;
  prefixMaskIsValid: boolean;
};

function ipToInt(ip: string): number | null {
  const parts = ip.trim().split(".");
  if (parts.length !== 4) return null;
  let v = 0;
  for (const p of parts) {
    if (!/^\d{1,3}$/.test(p)) return null;
    const n = Number(p);
    if (n < 0 || n > 255) return null;
    v = v * 256 + n;
  }
  return v >>> 0;
}

function intToIp(v: number): string {
  return [(v >>> 24) & 255, (v >>> 16) & 255, (v >>> 8) & 255, v & 255].join(".");
}

export function maskToCidr(mask: string): number | null {
  const v = ipToInt(mask);
  if (v === null) return null;
  // A valid netmask is 1..1 0..0; verify there are no holes.
  const ones = Math.clz32(~v >>> 0); // number of leading ONE bits
  const rebuilt = ones === 0 ? 0 : ((0xffffffff << (32 - ones)) >>> 0);
  if (rebuilt !== v) return null;
  return ones;
}

export function subnetInfo(ip: string, cidrBits: number): SubnetInfo | null {
  const v = ipToInt(ip);
  if (v === null || !Number.isInteger(cidrBits) || cidrBits < 0 || cidrBits > 32) return null;
  const maskInt = cidrBits === 0 ? 0 : ((0xffffffff << (32 - cidrBits)) >>> 0);
  const network = (v & maskInt) >>> 0;
  const broadcast = (network | (~maskInt >>> 0)) >>> 0;
  const total = 2 ** (32 - cidrBits);
  const usable = cidrBits >= 31 ? (cidrBits === 31 ? 2 : 1) : total - 2;
  const firstHost = cidrBits <= 30 ? intToIp(network + 1) : null;
  const lastHost = cidrBits <= 30 ? intToIp(broadcast - 1) : null;
  if (cidrBits === 31) { /* point-to-point: both addresses usable */ }
  return {
    ip,
    cidr: cidrBits,
    mask: intToIp(maskInt),
    network: intToIp(network),
    broadcast: intToIp(broadcast),
    firstHost,
    lastHost,
    totalAddresses: total,
    usableHosts: usable,
    prefixMaskIsValid: true,
  };
}

/** /xx ↔ mask string in either direction. */
export function cidrFromMask(mask: string): number | null {
  return maskToCidr(mask);
}

export type RangeInfo = { start: string; end: string; total: number; truncated: boolean; sample: string[] };

/** Expand an inclusive IPv4 range. Large ranges are counted, sampled — never exploded. */
export function ipRange(start: string, end: string, maxSample = 256): RangeInfo | null {
  const a = ipToInt(start);
  const b = ipToInt(end);
  if (a === null || b === null || a > b) return null;
  const total = b - a + 1;
  const list: string[] = [];
  const cap = Math.min(total, maxSample);
  for (let i = 0; i < cap; i += 1) list.push(intToIp(a + i));
  return { start, end, total, truncated: total > cap, sample: list };
}

const MAC_CLEAN = /[^0-9a-fA-F]/g;

/** Reformat a MAC in all common styles; null when not a MAC. */
export function formatMac(input: string): { colon: string; hyphen: string; dot: string; bare: string } | null {
  const hex = input.replace(MAC_CLEAN, "");
  if (!/^[0-9a-fA-F]{12}$/.test(hex)) return null;
  const lower = hex.toLowerCase();
  const pairs = lower.match(/../g) ?? [];
  return {
    colon: pairs.join(":"),
    hyphen: pairs.join("-"),
    dot: lower.match(/.{4}/g)!.join("."),
    bare: lower,
  };
}

/* --------------------------------------------------------------- telecom */

const GSM7_BASE = "@£$¥èéùìòÇ\nØø\rÅåΔ_ΦΓΛΩΠΨΣΘΞÆæßÉ !\"#¤%&'()*+,-./0123456789:;<=>?¡ABCDEFGHIJKLMNOPQRSTUVWXYZÄÖÑÜ§¿abcdefghijklmnopqrstuvwxyzäöñüà";
const GSM7_EXT = new Set(["^", "{", "}", "\\", "[", "~", "]", "|", "€"]);

export type SmsInfo = {
  encoding: "GSM-7" | "GSM-7 (extended)" | "UCS-2";
  chars: number;
  billingUnits: number;
  segments: number;
  charsPerSegment: number;
  remainingFirstSegment: number;
};

/**
 * SMS segment calculation with encoding awareness:
 * GSM-7: 160 chars per single SMS, 153 with concatenation; extended chars cost 2.
 * Any non-GSM-7 character switches the whole message to UCS-2 (70/67).
 */
export function smsSegments(text: string): SmsInfo {
  let units = 0;
  let extended = false;
  for (const ch of text) {
    if (GSM7_BASE.includes(ch)) units += 1;
    else if (GSM7_EXT.has(ch)) { units += 2; extended = true; }
    else {
      // not GSM-7 at all -> UCS-2
      const chars = [...text].length;
      const per = chars <= 70 ? 70 : 67;
      const segments = chars <= 70 ? 1 : Math.ceil(chars / 67);
      return { encoding: "UCS-2", chars, billingUnits: chars, segments, charsPerSegment: per, remainingFirstSegment: Math.max(0, per - chars) };
    }
  }
  const per = units <= 160 ? 160 : 153;
  const segments = units <= 160 ? 1 : Math.ceil(units / 153);
  return {
    encoding: extended ? "GSM-7 (extended)" : "GSM-7",
    chars: [...text].length,
    billingUnits: units,
    segments,
    charsPerSegment: per,
    remainingFirstSegment: Math.max(0, (segments === 1 ? 160 : 153) - units),
  };
}

/** Traffic sent in `minutes` sustained at the given messages -> required TPS. */
export function requiredTps(messages: number, minutes: number): number | null {
  if (!Number.isFinite(messages) || !Number.isFinite(minutes) || messages < 0 || minutes <= 0) return null;
  return round4(messages / (minutes * 60));
}

/** Delivered / submitted percentage (uniques vs submitted traffic). */
export function deliveryRate(delivered: number, submitted: number): number | null {
  if (!Number.isFinite(delivered) || !Number.isFinite(submitted) || submitted <= 0 || delivered < 0) return null;
  return round6((delivered / submitted) * 100);
}

/** Bandwidth needed to transfer sizeMB in seconds (decimal Mbps, network convention). */
export function bandwidthMbps(sizeMB: number, seconds: number): number | null {
  if (!Number.isFinite(sizeMB) || !Number.isFinite(seconds) || sizeMB < 0 || seconds <= 0) return null;
  // 1 MB = 8 megabits (decimal); Mbps = megabits / seconds.
  return round4((sizeMB * 8) / seconds);
}

/* ----------------------------------------------------------- time & money */

/** Duration between two ISO timestamps, "2d 3h 4m" style. */
export function durationLabel(startISO: string, endISO: string | null = null, nowDate: Date = new Date()): string | null {
  const start = Date.parse(startISO);
  const end = endISO ? Date.parse(endISO) : nowDate.getTime();
  if (Number.isNaN(start) || Number.isNaN(end) || end < start) return null;
  return humanizeMinutes(Math.floor((end - start) / 60_000));
}

export function humanizeMinutes(totalMinutes: number): string | null {
  if (!Number.isFinite(totalMinutes) || totalMinutes < 0) return null;
  const d = Math.floor(totalMinutes / 1440);
  const h = Math.floor((totalMinutes % 1440) / 60);
  const m = Math.floor(totalMinutes % 60);
  return [d ? `${d}d` : "", h ? `${h}h` : "", m || (!d && !h) ? `${m}m` : ""].filter(Boolean).join(" ");
}

/** SLA remaining/breach maths over real timestamps (no business calendar unless provided later). */
export function slaRemaining(startISO: string, targetHours: number, nowMs: number = Date.now()): { label: string; tone: "ok" | "soon" | "overdue"; minutesLeft: number } | null {
  const start = Date.parse(startISO);
  if (Number.isNaN(start) || !Number.isFinite(targetHours) || targetHours <= 0) return null;
  const minutesLeft = Math.round((targetHours * 60) - (nowMs - start) / 60_000);
  if (minutesLeft < 0) return { label: `Overdue ${humanizeMinutes(-minutesLeft)}`, tone: "overdue", minutesLeft };
  if (minutesLeft <= 60) return { label: `${humanizeMinutes(minutesLeft)} left`, tone: "soon", minutesLeft };
  return { label: `${humanizeMinutes(minutesLeft)} left`, tone: "ok", minutesLeft };
}

export function percentageOf(part: number, whole: number): number | null {
  if (!Number.isFinite(part) || !Number.isFinite(whole) || whole <= 0 || part < 0) return null;
  return round4((part / whole) * 100);
}

/** Revenue margin: (revenue - cost) / revenue * 100. */
export function marginPct(revenue: number, cost: number): number | null {
  if (!Number.isFinite(revenue) || !Number.isFinite(cost) || revenue <= 0) return null;
  return round4(((revenue - cost) / revenue) * 100);
}

/* --------------------------------------------------------------- data / misc */

export type JsonFormatResult = { ok: true; pretty: string } | { ok: false; error: string };

/** Pretty-print JSON without ever executing anything. */
export function formatJson(text: string, indent = 2): JsonFormatResult {
  try {
    const value = JSON.parse(text);
    return { ok: true, pretty: JSON.stringify(value, null, indent) };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }
}

/** Base64 / URL safe encoders (validation happens UI-side; symmetric and offline). */
export function toBase64(text: string): string {
  // UTF-8 safe round trip.
  return btoa(String.fromCharCode(...new TextEncoder().encode(text)));
}
export function fromBase64(b64: string): string | null {
  try {
    const bytes = Uint8Array.from(atob(b64.trim()), (c) => c.charCodeAt(0));
    return new TextDecoder().decode(bytes);
  } catch {
    return null;
  }
}

export function round4(v: number): number {
  return Math.round((v + Number.EPSILON) * 10_000) / 10_000;
}
export function round6(v: number): number {
  return Math.round((v + Number.EPSILON) * 1_000_000) / 1_000_000;
}

/* --------------------------------------------------------------- security */

export type PasswordPolicy = { length: number; upper: boolean; lower: boolean; digits: boolean; symbols: boolean };

/** Cryptographically random password from the caller-provided generator (never logged/stored). */
export function generatePassword(policy: PasswordPolicy, randomInt: (maxExclusive: number) => number): string {
  const length = Math.min(64, Math.max(8, Math.round(policy.length)));
  const sets: string[] = [];
  if (policy.lower) sets.push("abcdefghijkmnopqrstuvwxyz");
  if (policy.upper) sets.push("ABCDEFGHJKLMNPQRSTUVWXYZ");
  if (policy.digits) sets.push("23456789");
  if (policy.symbols) sets.push("!@#$%^&*()-_=+[]{};:,.?");
  const all = sets.join("") || "abcdefghijkmnopqrstuvwxyz";
  // Guarantee one from each selected set, fill the rest from the union.
  const chars: string[] = sets.map((s) => s[randomInt(s.length)]);
  while (chars.length < length) chars.push(all[randomInt(all.length)]);
  // Deterministic shuffle with the same RNG so output is unbiased.
  for (let i = chars.length - 1; i > 0; i -= 1) {
    const j = randomInt(i + 1);
    [chars[i], chars[j]] = [chars[j], chars[i]];
  }
  return chars.slice(0, length).join("");
}

export type Strength = { score: 0 | 1 | 2 | 3 | 4; label: string; suggestions: string[] };

/** Offline strength heuristic (zxcvbn-style0-4). No network, no storage. */
export function passwordStrength(pw: string): Strength {
  if (!pw) return { score: 0, label: "Empty", suggestions: ["Enter a password to check."] };
  let score = 0;
  const suggestions: string[] = [];
  if (pw.length >= 12) score += 2;
  else if (pw.length >= 8) score += 1;
  else suggestions.push("Make it at least 12 characters.");
  if (/[a-z]/.test(pw) && /[A-Z]/.test(pw)) score += 1;
  else suggestions.push("Mix upper and lower case.");
  if (/\d/.test(pw)) score += 0.5;
  else suggestions.push("Add digits.");
  if (/[^A-Za-z0-9]/.test(pw)) score += 0.5;
  else suggestions.push("Add a symbol.");
  if (/^[0-9]+$/.test(pw)) score = Math.min(score, 1);
  if (/(.)\1\1/.test(pw)) { score -= 0.5; suggestions.push("Avoid three identical characters in a row."); }
  if (/^(password|qwerty|12345|admin|welcome|letmein)/i.test(pw)) { score = 0; suggestions.unshift("This is a commonly used password — never use it."); }
  const clamped = Math.max(0, Math.min(4, Math.round(score))) as Strength["score"];
  const labels = ["Very weak", "Weak", "Fair", "Strong", "Very strong"] as const;
  return { score: clamped, label: labels[clamped], suggestions };
}

/* --------------------------------------------------------------- units */

/** SI (decimal) network/data-rate conversions, labelled clearly in the UI. */
const DATA_UNITS: Record<string, number> = {
  bps: 1, Kbps: 1e3, Mbps: 1e6, Gbps: 1e9,
  B: 8, KB: 8e3, MB: 8e6, GB: 8e9, TB: 8e12,
  ms: 0.001, s: 1, min: 60, hour: 3600,
};

export function dataConvert(value: number, from: string, to: string): number | null {
  const f = DATA_UNITS[from];
  const t = DATA_UNITS[to];
  if (f === undefined || t === undefined || !Number.isFinite(value)) return null;
  return round6((value * f) / t);
}

export function celsiusToFahrenheit(c: number): number | null {
  if (!Number.isFinite(c)) return null;
  return round4((c * 9) / 5 + 32);
}
export function fahrenheitToCelsius(f: number): number | null {
  if (!Number.isFinite(f)) return null;
  return round4(((f - 32) * 5) / 9);
}
