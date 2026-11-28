import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

/**
 * Permission contract for: who may create / moderate meetings, team-chat groups and notices, Training Library managers, and the task completion alert.
 * Creating is open to everyone who can collaborate (NOC agent up to the CEO, not read-only). Moderating OTHER people's items needs a leader (Admin up to the CEO).
 */
const read = (p: string) => readFileSync(new URL(p, import.meta.url), "utf8");
const op = read("../routes/operation.ts");
const front = (p: string) => readFileSync(new URL(`../../../operation-database-system/src/${p}`, import.meta.url), "utf8");
const after = (header: string, n = 90) => { const i = op.indexOf(header); assert.ok(i > 0, header); return op.slice(i, i + header.length + n); };

test("the leader check allows exactly Admin up to the CEO plus the Cloud Administrator", () => {
  const f = op.slice(op.indexOf("function requireLeader("), op.indexOf("function requireAdmin("));
  assert.match(f, /\["admin", "super_admin", "director", "ceo", "superadmin"\]\.includes\(memberRole\(req\)\)/);
  assert.doesNotMatch(f, /hr_manager|finance_manager|"member"|read_only/);
  assert.match(op, /const isAdminRole = \(req: Request\) => \["admin", "super_admin", "director", "ceo", "superadmin"\]\.includes\(memberRole\(req\)\)/);
});

test("anyone who can collaborate may create meetings, chat groups and notices; leaders moderate other people's", () => {
  for (const h of ['router.post("/chat/conversations"', 'router.post("/notices"', 'router.post("/meetings"']) assert.match(after(h), /requireCollab\(req, res\)/, h);
  assert.match(op, /function requireCollab[\s\S]{0,260}read_only_member/); // the only role blocked from creating
  for (const h of ['router.post("/chat/messages/:messageId/pin"', 'router.get("/notices/history"']) { assert.match(after(h), /requireLeader\(req, res\)/, h); assert.doesNotMatch(after(h), /requireAdmin/, h); }
  // Deleting a chat message is now also open to the message's own sender (not just a leader) — e.g. "unsend" your own text.
  assert.match(after('router.delete("/chat/messages/:messageId"', 700), /const isOwner = !!member && Number\(message\.payload\.senderId \?\? 0\) === member\.id;/);
  assert.match(after('router.delete("/chat/messages/:messageId"', 700), /if \(!isOwner && !isAdminRole\(req\)\)/);
  assert.match(op, /if \(!ownDirect && !ownGroup && !requireLeader\(req, res\)\) return;/);
  assert.match(op, /if \(!ownsOrAdmin\(req, current\.payload\)\)/); // editing / deleting others' notices still goes through the owner-or-leader check
  assert.match(op, /if \(!ownsOrAdmin\(req, meeting\.payload\)\)/);
  for (const h of ['router.get("/monitoring/health"', 'router.post("/reports/operations/email"']) assert.match(after(h), /requireAdmin\(req, res\)/, `${h} must stay admin-only`);
});

test("Training Library managers are exactly the Cloud Administrator, CEO, Director Operations and HR Manager", () => {
  const t = read("../routes/training.ts");
  assert.match(t, /const LIBRARY_MANAGERS = new Set\(\["superadmin", "ceo", "director", "hr_manager"\]\)/);
  assert.match(t, /const isCloud = \(req: Request\) => LIBRARY_MANAGERS\.has\(/);
  assert.equal((t.match(/requireCloud\(req, res\)/g) ?? []).length >= 5, true);
  assert.doesNotMatch(t, /finance_manager|"admin"|"member"/);
});

test("finishing a task sends a green (on time) or yellow (late) alert to the owner, the creator and the person who finished it", () => {
  const t = read("../routes/tasks.ts");
  assert.match(t, /import \{ completionAlert \} from "\.\.\/lib\/task-alerts"/);
  assert.match(t, /built\.value\.status === "done" && before\.status !== "done"[\s\S]{0,500}me\.id\][\s\S]{0,300}notifyMember\(id, a\.title,[\s\S]{0,120}a\.level\)/);
  assert.match(read("../lib/noc-engine.ts"), /notifyMember\(memberId: number, title: string, body: string, link = "", level: "info" \| "success" \| "warning" \| "danger" = "info"\)/);
  assert.match(op, /level: String\(n\.payload\.level \?\? "info"\)/);
});

test("the Workspace offers My tasks, and the pages give leaders the moderation controls", () => {
  assert.match(read("../routes/tasks.ts"), /Read-only members cannot change tasks/);
  assert.match(front("components/my-workspace.tsx"), /<WorkspaceTasks \/>/);
  assert.match(front("components/workspace-tasks.tsx"), /apiFetch\("\/tasks", \{ method: "POST"/);
  const app = front("App.tsx");
  assert.match(app, /function Notices\(\) \{[\s\S]{0,200}const isAdmin = useIsLeader\(\);/);
  assert.match(app, /function Meetings\(\) \{[\s\S]{0,200}const isAdmin = useIsLeader\(\);/);
  assert.match(app, /function Chat\(\) \{[\s\S]{0,300}const isAdmin = isLeaderRole\(me\?\.role\);/);
  assert.match(app, /item\.level === "success" \? "bg-green-500" : item\.level === "warning" \? "bg-yellow-500"/);
});
