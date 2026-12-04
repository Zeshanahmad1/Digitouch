/**
 * In-app assistant. POST /assistant/ask { message, history?, useWebSearch?, deep? } -> { reply, engine, model, sources?, searchQueries?, action?, confirm?, suggestions? }
 * Commands are understood by lib/assistant.ts (no AI needed). Conversational or web-grounded questions use
 * Google Gemini (@google/genai) with optional Google Search Grounding, or free web search when toggled.
 */
import { Router, type IRouter, type Request } from "express";
import { create, one, records, update, type Stored } from "./operation";
import { ENTITY, adapt, getAgents, logEvent, overrideTicket, rows, saveRow, type Kind } from "../lib/noc-engine";
import { buildHandoverDraft } from "../lib/handover-summary";
import { askAssistantLLM, askAssistantWithGeminiDetailed, llmEnabled, meetingAiModel } from "../lib/meeting-ai-llm";
import { isGeminiConfigured } from "../lib/gemini";
import { askWeb, webSearchEnabled, webSearchMode } from "../lib/web-search";
import { roleRank } from "../lib/roles";
import { TASK_ENTITY, buildTask, taskState, type TaskData } from "../lib/tasks";
import { publish } from "../lib/realtime";
import { searchAll } from "./search";
import { answerNoc } from "./assistant-noc";
import { NOC_SUGGESTIONS, parseNocIntent } from "../lib/assistant-noc";
import { buildInsights } from "../lib/insights";
import { findMember, trimHistory, draftReplyFallback, rankSimilar, HELP_TEXT, NEWBIE_TEXT, SHORTCUTS_TEXT, SUGGESTIONS, appMap, shortcutFor, formatTickets, isOverdue, makeLimiter, parseIntent, sortTickets, type TicketLine } from "../lib/assistant";

const router: IRouter = Router();
const clean = (v: unknown) => String(v ?? "").trim();
const memberOf = (req: Request) => (req as Request & { member?: Stored }).member;
const allowed = makeLimiter(30, 60_000);
const allowedLlm = makeLimiter(12, 60_000);

async function myTickets(memberId: number | null, mgmt: boolean) {
  const out: Array<TicketLine & { open: boolean; assigneeId: number | null; ticketKind: Kind }> = [];
  for (const kind of ["ticket", "complaint"] as Kind[]) {
    for (const r of await rows(ENTITY[kind])) {
      const t = adapt(kind, r);
      if (!t.open) continue;
      if (!mgmt && t.assigneeId !== memberId) continue;
      out.push({ ref: t.ref, subject: t.subject, priority: t.priority, status: t.status, dueAt: t.dueAt, assigneeName: t.assigneeName, open: t.open, assigneeId: t.assigneeId, ticketKind: kind });
    }
  }
  return out;
}

async function lookup(ref: string, memberId: number, mgmt: boolean) {
  for (const kind of ["ticket", "complaint"] as Kind[]) {
    for (const r of await rows(ENTITY[kind])) {
      const t = adapt(kind, r);
      if (t.ref.toUpperCase() !== ref) continue;
      return !mgmt && t.assigneeId !== memberId ? ({ denied: true } as const) : ({ t } as const);
    }
  }
  return null;
}

type Confirm =
  | { op: "assign"; kind: Kind; id: number; ref: string; agentId: number; agentName: string }
  | { op: "priority"; kind: Kind; id: number; ref: string; priority: string }
  | { op: "status"; kind: Kind; id: number; ref: string; status: "resolved" | "open" }
  | { op: "task_done"; taskId: number; title: string };

async function findRow(ref: string) {
  for (const kind of ["ticket", "complaint"] as Kind[]) for (const r of await rows(ENTITY[kind])) { const t = adapt(kind, r); if (t.ref.toUpperCase() === ref) return { kind, row: r, t }; }
  return null;
}

/** Checks the request is allowed and turns it into a Yes/No question. Nothing changes here. */
async function prepare(intent: ReturnType<typeof parseIntent>, m: Stored, mgmt: boolean): Promise<{ text: string; confirm: Confirm } | { error: string }> {
  if (clean(m.payload.role) === "read_only_member") return { error: "Read-only members cannot change anything." };
  if (intent.kind === "complete_task") {
    const q = intent.query.toLowerCase();
    const mine = (await records(TASK_ENTITY)).filter((s) => Number(s.payload.ownerId) === m.id && s.payload.status !== "done" && clean(s.payload.title).toLowerCase().includes(q));
    if (!mine.length) return { error: `I found no open task of yours matching “${intent.query}”.` };
    if (mine.length > 1) return { error: `${mine.length} tasks match “${intent.query}”. Be more specific:\n${mine.slice(0, 5).map((s) => `• ${clean(s.payload.title)}`).join("\n")}` };
    if (clean(mine[0].payload.repeat) && clean(mine[0].payload.repeat) !== "none") return { error: "That task repeats. Finish it on the Tasks page so the next one is created." };
    return { text: `Mark “${clean(mine[0].payload.title)}” as done?`, confirm: { op: "task_done", taskId: mine[0].id, title: clean(mine[0].payload.title) } };
  }
  if (intent.kind !== "assign_ticket" && intent.kind !== "set_priority" && intent.kind !== "set_status") return { error: "Not an action." };
  const f = await findRow(intent.ref);
  if (!f) return { error: `I could not find ${intent.ref}.` };
  if (intent.kind === "set_status") {
    if (!mgmt && f.t.assigneeId !== m.id) return { error: `Only the assignee or management can change ${f.t.ref}.` };
    return { text: `${intent.status === "resolved" ? "Resolve" : "Reopen"} ${f.t.ref} (“${f.t.subject.slice(0, 60)}”)?`, confirm: { op: "status", kind: f.kind, id: f.row.id, ref: f.t.ref, status: intent.status } };
  }
  if (!mgmt) return { error: "Only management can assign tickets or change their priority." };
  if (intent.kind === "set_priority") return { text: `Change ${f.t.ref} priority from ${f.t.priority} to ${intent.priority}?`, confirm: { op: "priority", kind: f.kind, id: f.row.id, ref: f.t.ref, priority: intent.priority } };
  const people = (await getAgents()).filter((a) => a.active).map((a) => ({ id: a.id, name: a.name }));
  const who = findMember(intent.who, people);
  if (who === "ambiguous") return { error: `More than one person matches “${intent.who}”. Use the full name.` };
  if (!who) return { error: `I found nobody called “${intent.who}”.` };
  return { text: `Assign ${f.t.ref} to ${who.name}?`, confirm: { op: "assign", kind: f.kind, id: f.row.id, ref: f.t.ref, agentId: who.id, agentName: who.name } };
}

async function execute(c: Confirm, m: Stored, mgmt: boolean): Promise<string> {
  const by = clean(m.payload.name) || "Assistant";
  if (c.op === "task_done") {
    const cur = await one(TASK_ENTITY, c.taskId);
    if (!cur || Number(cur.payload.ownerId) !== m.id) throw new Error("Task not found.");
    const built = buildTask({ status: "done" }, cur.payload as unknown as TaskData, { id: m.id, name: by }, Date.now());
    if (!built.ok) throw new Error(built.error);
    await update(TASK_ENTITY, c.taskId, built.value as never);
    publish({ type: "tasks-changed" });
    return `Done: “${c.title}”.`;
  }
  const f = await findRow(c.ref);
  if (!f || f.row.id !== c.id) throw new Error("Ticket not found.");
  if (c.op === "status") {
    if (!mgmt && f.t.assigneeId !== m.id) throw new Error("Only the assignee or management can change this ticket.");
    const resolved = c.status === "resolved";
    const payload = f.kind === "ticket" ? { ...f.row.payload, managementStatus: resolved ? "Resolved" : "Open", status: resolved ? "resolved" : "open" } : { ...f.row.payload, status: resolved ? "resolved" : "open" };
    await saveRow(f.kind === "ticket" ? "ticket" : "complaint-ticket", f.row.id, payload);
    await logEvent(f.kind, f.row.id, "Status changed", by, `via Assistant -> ${resolved ? "Resolved" : "Open"}`);
    publish({ type: "tickets-changed", reason: "assistant" });
    return `${c.ref} is now ${resolved ? "resolved" : "open"}.`;
  }
  if (!mgmt) throw new Error("Only management can do this.");
  if (c.op === "priority") { await overrideTicket(f.kind, f.row.id, { priority: c.priority }, by); publish({ type: "tickets-changed", reason: "assistant" }); return `${c.ref} priority is now ${c.priority}.`; }
  await overrideTicket(f.kind, f.row.id, { agentId: c.agentId }, by);
  publish({ type: "tickets-changed", reason: "assistant" });
  return `${c.ref} is assigned to ${c.agentName}.`;
}

router.get("/assistant/status", (req, res) => {
  if (!memberOf(req)) return void res.status(401).json({ error: "Sign in required." });
  res.json({
    llmEnabled: llmEnabled(),
    geminiEnabled: isGeminiConfigured(),
    webSearchEnabled: webSearchEnabled(),
    webSearchMode: webSearchMode(),
    model: meetingAiModel(),
  });
});

router.post("/assistant/confirm", async (req, res) => {
  const m = memberOf(req);
  if (!m) return void res.status(401).json({ error: "Sign in required." });
  if (!allowed(m.id)) return void res.status(429).json({ error: "Too many messages. Wait a moment." });
  const c = (req.body as { confirm?: Confirm })?.confirm;
  if (!c || !["assign", "priority", "status", "task_done"].includes((c as { op?: string }).op ?? "")) return void res.status(400).json({ error: "Nothing to confirm." });
  try {
    const mgmt = roleRank(clean(m.payload.role) || "member") >= 1;
    if (clean(m.payload.role) === "read_only_member") return void res.status(403).json({ error: "Read-only members cannot change anything." });
    res.json({ reply: await execute(c, m, mgmt), engine: "noc", suggestions: SUGGESTIONS });
  } catch (e) {
    res.status(400).json({ error: e instanceof Error ? e.message : "Could not do that." });
  }
});

router.post("/assistant/ask", async (req, res) => {
  const m = memberOf(req);
  if (!m) return void res.status(401).json({ error: "Sign in required." });
  if (!allowed(m.id)) return void res.status(429).json({ error: "Too many messages. Wait a moment." });
  const body = (req.body ?? {}) as { message?: unknown; history?: unknown; useWebSearch?: unknown; deep?: unknown };
  const message = clean(body.message).slice(0, 600);
  const useWebSearch = Boolean(body.useWebSearch);
  const deep = Boolean(body.deep);
  const role = clean(m.payload.role) || "member";
  const mgmt = roleRank(role) >= 1;
  const now = Date.now();
  const intent = parseIntent(message);
  const reply = (text: string, extra: Record<string, unknown> = {}) =>
    res.json({
      reply: text,
      engine: "noc",
      suggestions: [...new Set(["NOC status", "My tickets", "Alarms", "Incidents", ...SUGGESTIONS, ...NOC_SUGGESTIONS])],
      ...extra,
    });

  try {
    // If user explicitly toggled Web Search grounding inside the assistant, route directly to Gemini Google Search / free web search unless it's a destructive action
    if (!useWebSearch) {
      // NOC questions (alarms, incidents, changes, SLA risk, status board): read-only, free, instant.
      const noc = parseNocIntent(message);
      if (noc) {
        const answer = await answerNoc(noc, { id: m.id, role }, mgmt, now);
        return reply(answer.text, answer.action ? { action: answer.action } : {});
      }
    }

    if (!useWebSearch || ["assign_ticket", "set_priority", "set_status", "complete_task", "ticket", "tickets", "tasks", "escalations", "app_requests", "queue", "create_task"].includes(intent.kind)) {
      switch (intent.kind) {
        case "help": return reply(HELP_TEXT);
        case "greet": return reply(`Hello ${clean(m.payload.name).split(" ")[0] || ""}! Ask me about tickets, NOC alarms, shift handovers, or toggle Google Search for live telecom/technical answers.`);
        case "shortcuts": return reply(SHORTCUTS_TEXT);
        case "newbie": return reply(NEWBIE_TEXT);
        case "navigate": return reply(`Opening ${intent.page.label}…${shortcutFor(intent.page.path) ? ` (shortcut: G, then ${shortcutFor(intent.page.path)})` : ""}`, { action: { type: "navigate", path: intent.page.path } });
        case "assign_ticket":
        case "set_priority":
        case "set_status":
        case "complete_task": {
          const p = await prepare(intent, m, mgmt);
          return "error" in p ? reply(p.error) : reply(p.text, { confirm: p.confirm });
        }
        case "search": {
          const groups = await searchAll(intent.query, m);
          if (!groups.length) return reply(`Nothing found in workspace records for “${intent.query}”.`);
          const lines = groups.flatMap((g) => g.items.slice(0, 3).map((i) => `• [${g.label}] ${i.title.slice(0, 70)}`)).slice(0, 10);
          const first = groups[0].items[0];
          return reply(`Results for “${intent.query}”:\n${lines.join("\n")}`, { action: { type: "navigate", path: first.href, label: `Open ${groups[0].label}` } });
        }
        case "summarize":
        case "draft_reply": {
          const found = await lookup(intent.ref, m.id, mgmt);
          if (!found) return reply(`I could not find ${intent.ref}.`);
          if ("denied" in found) return reply(`${intent.ref} is not assigned to you.`);
          const t = found.t;
          const facts = `${t.ref} · ${t.subject}\nPriority ${t.priority}, status ${t.status}, assigned to ${t.assigneeName ?? "nobody"}, requester ${t.requesterName || "unknown"}${t.company ? ` (${t.company})` : ""}.${t.dueAt ? ` Due ${new Date(t.dueAt).toLocaleString()}.` : ""}`;
          const agent = clean(m.payload.name);
          if (intent.kind === "draft_reply") {
            const ai = llmEnabled() && allowedLlm(m.id) ? await askAssistantLLM(`Write a short, polite reply (3-5 sentences) from support agent ${agent} to the customer about this ticket. Do not promise a fix time. Output only the reply text.`, `${facts}\nCustomer message: ${t.body.slice(0, 1200)}`) : null;
            return reply(`Draft reply (edit before sending):\n\n${ai ?? draftReplyFallback(t, agent)}`, {
              engine: ai ? "gemini" : "noc",
              model: ai ? meetingAiModel() : undefined,
              action: { type: "navigate", path: t.kind === "ticket" ? "/tickets" : "/complaints", label: "Open ticket" },
            });
          }
          const ai = llmEnabled() && allowedLlm(m.id) ? await askAssistantLLM("Summarize this support ticket in 3 short lines: the problem, what is known, and the suggested next step.", `${facts}\nCustomer message: ${t.body.slice(0, 1500)}`) : null;
          return reply(ai ? `${facts}\n\n${ai}` : `${facts}\n\n${t.body ? t.body.replace(/\s+/g, " ").slice(0, 300) + (t.body.length > 300 ? "…" : "") : "No message body."}`, {
            engine: ai ? "gemini" : "noc",
            model: ai ? meetingAiModel() : undefined,
          });
        }
        case "similar": {
          const found = await lookup(intent.ref, m.id, mgmt);
          if (!found) return reply(`I could not find ${intent.ref}.`);
          if ("denied" in found) return reply(`${intent.ref} is not assigned to you.`);
          const pool: Array<{ ref: string; text: string; subject: string; status: string }> = [];
          for (const kind of ["ticket", "complaint"] as Kind[]) for (const r of await rows(ENTITY[kind])) { const x = adapt(kind, r); pool.push({ ref: x.ref, text: `${x.subject} ${x.category} ${x.body.slice(0, 300)}`, subject: x.subject, status: x.status }); }
          const hits = rankSimilar({ ref: found.t.ref, text: `${found.t.subject} ${found.t.category} ${found.t.body.slice(0, 300)}` }, pool, 5);
          return reply(hits.length ? `Tickets like ${found.t.ref}:\n${hits.map((h) => `• ${h.ref} · ${h.subject.slice(0, 60)} (${h.status}, ${Math.round(h.score * 100)}% match)`).join("\n")}` : `Nothing similar to ${found.t.ref} found.`);
        }
        case "handover": {
          const [tickets, alarms, convs] = await Promise.all([records("ticket"), records("noc-alarm"), records("conversation")]);
          const draft = buildHandoverDraft({
            shiftLabel: new Date().toISOString().slice(0, 16).replace("T", " "),
            tickets: tickets.map((t) => ({ id: t.id, subject: clean(t.payload.subject), status: clean(t.payload.status) || "open", priority: clean(t.payload.priority) || "medium" })),
            alarms: alarms.map((a) => ({ status: clean(a.payload.status), severity: clean(a.payload.severity), host: clean(a.payload.host), summary: clean(a.payload.summary) })),
            channels: convs.filter((c) => c.payload.incident).map((c) => ({ name: clean(c.payload.name), open: true })),
          });
          return reply(draft.text, { action: { type: "navigate", path: "/handover", label: "Sign off a handover" } });
        }
        case "oncall": {
          const on = (await getAgents()).filter((a) => a.active && a.onDuty === true);
          return reply(on.length ? `On duty now (${on.length}):\n${on.slice(0, 12).map((a) => `• ${a.name}${a.designation ? ` — ${a.designation}` : ""}`).join("\n")}` : "Nobody is marked on duty right now. Check the Shifts roster.");
        }
        case "create_task": {
          if (role === "read_only_member") return reply("Read-only members cannot create tasks.");
          const built = buildTask({ title: intent.title }, undefined, { id: m.id, name: clean(m.payload.name) || "User" }, now);
          if (!built.ok) return reply(built.error);
          built.value.ownerName = clean(m.payload.name) || "User";
          await create(TASK_ENTITY, built.value as never);
          publish({ type: "tasks-changed" });
          return reply(`Task created: “${built.value.title}”.`, { action: { type: "navigate", path: "/tasks", label: "Open Tasks" } });
        }
        case "ticket": {
          for (const kind of ["ticket", "complaint"] as Kind[]) {
            for (const r of await rows(ENTITY[kind])) {
              const t = adapt(kind, r);
              if (t.ref.toUpperCase() !== intent.ref) continue;
              if (!mgmt && t.assigneeId !== m.id) return reply(`${t.ref} exists but is not assigned to you.`);
              const due = t.dueAt ? ` Due ${new Date(t.dueAt).toLocaleString()}${isOverdue(t.dueAt, t.open, now) ? " (OVERDUE)" : ""}.` : "";
              return reply(`${t.ref} · ${t.subject}\nPriority ${t.priority}, status ${t.status}, assigned to ${t.assigneeName ?? "nobody"}.${due}`, { action: { type: "navigate", path: kind === "ticket" ? "/tickets" : "/complaints", label: "Open list" } });
            }
          }
          return reply(`I could not find ${intent.ref}.`);
        }
        case "tickets": {
          const all = await myTickets(m.id, mgmt && intent.filter !== "mine");
          const pick = all.filter((t) =>
            intent.filter === "mine" ? t.assigneeId === m.id
            : intent.filter === "urgent" ? ["urgent", "high"].includes(String(t.priority))
            : intent.filter === "overdue" ? isOverdue(t.dueAt, true, now)
            : intent.filter === "unassigned" ? !t.assigneeId : true);
          const title = ({ mine: "Your open tickets", urgent: "Urgent / high tickets", overdue: "Overdue tickets", unassigned: "Unassigned tickets", open: "Open tickets" })[intent.filter];
          return reply(formatTickets(title, sortTickets(pick), pick.length), { action: { type: "navigate", path: "/tickets", label: "Open Tickets" } });
        }
        case "tasks": {
          const mine = (await records(TASK_ENTITY)).map((s) => s.payload as unknown as TaskData).filter((t) => t.ownerId === m.id && t.status !== "done");
          const list = intent.filter === "overdue" ? mine.filter((t) => taskState(t, now) === "overdue") : mine;
          const lines = list.slice(0, 8).map((t) => `• ${t.title} (${t.priority}${t.dueAt ? `, due ${new Date(t.dueAt).toLocaleDateString()}` : ""})`);
          return reply(list.length ? `${intent.filter === "overdue" ? "Overdue tasks" : "Your open tasks"}: ${list.length}\n${lines.join("\n")}` : "No tasks here.", { action: { type: "navigate", path: "/tasks", label: "Open Tasks" } });
        }
        case "app_requests": {
          const all = ["super_admin", "director", "ceo", "superadmin"].includes(role);
          const list = (await records("app-request")).filter((s) => all || Number(s.payload.requestedById) === m.id);
          const by = (st: string) => list.filter((s) => clean(s.payload.status) === st).length;
          if (!list.length) return reply(all ? "There are no App Requests yet." : "You have not raised any App Request yet.", { action: { type: "navigate", path: "/app-requests", label: "Open App Requests" } });
          const waiting = list.filter((s) => clean(s.payload.status) === "pending").slice(0, 5).map((s) => `• #${s.id} ${clean(s.payload.title)}`);
          return reply([`${all ? "All" : "Your"} App Requests: ${by("pending")} waiting, ${by("approved")} approved, ${by("in_progress")} being built, ${by("done")} done, ${by("rejected")} rejected.`, ...waiting].join("\n"), { action: { type: "navigate", path: "/app-requests", label: "Open App Requests" } });
        }
        case "queue": {
          const pool: string[] = [];
          for (const kind of ["ticket", "complaint"] as Kind[]) for (const r of await rows(ENTITY[kind])) {
            const t = adapt(kind, r);
            if (t.open && !t.assigneeId && t.teamId == null) pool.push(`• ${t.ref} ${t.subject.slice(0, 70)} (${t.priority})`);
          }
          return reply(pool.length ? [`${pool.length} new item(s) waiting for someone to pick up:`, ...pool.slice(0, 8)].join("\n") : "Nothing is waiting in the unassigned queue.", { action: { type: "navigate", path: "/noc-operations", label: "Open NOC Operations" } });
        }
        case "escalations": {
          const mineRows = (await records("noc-escalation")).filter((s) => Number(s.payload.toId) === m.id && clean(s.payload.status) === "open");
          return reply(mineRows.length ? `${mineRows.length} escalation(s) waiting for you.` : "No escalations waiting for you.", { action: { type: "navigate", path: "/escalations", label: "Open Escalations" } });
        }
        case "summary": {
          const all = await myTickets(m.id, mgmt);
          const overdue = all.filter((t) => isOverdue(t.dueAt, true, now)).length;
          const urgent = all.filter((t) => ["urgent", "high"].includes(String(t.priority))).length;
          const tasks = (await records(TASK_ENTITY)).map((s) => s.payload as unknown as TaskData).filter((t) => t.ownerId === m.id && t.status !== "done");
          const esc = (await records("noc-escalation")).filter((s) => Number(s.payload.toId) === m.id && clean(s.payload.status) === "open").length;
          return reply([`${mgmt ? "All" : "Your"} open tickets: ${all.length} (${urgent} urgent/high, ${overdue} overdue)`, `Your open tasks: ${tasks.length} (${tasks.filter((t) => taskState(t, now) === "overdue").length} overdue)`, `Escalations waiting: ${esc}`].join("\n"));
        }
        default:
          break;
      }
    }

    // Conversational AI / Gemini Google Search Grounding path
    if (useWebSearch && !isGeminiConfigured()) {
      const web = await askWeb(message);
      if ("error" in web) {
        return reply(web.error, { engine: "web-free", action: { type: "navigate", path: "/web-search", label: "Open Web Search" } });
      }
      return reply(web.answer || "See web sources below:", {
        engine: "web-free",
        model: web.model,
        sources: web.sources,
        searchQueries: web.searchQueries,
        action: { type: "navigate", path: "/web-search", label: "Open full Search page" },
      });
    }

    if (!llmEnabled()) {
      return reply("AI model is not configured on the server yet, so only live NOC/ticket commands and free Web Search are active.\n\n" + HELP_TEXT, {
        engine: "noc",
        action: { type: "navigate", path: "/web-search", label: "Try Web Search" },
      });
    }

    if (!allowedLlm(m.id)) {
      return reply("AI assistant is temporarily rate limited; please wait a moment before sending another AI query.");
    }

    const [all, firingAlarms] = await Promise.all([
      myTickets(m.id, mgmt),
      rows("noc-alarm"),
    ]);
    const activeAlarmCount = firingAlarms.filter((r) => clean(r.payload.status) === "firing" && r.payload.suppressed !== true).length;
    const histList = trimHistory(body.history);
    const ctx = [
      `App pages & shortcuts: ${appMap()}.`,
      `Keyboard: Ctrl/⌘+K opens global search; G then a letter jumps to a sidebar page; ? lists shortcuts.`,
      `User: ${clean(m.payload.name)} (${role}). Active firing alarms: ${activeAlarmCount}. Open tickets visible: ${all.length}.`,
      sortTickets(all).slice(0, 10).map((t) => `${t.ref} ${t.subject.slice(0, 50)} [${t.priority}, ${t.status}]`).join("; "),
    ].join("\n");

    const geminiResult = await askAssistantWithGeminiDetailed({
      question: message,
      context: ctx,
      history: histList,
      useWebSearch,
      deep,
    });

    if (geminiResult?.ok) {
      return reply(geminiResult.reply.text, {
        engine: geminiResult.reply.engine,
        model: geminiResult.reply.model,
        sources: geminiResult.reply.sources,
        searchQueries: geminiResult.reply.searchQueries,
      });
    }

    const histText = histList.map((h) => `${h.from === "me" ? "User" : "Assistant"}: ${h.text}`).join("\n");
    const fallbackAi = await askAssistantLLM(message, `${ctx}\n${histText}`, {
      anthropicOnly: Boolean(geminiResult),
    });
    if (fallbackAi) {
      return reply(fallbackAi, { engine: "gemini", model: meetingAiModel() });
    }

    if (geminiResult && !geminiResult.ok) {
      return reply(
        `${geminiResult.error.userMessage}\n\nYou can still use direct NOC commands or free Web Search below.`,
        {
          engine: "noc",
          errorCode: geminiResult.error.code,
          action: { type: "navigate", path: "/web-search", label: "Open Web Search" },
        },
      );
    }

    return reply("The AI service did not answer. Try a direct NOC command below or open Web Search.\n\n" + HELP_TEXT);
  } catch {
    return res.status(500).json({ error: "The assistant hit a problem. Try again." });
  }
});

router.get("/insights", async (req, res) => {
  const m = memberOf(req);
  if (!m) return void res.status(401).json({ error: "Sign in required." });
  const mgmt = roleRank(clean(m.payload.role) || "member") >= 1;
  const days = Number(req.query.days) || 7;
  const list = [];
  for (const kind of ["ticket", "complaint"] as Kind[]) {
    for (const r of await rows(ENTITY[kind])) {
      const t = adapt(kind, r);
      if (!mgmt && t.assigneeId !== m.id) continue;
      list.push({ createdAt: t.createdAt, priority: t.priority, category: t.category, requester: t.company || t.requesterName, open: t.open, dueAt: t.dueAt, kind });
    }
  }
  res.set("Cache-Control", "no-store");
  res.json({ scope: mgmt ? "all" : "mine", ...buildInsights(list, days, Date.now()) });
});

export default router;
