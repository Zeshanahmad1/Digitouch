#!/usr/bin/env node
/**
 * Phase 6 (type-error fixes and Phase 5 rebuilt on the current files): applies the few small edits to files that already exist in the workspace,
 * instead of shipping whole copies of them (App.tsx is large and may have changed since the ZIP was prepared).
 *
 *  - idempotent: running it twice changes nothing the second time
 *  - all-or-nothing: if any expected line is not found exactly once, NOTHING is written and the script exits with an error
 *  - never touches data; it only edits existing source files
 *
 * Run from the Replit workspace root:   node artifacts/PHASE6-APPLY.mjs
 */
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const root = process.cwd();
const edits = [
 {
  "file": "artifacts/api-server/src/lib/recruitment.ts",
  "name": "fix: showSalary comparison type",
  "done": "g<boolean>(\"showSalary\", false)",
  "find": "g(\"showSalary\", false) === true",
  "put": "g<boolean>(\"showSalary\", false) === true",
  "count": 1,
  "doneCount": 1
 },
 {
  "file": "artifacts/api-server/src/lib/interviews.ts",
  "name": "fix: clean() needs a length (date, time)",
  "done": "zonedToUtc(clean(b.date, 10), clean(b.time, 8), timeZone)",
  "find": "zonedToUtc(clean(b.date), clean(b.time), timeZone)",
  "put": "zonedToUtc(clean(b.date, 10), clean(b.time, 8), timeZone)",
  "count": 1,
  "doneCount": 1
 },
 {
  "file": "artifacts/api-server/src/routes/recruitment.ts",
  "name": "fix: vacancy status can become pending_approval",
  "done": "let status: string = j.status;",
  "find": "  let status = j.status;\n",
  "put": "  let status: string = j.status;\n",
  "count": 1,
  "doneCount": 1
 },
 {
  "file": "artifacts/api-server/src/routes/operation.ts",
  "name": "leader check (admin up to CEO)",
  "done": "function requireLeader(",
  "find": "function requireAdmin(\n",
  "put": "/**\n * Leaders (Admin up to the CEO, plus the Cloud Administrator) may moderate meetings, team-chat groups and notices created by other people.\n * Creating them is open to everyone who can collaborate (see requireCollab); only moderating other people's items needs this check.\n */\nfunction requireLeader(\n  req: Request,\n  res: any,\n): boolean {\n  if (![\"admin\", \"super_admin\", \"director\", \"ceo\", \"superadmin\"].includes(memberRole(req))) {\n    res.status(403).json({ error: \"Leader access required\" });\n    return false;\n  }\n  return true;\n}\n\nfunction requireAdmin(\n",
  "count": 1,
  "doneCount": 1
 },
 {
  "file": "artifacts/api-server/src/routes/operation.ts",
  "name": "leaders can moderate others' notices, meetings and groups",
  "done": "\"director\", \"ceo\", \"superadmin\"].includes(memberRole(req));",
  "find": "const isAdminRole = (req: Request) => [\"admin\", \"super_admin\", \"superadmin\"].includes(memberRole(req));",
  "put": "const isAdminRole = (req: Request) => [\"admin\", \"super_admin\", \"director\", \"ceo\", \"superadmin\"].includes(memberRole(req));",
  "count": 1,
  "doneCount": 1
 },
 {
  "file": "artifacts/api-server/src/routes/operation.ts",
  "name": "leaders: delete another person's chat group",
  "done": "if (!ownDirect && !ownGroup && !requireLeader(req, res)) return;",
  "find": "if (!ownDirect && !ownGroup && !requireAdmin(req, res)) return;",
  "put": "if (!ownDirect && !ownGroup && !requireLeader(req, res)) return;",
  "count": 1,
  "doneCount": 1
 },
 {
  "file": "artifacts/api-server/src/routes/operation.ts",
  "name": "leaders: pin a chat message",
  "done": "router.post(\"/chat/messages/:messageId/pin\", async (req, res): Promise<void> => {\n  if (!requireLeader(req, res)) return;",
  "find": "router.post(\"/chat/messages/:messageId/pin\", async (req, res): Promise<void> => {\n  if (!requireAdmin(req, res)) return;",
  "put": "router.post(\"/chat/messages/:messageId/pin\", async (req, res): Promise<void> => {\n  if (!requireLeader(req, res)) return;",
  "count": 1,
  "doneCount": 1
 },
 {
  "file": "artifacts/api-server/src/routes/operation.ts",
  "name": "leaders: delete a chat message",
  "done": "router.delete(\"/chat/messages/:messageId\", async (req, res): Promise<void> => {\n  if (!requireLeader(req, res)) return;",
  "find": "router.delete(\"/chat/messages/:messageId\", async (req, res): Promise<void> => {\n  if (!requireAdmin(req, res)) return;",
  "put": "router.delete(\"/chat/messages/:messageId\", async (req, res): Promise<void> => {\n  if (!requireLeader(req, res)) return;",
  "count": 1,
  "doneCount": 1
 },
 {
  "file": "artifacts/api-server/src/routes/operation.ts",
  "name": "leaders: notice history",
  "done": "router.get(\"/notices/history\", async (req, res): Promise<void> => {\n  if (!requireLeader(req, res)) return;",
  "find": "router.get(\"/notices/history\", async (req, res): Promise<void> => {\n  if (!requireAdmin(req, res)) return;",
  "put": "router.get(\"/notices/history\", async (req, res): Promise<void> => {\n  if (!requireLeader(req, res)) return;",
  "count": 1,
  "doneCount": 1
 },
 {
  "file": "artifacts/api-server/src/routes/operation.ts",
  "name": "notification feed carries the alert colour",
  "done": "level: String(n.payload.level ?? \"info\"),",
  "find": "      link: String(n.payload.link ?? \"\"),\n      createdAt: n.createdAt.toISOString(),\n      read: isRead(\"noc\", n.id),",
  "put": "      link: String(n.payload.link ?? \"\"),\n      level: String(n.payload.level ?? \"info\"),\n      createdAt: n.createdAt.toISOString(),\n      read: isRead(\"noc\", n.id),",
  "count": 1,
  "doneCount": 1
 },
 {
  "file": "artifacts/api-server/src/lib/noc-engine.ts",
  "name": "notifications can carry an alert colour",
  "done": "level: \"info\" | \"success\" | \"warning\" | \"danger\" = \"info\"",
  "find": "export async function notifyMember(memberId: number, title: string, body: string, link = \"\") {\n  await insertRow(\"noc-notification\", { memberId, title: title.slice(0, 160), body: body.slice(0, 400), link }).catch(() => undefined);\n  publishTo([memberId], { type: \"notify\", title: title.slice(0, 160), link });\n}",
  "put": "export async function notifyMember(memberId: number, title: string, body: string, link = \"\", level: \"info\" | \"success\" | \"warning\" | \"danger\" = \"info\") {\n  await insertRow(\"noc-notification\", { memberId, title: title.slice(0, 160), body: body.slice(0, 400), link, level }).catch(() => undefined);\n  publishTo([memberId], { type: \"notify\", title: title.slice(0, 160), link });\n}",
  "count": 1,
  "doneCount": 1
 },
 {
  "file": "artifacts/api-server/src/routes/tasks.ts",
  "name": "task alert import",
  "done": "from \"../lib/task-alerts\"",
  "find": "import { TASK_ENTITY, STATUSES, addComment, buildTask, canEditTask, compareTasks, matchesQuery, nextDue, summarize, taskState, visibleTo, type TaskData } from \"../lib/tasks\";\n",
  "put": "import { TASK_ENTITY, STATUSES, addComment, buildTask, canEditTask, compareTasks, matchesQuery, nextDue, summarize, taskState, visibleTo, type TaskData } from \"../lib/tasks\";\nimport { completionAlert } from \"../lib/task-alerts\";\n",
  "count": 1,
  "doneCount": 1
 },
 {
  "file": "artifacts/api-server/src/routes/tasks.ts",
  "name": "task completion alert (green on time, yellow late)",
  "done": "completionAlert({",
  "find": "  // Completion alert: green = finished on time, yellow = finished after the deadline. The assigner (and the owner, when someone else finished it) is told.\n  if (built.value.status === \"done\" && before.status !== \"done\") {\n    const late = Boolean(built.value.dueAt && Date.parse(built.value.dueAt) < now);\n    const head = late ? \"🟡 Task completed late\" : \"🟢 Task completed on time\";\n    for (const to of new Set([built.value.createdById, built.value.ownerId])) {\n      if (to && to !== me.id) void notifyMember(to, `${head}: ${built.value.title.slice(0, 60)}`, `${me.name} marked this task done.`, \"/tasks\");\n    }\n  }",
  "put": "  // Completion alert with a real colour: green = finished on time (or no due time), yellow = finished after the due time.\n  // It goes to the owner, to whoever created the task, and to the person who finished it.\n  if (built.value.status === \"done\" && before.status !== \"done\") {\n    const a = completionAlert({ title: built.value.title, dueAt: built.value.dueAt }, now);\n    const to = new Set<number>([built.value.ownerId, built.value.createdById, me.id].filter((x): x is number => typeof x === \"number\" && x > 0));\n    for (const id of to) void notifyMember(id, a.title, id === me.id ? a.body : `${me.name}: ${a.body}`, \"/tasks\", a.level);\n  }",
  "count": 1,
  "doneCount": 1
 },
 {
  "file": "artifacts/api-server/src/routes/training.ts",
  "name": "Training Library managers",
  "done": "LIBRARY_MANAGERS",
  "find": "const isCloud = (req: Request) => clean(memberOf(req)?.payload.role) === \"superadmin\";",
  "put": "/** Full Training Library access (view, search, upload, download, organize, edit, manage): the Cloud Administrator, CEO, Director Operations and HR Manager. No other privilege comes with it. */\nconst LIBRARY_MANAGERS = new Set([\"superadmin\", \"ceo\", \"director\", \"hr_manager\"]);\nconst isCloud = (req: Request) => LIBRARY_MANAGERS.has(clean(memberOf(req)?.payload.role));",
  "count": 1,
  "doneCount": 1
 },
 {
  "file": "artifacts/operation-database-system/src/hooks/use-current-member.ts",
  "name": "leader helpers",
  "done": "export function useIsLeader()",
  "find": "export function useIsAdmin(): boolean {\n  return useCurrentMember()?.isAdmin ?? false;\n}",
  "put": "export function useIsAdmin(): boolean {\n  return useCurrentMember()?.isAdmin ?? false;\n}\n\n/** Leaders may moderate other people's meetings, team-chat groups and notices: Admin up to the CEO (and the Cloud Administrator). */\nexport const isLeaderRole = (role?: string) => [\"admin\", \"super_admin\", \"director\", \"ceo\", \"superadmin\"].includes(String(role ?? \"\"));\nexport function useIsLeader(): boolean {\n  return isLeaderRole(useCurrentMember()?.role);\n}",
  "count": 1,
  "doneCount": 1
 },
 {
  "file": "artifacts/operation-database-system/src/App.tsx",
  "name": "leader hook import",
  "done": "  useIsLeader,\n",
  "find": "  useIsAdmin,\n  roleLabel,\n} from \"@/hooks/use-current-member\";",
  "put": "  useIsAdmin,\n  useIsLeader,\n  isLeaderRole,\n  roleLabel,\n} from \"@/hooks/use-current-member\";",
  "count": 1,
  "doneCount": 1
 },
 {
  "file": "artifacts/operation-database-system/src/App.tsx",
  "name": "Notices page: leaders moderate",
  "done": "function Notices() {\n  const confirmDelete = useConfirmDelete();\n  const qc = useQueryClient();\n  const isAdmin = useIsLeader();",
  "find": "function Notices() {\n  const confirmDelete = useConfirmDelete();\n  const qc = useQueryClient();\n  const isAdmin = useIsAdmin();",
  "put": "function Notices() {\n  const confirmDelete = useConfirmDelete();\n  const qc = useQueryClient();\n  const isAdmin = useIsLeader();",
  "count": 1,
  "doneCount": 1
 },
 {
  "file": "artifacts/operation-database-system/src/App.tsx",
  "name": "Meetings page: leaders moderate",
  "done": "function Meetings() {\n  const confirmDelete = useConfirmDelete();\n  const qc = useQueryClient();\n  const isAdmin = useIsLeader();",
  "find": "function Meetings() {\n  const confirmDelete = useConfirmDelete();\n  const qc = useQueryClient();\n  const isAdmin = useIsAdmin();",
  "put": "function Meetings() {\n  const confirmDelete = useConfirmDelete();\n  const qc = useQueryClient();\n  const isAdmin = useIsLeader();",
  "count": 1,
  "doneCount": 1
 },
 {
  "file": "artifacts/operation-database-system/src/App.tsx",
  "name": "Team chat: leaders moderate",
  "done": "const isAdmin = isLeaderRole(me?.role);",
  "find": "function Chat() {\n  const confirmDelete = useConfirmDelete();\n  const qc = useQueryClient();\n  const me = useCurrentMember();\n  const isAdmin = me?.isAdmin ?? false;",
  "put": "function Chat() {\n  const confirmDelete = useConfirmDelete();\n  const qc = useQueryClient();\n  const me = useCurrentMember();\n  const isAdmin = isLeaderRole(me?.role);",
  "count": 1,
  "doneCount": 1
 },
 {
  "file": "artifacts/operation-database-system/src/App.tsx",
  "name": "alert colour dot in the notification list",
  "done": "item.level === \"success\" ? \"bg-green-500\"",
  "find": "item.read ? \"bg-muted-foreground/30\" : \"bg-primary\"",
  "put": "item.read ? \"bg-muted-foreground/30\" : item.level === \"success\" ? \"bg-green-500\" : item.level === \"warning\" ? \"bg-yellow-500\" : item.level === \"danger\" ? \"bg-red-500\" : \"bg-primary\"",
  "count": 1,
  "doneCount": 1
 },
 {
  "file": "artifacts/operation-database-system/src/lib/alert-sounds.ts",
  "name": "success sound for completed tasks",
  "done": "completed on time",
  "find": "  if (/remind/.test(t)) return \"reminder\";",
  "put": "  if (/completed on time/.test(t)) return \"success\";\n  if (/remind/.test(t)) return \"reminder\";",
  "count": 1,
  "doneCount": 1
 },
 {
  "file": "artifacts/operation-database-system/src/components/my-workspace.tsx",
  "name": "workspace: import My tasks",
  "done": "components/workspace-tasks",
  "find": "import { poll } from \"@/lib/poll\";\n",
  "put": "import { poll } from \"@/lib/poll\";\nimport WorkspaceTasks from \"@/components/workspace-tasks\";\n",
  "count": 1,
  "doneCount": 1
 },
 {
  "file": "artifacts/operation-database-system/src/components/my-workspace.tsx",
  "name": "workspace: show My tasks",
  "done": "<WorkspaceTasks />",
  "find": "      <MyDevices />\n",
  "put": "      <WorkspaceTasks />\n      <MyDevices />\n",
  "count": 1,
  "doneCount": 1
 }
].map((e) => ({ ...e, file: join(root, e.file) }));

const occurrences = (text, needle) => (needle ? text.split(needle).length - 1 : 0);
const text = new Map();
for (const f of new Set(edits.map((e) => e.file))) {
  try { text.set(f, readFileSync(f, "utf8")); } catch { console.error(`ERROR: cannot read ${f}. Run this from the workspace root.`); process.exit(1); }
}

let changed = 0, skipped = 0;
for (const e of edits) {
  let t = text.get(e.file);
  const want = e.count ?? 1;
  if (occurrences(t, e.done) >= (e.doneCount ?? 1)) { skipped++; console.log(`  already applied: ${e.name}`); continue; }
  const n = occurrences(t, e.find);
  if (n !== want) {
    console.error(`ERROR: "${e.name}": expected ${want} match(es) in ${e.file}, found ${n}. The file differs from the version this patch was made for. Nothing was changed.`);
    process.exit(1);
  }
  text.set(e.file, t.split(e.find).join(e.put));
  changed++; console.log(`  matched: ${e.name}`);
}
for (const [f, t] of text) writeFileSync(f, t);
console.log(`Phase 6 wiring: ${changed} edit(s) written, ${skipped} already in place.`);
