/**
 * Messaging Assurance: saved provider connections ("My providers" and company providers). Pure logic: validation, who may see or use what,
 * source choice, and turning a saved connection into the environment the channel adapters already understand.
 * A connection's environment REPLACES the server secrets for that send: a person without a valid provider can never fall back onto the company's keys.
 */
import { parseSource, type Source } from "./assurance-run";
import type { Profile } from "./assurance";

export const CONN_KINDS = ["sms_http", "voice_twilio", "voice_http"] as const;
export type ConnKind = (typeof CONN_KINDS)[number];
export const KIND_META: Record<ConnKind, { channel: "sms" | "voice"; label: string; help: string }> = {
  sms_http: { channel: "sms", label: "SMS provider (HTTP API)", help: "Any SMS gateway with an HTTPS API and a bearer token." },
  voice_twilio: { channel: "voice", label: "Voice: Twilio", help: "Your Twilio Account SID and Auth Token. Calls use numbers you verified in Twilio." },
  voice_http: { channel: "voice", label: "Voice provider (HTTP API)", help: "Any voice provider that places a call from a JSON request." },
};

/** Who may save a PERSONAL provider. L1 only uses company options. Company-wide providers need Integrations or Configure. */
export const PERSONAL_PROFILES: Profile[] = ["noc_l2", "noc_l3", "noc_supervisor", "fraud_analyst", "ops_manager", "admin", "cloud_admin"];
export const canAddPersonal = (p: Profile | null) => Boolean(p && PERSONAL_PROFILES.includes(p));
export const MAX_PERSONAL = 10;

const clean = (v: unknown, max = 300) => String(v ?? "").trim().slice(0, max);

export type ConnInput = { label: string; kind: ConnKind; ownerType: "user" | "company"; apiUrl: string; senderId: string; bodyTemplate: string; accountSid: string; token: string };
export function validateConnection(raw: unknown, creating: boolean): { ok: true; value: ConnInput } | { ok: false; error: string } {
  const r = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const label = clean(r.label, 60);
  if (label.length < 3) return { ok: false, error: "Give the provider a name (at least 3 characters)." };
  const kind = clean(r.kind) as ConnKind;
  if (!CONN_KINDS.includes(kind)) return { ok: false, error: "Choose the provider type." };
  const ownerType = r.ownerType === "company" ? "company" : "user";
  const token = clean(r.token, 400);
  const apiUrl = clean(r.apiUrl, 500);
  const accountSid = clean(r.accountSid, 60);
  const senderId = clean(r.senderId, 40);
  if (senderId && !/^[A-Za-z0-9 .\-_+]{1,11}$/.test(senderId)) return { ok: false, error: "Sender ID: up to 11 letters, digits or . - _ +." };
  const bodyTemplate = clean(r.bodyTemplate, 2000);
  if (bodyTemplate) { try { JSON.parse(bodyTemplate.replace(/\{(to|from|text|ref)\}/g, "x")); } catch { return { ok: false, error: "The request body must be valid JSON. You may use {to}, {from}, {text} and {ref}." }; } }
  if (kind === "voice_twilio") {
    if (!/^AC[0-9a-fA-F]{32}$/.test(accountSid)) return { ok: false, error: "A Twilio Account SID starts with AC and has 34 characters." };
    if (creating && token.length < 16) return { ok: false, error: "Enter the Twilio Auth Token." };
  } else {
    if (!/^https?:\/\/[^\s/]+/.test(apiUrl)) return { ok: false, error: "The API address must start with https:// (or http://)." };
    if (creating && token.length < 8) return { ok: false, error: "Enter the API token (at least 8 characters)." };
  }
  if (token && token.length < 8) return { ok: false, error: "That token is too short." };
  return { ok: true, value: { label, kind, ownerType, apiUrl: kind === "voice_twilio" ? "" : apiUrl, senderId, bodyTemplate, accountSid: kind === "voice_twilio" ? accountSid : "", token } };
}

/** What the adapters read. Nothing else is passed on: no company secret can leak into a personal send. */
export function envFor(kind: ConnKind, c: { apiUrl: string; bodyTemplate: string; accountSid: string }, token: string, o: { publicUrl: string; connectionId: number }): Record<string, string> {
  if (kind === "sms_http") return { ASSURANCE_SMS_URL: c.apiUrl, ASSURANCE_SMS_TOKEN: token, ASSURANCE_SMS_BODY: c.bodyTemplate };
  if (kind === "voice_twilio") return { TWILIO_ACCOUNT_SID: c.accountSid, TWILIO_AUTH_TOKEN: token, PUBLIC_APP_URL: o.publicUrl, ASSURANCE_VOICE_CALLBACK_PATH: `/api/v1/assurance/webhook/c/${o.connectionId}/voice` };
  return { ASSURANCE_VOICE_URL: c.apiUrl, ASSURANCE_VOICE_TOKEN: token, ASSURANCE_VOICE_BODY: c.bodyTemplate, PUBLIC_APP_URL: o.publicUrl };
}
export const webhookPath = (kind: ConnKind, id: number) => `/api/v1/assurance/webhook/c/${id}/${KIND_META[kind].channel === "voice" ? "voice" : "sms"}`;

export type ConnView = {
  id: number; ownerType: "user" | "company"; ownerId: number; ownerName: string; kind: ConnKind; channel: "sms" | "voice"; label: string; apiUrl: string; senderId: string; hasBody: boolean; accountSid: string;
  tokenHint: string; enabled: boolean; status: "not_tested" | "connected" | "failed"; lastTestAt: string; lastTestDetail: string; webhookPath: string; createdAt: string;
};
export type Viewer = { id: number; profile: Profile; sees: boolean };
/** Personal providers are private to their owner; people who manage integrations see them (never their tokens) for oversight. */
export const visibleTo = (c: ConnView, v: Viewer) => c.ownerType === "company" || c.ownerId === v.id || v.sees;
export const canEditConn = (c: ConnView, v: Viewer) => (c.ownerType === "company" ? v.sees : c.ownerId === v.id || v.sees);
/** Usable for a send by the person who chose it: their own, or a company one. Never somebody else's. */
export const usableBy = (c: ConnView, actorId: number) => c.enabled && (c.ownerType === "company" || c.ownerId === actorId);

export type SourceCtx = { actorId: number; channel: string; profile: string; conns: ConnView[]; nodes: { id: number; enabled: boolean; enrolled: boolean }[] };
/** Checks a chosen source for the person choosing it. Returns the error text ("" = fine) and the owner to remember for a personal provider. */
export function checkSource(src: Source, x: SourceCtx): { error: string; ownerId: number } {
  if (src.type === "company") return { error: "", ownerId: 0 };
  if (src.type === "node") return x.channel === "sms" && x.nodes.some((n) => n.id === src.id && n.enabled && n.enrolled) ? { error: "", ownerId: 0 } : { error: "The chosen SIM node is not enrolled or is switched off.", ownerId: 0 };
  const c = x.conns.find((k) => k.id === src.id);
  if (!c || !usableBy(c, x.actorId)) return { error: "That provider is not available to you (it may be switched off or belong to someone else).", ownerId: 0 };
  const want = x.channel === "sms" ? "sms" : x.channel === "voice" && x.profile === "call" ? "voice" : "";
  if (!want || c.channel !== want) return { error: "That provider does not match this channel.", ownerId: 0 };
  return { error: "", ownerId: c.ownerType === "user" ? c.ownerId : 0 };
}
export { parseSource };
