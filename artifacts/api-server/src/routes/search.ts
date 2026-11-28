/**
 * GET /api/v1/search?q=...   Permission-aware search over notices, meetings, tickets, chat
 * (conversations and messages) and customers. Each group applies the SAME visibility rule as the
 * module's own list route, so search can never show a record the person could not open.
 */
import { Router, type IRouter, type Request } from "express";
import { roleRank } from "../lib/roles";
import { canOpenPage } from "../lib/access-control";
import { matchText, snippet } from "../lib/search-match";
import { searchMore } from "./search-more";
import { canViewConversation, meetingVisibleToMember, noticeVisibleToMember, records, type Stored } from "./operation";

const router: IRouter = Router();
const PER_GROUP = 5;

export type Item = { id: number; title: string; subtitle: string; href: string };
export type Group = { kind: string; label: string; items: Item[] };

export async function searchAll(q: string, me: Stored): Promise<Group[]> {
  const role = String(me.payload.role ?? "");
  const groups: Group[] = [];
  const add = (kind: string, label: string, items: Item[]) => { if (items.length) groups.push({ kind, label, items: items.slice(0, PER_GROUP) }); };

  const [notices, meetings, tickets, conversations] = await Promise.all([records("notice"), records("meeting"), records("ticket"), records("conversation")]);

  add("notice", "Notices", notices
    .filter((n) => noticeVisibleToMember(n.payload, me) && matchText(q, n.payload.title, n.payload.body))
    .map((n) => ({ id: n.id, title: String(n.payload.title ?? "Notice"), subtitle: snippet(n.payload.body, q), href: "/notices" })));

  const isStaff = ["superadmin", "super_admin", "admin"].includes(role);
  add("meeting", "Meetings", meetings
    .filter((m) => (isStaff || meetingVisibleToMember(m.payload, me)) && matchText(q, m.payload.title, m.payload.agenda, m.payload.notes))
    .map((m) => ({ id: m.id, title: String(m.payload.title ?? "Meeting"), subtitle: m.payload.scheduledAt ? new Date(String(m.payload.scheduledAt)).toLocaleString() : "", href: "/meetings" })));

  // Same as GET /support/tickets: every signed-in team member can list tickets.
  add("ticket", "Tickets", tickets
    .filter((t) => matchText(q, t.payload.subject, t.payload.sender, t.payload.dtReference, `#${t.id}`))
    .map((t) => ({ id: t.id, title: String(t.payload.subject ?? `Ticket #${t.id}`), subtitle: `${String(t.payload.dtReference ?? `#${t.id}`)} · ${String(t.payload.status ?? "open")}`, href: `/tickets?ticket=${t.id}` })));

  const visible = conversations.filter((c) => canViewConversation(c, me));
  const visibleIds = new Set(visible.map((c) => c.id));
  add("conversation", "Chats and groups", visible
    .filter((c) => matchText(q, c.payload.name))
    .map((c) => ({ id: c.id, title: String(c.payload.name ?? "Conversation"), subtitle: String(c.payload.kind ?? ""), href: "/chat" })));

  if (q.length >= 3 && visibleIds.size) {
    // Newest 3000 messages only (keeps the search fast); only inside conversations this person can see.
    const messages = (await records("chat-message")).slice(0, 3000);
    add("message", "Messages", messages
      .filter((m) => visibleIds.has(Number(m.payload.conversationId)) && matchText(q, m.payload.body))
      .map((m) => ({ id: m.id, title: snippet(m.payload.body, q, 80), subtitle: `${String(m.payload.senderName ?? "")}`, href: "/chat" })));
  }

  // Same as GET /customers: any team member except read-only accounts.
  if (role && role !== "read_only_member") {
    const customers = await records("portal-customer");
    add("customer", "Customers", customers
      .filter((c) => matchText(q, c.payload.name, c.payload.email, c.payload.company))
      .map((c) => ({ id: c.id, title: String(c.payload.name ?? "Customer"), subtitle: String(c.payload.email ?? c.payload.company ?? ""), href: "/customers" })));
  }

  // Tasks you own or created (management sees all), complaints and escalations the same way.
  const mgmt = roleRank(role) >= 1;
  const tasks = (await records("task")).filter((t) => (mgmt || Number(t.payload.ownerId) === me.id || Number(t.payload.createdById) === me.id) && matchText(q, t.payload.title, t.payload.notes, t.payload.ticketRef, t.payload.ownerName));
  add("task", "Tasks", tasks.map((t) => ({ id: t.id, title: String(t.payload.title ?? "Task"), subtitle: `${String(t.payload.status ?? "todo")} · ${String(t.payload.ownerName ?? "")}`, href: "/tasks" })));
  const complaints = (await records("complaint-ticket")).filter((c) => (mgmt || Number(c.payload.assigneeId) === me.id) && matchText(q, c.payload.subject, c.payload.ref, c.payload.requesterName, c.payload.company, c.payload.description));
  add("complaint", "Complaints", complaints.map((c) => ({ id: c.id, title: String(c.payload.subject ?? "Complaint"), subtitle: `${String(c.payload.ref ?? "")} · ${String(c.payload.status ?? "new")}`, href: "/complaints" })));
  const escs = (await records("noc-escalation")).filter((e) => (mgmt || Number(e.payload.fromId) === me.id || Number(e.payload.toId) === me.id) && matchText(q, e.payload.ticketRef, e.payload.subject, e.payload.reason, e.payload.fromName, e.payload.toName));
  add("escalation", "Escalations", escs.map((e) => ({ id: e.id, title: `${String(e.payload.ticketRef ?? "")} ${String(e.payload.subject ?? "")}`.trim(), subtitle: `${String(e.payload.fromName ?? "")} → ${String(e.payload.toName ?? "")} · ${String(e.payload.status ?? "")}`, href: "/escalations" })));

  // Alarms, incidents, changes, runbooks, knowledge base (role-checked inside). A failure here never breaks the rest.
  groups.push(...(await searchMore(q, me).catch(() => [])));

  // A page that is hidden / disabled / locked for this person must not leak its records through search either.
  // Each group's page is the path of its links ("/tickets?ticket=5" -> "/tickets").
  const isCloudAdmin = role === "superadmin";
  const open: Group[] = [];
  for (const g of groups) {
    const page = (g.items[0]?.href ?? "").split("?")[0] ?? "";
    if (page && (await canOpenPage(page, { isCloudAdmin, memberId: me.id }))) open.push(g);
  }
  return open;
}

router.get("/v1/search", async (req: Request, res): Promise<void> => {
  const me = (req as Request & { member?: Stored }).member;
  if (!me) { res.status(401).json({ error: "Unauthorized" }); return; }
  const q = String(req.query.q ?? "").trim().slice(0, 80);
  if (q.length < 2) { res.json({ q, groups: [] }); return; }
  res.json({ q, groups: await searchAll(q, me) });
});

export default router;
