import { test } from "node:test";
import assert from "node:assert/strict";
import {
  applyMacroToTicket,
  computeTicketAnalytics,
  createSavedView,
  createWorkspaceTicket,
  getPublicTicketByToken,
  getTicketWorkspaceDetail,
  getTicketWorkspacePage,
  linkWorkspaceTickets,
  listMacros,
  listSavedViews,
  mergeWorkspaceTickets,
  postOmnichannelMessage,
  submitPublicTicketCsat,
  updateWorkspaceTicket,
} from "./ticket-workspace-store";
import type { ActorContext } from "./ticket-rbac";

const adminActor: ActorContext = { id: 1, role: "admin", teamIds: [] };
const roActor: ActorContext = { id: 2, role: "read_only_member", teamIds: [] };
const agentActor: ActorContext = { id: 3, role: "member", teamIds: [] };
const adminMember = {
  id: 1,
  entity: "team-member",
  payload: { name: "Alex Admin", email: "alex@digitouch.net", role: "admin" },
  createdAt: new Date(),
  updatedAt: new Date(),
};

test("Ticket Workspace full lifecycle: create, omnichannel internal note privacy, macro, merge, link, and CSAT", async () => {
  // 1. Create two related tickets
  const res1 = await createWorkspaceTicket(adminActor, adminMember, {
    subject: "SIP trunk 503 outage in Frankfurt",
    body: "Calls failing with 503 Service Unavailable since 09:15 UTC.",
    channel: "email",
    priority: "urgent",
    category: "Incident",
    ticketType: "incident",
    requesterName: "Sara Meyer",
    requesterEmail: "sara@carrier-eu.example",
    requesterCompany: "Carrier EU",
    tags: ["sip", "frankfurt"],
  });
  assert.equal(res1.status, 201);
  const t1 = res1.data!;

  const res2 = await createWorkspaceTicket(adminActor, adminMember, {
    subject: "Duplicate report: Frankfurt SIP 503 drops",
    body: "Also seeing 503 errors on Frankfurt PoP.",
    channel: "portal",
    priority: "high",
    category: "Incident",
    requesterName: "Sara Meyer",
    requesterEmail: "sara@carrier-eu.example",
    requesterCompany: "Carrier EU",
  });
  assert.equal(res2.status, 201);
  const t2 = res2.data!;

  const resChild = await createWorkspaceTicket(adminActor, adminMember, {
    subject: "Downstream DID traffic drop",
    body: "Child alert correlated with Frankfurt PoP.",
    channel: "manual",
    priority: "medium",
    category: "Routing",
  });
  assert.equal(resChild.status, 201);
  const tChild = resChild.data!;

  // 2. Paginated list + facets
  const page = await getTicketWorkspacePage(adminActor, { page: 1, limit: 10, queue: "all" });
  assert.ok(page.total >= 3);
  assert.ok(page.facets.escalated >= 1);

  // 3. Post internal note and verify read_only_member NEVER receives internal note
  const noteRes = await postOmnichannelMessage(adminActor, adminMember, t1.id, {
    channel: "internal",
    visibility: "internal",
    body: "Internal NOC trace: SBC interface ge-0/0/2 packet loss 14%.",
  });
  assert.equal(noteRes.status, 201);

  const roBlockNote = await postOmnichannelMessage(roActor, undefined, t1.id, {
    channel: "internal",
    visibility: "internal",
    body: "Should be rejected",
  });
  assert.equal(roBlockNote.status, 403);

  const adminDetail = await getTicketWorkspaceDetail(adminActor, t1.id);
  const roDetail = await getTicketWorkspaceDetail(roActor, t1.id);
  assert.equal(adminDetail.status, 200);
  assert.equal(roDetail.status, 200);
  assert.ok(adminDetail.data.messages.some((m) => m.visibility === "internal"));
  assert.equal(roDetail.data.messages.some((m) => m.visibility === "internal"), false);

  // 4. Parent-child incident linking & lossless merge
  const linkRes = await linkWorkspaceTickets(adminActor, adminMember, t1.id, tChild.id, "parent_child");
  assert.equal(linkRes.status, 201);

  const mergeRes = await mergeWorkspaceTickets(adminActor, adminMember, t1.id, [t2.id]);
  assert.equal(mergeRes.status, 200);

  const mergedDetail = await getTicketWorkspaceDetail(adminActor, t1.id);
  assert.equal(mergedDetail.status, 200);
  assert.equal(mergedDetail.data.mergedDuplicates.length, 1);
  assert.equal(mergedDetail.data.children.length, 1);

  // 5. Macros & Saved Views
  const macros = await listMacros();
  assert.ok(macros.length >= 1);
  const macroRes = await applyMacroToTicket(adminActor, adminMember, t1.id, macros[0]!.id);
  assert.equal(macroRes.status, 200);

  const viewRes = await createSavedView(agentActor, {
    name: "My Frankfurt Watch",
    scope: "personal",
    filters: { q: "Frankfurt", queue: "all" },
  });
  assert.equal(viewRes.status, 201);
  const agentViews = await listSavedViews(agentActor);
  assert.ok(agentViews.some((v) => v.name === "My Frankfurt Watch"));

  // 6. Resolve parent ticket (cascading children) + Public Tracking + 1-5 Star CSAT
  const resolveRes = await updateWorkspaceTicket(adminActor, adminMember, t1.id, {
    status: "resolved",
    resolveChildren: true,
  });
  assert.equal(resolveRes.status, 200);

  const token = resolveRes.data!.trackToken!;
  const publicView = await getPublicTicketByToken(token);
  assert.ok(publicView);
  assert.equal(publicView!.canRate, true);

  const csatRes = await submitPublicTicketCsat(token, { score: 5, comment: "Resolved within minutes!" });
  assert.equal(csatRes.status, 200);

  // 7. Analytics reflects CSAT and resolution metrics
  const analytics = await computeTicketAnalytics(adminActor, 30);
  assert.equal(analytics.status, 200);
  assert.equal(analytics.data.csat.count >= 1, true);
  assert.equal(analytics.data.csat.average, 5);
});
