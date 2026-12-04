/**
 * Tenant Virtual Firewall Policy Engine:
 *   - Default deny inbound
 *   - Cloudflare IPv4/IPv6 ranges only on TCP 443 (when cloudflareOnly443 = true)
 *   - Custom per-tenant allow/deny rules
 *   - Emergency "Panic Mode" lockdown (blocks 100% inbound traffic)
 *   - Canonical desired vs applied rule hashing & drift detection
 */
import { sha256Hex } from "./infra-crypto";

export const CLOUDFLARE_IPV4_CIDRS: readonly string[] = [
  "173.245.48.0/20",
  "103.21.244.0/22",
  "103.22.200.0/22",
  "103.31.4.0/22",
  "141.101.64.0/18",
  "108.162.192.0/18",
  "190.93.240.0/20",
  "188.114.96.0/20",
  "197.234.240.0/22",
  "198.41.128.0/17",
  "162.158.0.0/15",
  "104.16.0.0/13",
  "104.24.0.0/14",
  "172.64.0.0/13",
  "131.0.72.0/22",
];

export const CLOUDFLARE_IPV6_CIDRS: readonly string[] = [
  "2400:cb00::/32",
  "2606:4700::/32",
  "2803:f800::/32",
  "2405:b500::/32",
  "2405:8100::/32",
  "2a06:98c0::/29",
  "2c0f:f248::/32",
];

export type FirewallRule = {
  id: string;
  action: "allow" | "deny";
  cidr: string;
  port: number;
  proto: "tcp" | "udp";
  comment: string;
};

export type FirewallSpec = {
  defaultPolicy: "deny";
  cloudflareOnly443: boolean;
  panicMode: boolean;
  rules: FirewallRule[];
};

const IPV4_CIDR_RE = /^(?:(?:25[0-5]|2[0-4]\d|1?\d?\d)\.){3}(?:25[0-5]|2[0-4]\d|1?\d?\d)\/(?:[0-9]|[12]\d|3[0-2])$/;
const IPV6_CIDR_RE = /^[0-9a-fA-F:]+\/(?:[0-9]|[1-9]\d|1[01]\d|12[0-8])$/;

export function isValidCidr(cidr: string): boolean {
  const s = cidr.trim();
  return IPV4_CIDR_RE.test(s) || (s.includes(":") && IPV6_CIDR_RE.test(s));
}

export function sanitizeFirewallRules(input: unknown): { ok: true; rules: FirewallRule[] } | { ok: false; error: string } {
  if (input === undefined || input === null) return { ok: true, rules: [] };
  if (!Array.isArray(input)) return { ok: false, error: "Firewall rules must be an array." };
  if (input.length > 64) return { ok: false, error: "Maximum 64 custom firewall rules per tenant." };

  const clean: FirewallRule[] = [];
  for (let i = 0; i < input.length; i++) {
    const raw = (input[i] ?? {}) as Record<string, unknown>;
    const action = raw.action === "allow" ? "allow" : raw.action === "deny" ? "deny" : null;
    if (!action) return { ok: false, error: `Rule ${i + 1}: action must be "allow" or "deny".` };
    const cidr = String(raw.cidr ?? "").trim();
    if (!isValidCidr(cidr)) return { ok: false, error: `Rule ${i + 1}: invalid CIDR "${cidr}".` };
    const port = Number(raw.port ?? 443);
    if (!Number.isInteger(port) || port < 1 || port > 65535) {
      return { ok: false, error: `Rule ${i + 1}: port must be between 1 and 65535.` };
    }
    const proto = raw.proto === "udp" ? "udp" : "tcp";
    const comment = String(raw.comment ?? "").trim().slice(0, 64);
    const id = String(raw.id ?? `rule-${i + 1}`).replace(/[^A-Za-z0-9_-]/g, "").slice(0, 32) || `rule-${i + 1}`;
    clean.push({ id, action, cidr, port, proto, comment });
  }
  return { ok: true, rules: clean };
}

export function canonicalRulesSnapshot(spec: FirewallSpec): Array<Record<string, unknown>> {
  const base: Array<Record<string, unknown>> = [
    { kind: "default", policy: "deny", direction: "inbound" },
    { kind: "panic", enabled: Boolean(spec.panicMode) },
    { kind: "cloudflare443", enabled: Boolean(spec.cloudflareOnly443) && !spec.panicMode },
  ];
  for (const r of spec.rules) {
    base.push({
      kind: "custom",
      action: r.action,
      cidr: r.cidr,
      port: r.port,
      proto: r.proto,
    });
  }
  return base;
}

export function hashFirewallSpec(spec: FirewallSpec): string {
  return sha256Hex(JSON.stringify(canonicalRulesSnapshot(spec)));
}

export function hashAppliedSnapshot(appliedRules: Array<Record<string, unknown>>): string {
  return sha256Hex(JSON.stringify(appliedRules));
}

export function computeFirewallDrift(params: {
  desiredRules: Array<Record<string, unknown>>;
  appliedRules: Array<Record<string, unknown>>;
  desiredHash: string;
  appliedHash: string;
}): {
  driftDetected: boolean;
  reason: string;
  missingRules: string[];
  extraRules: string[];
} {
  if (!params.appliedHash) {
    return {
      driftDetected: true,
      reason: "Firewall profile has not been applied on target host yet.",
      missingRules: params.desiredRules.map((r) => JSON.stringify(r)),
      extraRules: [],
    };
  }
  if (params.desiredHash === params.appliedHash) {
    return { driftDetected: false, reason: "In sync (desired state matches active firewall).", missingRules: [], extraRules: [] };
  }

  const desiredSet = new Set(params.desiredRules.map((r) => JSON.stringify(r)));
  const appliedSet = new Set(params.appliedRules.map((r) => JSON.stringify(r)));
  const missingRules = [...desiredSet].filter((x) => !appliedSet.has(x));
  const extraRules = [...appliedSet].filter((x) => !desiredSet.has(x));

  return {
    driftDetected: true,
    reason: `Configuration drift detected (${missingRules.length} pending, ${extraRules.length} unexpected).`,
    missingRules,
    extraRules,
  };
}

function ipv4ToInt(ip: string): number | null {
  const parts = ip.split(".");
  if (parts.length !== 4) return null;
  let out = 0;
  for (const p of parts) {
    if (!/^\d{1,3}$/.test(p)) return null;
    const n = Number(p);
    if (n < 0 || n > 255) return null;
    out = (out << 8) | n;
  }
  return out >>> 0;
}

export function ipMatchesCidr(ip: string, cidr: string): boolean {
  const cleanIp = ip.trim();
  const [net, prefixStr] = cidr.trim().split("/");
  if (!net || prefixStr === undefined) return false;

  if (cleanIp.includes(".") && net.includes(".")) {
    const ipInt = ipv4ToInt(cleanIp);
    const netInt = ipv4ToInt(net);
    const prefix = Number(prefixStr);
    if (ipInt === null || netInt === null || !Number.isInteger(prefix) || prefix < 0 || prefix > 32) return false;
    if (prefix === 0) return true;
    const mask = (~((1 << (32 - prefix)) - 1)) >>> 0;
    return (ipInt & mask) === (netInt & mask);
  }

  if (cleanIp.includes(":") && net.includes(":")) {
    // Prefix text match for canonical Cloudflare IPv6 CIDRs in dry-run evaluation
    const norm = (s: string) => s.toLowerCase().replace(/^:+|:+$/g, "");
    return norm(cleanIp).startsWith(norm(net).split("::")[0]);
  }
  return false;
}

export function isCloudflareIp(ip: string): boolean {
  return (
    CLOUDFLARE_IPV4_CIDRS.some((c) => ipMatchesCidr(ip, c)) ||
    CLOUDFLARE_IPV6_CIDRS.some((c) => ipMatchesCidr(ip, c))
  );
}

/**
 * Evaluates whether a given source IP, port, and protocol would pass or be denied
 * by the applied firewall state.
 * Order:
 *   1. Panic Mode -> DENY ALL
 *   2. Explicit custom DENY rules -> DENY
 *   3. Explicit custom ALLOW rules -> ALLOW
 *   4. Cloudflare IP on TCP 443 (if cloudflareOnly443 active) -> ALLOW
 *   5. Default Policy (DENY) -> DENY
 */
export function evaluateFirewallPacket(
  spec: { panicMode: boolean; cloudflareOnly443: boolean; defaultPolicy: string; rules: FirewallRule[]; verifiedActive: boolean },
  packet: { sourceIp: string; port: number; proto?: "tcp" | "udp" },
): { allowed: boolean; matchedRule: string; reason: string } {
  const proto = packet.proto ?? "tcp";
  if (!spec.verifiedActive) {
    return { allowed: false, matchedRule: "unverified-default-deny", reason: "Firewall profile not verified active — default deny enforced." };
  }
  if (spec.panicMode) {
    return { allowed: false, matchedRule: "panic-mode-lockdown", reason: "Blocked: Emergency Panic Mode lockdown is active." };
  }
  for (const r of spec.rules) {
    if (r.action === "deny" && r.port === packet.port && r.proto === proto && ipMatchesCidr(packet.sourceIp, r.cidr)) {
      return { allowed: false, matchedRule: `custom-deny:${r.id}`, reason: `Blocked by tenant deny rule (${r.cidr}:${r.port}/${r.proto}).` };
    }
  }
  for (const r of spec.rules) {
    if (r.action === "allow" && r.port === packet.port && r.proto === proto && ipMatchesCidr(packet.sourceIp, r.cidr)) {
      return { allowed: true, matchedRule: `custom-allow:${r.id}`, reason: `Allowed by tenant rule (${r.cidr}:${r.port}/${r.proto}).` };
    }
  }
  if (spec.cloudflareOnly443 && packet.port === 443 && proto === "tcp" && isCloudflareIp(packet.sourceIp)) {
    return { allowed: true, matchedRule: "cloudflare-edge-443", reason: "Allowed: verified Cloudflare edge IP on TCP 443." };
  }
  return {
    allowed: false,
    matchedRule: "default-deny",
    reason: `Blocked by default-deny policy (${packet.sourceIp} on ${packet.port}/${proto} is not Cloudflare TCP/443 or explicitly allowed).`,
  };
}
