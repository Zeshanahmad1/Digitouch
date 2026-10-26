import assert from "node:assert/strict";
import test from "node:test";
import { GO_SHORTCUTS, HELP_TEXT, NEWBIE_TEXT, SHORTCUTS_TEXT, SUGGESTIONS, appMap, shortcutFor, findMember, trimHistory, draftReplyFallback, rankSimilar, similarity, formatTickets, isOverdue, makeLimiter, parseIntent, resolvePage, sortTickets } from "./assistant.ts";

test("ticket lookups and lists", () => {
  assert.deepEqual(parseIntent("what is dtt-123456 about?"), { kind: "ticket", ref: "DTT-123456" });
  assert.deepEqual(parseIntent("DTT123456"), { kind: "ticket", ref: "DTT-123456" });
  assert.deepEqual(parseIntent("my tickets"), { kind: "tickets", filter: "mine" });
  assert.deepEqual(parseIntent("mere tickets dikhao"), { kind: "tickets", filter: "mine" });
  assert.deepEqual(parseIntent("overdue tickets"), { kind: "tickets", filter: "overdue" });
  assert.deepEqual(parseIntent("urgent tickets"), { kind: "tickets", filter: "urgent" });
  assert.deepEqual(parseIntent("any unassigned tickets?"), { kind: "tickets", filter: "unassigned" });
  assert.deepEqual(parseIntent("show tickets"), { kind: "tickets", filter: "open" });
});
test("tasks, escalations, summary, help", () => {
  assert.deepEqual(parseIntent("my tasks"), { kind: "tasks", filter: "mine" });
  assert.deepEqual(parseIntent("overdue tasks"), { kind: "tasks", filter: "overdue" });
  assert.deepEqual(parseIntent("escalations waiting"), { kind: "escalations" });
  assert.deepEqual(parseIntent("today summary"), { kind: "summary" });
  assert.deepEqual(parseIntent("help"), { kind: "help" });
  assert.deepEqual(parseIntent(""), { kind: "help" });
  assert.deepEqual(parseIntent("salam"), { kind: "greet" });
});
test("creating a task", () => {
  assert.deepEqual(parseIntent("task: call the vendor"), { kind: "create_task", title: "call the vendor" });
  assert.deepEqual(parseIntent("Task banao: vendor ko call"), { kind: "create_task", title: "vendor ko call" });
  assert.deepEqual(parseIntent("remind me to renew the licence"), { kind: "create_task", title: "renew the licence" });
});
test("search", () => {
  assert.deepEqual(parseIntent("find Acme Corp"), { kind: "search", query: "Acme Corp" });
  assert.deepEqual(parseIntent("search for link down"), { kind: "search", query: "link down" });
  assert.deepEqual(parseIntent("dhundo vendor"), { kind: "search", query: "vendor" });
});
test("navigation", () => {
  assert.deepEqual(parseIntent("open monitoring"), { kind: "navigate", page: { path: "/monitoring", label: "Monitoring" } });
  assert.deepEqual(parseIntent("go to team chat"), { kind: "navigate", page: { path: "/chat", label: "Team chat" } });
  assert.deepEqual(parseIntent("escalations page kholo"), { kind: "navigate", page: { path: "/escalations", label: "Escalations" } });
  assert.equal(resolvePage("zzz nothing"), null);
});
test("unknown text is left for the AI", () => {
  assert.equal(parseIntent("why is the sky blue").kind, "unknown");
});
test("sorting, formatting, overdue", () => {
  const s = sortTickets([{ priority: "low", dueAt: null }, { priority: "urgent", dueAt: "2030-01-02" }, { priority: "urgent", dueAt: "2030-01-01" }]);
  assert.deepEqual(s.map((x) => x.dueAt), ["2030-01-01", "2030-01-02", null]);
  assert.match(formatTickets("Open", [], 0), /none/);
  const f = formatTickets("Open", Array.from({ length: 10 }, (_, i) => ({ ref: `DTT-00000${i}`, subject: "x", priority: "high", status: "New" })), 10);
  assert.match(f, /and 2 more/);
  assert.equal(isOverdue("2020-01-01", true, Date.now()), true);
  assert.equal(isOverdue("2020-01-01", false, Date.now()), false);
  assert.equal(isOverdue(null, true, Date.now()), false);
});
test("limiter", () => {
  const ok = makeLimiter(2, 1000);
  assert.deepEqual([ok(1, 0), ok(1, 1), ok(1, 2), ok(2, 2), ok(1, 1500)], [true, true, false, true, true]);
});

test("new intents", () => {
  assert.deepEqual(parseIntent("summarize DTT-123456"), { kind: "summarize", ref: "DTT-123456" });
  assert.deepEqual(parseIntent("dtt-123456 ka khulasa"), { kind: "summarize", ref: "DTT-123456" });
  assert.deepEqual(parseIntent("similar to DTT-123456"), { kind: "similar", ref: "DTT-123456" });
  assert.deepEqual(parseIntent("draft reply for DTT-123456"), { kind: "draft_reply", ref: "DTT-123456" });
  assert.deepEqual(parseIntent("handover note"), { kind: "handover" });
  assert.deepEqual(parseIntent("who is on duty"), { kind: "oncall" });
  assert.deepEqual(parseIntent("kaun on call hai"), { kind: "oncall" });
  assert.deepEqual(parseIntent("DTT-123456"), { kind: "ticket", ref: "DTT-123456" });
});
test("similarity ranks related tickets first", () => {
  assert.equal(similarity("core router link down at Lahore POP", "Lahore POP core router link flapping") > 0.3, true);
  assert.equal(similarity("password reset", "fibre cut in Karachi"), 0);
  const r = rankSimilar({ ref: "A", text: "core router link down Lahore" }, [{ ref: "A", text: "core router link down Lahore" }, { ref: "B", text: "Lahore core router link flapping" }, { ref: "C", text: "invoice question billing" }]);
  assert.deepEqual(r.map((x) => x.ref), ["B"]);
});
test("fallback reply", () => {
  const t = draftReplyFallback({ ref: "DTT-1", requesterName: "Sara Khan", subject: "No internet" }, "Ali");
  assert.match(t, /^Hello Sara/);
  assert.match(t, /DTT-1/);
});

test("action intents", () => {
  assert.deepEqual(parseIntent("assign DTT-123456 to Sara"), { kind: "assign_ticket", ref: "DTT-123456", who: "Sara" });
  assert.deepEqual(parseIntent("set DTT-123456 priority urgent"), { kind: "set_priority", ref: "DTT-123456", priority: "urgent" });
  assert.deepEqual(parseIntent("resolve DTT-123456"), { kind: "set_status", ref: "DTT-123456", status: "resolved" });
  assert.deepEqual(parseIntent("DTT-123456 close karo"), { kind: "set_status", ref: "DTT-123456", status: "resolved" });
  assert.deepEqual(parseIntent("reopen DTT-123456"), { kind: "set_status", ref: "DTT-123456", status: "open" });
  assert.deepEqual(parseIntent("done: call the vendor"), { kind: "complete_task", query: "call the vendor" });
  assert.deepEqual(parseIntent("mark call the vendor as done"), { kind: "complete_task", query: "call the vendor" });
  assert.equal(parseIntent("summarize DTT-123456").kind, "summarize");
});
test("finding a person", () => {
  const P = [{ id: 1, name: "Sara Khan" }, { id: 2, name: "Sara Ali" }, { id: 3, name: "Bilal Ahmed" }];
  assert.deepEqual(findMember("bilal", P), P[2]);
  assert.deepEqual(findMember("sara khan", P), P[0]);
  assert.equal(findMember("sara", P), "ambiguous");
  assert.equal(findMember("zed", P), null);
  assert.deepEqual(findMember("ahmed", P), P[2]);
});
test("history is trimmed and cleaned", () => {
  const h = trimHistory([{ from: "me", text: "a" }, { from: "x", text: "b" }, { from: "bot", text: "c".repeat(900) }, 5]);
  assert.equal(h.length, 2);
  assert.equal(h[1].text.length, 400);
  assert.deepEqual(trimHistory("nope"), []);
});

test("App Requests and the new-complaint queue are understood", () => {
  assert.equal(parseIntent("app requests").kind, "app_requests");
  assert.equal(parseIntent("pending feature requests").kind, "app_requests");
  assert.equal(parseIntent("new complaints").kind, "queue");
  assert.equal(parseIntent("unassigned queue").kind, "queue");
  assert.equal(parseIntent("open app requests page").kind, "navigate");
});

test("CEO pages can be opened by name", () => {
  assert.equal((parseIntent("open ceo desk") as any).page?.path, "/ceo-desk");
  assert.equal((parseIntent("open share with ceo") as any).page?.path, "/share-with-ceo");
});

test("keyboard shortcuts, quick start and training questions", () => {
  assert.deepEqual(parseIntent("keyboard shortcuts"), { kind: "shortcuts" });
  assert.deepEqual(parseIntent("shortcuts"), { kind: "shortcuts" });
  assert.deepEqual(parseIntent("kaise jump karu"), { kind: "shortcuts" });
  assert.deepEqual(parseIntent("I am new here"), { kind: "newbie" });
  assert.deepEqual(parseIntent("main naya hu kahan se shuru karu"), { kind: "newbie" });
  assert.deepEqual(parseIntent("training"), { kind: "navigate", page: { path: "/training", label: "Training Library" } });
  assert.deepEqual(parseIntent("open training videos"), { kind: "navigate", page: { path: "/training", label: "Training Library" } });
  assert.deepEqual(parseIntent("where is billing"), { kind: "navigate", page: { path: "/billing-routing", label: "Billing & Routing" } });
  assert.deepEqual(parseIntent("network guard kahan hai"), { kind: "navigate", page: { path: "/network-guard", label: "Network Guard" } });
  assert.deepEqual(parseIntent("go to playbook"), { kind: "navigate", page: { path: "/noc-playbook", label: "NOC Playbook" } });
  // older commands still work
  assert.deepEqual(parseIntent("my tickets"), { kind: "tickets", filter: "mine" });
  assert.deepEqual(parseIntent("go to monitoring"), { kind: "navigate", page: { path: "/monitoring", label: "Monitoring" } });
});

test("shortcut table: unique letters, every page resolvable, texts mention them", () => {
  assert.equal(new Set(GO_SHORTCUTS.map((g) => g.key)).size, GO_SHORTCUTS.length);
  assert.equal(shortcutFor("/training"), "L");
  assert.equal(shortcutFor("/nowhere"), "");
  for (const g of GO_SHORTCUTS) assert.ok(SHORTCUTS_TEXT.includes(`${g.key} ${g.label}`), g.label);
  assert.ok(appMap().includes("Training Library (/training, G then L)"));
  assert.ok(HELP_TEXT.includes("keyboard shortcuts") && HELP_TEXT.includes("training"));
  assert.ok(NEWBIE_TEXT.includes("Training Library"));
  assert.ok(SUGGESTIONS.includes("Keyboard shortcuts") && SUGGESTIONS.length <= 14);
});

test("the assistant's shortcut list matches the web app's list", async () => {
  const { existsSync, readFileSync } = await import("node:fs");
  const file = new URL("../../../operation-database-system/src/lib/go-shortcuts.ts", import.meta.url);
  if (!existsSync(file)) return; // the web app is not next to the server (for example a server-only checkout)
  const src = readFileSync(file, "utf8");
  for (const g of GO_SHORTCUTS) assert.ok(src.includes(`key: "${g.key.toLowerCase()}", href: "${g.path}", label: "${g.label}"`), `${g.key} ${g.path}`);
  assert.equal((src.match(/\{ key: "/g) ?? []).length, GO_SHORTCUTS.length);
});
