/**
 * Incident War Room: pure rules. One shared room per serious incident: owner, timeline, decisions, linked alarms and tickets, and a closing report.
 * Records are append-only: the room is an immutable header, everything that happens is a separate event, the status is derived from the events.
 *   open -> mitigated -> resolved       (reopen is allowed from mitigated or resolved; nothing is ever deleted)
 */
import { clean, statusFromEvents } from "./records-util";

export const WR = { room: "war-room", ev: "war-room-event" } as const;
export const SEVERITIES = ["P1", "P2", "P3", "P4"] as const;
export type Severity = (typeof SEVERITIES)[number];
export type RoomStatus = "open" | "mitigated" | "resolved";
export type EventType = "update" | "action" | "decision" | "owner" | "link" | "mitigated" | "resolved" | "reopened";
export const POST_TYPES: EventType[] = ["update", "action", "decision"];
export const VIEW_ROLES = ["member", "admin", "super_admin", "ceo", "director", "superadmin"];
export const POST_ROLES = ["member", "admin", "super_admin", "director", "superadmin"];
export const MANAGE_ROLES = ["admin", "super_admin", "director", "superadmin"];
export const canView = (r: string) => VIEW_ROLES.includes(r);
export const canPost = (r: string) => POST_ROLES.includes(r);
export const MAX_EVENTS = 500;

export type LinkRef = { kind: "alarm" | "ticket" | "complaint"; id: number };
export type RoomIn = { title: string; severity: Severity; summary: string; links: LinkRef[] };
export function validateRoom(body: unknown): { ok: true; value: RoomIn } | { ok: false; error: string } {
  const b = (body && typeof body === "object" ? body : {}) as Record<string, unknown>;
  const title = clean(b.title, 120), summary = clean(b.summary, 600), severity = clean(b.severity, 2).toUpperCase();
  if (title.length < 5) return { ok: false, error: "Give the incident a title (at least 5 characters)." };
  if (!(SEVERITIES as readonly string[]).includes(severity)) return { ok: false, error: "Choose a severity from P1 to P4." };
  if (summary.length < 10) return { ok: false, error: "Describe what is happening (at least 10 characters)." };
  const links = parseLinks(b.links);
  if (!links.ok) return links;
  return { ok: true, value: { title, severity: severity as Severity, summary, links: links.value } };
}
export function parseLinks(raw: unknown): { ok: true; value: LinkRef[] } | { ok: false; error: string } {
  if (raw === undefined || raw === null) return { ok: true, value: [] };
  if (!Array.isArray(raw) || raw.length > 20) return { ok: false, error: "At most 20 linked alarms or tickets." };
  const seen = new Set<string>(), out: LinkRef[] = [];
  for (const x of raw) {
    const o = (x && typeof x === "object" ? x : {}) as Record<string, unknown>;
    const kind = clean(o.kind, 10), id = Number(o.id);
    if (!["alarm", "ticket", "complaint"].includes(kind) || !Number.isInteger(id) || id <= 0) return { ok: false, error: "A link needs a kind (alarm, ticket, complaint) and a number." };
    const k = `${kind}:${id}`; if (seen.has(k)) continue; seen.add(k); out.push({ kind: kind as LinkRef["kind"], id });
  }
  return { ok: true, value: out };
}

export function validatePost(body: unknown): { ok: true; value: { type: EventType; text: string } } | { ok: false; error: string } {
  const b = (body && typeof body === "object" ? body : {}) as Record<string, unknown>;
  const type = clean(b.type, 10) || "update", text = clean(b.text, 1000);
  if (!(POST_TYPES as string[]).includes(type)) return { ok: false, error: "Choose update, action or decision." };
  if (text.length < 3) return { ok: false, error: "Write the message (at least 3 characters)." };
  return { ok: true, value: { type: type as EventType, text } };
}

const STATUS_OF: Partial<Record<EventType, RoomStatus>> = { mitigated: "mitigated", resolved: "resolved", reopened: "open" };
export function statusOf(events: Array<{ id: number; type: string }>): RoomStatus {
  const st = events.filter((e) => e.type in STATUS_OF);
  return (STATUS_OF as Record<string, RoomStatus>)[statusFromEvents(st, "open" as string)] ?? "open";
}
/** The current owner is the newest "owner" event, otherwise whoever opened the room. */
export function ownerOf(head: { openedById: number; openedBy: string }, events: Array<{ id: number; type: string; ownerId?: number; ownerName?: string }>): { id: number; name: string } {
  const o = [...events].filter((e) => e.type === "owner" && e.ownerId).sort((a, b) => b.id - a.id)[0];
  return o ? { id: Number(o.ownerId), name: o.ownerName || "" } : { id: head.openedById, name: head.openedBy };
}

export type Gate = { ok: true } | { ok: false; error: string; status: number };
export function mayChangeStatus(role: string, actorId: number, ownerId: number, status: RoomStatus, to: "mitigated" | "resolved" | "reopened"): Gate {
  if (!canPost(role)) return { ok: false, status: 403, error: "Your role cannot change this room." };
  if (actorId !== ownerId && !MANAGE_ROLES.includes(role)) return { ok: false, status: 403, error: "Only the incident owner or a manager can change the status." };
  if (to === "mitigated" && status !== "open") return { ok: false, status: 409, error: "Only an open incident can be marked mitigated." };
  if (to === "resolved" && status === "resolved") return { ok: false, status: 409, error: "Already resolved." };
  if (to === "reopened" && status === "open") return { ok: false, status: 409, error: "Already open." };
  return { ok: true };
}
export function mayAssign(role: string, actorId: number, ownerId: number): Gate {
  if (!canPost(role)) return { ok: false, status: 403, error: "Your role cannot change this room." };
  if (actorId !== ownerId && !MANAGE_ROLES.includes(role)) return { ok: false, status: 403, error: "Only the incident owner or a manager can hand over ownership." };
  return { ok: true };
}

export type Times = { openedAt: string; mitigatedAt: string | null; resolvedAt: string | null; toMitigateMin: number | null; toResolveMin: number | null };
/** Minutes from opening to the FIRST mitigation and the LAST resolution (reopening clears the resolution until it is resolved again). */
export function timesOf(openedAt: string, events: Array<{ id: number; type: string; at: string }>): Times {
  const sorted = [...events].sort((a, b) => a.id - b.id);
  let mitigatedAt: string | null = null, resolvedAt: string | null = null;
  for (const e of sorted) {
    if (e.type === "mitigated" && !mitigatedAt) mitigatedAt = e.at;
    if (e.type === "resolved") resolvedAt = e.at;
    if (e.type === "reopened") resolvedAt = null;
  }
  const mins = (to: string | null) => { if (!to) return null; const d = Date.parse(to) - Date.parse(openedAt); return Number.isFinite(d) && d >= 0 ? Math.round(d / 60000) : null; };
  return { openedAt, mitigatedAt, resolvedAt, toMitigateMin: mins(mitigatedAt), toResolveMin: mins(resolvedAt) };
}
export const durationLabel = (min: number | null) => (min === null ? "-" : min < 60 ? `${min} min` : `${Math.floor(min / 60)} h ${min % 60} min`);
