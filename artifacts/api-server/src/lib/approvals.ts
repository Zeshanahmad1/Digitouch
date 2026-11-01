/**
 * Four-eyes approvals (Phase 4). One person asks, a different, authorised person decides. Pure state machine: the service applies the effect.
 * Kinds: rate_deploy, credit_change, new_vendor, route_block, invoice_void.
 * Requests made by the system itself (fraud shield, id 0) can be approved by any authorised person.
 */
export const APPROVAL_KINDS = ["rate_deploy", "credit_change", "new_vendor", "route_block", "invoice_void"] as const;
export type ApprovalKind = (typeof APPROVAL_KINDS)[number];
export type ApprovalStatus = "pending" | "approved" | "rejected" | "expired" | "cancelled";

export interface Actor { id: number; name: string; role: string }
export interface ApprovalRequest {
  id: string; kind: ApprovalKind; title: string; payload: Record<string, unknown>; requested_by: Actor; status: ApprovalStatus;
  created_at: string; expires_at: string; decided_by: Actor | null; decided_at: string; note: string; needs: string[];
}

interface Rule { label: string; request: string[]; approve: string[]; hours: number }
const STAFF = ["admin", "super_admin", "superadmin"];
export const RULES: Record<ApprovalKind, Rule> = {
  rate_deploy: { label: "Deploy client rates", request: ["super_admin", "superadmin", "director", "ceo"], approve: ["super_admin", "superadmin", "director", "ceo"], hours: 72 },
  credit_change: { label: "Change a credit limit", request: ["super_admin", "superadmin", "director", "ceo", "admin", "finance_manager"], approve: ["director", "ceo", "super_admin", "superadmin"], hours: 72 },
  new_vendor: { label: "Activate a new vendor", request: ["super_admin", "superadmin", "director", "ceo", "admin"], approve: ["director", "ceo", "super_admin", "superadmin"], hours: 168 },
  route_block: { label: "Block a destination for a client", request: [...STAFF, "director", "ceo"], approve: [...STAFF, "director", "ceo"], hours: 24 },
  invoice_void: { label: "Void an invoice", request: ["super_admin", "superadmin", "director", "ceo", "finance_manager"], approve: ["director", "ceo", "super_admin", "superadmin"], hours: 72 },
};

/** A credit increase above this (base currency) can only be approved by the CEO or the Cloud Administrator. */
export const CEO_CREDIT_THRESHOLD = 50000;

export function approversFor(kind: ApprovalKind, payload: Record<string, unknown>, ceoThreshold = CEO_CREDIT_THRESHOLD): string[] {
  if (kind === "credit_change") {
    const inc = Number(payload.new_limit ?? 0) - Number(payload.old_limit ?? 0);
    if (inc > ceoThreshold) return ["ceo", "superadmin"]; // very large increases: CEO or Cloud Administrator only
  }
  return RULES[kind].approve;
}

export function createRequest(i: { kind: ApprovalKind; title: string; payload: Record<string, unknown>; by: Actor; now: Date; id: string; ceoThreshold?: number }): ApprovalRequest {
  const rule = RULES[i.kind];
  if (!rule) throw new Error("Unknown request type.");
  if (i.by.id !== 0 && !rule.request.includes(i.by.role)) throw new Error(`Your role cannot ask for "${rule.label}".`);
  if (!i.title.trim()) throw new Error("A request needs a title.");
  return {
    id: i.id, kind: i.kind, title: i.title.slice(0, 160), payload: i.payload, requested_by: i.by, status: "pending", created_at: i.now.toISOString(),
    expires_at: new Date(i.now.getTime() + rule.hours * 3600000).toISOString(), decided_by: null, decided_at: "", note: "", needs: approversFor(i.kind, i.payload, i.ceoThreshold),
  };
}

export function settle(req: ApprovalRequest, now: Date): ApprovalRequest {
  return req.status === "pending" && req.expires_at <= now.toISOString() ? { ...req, status: "expired" } : req;
}

export function canDecide(req: ApprovalRequest, actor: Actor, now: Date): { ok: true } | { ok: false; reason: string } {
  const r = settle(req, now);
  if (r.status !== "pending") return { ok: false, reason: `This request is already ${r.status}.` };
  if (actor.id !== 0 && actor.id === r.requested_by.id) return { ok: false, reason: "You cannot approve your own request: a second person must decide (four-eyes)." };
  if (!r.needs.includes(actor.role)) return { ok: false, reason: `Only ${r.needs.map((x) => x.replace("_", " ")).join(", ")} can decide this request.` };
  return { ok: true };
}

export function decide(req: ApprovalRequest, actor: Actor, decision: "approved" | "rejected", note: string, now: Date): ApprovalRequest {
  const can = canDecide(req, actor, now);
  if (!can.ok) throw new Error(can.reason);
  if (decision === "rejected" && !note.trim()) throw new Error("Say why the request is rejected.");
  return { ...req, status: decision, decided_by: actor, decided_at: now.toISOString(), note: note.slice(0, 300) };
}

export function cancel(req: ApprovalRequest, actor: Actor, now: Date): ApprovalRequest {
  const r = settle(req, now);
  if (r.status !== "pending") throw new Error(`This request is already ${r.status}.`);
  if (actor.id !== r.requested_by.id && actor.role !== "superadmin") throw new Error("Only the person who asked can withdraw the request.");
  return { ...r, status: "cancelled", decided_by: actor, decided_at: now.toISOString() };
}

export const isOpen = (req: ApprovalRequest, now: Date): boolean => settle(req, now).status === "pending";
