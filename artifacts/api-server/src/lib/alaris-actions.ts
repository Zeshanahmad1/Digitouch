/**
 * Alaris route isolate / release requests (Phase 9 step D). Pure rules; the routes file does the storage.
 * A request is an immutable header record; every decision is a separate event record (append-only), the status is the latest event.
 *   pending -> approved (by someone else) -> executed | failed | recorded_only -> (applied_manually)
 *   pending -> rejected | cancelled (cancelled only by the requester)
 * Nobody approves their own request. "Executed" only means what really happened: the automation hook answered 2xx. With no hook configured the
 * result is "recorded_only": approved and logged, but nothing was changed on the switch until someone applies it and confirms it.
 */
import { clean, statusFromEvents } from "./records-util";

export const ACT = { req: "alaris-action", ev: "alaris-action-event" } as const;
export const ACTIONS = ["isolate", "release"] as const;
export type ActionKind = (typeof ACTIONS)[number];
export type ActionStatus = "pending" | "approved" | "executed" | "recorded_only" | "failed" | "applied_manually" | "rejected" | "cancelled";
export const REQUEST_ROLES = ["member", "admin", "super_admin", "ceo", "director", "superadmin"];
export const APPROVER_ROLES = ["super_admin", "ceo", "director", "superadmin"];
export const canRequest = (role: string) => REQUEST_ROLES.includes(role);
export const canApprove = (role: string) => APPROVER_ROLES.includes(role);

export type ActionIn = { route: string; action: ActionKind; reason: string };
export function validateAction(body: unknown): { ok: true; value: ActionIn } | { ok: false; error: string } {
  const b = (body && typeof body === "object" ? body : {}) as Record<string, unknown>;
  const route = clean(b.route, 80), reason = clean(b.reason, 300), action = clean(b.action, 10);
  if (!/^[A-Za-z0-9][A-Za-z0-9 ._:\-\/]{1,79}$/.test(route)) return { ok: false, error: "Enter the route name (2 to 80 letters, digits or . _ : - /)." };
  if (!(ACTIONS as readonly string[]).includes(action)) return { ok: false, error: "Choose isolate or release." };
  if (reason.length < 10) return { ok: false, error: "Give a reason of at least 10 characters." };
  return { ok: true, value: { route, action: action as ActionKind, reason } };
}

export type EventType = "approved" | "rejected" | "cancelled" | "executed" | "recorded_only" | "failed" | "applied_manually";
const FROM_EVENT: Record<EventType, ActionStatus> = { approved: "approved", rejected: "rejected", cancelled: "cancelled", executed: "executed", recorded_only: "recorded_only", failed: "failed", applied_manually: "applied_manually" };
/** The status is the latest event (events arrive oldest to newest by id). */
export function statusOf(events: Array<{ id: number; type: string }>): ActionStatus {
  const s = statusFromEvents(events.filter((e) => e.type in FROM_EVENT), "pending");
  return (FROM_EVENT as Record<string, ActionStatus>)[s] ?? "pending";
}
export const isOpen = (s: ActionStatus) => s === "pending";
/** Failed and recorded-only results can be retried or confirmed by an approver. */
export const needsFollowUp = (s: ActionStatus) => s === "failed" || s === "recorded_only";

export type Gate = { ok: true } | { ok: false; error: string; status: number };
export function mayDecide(role: string, actorId: number, requesterId: number, status: ActionStatus): Gate {
  if (!canApprove(role)) return { ok: false, status: 403, error: "Your role cannot approve route actions." };
  if (actorId === requesterId) return { ok: false, status: 403, error: "You cannot decide your own request." };
  if (status !== "pending") return { ok: false, status: 409, error: "This request was already decided." };
  return { ok: true };
}
export function mayCancel(actorId: number, requesterId: number, status: ActionStatus): Gate {
  if (actorId !== requesterId) return { ok: false, status: 403, error: "Only the person who asked can cancel." };
  if (status !== "pending") return { ok: false, status: 409, error: "Only a waiting request can be cancelled." };
  return { ok: true };
}
export function mayFollowUp(role: string, actorId: number, requesterId: number, status: ActionStatus): Gate {
  if (!canApprove(role)) return { ok: false, status: 403, error: "Your role cannot do this." };
  if (actorId === requesterId) return { ok: false, status: 403, error: "A second person must do this, not the requester." };
  if (!needsFollowUp(status)) return { ok: false, status: 409, error: "Nothing to follow up on this request." };
  return { ok: true };
}
/** A request for the same route and action while one is still waiting is refused (stops duplicates and double clicks). */
export const isDuplicate = (open: Array<{ route: string; action: string }>, v: ActionIn) => open.some((o) => o.route.toLowerCase() === v.route.toLowerCase() && o.action === v.action);
