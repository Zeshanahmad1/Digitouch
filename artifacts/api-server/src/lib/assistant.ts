/**
 * In-app assistant: understands short commands in English and Roman Urdu without any AI service,
 * so it always works. Pure (no database, no express) so it is unit-tested; routes/assistant.ts runs the data side.
 */
import { NOC_HELP } from "./assistant-noc";

export type Intent =
  | { kind: "help" }
  | { kind: "greet" }
  | { kind: "ticket"; ref: string }
  | { kind: "tickets"; filter: "mine" | "open" | "urgent" | "overdue" | "unassigned" }
  | { kind: "tasks"; filter: "mine" | "overdue" }
  | { kind: "escalations" }
  | { kind: "summary" }
  | { kind: "create_task"; title: string }
  | { kind: "navigate"; page: Page }
  | { kind: "search"; query: string }
  | { kind: "summarize"; ref: string }
  | { kind: "similar"; ref: string }
  | { kind: "draft_reply"; ref: string }
  | { kind: "handover" }
  | { kind: "oncall" }
  | { kind: "assign_ticket"; ref: string; who: string }
  | { kind: "set_priority"; ref: string; priority: "urgent" | "high" | "medium" | "low" }
  | { kind: "set_status"; ref: string; status: "resolved" | "open" }
  | { kind: "complete_task"; query: string }
  | { kind: "app_requests" }
  | { kind: "queue" }
  | { kind: "shortcuts" }
  | { kind: "newbie" }
  | { kind: "unknown" };

export type Page = { path: string; label: string };

const PAGES: Array<Page & { words: string[] }> = [
  { path: "/", label: "Live dashboard", words: ["dashboard", "home", "overview", "control room"] },
  { path: "/workspace", label: "My day", words: ["my day", "workspace", "aaj ka din"] },
  { path: "/tasks", label: "Tasks", words: ["tasks", "task", "todo", "to do", "kaam"] },
  { path: "/tickets", label: "Ticket Management", words: ["tickets", "ticket management", "ticket"] },
  { path: "/complaints", label: "Customer Complaints", words: ["complaints", "complaint", "shikayat"] },
  { path: "/escalations", label: "Escalations", words: ["escalations", "escalation", "escalate"] },
  { path: "/insights", label: "Insights", words: ["insights", "insight", "analytics", "trends", "report", "reports"] },
  { path: "/noc-operations", label: "NOC Operations", words: ["noc operations", "noc", "operations"] },
  { path: "/operations-center", label: "Cloud Operations", words: ["cloud operations", "operations center", "ops center", "devices", "integrations"] },
  { path: "/monitoring", label: "Monitoring", words: ["monitoring", "alarms", "health"] },
  { path: "/live-support", label: "Live support", words: ["live support", "support chat", "support"] },
  { path: "/chat", label: "Team chat", words: ["team chat", "chat", "messages"] },
  { path: "/notices", label: "Notice board", words: ["notices", "notice board", "notice"] },
  { path: "/meetings", label: "Meetings", words: ["meetings", "meeting", "calendar"] },
  { path: "/translator", label: "Translator", words: ["translator", "translate"] },
  { path: "/customers", label: "Customers", words: ["customers", "customer"] },
  { path: "/team", label: "NOC Personnel & Roles", words: ["personnel", "roles", "team members", "roster"] },
  { path: "/cloud-administrator", label: "Cloud Administrator", words: ["cloud administrator", "admin panel"] },
  { path: "/platform-owner", label: "Platform Owner", words: ["platform owner", "promote", "demote"] },
  { path: "/app-requests", label: "App Requests", words: ["app requests", "app request", "feature requests", "feature request", "new feature"] },
  { path: "/executive", label: "Executive dashboard", words: ["executive dashboard", "executive", "ceo dashboard"] },
  { path: "/executive-insights", label: "Executive Insights", words: ["executive insights", "daily brief", "customer health", "board report"] },
  { path: "/ceo-desk", label: "CEO Desk", words: ["ceo desk", "shared with me"] },
  { path: "/share-with-ceo", label: "Share with CEO", words: ["share with ceo", "tell the ceo", "ceo share"] },
  { path: "/settings", label: "Settings", words: ["settings", "setting"] },
  { path: "/profile", label: "My Profile", words: ["profile", "my profile"] },
  { path: "/training", label: "Training Library", words: ["training", "training library", "tutorial", "tutorials", "videos", "video", "learning"] },
  { path: "/support-hub", label: "Support Hub", words: ["support hub", "macros", "knowledge base", "csat"] },
  { path: "/network-guard", label: "Network Guard", words: ["network guard", "route watch", "ip protection", "gateways"] },
  { path: "/noc-playbook", label: "NOC Playbook", words: ["noc playbook", "playbook", "runbook", "runbooks", "planned work", "change log", "maintenance window"] },
  { path: "/ops-insights", label: "Ops Insights", words: ["ops insights", "workload", "route quality", "weekly report", "audit trail", "backup check"] },
  { path: "/live-sources", label: "Live Monitoring", words: ["live monitoring", "live sources", "alarm feed"] },
  { path: "/billing-routing", label: "Billing & Routing", words: ["billing", "billing and routing", "routing", "carrier rates"] },
  { path: "/my-calendar", label: "My Calendar", words: ["my calendar", "calendar"] },
  { path: "/my-connections", label: "My Connections", words: ["my connections", "connections"] },
  { path: "/noc-setup", label: "NOC Setup", words: ["noc setup"] },
  { path: "/advanced-tools", label: "Integrations", words: ["integrations", "advanced tools"] },
  { path: "/connections-admin", label: "Connections & Activity", words: ["connections and activity", "activity log"] },
  { path: "/databases", label: "Database manager", words: ["database manager", "databases", "database"] },
  { path: "/duplicates", label: "Duplicate Engine", words: ["duplicate engine", "duplicates", "duplicate"] },
  { path: "/customer-mail", label: "Customer Mail", words: ["customer mail", "mailbox", "email setup"] },
];

/** Keyboard "go to" shortcuts (press G, then the letter). Mirrors the list in the web app (src/lib/go-shortcuts.ts). */
export const GO_SHORTCUTS: Array<{ key: string; path: string; label: string }> = [
  { key: "D", path: "/", label: "Live dashboard" }, { key: "X", path: "/executive", label: "Executive dashboard" },
  { key: "T", path: "/tickets", label: "Ticket Management" }, { key: "C", path: "/complaints", label: "Customer Complaints" },
  { key: "E", path: "/escalations", label: "Escalations" }, { key: "S", path: "/support-hub", label: "Support Hub" },
  { key: "O", path: "/noc-operations", label: "NOC Operations" }, { key: "V", path: "/live-sources", label: "Live Monitoring" },
  { key: "Z", path: "/network-guard", label: "Network Guard" }, { key: "P", path: "/noc-playbook", label: "NOC Playbook" },
  { key: "I", path: "/ops-insights", label: "Ops Insights" }, { key: "B", path: "/billing-routing", label: "Billing & Routing" },
  { key: "U", path: "/customers", label: "Customers" }, { key: "H", path: "/chat", label: "Team chat" },
  { key: "N", path: "/notices", label: "Notice board" }, { key: "M", path: "/meetings", label: "Meetings" },
  { key: "R", path: "/translator", label: "Translator" }, { key: "W", path: "/workspace", label: "My Workspace" },
  { key: "K", path: "/tasks", label: "Tasks" }, { key: "L", path: "/training", label: "Training Library" },
  { key: "A", path: "/app-requests", label: "App Requests" }, { key: "F", path: "/profile", label: "My Profile" },
  { key: "Y", path: "/settings", label: "Settings" },
];
export const shortcutFor = (path: string): string => GO_SHORTCUTS.find((g) => g.path === path)?.key ?? "";

export const SHORTCUTS_TEXT = [
  "Keyboard shortcuts:",
  "• Ctrl/⌘ + K: jump to any page by name",
  "• G, then a letter: jump to a sidebar page (after G a panel shows the letters you can use)",
  "• ?: show the full shortcut list · Esc: close a window",
  GO_SHORTCUTS.map((g) => `${g.key} ${g.label}`).join(" · "),
  "Only pages your role can open will work.",
].join("\n");

export const NEWBIE_TEXT = [
  "Welcome! A quick start:",
  "1. Open My Workspace (G, then W) for your day, tasks and calendar.",
  "2. Open Tickets (G, then T) to see what is assigned to you; Escalations (G, then E) if something is waiting.",
  "3. Press G to see the jump letters, or Ctrl/⌘ + K to search any page. ? shows all shortcuts.",
  "4. Watch the Training Library (G, then L): videos on one tab, PDFs, notes and news on the other.",
  "5. Ask me any time: “my tickets”, “find acme”, “where is billing”, “handover note”, or “help”.",
].join("\n");

/** A one-paragraph map of the app for the AI, so it can answer “where is …?” questions with the right page and shortcut. */
export function appMap(): string {
  return PAGES.map((p) => `${p.label} (${p.path}${shortcutFor(p.path) ? `, G then ${shortcutFor(p.path)}` : ""})`).join("; ");
}

const norm = (s: string) => String(s ?? "").toLowerCase().replace(/[^\p{L}\p{N}#\-:\s]/gu, " ").replace(/\s+/g, " ").trim();
const has = (t: string, ...w: string[]) => w.some((x) => new RegExp(`(^|\\s)${x}(\\s|$)`).test(t));

export function resolvePage(name: string): Page | null {
  const n = norm(name).replace(/^(the|my|page|tab)\s+/, "").replace(/\s+(page|tab|kholo|dikhao)$/, "").trim();
  if (!n) return null;
  let best: { page: Page; score: number } | null = null;
  for (const p of PAGES) {
    for (const w of p.words) {
      const score = n === w ? 100 + w.length : n.includes(w) || w.includes(n) ? w.length : 0;
      if (score > (best?.score ?? 0)) best = { page: { path: p.path, label: p.label }, score };
    }
  }
  return best?.page ?? null;
}

const REF = /\b(DTT-?\d{6})\b|\b([A-Z]{2,5}-\d{3,})\b/i;

export function parseIntent(message: string): Intent {
  const raw = String(message ?? "").trim().slice(0, 500);
  const t = norm(raw);
  if (!t) return { kind: "help" };

  // search: "find vendor", "search link down", "dhundo acme", "kahan hai acme"
  const find = raw.match(/^\s*(?:find|search(?: for)?|look up|dhundo|dhoond|talash)\s+(.{2,80})$/i);
  if (find) return { kind: "search", query: find[1].trim() };

  // create a task: "task: call vendor", "task banao: call vendor", "remind me to call vendor"
  const create = raw.match(/^\s*(?:(?:create|add|new|make)\s+)?(?:task|reminder)\s*(?:banao|bana do|add|create)?\s*[:\-]\s*(.{3,160})$/i)
    ?? raw.match(/^\s*(?:task|reminder)\s+(?:banao|bana do|add karo|create)\s+(.{3,160})$/i)
    ?? raw.match(/^\s*remind me to\s+(.{3,160})$/i);
  if (create) return { kind: "create_task", title: create[1].trim().replace(/\s+/g, " ") };

  // App Requests and the new-complaint queue (read-only answers)
  if (/^(?:show |list |my |pending |check )?(?:app|feature) requests?(?: status)?\s*$/i.test(raw)) return { kind: "app_requests" };
  if (/^(?:show |check )?(?:new|unrouted|unassigned|waiting|pending)\s+(?:complaints?|portal(?: complaints?)?|queue)\s*$|^queue\s*$/i.test(raw)) return { kind: "queue" };

  const ref = raw.match(REF);
  const refOf = () => (ref ? (ref[1] ?? ref[2]).toUpperCase().replace(/^DTT(\d)/, "DTT-$1") : "");
  // actions that change data (the server asks for a Yes before doing any of them)
  const asg = raw.match(/\bassign\s+\S*?(?:DTT-?\d{6}|[A-Z]{2,5}-\d{3,})\s+(?:to\s+)?(.{2,60})$/i);
  if (ref && asg) return { kind: "assign_ticket", ref: refOf(), who: asg[1].trim() };
  const pri = ref && /\bpriority\b/i.test(raw) ? raw.match(/\b(urgent|high|medium|low)\b/i) : null;
  if (ref && pri) return { kind: "set_priority", ref: refOf(), priority: pri[1].toLowerCase() as never };
  if (ref && /\b(resolve|resolved|close|closed|solve|solved)\b/i.test(raw)) return { kind: "set_status", ref: refOf(), status: "resolved" };
  if (ref && /\b(reopen|re-open|open again|dobara open)\b/i.test(raw)) return { kind: "set_status", ref: refOf(), status: "open" };
  const done = raw.match(/^\s*(?:mark\s+(?:task\s+)?)?(?:done|complete|finish|finished)\s*[: ]\s*(.{3,100})$/i) ?? raw.match(/^\s*mark\s+(.{3,100}?)\s+(?:as\s+)?done$/i);
  if (done) return { kind: "complete_task", query: done[1].trim() };
  if (ref && /\b(summari[sz]e|summary|khulasa|explain)\b/i.test(raw)) return { kind: "summarize", ref: refOf() };
  if (ref && /\b(similar|milta julta|milte julte|same issue|seen before|pehle)\b/i.test(raw)) return { kind: "similar", ref: refOf() };
  if (ref && /\b(draft|reply|jawab|respond)\b/i.test(raw)) return { kind: "draft_reply", ref: refOf() };
  if (/^(?:write |make |banao )?(?:a )?(?:shift )?hand ?over(?: note| draft)?\b/i.test(t)) return { kind: "handover" };
  if (/\b(who is|who's|kaun)\b.*\b(on ?duty|on ?call|duty par)\b|^(on ?duty|on ?call)\b/i.test(t)) return { kind: "oncall" };

  if (ref) return { kind: "ticket", ref: (ref[1] ?? ref[2]).toUpperCase().replace(/^DTT(\d)/, "DTT-$1") };

  const where = t.match(/^(?:where is|where s|where can i find|where do i find|kahan hai|kidhar hai)\s+(.+)$/) ?? t.match(/^(.+?)\s+(?:kahan hai|kidhar hai|kahan milega)$/);
  if (where) {
    const page = resolvePage(where[1]);
    if (page) return { kind: "navigate", page };
  }

  const go = t.match(/^(?:open|go to|goto|show me|take me to|jao|kholo|khol do|dikhao)\s+(.+)$/) ?? t.match(/^(.+?)\s+(?:kholo|khol do|page)$/);
  if (go) {
    const page = resolvePage(go[1]);
    if (page) return { kind: "navigate", page };
  }

  if (has(t, "shortcut", "shortcuts", "hotkey", "hotkeys") || /\bkeyboard\b|\bjump (?:keys?|fast)\b|\bkaise jump\b/.test(t)) return { kind: "shortcuts" };
  if (/\b(?:i am new|i m new|im new|new here|new agent|new user|naya hu|nayi hu|naya agent|getting started|get started|start here|where (?:do|should) i start|kahan se shuru|shuru kahan)\b/.test(t)) return { kind: "newbie" };
  if (has(t, "escalation", "escalations", "escalated")) return { kind: "escalations" };
  if (has(t, "help", "madad", "commands") || /what can you|kya kar sakte|kya kar sakti/.test(t)) return { kind: "help" };
  if (has(t, "summary", "overview", "status", "report", "today", "aaj", "update")) return { kind: "summary" };
  if (has(t, "task", "tasks", "todo", "kaam", "kaam")) return { kind: "tasks", filter: has(t, "overdue", "late", "pending") ? "overdue" : "mine" };
  if (has(t, "ticket", "tickets", "complaint", "complaints", "case", "cases")) {
    if (has(t, "overdue", "late", "breached", "sla", "breach")) return { kind: "tickets", filter: "overdue" };
    if (has(t, "urgent", "high", "critical", "p1")) return { kind: "tickets", filter: "urgent" };
    if (has(t, "unassigned", "free", "koi nahi")) return { kind: "tickets", filter: "unassigned" };
    if (has(t, "my", "mine", "mere", "meray", "mera")) return { kind: "tickets", filter: "mine" };
    return { kind: "tickets", filter: "open" };
  }
  if (/^(hi|hello|hey|salam|assalam|aoa|good (morning|evening))\b/.test(t)) return { kind: "greet" };
  if (has(t, "training", "tutorial", "tutorials", "videos", "video")) return { kind: "navigate", page: { path: "/training", label: "Training Library" } };
  return { kind: "unknown" };
}

export const HELP_TEXT = [
  "I can help with:",
  "• “my tickets”, “urgent tickets”, “overdue tickets”, “unassigned tickets”",
  "• “DTT-123456” to look up one ticket",
  "• “my tasks”, “overdue tasks”, or “task: call the vendor” to create one",
  "• “escalations waiting”, “today summary”",
  "• “find acme” or “search link down” searches tickets, tasks, chats and more",
  "• “summarize DTT-123456”, “similar to DTT-123456”, “draft reply DTT-123456”",
  "• Changes (I ask Yes/No first): “assign DTT-123456 to Sara”, “set DTT-123456 priority urgent”, “resolve DTT-123456”, “reopen DTT-123456”, “done: call the vendor”",
  "• “app requests” shows new-feature requests and their approval status; “new complaints” shows what is waiting in the queue",
  "• “handover note” builds a shift handover, “who is on duty” lists the people on shift",
  "• “open tickets page”, “go to monitoring”, “where is billing” to jump to a page (I also tell you its keyboard shortcut)",
  "• “keyboard shortcuts” lists the G-then-letter jump keys; “I am new here” gives a quick start",
  "• “training” opens the Training Library (videos, PDFs, notes and news)",
  ...NOC_HELP,
  "Roman Urdu works too (for example “mere tickets”, “task banao: vendor ko call”).",
].join("\n");

export const SUGGESTIONS = ["I am new here", "Keyboard shortcuts", "Open training", "New complaints", "App requests", "Who is on duty", "Handover note", "Today summary", "My tickets", "Overdue tickets", "My tasks", "Escalations waiting", "Help"];

export type TicketLine = { ref: string; subject: string; priority: string; status: string; dueAt?: string | null; assigneeName?: string | null };

const PR: Record<string, number> = { urgent: 0, critical: 0, high: 1, medium: 2, low: 3 };
export function sortTickets<T extends { priority: string; dueAt?: string | null }>(list: T[]): T[] {
  return [...list].sort((a, b) =>
    (PR[String(a.priority).toLowerCase()] ?? 2) - (PR[String(b.priority).toLowerCase()] ?? 2) ||
    (a.dueAt ? Date.parse(a.dueAt) : Infinity) - (b.dueAt ? Date.parse(b.dueAt) : Infinity));
}

export function formatTickets(title: string, list: TicketLine[], total: number, max = 8): string {
  if (!total) return `${title}: none. 🎉`;
  const lines = list.slice(0, max).map((t) => `• ${t.ref} · ${t.subject.slice(0, 70)} (${t.priority}, ${t.status}${t.assigneeName ? `, ${t.assigneeName}` : ""})`);
  return `${title}: ${total}\n${lines.join("\n")}${total > max ? `\n…and ${total - max} more.` : ""}`;
}

export function isOverdue(dueAt: string | null | undefined, open: boolean, now: number): boolean {
  return Boolean(open && dueAt && Date.parse(dueAt) < now);
}

/** A small in-memory limiter: at most `limit` calls per `windowMs` per key. */
export function makeLimiter(limit: number, windowMs: number) {
  const hits = new Map<number, number[]>();
  return (key: number, now = Date.now()): boolean => {
    const recent = (hits.get(key) ?? []).filter((x) => now - x < windowMs);
    if (recent.length >= limit) { hits.set(key, recent); return false; }
    recent.push(now);
    hits.set(key, recent);
    return true;
  };
}

const STOP = new Set("the a an and or of to in on for is are was were be been it this that with from at by as not no we you i my our your please hi hello dear regards thanks thank re fw fwd ticket issue problem hai hain ka ki ke ko se mein par nahi".split(" "));
export const wordsOf = (text: string): Set<string> =>
  new Set(String(text ?? "").toLowerCase().split(/[^\p{L}\p{N}]+/u).filter((w) => w.length > 2 && !STOP.has(w) && !/^\d+$/.test(w)));

/** Jaccard overlap of the meaningful words: 0 (nothing shared) to 1 (identical). */
export function similarity(a: string, b: string): number {
  const A = wordsOf(a), B = wordsOf(b);
  if (!A.size || !B.size) return 0;
  let shared = 0;
  for (const w of A) if (B.has(w)) shared += 1;
  return shared / (A.size + B.size - shared);
}

export function rankSimilar<T extends { ref: string; text: string }>(target: { ref: string; text: string }, others: T[], limit = 5, min = 0.15): Array<T & { score: number }> {
  return others
    .filter((o) => o.ref !== target.ref)
    .map((o) => ({ ...o, score: similarity(target.text, o.text) }))
    .filter((o) => o.score >= min)
    .sort((a, b) => b.score - a.score)
    .slice(0, limit);
}

/** A plain reply the agent can edit, used when no AI key is set. */
export function draftReplyFallback(t: { ref: string; requesterName?: string; subject: string }, agentName: string): string {
  const who = (t.requesterName ?? "").trim().split(" ")[0] || "there";
  return `Hello ${who},\n\nThank you for contacting us about “${t.subject.slice(0, 90)}” (ref ${t.ref}). We are looking into it now and will update you as soon as we have more information.\n\nKind regards,\n${agentName || "Support team"}`;
}

export type Person = { id: number; name: string };
/** Finds one person by name: exact full name, else a unique first-name or partial match. "ambiguous" when several fit. */
export function findMember(query: string, people: Person[]): Person | "ambiguous" | null {
  const q = String(query ?? "").toLowerCase().replace(/\s+/g, " ").trim();
  if (!q) return null;
  const nm = (p: Person) => p.name.toLowerCase().replace(/\s+/g, " ").trim();
  const exact = people.filter((p) => nm(p) === q);
  if (exact.length === 1) return exact[0];
  const first = people.filter((p) => nm(p).split(" ")[0] === q);
  if (first.length === 1) return first[0];
  const part = people.filter((p) => nm(p).includes(q));
  if (part.length === 1) return part[0];
  return first.length > 1 || part.length > 1 ? "ambiguous" : null;
}

/** Last few chat turns, cleaned, for the AI's context. */
export function trimHistory(raw: unknown, max = 6): Array<{ from: "me" | "bot"; text: string }> {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter((m) => m && (m.from === "me" || m.from === "bot") && typeof m.text === "string")
    .slice(-max)
    .map((m) => ({ from: m.from as "me" | "bot", text: String(m.text).slice(0, 400) }));
}
