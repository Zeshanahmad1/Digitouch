import { test } from "node:test";
import assert from "node:assert/strict";
import {
  canAccessTicket,
  canMutateTicket,
  capabilitiesForRole,
  type ActorContext,
  type TicketScopeContext,
} from "./ticket-rbac";

const generalTicket: TicketScopeContext = {
  category: "SIP Routing",
  subject: "403 Forbidden on UK trunk",
  assignedTo: 10,
  teamId: 2,
  tags: ["sip"],
};

const poolTicket: TicketScopeContext = {
  category: "General",
  subject: "New interconnect request",
  assignedTo: null,
  teamId: null,
  tags: [],
};

const billingTicket: TicketScopeContext = {
  category: "Billing",
  subject: "March carrier invoice dispute",
  assignedTo: 99,
  teamId: 5,
  tags: ["invoice"],
};

const hrTicket: TicketScopeContext = {
  category: "HR",
  subject: "Employee onboarding laptop request",
  assignedTo: 99,
  teamId: 6,
  tags: ["onboarding"],
};

test("9-role RBAC capability matrix guarantees strict boundaries", () => {
  for (const role of ["superadmin", "super_admin", "admin"]) {
    const caps = capabilitiesForRole(role);
    assert.equal(caps.canDelete, true);
    assert.equal(caps.canMerge, true);
    assert.equal(caps.canBulkEdit, true);
    assert.equal(caps.canManageSlaPolicies, true);
    assert.equal(caps.canViewInternalNotes, true);
  }

  const agentCaps = capabilitiesForRole("member");
  assert.equal(agentCaps.canViewAllQueues, false);
  assert.equal(agentCaps.canClaimUnassigned, true);
  assert.equal(agentCaps.canReassign, false);
  assert.equal(agentCaps.canDelete, false);
  assert.equal(agentCaps.canMerge, false);
  assert.equal(agentCaps.canWriteInternalNote, true);

  for (const execRole of ["ceo", "director"]) {
    const caps = capabilitiesForRole(execRole);
    assert.equal(caps.canViewAllQueues, true);
    assert.equal(caps.canViewInternalNotes, true);
    assert.equal(caps.canViewAnalytics, true);
    assert.equal(caps.canCreateTicket, false);
    assert.equal(caps.canReplyPublic, false);
    assert.equal(caps.canWriteInternalNote, false);
    assert.equal(caps.canEditFields, false);
    assert.equal(caps.canDelete, false);
  }

  const roCaps = capabilitiesForRole("read_only_member");
  assert.equal(roCaps.canViewAllQueues, true);
  assert.equal(roCaps.canViewInternalNotes, false);
  assert.equal(roCaps.canViewAnalytics, false);
  assert.equal(roCaps.canReplyPublic, false);
  assert.equal(roCaps.canEditFields, false);
  assert.equal(roCaps.canDelete, false);
});

test("Queue & mutation scoping across NOC member, finance_manager, hr_manager, ceo, and read_only_member", () => {
  const nocAgent: ActorContext = { id: 10, role: "member", teamIds: [3] };
  assert.equal(canAccessTicket(nocAgent, generalTicket), true); // assignedTo matches
  assert.equal(canAccessTicket(nocAgent, poolTicket), true); // unassigned pool
  assert.equal(canAccessTicket(nocAgent, billingTicket), false); // assigned elsewhere, different team
  assert.equal(canMutateTicket(nocAgent, generalTicket, "reply"), true);
  assert.equal(canMutateTicket(nocAgent, generalTicket, "note"), true);
  assert.equal(canMutateTicket(nocAgent, generalTicket, "delete"), false);
  assert.equal(canMutateTicket(nocAgent, generalTicket, "reassign"), false);

  const finance: ActorContext = { id: 20, role: "finance_manager", teamIds: [] };
  assert.equal(canAccessTicket(finance, billingTicket), true);
  assert.equal(canAccessTicket(finance, generalTicket), false);
  assert.equal(canMutateTicket(finance, billingTicket, "reply"), true);
  assert.equal(canMutateTicket(finance, generalTicket, "reply"), false);

  const hr: ActorContext = { id: 30, role: "hr_manager", teamIds: [] };
  assert.equal(canAccessTicket(hr, hrTicket), true);
  assert.equal(canAccessTicket(hr, billingTicket), false);
  assert.equal(canMutateTicket(hr, hrTicket, "note"), true);

  const ceo: ActorContext = { id: 40, role: "ceo", teamIds: [] };
  assert.equal(canAccessTicket(ceo, generalTicket), true);
  assert.equal(canAccessTicket(ceo, billingTicket), true);
  assert.equal(canMutateTicket(ceo, generalTicket, "reply"), false);
  assert.equal(canMutateTicket(ceo, generalTicket, "note"), false);
  assert.equal(canMutateTicket(ceo, generalTicket, "edit"), false);
  assert.equal(canMutateTicket(ceo, generalTicket, "merge"), false);

  const readOnly: ActorContext = { id: 50, role: "read_only_member", teamIds: [] };
  assert.equal(canAccessTicket(readOnly, generalTicket), true);
  assert.equal(canMutateTicket(readOnly, generalTicket, "edit"), false);
  assert.equal(canMutateTicket(readOnly, generalTicket, "reply"), false);
  assert.equal(canMutateTicket(readOnly, generalTicket, "delete"), false);
});
