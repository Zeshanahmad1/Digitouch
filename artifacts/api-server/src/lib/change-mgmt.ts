/**
 * Change Management: pure rules. A change request is an immutable header; every decision and step is a separate event (append-only).
 * Risk is calculated from what the requester states (not guessed) and decides how many approvals are needed. Nobody approves their own change.
 *   pending_approval -> approved -> in_progress -> completed | rolled_back | failed        (rejected / cancelled end it early)
 */
import { clean } from "./records-util";
import { targetMatches } from "./planned-work";

export const CH = { req: "change-request", ev: "change-event" } as const;
export const TYPES = ["standard", "normal", "emergency"] as const;
export const IMPACTS = ["none", "partial", "full"] as const;
export type ChangeType = (typeof TYPES)[number];
export type Impact = (typeof IMPACTS)[number];
export type Risk = "low" | "medium" | "high" | "critical";
export type Status = "pending_approval" | "approved" | "in_progress" | "completed" | "rolled_back" | "failed" | "rejected" | "cancelled";
export const REQUEST_ROLES = ["member", "admin", "super_admin", "director", "superadmin"];
export const VIEW_ROLES = [...REQUEST_ROLES, "ceo"];
export const APPROVER_ROLES = ["admin", "super_admin", "director", "ceo", "superadmin"];
/** admin may approve low and medium risk only. */
export const SENIOR_ROLES = ["super_admin", "director", "ceo", "superadmin"];
export const canRequest = (r: string) => REQUEST_ROLES.includes(r);
export const canView = (r: string) => VIEW_ROLES.includes(r);

export type ChangeIn = {
  title: string; description: string; type: ChangeType; impact: Impact; customerImpact: boolean; tested: boolean;
  targets: string[]; startsAt: string; endsAt: string; rollbackPlan: string; validation: string; silenceAlarms: boolean;
};
export function validateChange(body: unknown, now: number): { ok: true; value: ChangeIn } | { ok: false; error: string } {
  const b = (body && typeof body === "object" ? body : {}) as Record<string, unknown>;
  const title = clean(b.title, 120), description = clean(b.description, 800), rollbackPlan = clean(b.rollbackPlan, 800), validation = clean(b.validation, 500);
  const type = clean(b.type, 10) || "normal", impact = clean(b.impact, 10) || "none";
  if (title.length < 5) return { ok: false, error: "Give the change a title (at least 5 characters)." };
  if (description.length < 15) return { ok: false, error: "Describe what changes and why (at least 15 characters)." };
  if (!(TYPES as readonly string[]).includes(type)) return { ok: false, error: "Choose standard, normal or emergency." };
  if (!(IMPACTS as readonly string[]).includes(impact)) return { ok: false, error: "Choose the service impact: none, partial or full." };
  if (rollbackPlan.length < 10) return { ok: false, error: "A rollback plan is required (at least 10 characters)." };
  const s = Date.parse(clean(b.startsAt, 40)), e = Date.parse(clean(b.endsAt, 40));
  if (!Number.isFinite(s) || !Number.isFinite(e)) return { ok: false, error: "Enter a valid start and end time." };
  if (e <= s) return { ok: false, error: "The end must be after the start." };
  if (e - s > 7 * 86_400_000) return { ok: false, error: "A change can last 7 days at most." };
  if (e <= now) return { ok: false, error: "The end time is already in the past." };
  const raw = Array.isArray(b.targets) ? b.targets : clean(b.targets, 2000).split(/[,\n]/);
  const targets = [...new Set(raw.map((t) => clean(t, 80)).filter(Boolean))];
  if (!targets.length || targets.length > 30 || targets.some((t) => /\s/.test(t) || /^\*+$/.test(t))) return { ok: false, error: "List 1 to 30 hosts, routes or sites without spaces (a lone * is not allowed)." };
  return { ok: true, value: { title, description, type: type as ChangeType, impact: impact as Impact, customerImpact: b.customerImpact === true, tested: b.tested === true, targets, startsAt: new Date(s).toISOString(), endsAt: new Date(e).toISOString(), rollbackPlan, validation, silenceAlarms: b.silenceAlarms === true } };
}

/** Points from stated facts. Shown to the requester with the reasons, so the result is never a black box. */
export function riskOf(c: Pick<ChangeIn, "type" | "impact" | "customerImpact" | "tested" | "targets" | "startsAt" | "endsAt">): { score: number; risk: Risk; reasons: string[] } {
  let score = 0; const reasons: string[] = [];
  const add = (n: number, why: string) => { score += n; reasons.push(`+${n} ${why}`); };
  if (c.impact === "full") add(3, "full service outage during the change"); else if (c.impact === "partial") add(2, "partial service impact");
  if (c.customerImpact) add(2, "customers are affected");
  if (!c.tested) add(1, "not tested beforehand");
  if (c.targets.length > 5) add(1, "more than 5 targets");
  if (c.type === "emergency") add(1, "emergency change (little time to review)");
  if (Date.parse(c.endsAt) - Date.parse(c.startsAt) > 4 * 3_600_000) add(1, "longer than 4 hours");
  return { score, risk: score <= 2 ? "low" : score <= 4 ? "medium" : score <= 6 ? "high" : "critical", reasons };
}
/** How many different approvers are needed. Emergency changes need one, and are flagged for review afterwards. */
export const approvalsNeeded = (risk: Risk, type: ChangeType): number => (type === "emergency" ? 1 : risk === "high" || risk === "critical" ? 2 : 1);
export const mayApproveRisk = (role: string, risk: Risk) => (risk === "low" || risk === "medium" ? APPROVER_ROLES.includes(role) : SENIOR_ROLES.includes(role));

export type Ev = { id: number; type: string; byId: number; outcome?: string };
export function statusOf(needed: number, events: Ev[]): { status: Status; approvals: number } {
  let status: Status = "pending_approval"; const ap = new Set<number>();
  for (const e of [...events].sort((a, b) => a.id - b.id)) {
    if (["rejected", "cancelled", "completed", "rolled_back", "failed"].includes(status)) break;
    if (e.type === "approved" && (status === "pending_approval")) { ap.add(e.byId); if (ap.size >= needed) status = "approved"; }
    else if (e.type === "rejected" && (status === "pending_approval" || status === "approved")) status = "rejected";
    else if (e.type === "cancelled" && (status === "pending_approval" || status === "approved")) status = "cancelled";
    else if (e.type === "started" && status === "approved") status = "in_progress";
    else if (e.type === "completed" && status === "in_progress") status = e.outcome === "rolled_back" ? "rolled_back" : e.outcome === "failed" ? "failed" : "completed";
  }
  return { status, approvals: ap.size };
}
export const isActive = (s: Status) => s === "pending_approval" || s === "approved" || s === "in_progress";

export type Gate = { ok: true } | { ok: false; error: string; status: number };
export function mayDecide(role: string, actorId: number, requesterId: number, status: Status, risk: Risk, alreadyApprovedBy: number[]): Gate {
  if (!APPROVER_ROLES.includes(role)) return { ok: false, status: 403, error: "Your role cannot approve changes." };
  if (actorId === requesterId) return { ok: false, status: 403, error: "You cannot decide your own change." };
  if (status !== "pending_approval") return { ok: false, status: 409, error: "This change is not waiting for approval." };
  if (!mayApproveRisk(role, risk)) return { ok: false, status: 403, error: `A ${risk} risk change needs a Super Admin, Director, CEO or Cloud Administrator.` };
  if (alreadyApprovedBy.includes(actorId)) return { ok: false, status: 409, error: "You already approved this change." };
  return { ok: true };
}
export function mayRun(role: string, actorId: number, requesterId: number, status: Status, step: "start" | "complete" | "cancel"): Gate {
  const mine = actorId === requesterId, manager = APPROVER_ROLES.includes(role) && role !== "ceo";
  if (!canRequest(role) || (!mine && !manager)) return { ok: false, status: 403, error: "Only the requester or a manager can do this." };
  if (step === "start" && status !== "approved") return { ok: false, status: 409, error: "Only an approved change can be started." };
  if (step === "complete" && status !== "in_progress") return { ok: false, status: 409, error: "Only a change in progress can be completed." };
  if (step === "cancel" && (!mine || (status !== "pending_approval" && status !== "approved"))) return { ok: false, status: 403, error: "Only the requester can cancel, before the change starts." };
  return { ok: true };
}
export const OUTCOMES = ["success", "rolled_back", "failed"] as const;

type Slot = { id: number; startsAt: string; endsAt: string; targets: string[] };
/** Other active changes that touch the same target in an overlapping period (a warning, never a block). */
export function conflictsWith(c: Pick<ChangeIn, "startsAt" | "endsAt" | "targets">, others: Slot[]): number[] {
  const s = Date.parse(c.startsAt), e = Date.parse(c.endsAt);
  return others.filter((o) => Date.parse(o.startsAt) < e && s < Date.parse(o.endsAt) && o.targets.some((t) => c.targets.some((x) => targetMatches(t, x) || targetMatches(x, t)))).map((o) => o.id);
}
