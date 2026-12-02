/**
 * Strict 9-role RBAC matrix for the Ticketing Command Center.
 *
 * Roles:
 *   superadmin       Cloud Administrator (full authority)
 *   super_admin      Super Admin (full operations + SLA/macro admin)
 *   admin            Admin / Operations Manager (full operational control)
 *   member           NOC Agent (assigned / team / unassigned pool tickets)
 *   finance_manager  Finance Manager (Billing / Carrier Dispute / Invoice scoped)
 *   hr_manager       HR Manager (HR / Internal People / Onboarding scoped)
 *   director         Director Operations (strict read-only across all tickets + audit + analytics)
 *   ceo              CEO (strict read-only across all tickets + audit + analytics)
 *   read_only_member Read-only Member (read-only public threads; NO internal notes, NO mutations)
 */
import type { Role } from "./roles";

export type TicketCapabilitySet = {
  role: Role;
  scope: "all" | "team_or_assigned" | "finance" | "hr" | "readonly_public";
  canViewAllQueues: boolean;
  canViewInternalNotes: boolean;
  canViewAnalytics: boolean;
  canCreateTicket: boolean;
  canReplyPublic: boolean;
  canWriteInternalNote: boolean;
  canClaimUnassigned: boolean;
  canReassign: boolean;
  canEditFields: boolean;
  canBulkEdit: boolean;
  canMerge: boolean;
  canLinkIncident: boolean;
  canDelete: boolean;
  canManageSlaPolicies: boolean;
  canManageMacros: boolean;
  canExportData: boolean;
  canUseCopilot: boolean;
};

export type TicketScopeContext = {
  category?: string | null;
  subject?: string | null;
  channel?: string | null;
  assignedTo?: number | null;
  teamId?: number | null;
  tags?: string[] | null;
};

export type ActorContext = {
  id: number;
  role: string;
  teamIds?: number[];
};

const clean = (v: unknown) => String(v ?? "").trim().toLowerCase();

export function normalizeRole(raw: unknown): Role {
  const s = clean(raw);
  if (
    s === "superadmin" ||
    s === "super_admin" ||
    s === "admin" ||
    s === "director" ||
    s === "ceo" ||
    s === "finance_manager" ||
    s === "hr_manager" ||
    s === "read_only_member"
  ) {
    return s;
  }
  return "member";
}

export function capabilitiesForRole(rawRole: unknown): TicketCapabilitySet {
  const role = normalizeRole(rawRole);
  switch (role) {
    case "superadmin":
    case "super_admin":
    case "admin":
      return {
        role,
        scope: "all",
        canViewAllQueues: true,
        canViewInternalNotes: true,
        canViewAnalytics: true,
        canCreateTicket: true,
        canReplyPublic: true,
        canWriteInternalNote: true,
        canClaimUnassigned: true,
        canReassign: true,
        canEditFields: true,
        canBulkEdit: true,
        canMerge: true,
        canLinkIncident: true,
        canDelete: true,
        canManageSlaPolicies: true,
        canManageMacros: true,
        canExportData: true,
        canUseCopilot: true,
      };
    case "member":
      return {
        role,
        scope: "team_or_assigned",
        canViewAllQueues: false,
        canViewInternalNotes: true,
        canViewAnalytics: true,
        canCreateTicket: true,
        canReplyPublic: true,
        canWriteInternalNote: true,
        canClaimUnassigned: true,
        canReassign: false,
        canEditFields: true,
        canBulkEdit: false,
        canMerge: false,
        canLinkIncident: true,
        canDelete: false,
        canManageSlaPolicies: false,
        canManageMacros: false,
        canExportData: false,
        canUseCopilot: true,
      };
    case "finance_manager":
      return {
        role,
        scope: "finance",
        canViewAllQueues: false,
        canViewInternalNotes: true,
        canViewAnalytics: true,
        canCreateTicket: true,
        canReplyPublic: true,
        canWriteInternalNote: true,
        canClaimUnassigned: false,
        canReassign: false,
        canEditFields: true,
        canBulkEdit: false,
        canMerge: false,
        canLinkIncident: false,
        canDelete: false,
        canManageSlaPolicies: false,
        canManageMacros: false,
        canExportData: true,
        canUseCopilot: true,
      };
    case "hr_manager":
      return {
        role,
        scope: "hr",
        canViewAllQueues: false,
        canViewInternalNotes: true,
        canViewAnalytics: true,
        canCreateTicket: true,
        canReplyPublic: true,
        canWriteInternalNote: true,
        canClaimUnassigned: false,
        canReassign: false,
        canEditFields: true,
        canBulkEdit: false,
        canMerge: false,
        canLinkIncident: false,
        canDelete: false,
        canManageSlaPolicies: false,
        canManageMacros: false,
        canExportData: true,
        canUseCopilot: true,
      };
    case "ceo":
    case "director":
      return {
        role,
        scope: "all",
        canViewAllQueues: true,
        canViewInternalNotes: true,
        canViewAnalytics: true,
        canCreateTicket: false,
        canReplyPublic: false,
        canWriteInternalNote: false,
        canClaimUnassigned: false,
        canReassign: false,
        canEditFields: false,
        canBulkEdit: false,
        canMerge: false,
        canLinkIncident: false,
        canDelete: false,
        canManageSlaPolicies: false,
        canManageMacros: false,
        canExportData: true,
        canUseCopilot: false,
      };
    case "read_only_member":
    default:
      return {
        role: "read_only_member",
        scope: "readonly_public",
        canViewAllQueues: true,
        canViewInternalNotes: false,
        canViewAnalytics: false,
        canCreateTicket: false,
        canReplyPublic: false,
        canWriteInternalNote: false,
        canClaimUnassigned: false,
        canReassign: false,
        canEditFields: false,
        canBulkEdit: false,
        canMerge: false,
        canLinkIncident: false,
        canDelete: false,
        canManageSlaPolicies: false,
        canManageMacros: false,
        canExportData: false,
        canUseCopilot: false,
      };
  }
}

const FINANCE_RX = /\b(billing|invoice|payment|dispute|credit|refund|rate|tariff|soa|finance|settlement)\b/i;
const HR_RX = /\b(hr|payroll|payslip|leave|onboarding|offboarding|candidate|interview|recruitment|appraisal|staff|employee)\b/i;

export function isFinanceScopedTicket(ticket: TicketScopeContext): boolean {
  const hay = `${ticket.category ?? ""} ${ticket.subject ?? ""} ${(ticket.tags ?? []).join(" ")}`;
  return FINANCE_RX.test(hay);
}

export function isHrScopedTicket(ticket: TicketScopeContext): boolean {
  const hay = `${ticket.category ?? ""} ${ticket.subject ?? ""} ${(ticket.tags ?? []).join(" ")}`;
  return HR_RX.test(hay);
}

export function canAccessTicket(actor: ActorContext, ticket: TicketScopeContext): boolean {
  const caps = capabilitiesForRole(actor.role);
  if (caps.canViewAllQueues) return true;
  if (caps.scope === "finance") {
    return ticket.assignedTo === actor.id || isFinanceScopedTicket(ticket);
  }
  if (caps.scope === "hr") {
    return ticket.assignedTo === actor.id || isHrScopedTicket(ticket);
  }
  // member (NOC agent): assigned to self, assigned to one of their teams, or unassigned pool
  if (ticket.assignedTo != null && ticket.assignedTo === actor.id) return true;
  if (ticket.teamId != null && (actor.teamIds ?? []).includes(ticket.teamId)) return true;
  if (ticket.assignedTo == null && ticket.teamId == null) return true;
  return false;
}

export function canMutateTicket(
  actor: ActorContext,
  ticket: TicketScopeContext,
  action: "reply" | "note" | "edit" | "claim" | "reassign" | "merge" | "link" | "delete",
): boolean {
  const caps = capabilitiesForRole(actor.role);
  if (action === "delete") return caps.canDelete;
  if (action === "reassign") return caps.canReassign;
  if (action === "merge") return caps.canMerge;
  if (action === "link") return caps.canLinkIncident && canAccessTicket(actor, ticket);
  if (action === "claim") return caps.canClaimUnassigned && canAccessTicket(actor, ticket);
  if (action === "reply" && !caps.canReplyPublic) return false;
  if (action === "note" && !caps.canWriteInternalNote) return false;
  if (action === "edit" && !caps.canEditFields) return false;
  if (caps.scope === "all") return true;
  return canAccessTicket(actor, ticket);
}
