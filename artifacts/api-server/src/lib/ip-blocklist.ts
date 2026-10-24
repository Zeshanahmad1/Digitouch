/**
 * IP blocklist engine. Pure code (no database, no network, injectable clock) so the rules can be tested.
 *
 * Abuse "strikes" (a rate limit was hit, a webhook token was wrong ...) add up per address. When the score inside the
 * window reaches the threshold the address is blocked for a time that grows with every repeat offence.
 *
 * Safety rules, because a wrong block locks real people out:
 *  - private / loopback / link-local addresses and the IP_ALLOWLIST (addresses or CIDR ranges) are never blocked;
 *  - an address that 3 or more different signed-in people used in the last 24 h (an office, a proxy) is never auto-blocked;
 *  - every block expires by itself, and the Cloud Administrator can release one at any time.
 */
import { isPrivateAddress } from "./ops-center";
import { parseCidr, parseIp } from "./route-guard";

export type StrikeKind = "sign-in" | "sign-up" | "public-write" | "bad-token" | "signaling";
export const STRIKE_WEIGHT: Record<StrikeKind, number> = { "sign-in": 5, "sign-up": 5, "public-write": 2, "bad-token": 3, signaling: 2 };
export const KIND_LABEL: Record<StrikeKind, string> = {
  "sign-in": "too many sign-in attempts",
  "sign-up": "too many sign-up attempts",
  "public-write": "flooding the public forms",
  "bad-token": "repeated wrong webhook or ingest tokens",
  signaling: "signaling / gateway endpoint abuse",
};

export type BlockEntry = { ip: string; reason: string; kind: string; blockedAt: number; until: number; offences: number; manual: boolean };
export type EngineOptions = { threshold?: number; windowMs?: number; durationsMs?: number[]; offenceMemoryMs?: number; allow?: string[]; sharedUsers?: number; now?: () => number; maxTracked?: number };

const MIN = 60_000;
export const DEFAULT_DURATIONS = [15 * MIN, 60 * MIN, 24 * 60 * MIN, 7 * 24 * 60 * MIN];

/** Normalises what a proxy header or socket gives us: strips ::ffff:, brackets and an IPv4 port. Returns "" when it is not an address. */
export function normalizeIp(input: unknown): string {
  let s = String(input ?? "").trim().toLowerCase();
  if (s.startsWith("[")) s = s.replace(/^\[([^\]]+)\].*$/, "$1");
  if (s.startsWith("::ffff:") && s.includes(".")) s = s.slice(7);
  if (/^\d{1,3}(\.\d{1,3}){3}:\d+$/.test(s)) s = s.slice(0, s.lastIndexOf(":"));
  return parseIp(s) ? s : "";
}

/** The client address as the LAST `hops` proxy saw it. hops = 0 means "use the socket address". The leftmost X-Forwarded-For entry is client-controlled, so it is not used here. */
export function trustedClientIp(h: { forwardedFor?: string; remote?: string }, hops: number): string {
  const list = String(h.forwardedFor ?? "").split(",").map((x) => x.trim()).filter(Boolean);
  const pick = hops > 0 && list.length >= hops ? list[list.length - hops] : h.remote;
  return normalizeIp(pick);
}

export function ipInList(ip: string, list: string[]): boolean {
  const me = parseIp(ip);
  if (!me) return false;
  for (const item of list) {
    const c = parseCidr(item);
    if (!c || c.v !== me.v) continue;
    const shift = BigInt((c.v === 4 ? 32 : 128) - c.len);
    if (me.addr >> shift === c.addr >> shift) return true;
  }
  return false;
}

export class BlockEngine {
  private readonly threshold: number;
  private readonly windowMs: number;
  private readonly durations: number[];
  private readonly memoryMs: number;
  private readonly sharedUsers: number;
  private readonly maxTracked: number;
  private readonly now: () => number;
  private allow: string[];
  private readonly strikes = new Map<string, { score: number; first: number; kind: StrikeKind }>();
  private readonly blocks = new Map<string, BlockEntry>();
  private readonly offences = new Map<string, { n: number; at: number }>();
  private readonly users = new Map<string, { ids: Set<string>; at: number }>();

  constructor(o: EngineOptions = {}) {
    this.threshold = o.threshold ?? 10;
    this.windowMs = o.windowMs ?? 10 * MIN;
    this.durations = o.durationsMs?.length ? o.durationsMs : DEFAULT_DURATIONS;
    this.memoryMs = o.offenceMemoryMs ?? 24 * 60 * MIN;
    this.sharedUsers = o.sharedUsers ?? 3;
    this.maxTracked = o.maxTracked ?? 20_000;
    this.allow = o.allow ?? [];
    this.now = o.now ?? Date.now;
  }

  setAllowList(list: string[]): void { this.allow = list; }

  isExempt(ip: string): boolean {
    return !ip || isPrivateAddress(ip) || ipInList(ip, this.allow);
  }

  /** Call for requests made by a signed-in person: such an address becomes "shared" once several people use it. */
  noteSignedIn(ip: string, userId: string): void {
    if (!ip || !userId) return;
    const t = this.now();
    let e = this.users.get(ip);
    if (!e || t - e.at > this.memoryMs) { e = { ids: new Set(), at: t }; this.users.set(ip, e); }
    if (e.ids.size < 20) e.ids.add(userId);
    if (this.users.size > this.maxTracked) this.prune();
  }

  isShared(ip: string): boolean {
    const e = this.users.get(ip);
    return !!e && this.now() - e.at <= this.memoryMs && e.ids.size >= this.sharedUsers;
  }

  isBlocked(ip: string): BlockEntry | null {
    const b = this.blocks.get(ip);
    if (!b) return null;
    if (b.until <= this.now()) { this.blocks.delete(ip); return null; }
    return b;
  }

  /** Adds a strike. Returns the NEW block when this strike caused one, otherwise null. */
  strike(ipRaw: string, kind: StrikeKind): BlockEntry | null {
    const ip = normalizeIp(ipRaw);
    if (this.isExempt(ip) || this.isBlocked(ip) || this.isShared(ip)) return null;
    const t = this.now();
    let s = this.strikes.get(ip);
    if (!s || t - s.first > this.windowMs) s = { score: 0, first: t, kind };
    s.score += STRIKE_WEIGHT[kind];
    s.kind = kind;
    this.strikes.set(ip, s);
    if (this.strikes.size > this.maxTracked) this.prune();
    if (s.score < this.threshold) return null;
    this.strikes.delete(ip);
    return this.block(ip, `Automatic: ${KIND_LABEL[kind]}`, kind, false);
  }

  block(ipRaw: string, reason: string, kind: string, manual: boolean, forMs?: number): BlockEntry {
    const ip = normalizeIp(ipRaw);
    const t = this.now();
    const prev = this.offences.get(ip);
    const n = (prev && t - prev.at <= this.memoryMs ? prev.n : 0) + 1;
    const ms = forMs ?? this.durations[Math.min(n, this.durations.length) - 1]!;
    const entry: BlockEntry = { ip, reason: reason.slice(0, 200), kind, blockedAt: t, until: t + ms, offences: n, manual };
    this.offences.set(ip, { n, at: t });
    this.blocks.set(ip, entry);
    return entry;
  }

  unblock(ipRaw: string): boolean {
    const ip = normalizeIp(ipRaw);
    this.strikes.delete(ip);
    return this.blocks.delete(ip);
  }

  /** Restores blocks saved earlier (after a restart). Expired ones are skipped. */
  load(entries: BlockEntry[]): void {
    const t = this.now();
    for (const e of entries) {
      const ip = normalizeIp(e.ip);
      if (!ip || e.until <= t) continue;
      this.blocks.set(ip, { ...e, ip });
      this.offences.set(ip, { n: e.offences, at: e.blockedAt });
    }
  }

  list(): BlockEntry[] {
    const t = this.now();
    return [...this.blocks.values()].filter((b) => b.until > t).sort((a, b) => b.blockedAt - a.blockedAt);
  }

  /** Drops expired blocks and old counters; returns the addresses whose block just expired. */
  prune(): string[] {
    const t = this.now();
    const expired: string[] = [];
    for (const [ip, b] of this.blocks) if (b.until <= t) { this.blocks.delete(ip); expired.push(ip); }
    for (const [ip, s] of this.strikes) if (t - s.first > this.windowMs) this.strikes.delete(ip);
    for (const [ip, o] of this.offences) if (t - o.at > this.memoryMs) this.offences.delete(ip);
    for (const [ip, u] of this.users) if (t - u.at > this.memoryMs) this.users.delete(ip);
    return expired;
  }
}
