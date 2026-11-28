/**
 * Android SIM test nodes: device security and privacy rules. Pure (no database, no network).
 *
 * Device authentication uses a key pair made ON the device (Ed25519). The server stores only the PUBLIC key, so a database leak cannot be used to
 * impersonate a phone. Every request carries a timestamp, a nonce and a signature over (node id, timestamp, nonce, hash of the body).
 *
 * Privacy: a node only ever forwards messages that contain one of OUR test reference codes (DT-XXXXXXXXXX). The server drops everything else
 * without storing it, and it only accepts a delivery for a number that really is one of that node's own SIMs.
 */
import { createHash, createPublicKey, randomBytes, verify as edVerify, type KeyObject } from "node:crypto";
import { CORRELATION_RE } from "./assurance-run";

const clean = (v: unknown, max = 200) => String(v ?? "").trim().slice(0, max);
export const sha256 = (s: string) => createHash("sha256").update(s).digest("hex");

/* ------------------------------ enrollment code ------------------------------ */
const CODE_ALPHA = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
export function newEnrollmentCode(): string {
  const b = randomBytes(20); return Array.from(b, (x: number) => CODE_ALPHA[x % CODE_ALPHA.length]).join("").replace(/(.{5})(?=.)/g, "$1-");
}
export const normCode = (c: string) => clean(c, 60).toUpperCase().replace(/[^A-Z0-9]/g, "");
export const hashCode = (c: string) => sha256("node-enroll:" + normCode(c));
export const CODE_TTL_MS = 24 * 3600_000;

/* ------------------------------ keys and signatures ------------------------------ */
const ED_SPKI_PREFIX = Buffer.from("302a300506032b6570032100", "hex");
/** Accepts the public key as base64 of the SPKI DER (Node, Java, Android Keystore) or of the raw 32 bytes (libsodium, BouncyCastle). */
export function publicKeyFrom(b64: string): KeyObject | null {
  try {
    const raw = Buffer.from(clean(b64, 400), "base64");
    if (raw.length === 32) return createPublicKey({ key: Buffer.concat([ED_SPKI_PREFIX, raw]), format: "der", type: "spki" });
    if (raw.length === 44 && raw.subarray(0, 12).equals(ED_SPKI_PREFIX)) return createPublicKey({ key: raw, format: "der", type: "spki" });
    return null;
  } catch { return null; }
}
export const canonical = (nodeId: number, ts: string, nonce: string, rawBody: string) => `${nodeId}\n${ts}\n${nonce}\n${sha256(rawBody)}`;
export function verifySignature(publicKeyB64: string, text: string, signatureB64: string): boolean {
  const key = publicKeyFrom(publicKeyB64); if (!key) return false;
  try { return edVerify(null, Buffer.from(text, "utf8"), key, Buffer.from(clean(signatureB64, 200), "base64")); } catch { return false; }
}

export const MAX_SKEW_MS = 5 * 60_000;
export function timestampOk(ts: string, now = Date.now()): boolean {
  const n = /^\d{10,13}$/.test(ts) ? (ts.length <= 10 ? Number(ts) * 1000 : Number(ts)) : Date.parse(ts);
  return Number.isFinite(n) && Math.abs(now - n) <= MAX_SKEW_MS;
}
/** Remembers nonces for a while so a captured request cannot be replayed. In memory is enough: the timestamp window is only 5 minutes. */
export class NonceCache {
  private seen = new Map<string, number>();
  private ttlMs: number;
  private max: number;
  constructor(ttlMs = MAX_SKEW_MS * 2, max = 50_000) { this.ttlMs = ttlMs; this.max = max; }
  /** true = first time seen (accepted); false = replay. */
  take(key: string, now = Date.now()): boolean {
    if (this.seen.size > this.max) this.prune(now);
    const t = this.seen.get(key);
    if (t !== undefined && now - t < this.ttlMs) return false;
    this.seen.set(key, now); return true;
  }
  prune(now = Date.now()) { for (const [k, t] of this.seen) if (now - t >= this.ttlMs) this.seen.delete(k); }
  get size() { return this.seen.size; }
}
/** A tiny fixed-window limiter, per key. */
export class RateWindow {
  private w = new Map<string, { start: number; n: number }>();
  private limit: number;
  private ms: number;
  constructor(limit: number, ms = 60_000) { this.limit = limit; this.ms = ms; }
  hit(key: string, now = Date.now()): boolean {
    const c = this.w.get(key);
    if (!c || now - c.start >= this.ms) { this.w.set(key, { start: now, n: 1 }); if (this.w.size > 5000) for (const [k, v] of this.w) if (now - v.start >= this.ms) this.w.delete(k); return true; }
    c.n += 1; return c.n <= this.limit;
  }
}

/* ------------------------------ node description ------------------------------ */
export type Sim = { slot: number; msisdn: string; operator: string; country: string; iccidLast4: string };
export type NodeInput = { name: string; country: string; operator: string; sims: Sim[]; heartbeatSeconds: number };
export function validateNode(raw: unknown): { ok: true; value: NodeInput } | { ok: false; error: string } {
  const r = (raw && typeof raw === "object" ? raw : {}) as Record<string, any>;
  const name = clean(r.name, 60);
  if (name.length < 3) return { ok: false, error: "Give the node a name (at least 3 characters)." };
  const sims: Sim[] = [];
  for (const [i, s] of (Array.isArray(r.sims) ? r.sims : []).slice(0, 4).entries()) {
    const msisdn = clean(s?.msisdn, 30).replace(/[^\d]/g, "");
    if (msisdn.length < 7 || msisdn.length > 15) return { ok: false, error: `SIM ${i + 1}: the number needs 7 to 15 digits with the country code.` };
    sims.push({ slot: Number(s?.slot) > 0 ? Math.min(4, Math.round(Number(s.slot))) : i + 1, msisdn, operator: clean(s?.operator, 60), country: clean(s?.country, 40), iccidLast4: clean(s?.iccidLast4, 4).replace(/[^\dA-Za-z]/g, "") });
  }
  if (!sims.length) return { ok: false, error: "Add at least one SIM with its number." };
  if (new Set(sims.map((s) => s.msisdn)).size !== sims.length) return { ok: false, error: "Two SIMs have the same number." };
  const hb = Math.round(Number(r.heartbeatSeconds) || 60);
  return { ok: true, value: { name, country: clean(r.country, 40), operator: clean(r.operator, 60), sims, heartbeatSeconds: Math.min(900, Math.max(30, hb)) } };
}

/* ------------------------------ heartbeat ------------------------------ */
export type Heartbeat = { at: string; battery: number | null; charging: boolean | null; signalDbm: number | null; network: string; operator: string; appVersion: string; osVersion: string; model: string; errors: string[]; sims: Array<{ slot: number; operator: string; signalDbm: number | null; registered: boolean | null }> };
const numOrNull = (v: unknown, lo: number, hi: number) => { const n = Number(v); return v !== null && v !== undefined && v !== "" && Number.isFinite(n) && n >= lo && n <= hi ? Math.round(n) : null; };
export function sanitizeHeartbeat(raw: unknown, now = new Date()): Heartbeat {
  const r = (raw && typeof raw === "object" ? raw : {}) as Record<string, any>;
  return {
    at: now.toISOString(), battery: numOrNull(r.battery, 0, 100), charging: typeof r.charging === "boolean" ? r.charging : null, signalDbm: numOrNull(r.signalDbm, -150, 0),
    network: clean(r.network, 20), operator: clean(r.operator, 60), appVersion: clean(r.appVersion, 20), osVersion: clean(r.osVersion, 30), model: clean(r.model, 60),
    errors: (Array.isArray(r.errors) ? r.errors : []).slice(0, 10).map((e) => clean(e, 160)).filter(Boolean),
    sims: (Array.isArray(r.sims) ? r.sims : []).slice(0, 4).map((s: any) => ({ slot: Math.min(4, Math.max(1, Math.round(Number(s?.slot)) || 1)), operator: clean(s?.operator, 60), signalDbm: numOrNull(s?.signalDbm, -150, 0), registered: typeof s?.registered === "boolean" ? s.registered : null })),
  };
}
export type Presence = "online" | "stale" | "offline" | "never";
/** Online = heard from within 3 heartbeat intervals; stale = within 15 minutes; otherwise offline. */
export function presence(lastSeenIso: string | undefined, heartbeatSeconds: number, now = Date.now()): Presence {
  if (!lastSeenIso) return "never";
  const age = now - Date.parse(lastSeenIso);
  if (!Number.isFinite(age)) return "never";
  return age <= heartbeatSeconds * 3000 ? "online" : age <= 15 * 60_000 ? "stale" : "offline";
}
export function healthFlags(h: Heartbeat | null): string[] {
  if (!h) return [];
  const out: string[] = [];
  if (h.battery !== null && h.battery <= 15 && h.charging !== true) out.push("Battery low");
  if (h.signalDbm !== null && h.signalDbm <= -110) out.push("Weak signal");
  if (h.sims.some((s) => s.registered === false)) out.push("A SIM is not registered on the network");
  if (h.errors.length) out.push(`${h.errors.length} error(s) reported`);
  return out;
}

/* ------------------------------ events and privacy ------------------------------ */
export type InEvent = { eventId: string; kind: "sms_in" | "task_result"; slot: number; from: string; receivedAt: string; text: string; taskId: string; ok: boolean; error: string };
export function parseEvents(body: unknown): InEvent[] {
  const list = Array.isArray((body as any)?.events) ? (body as any).events : [];
  const out: InEvent[] = [];
  for (const e of list.slice(0, 100)) {
    const eventId = clean(e?.eventId, 80); const kind = clean(e?.type ?? e?.kind);
    if (!eventId || (kind !== "sms_in" && kind !== "task_result")) continue;
    const t = Date.parse(clean(e?.receivedAt, 40));
    out.push({ eventId, kind, slot: Math.min(4, Math.max(1, Math.round(Number(e?.slot)) || 1)), from: clean(e?.from, 40), receivedAt: Number.isFinite(t) ? new Date(t).toISOString() : new Date().toISOString(), text: clean(e?.text, 600), taskId: clean(e?.taskId, 60), ok: e?.ok === true, error: clean(e?.error, 200) });
  }
  return out;
}
/** The reference code in a message, if any. Messages without one are never stored. */
export const referenceIn = (text: string): string => String(text ?? "").match(CORRELATION_RE)?.[0] ?? "";
export const snippet = (text: string) => String(text ?? "").replace(/\s+/g, " ").trim().slice(0, 160);

const digits = (v: string) => v.replace(/[^\d]/g, "");
/** Does this node own this number? A node can only confirm deliveries to its own SIMs. */
export const ownsNumber = (sims: Sim[], target: string) => sims.some((s) => s.msisdn === digits(target));
export const simForNumber = (sims: Sim[], target: string) => sims.find((s) => s.msisdn === digits(target));
/** Sender as seen by the handset versus the sender ID that was sent. Empty expected sender = nothing to compare. */
export function senderCheck(expected: string, observed: string): { ok: boolean; note: string } {
  const e = clean(expected, 20).toLowerCase(), o = clean(observed, 40).toLowerCase();
  if (!e || !o) return { ok: true, note: "" };
  return e === o || o === e.replace(/\s+/g, "") ? { ok: true, note: "" } : { ok: false, note: `sender shown as "${observed}" instead of "${expected}"` };
}

/* ------------------------------ tasks for the device ------------------------------ */
export type Expect = { correlationId: string; target: string; senderId: string; since: string };
export type SendTask = { taskId: string; to: string; text: string; correlationId: string; expiresAt: string };
export const newTaskId = () => "TK-" + randomBytes(5).toString("hex").toUpperCase();
