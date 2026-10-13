/**
 * GET /api/v1/search?q=...   Permission-aware search over notices, meetings, tickets, chat
 * (conversations and messages) and customers. Each group applies the SAME visibility rule as the
 * module's own list route, so search can never show a record the person could not open.
 */
import { Router, type IRouter, type Request } from "express";
import { matchText, snippet } from "../lib/search-match";
import { canViewConversation, meetingVisibleToMember, noticeVisibleToMember, records, type Stored } from "./operation";

const router: IRouter = Router();
const PER_GROUP = 5;

type Item = { id: number; title: string; subtitle: string; href: string };
type Group = { kind: string; label: string; items: Item[] };

router.get("/v1/search", async (req: Request, res): Promise<void> => {
  const me = (req as Request & { member?: Stored }).member;
  if (!me) { res.status(401).json({ error: "Unauthorized" }); return; }
  const q = String(req.query.q ?? "").trim().slice(0, 80);
  if (q.length < 2) { res.json({ q, groups: [] }); return; }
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

  res.json({ q, groups });
});

export default router;
