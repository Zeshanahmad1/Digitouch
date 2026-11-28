#!/usr/bin/env node
/**
 * Phase 16 repair. Idempotent; all-or-nothing (nothing is written if any anchor is not found exactly once).
 * Run from the Replit workspace root:   node artifacts/PHASE16-APPLY.mjs
 * Made for the "artifacts_18" version of the app.
 */
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const root = process.cwd();
const edits = [
 {
  "file": "artifacts/api-server/src/lib/access-control.ts",
  "name": "access control: import per-user page rules",
  "done": "from \"./user-page-access\"",
  "find": "import { publish } from \"./realtime\";\n",
  "put": "import { publish } from \"./realtime\";\nimport { USER_PAGE_ENTITY, isUserControllablePageId, mergeUserControl, toUserControl, userControlKey, userFlags, userPageDecision, type UserPageControl } from \"./user-page-access\";\n\nexport { isUserControllablePageId };\n"
 },
 {
  "file": "artifacts/api-server/src/lib/access-control.ts",
  "name": "access control: Finance, HR and Direction have an API area (per-user rules reach the server)",
  "done": "\"/hr\": [\"/hr\"]",
  "find": "  \"/noc-setup\": [\"/org\", \"/shifts\"],\n",
  "put": "  \"/noc-setup\": [\"/org\", \"/shifts\"],\n  \"/hr\": [\"/hr\"],\n  \"/finance\": [\"/finance\"],\n  \"/direction-center\": [\"/direction\"],\n"
 },
 {
  "file": "artifacts/api-server/src/lib/access-control.ts",
  "name": "access control: staff self-service (/hr/my) is never part of the HR page",
  "done": "startsWithPath(path, \"/hr/my\")",
  "find": "export function pageForApiPath(path: string): string | null {\n",
  "put": "export function pageForApiPath(path: string): string | null {\n  if (startsWithPath(path, \"/hr/my\")) return null; // own leave / attendance: every employee\n"
 },
 {
  "file": "artifacts/api-server/src/lib/access-control.ts",
  "name": "access control: snapshot carries per-user rules",
  "done": "users: Map<string, UserPageControl>;",
  "find": "type Snapshot = {\n  at: number;\n  pages: Map<string, PageControl>;\n",
  "put": "type Snapshot = {\n  at: number;\n  pages: Map<string, PageControl>;\n  users: Map<string, UserPageControl>;\n"
 },
 {
  "file": "artifacts/api-server/src/lib/access-control.ts",
  "name": "access control: load per-user rules (newest per person + page wins)",
  "done": "    rows(USER_PAGE_ENTITY),",
  "find": "  const [pageRows, maintRows] = await Promise.all([\n    rows(PAGE_ENTITY),\n    rows(MAINTENANCE_ENTITY),\n  ]);\n",
  "put": "  const [pageRows, maintRows, userRows] = await Promise.all([\n    rows(PAGE_ENTITY),\n    rows(MAINTENANCE_ENTITY),\n    rows(USER_PAGE_ENTITY),\n  ]);\n"
 },
 {
  "file": "artifacts/api-server/src/lib/access-control.ts",
  "name": "access control: build the per-user map",
  "done": "const users = new Map<string, UserPageControl>();",
  "find": "  cache = { at: Date.now(), pages, maintenance: toMaintenance(maintRows[0]) };\n",
  "put": "  const users = new Map<string, UserPageControl>();\n  const seenUser = new Set<string>();\n  for (const row of [...userRows].sort((a, b) => b.id - a.id)) {\n    const memberId = Number(row.payload.memberId);\n    const pageId = sanitizePageId(row.payload.pageId);\n    if (!Number.isInteger(memberId) || memberId <= 0 || !pageId) continue;\n    const key = userControlKey(memberId, pageId);\n    if (seenUser.has(key)) continue;\n    seenUser.add(key);\n    const control = toUserControl(row.payload);\n    if (control) users.set(key, control);\n  }\n  cache = { at: Date.now(), pages, users, maintenance: toMaintenance(maintRows[0]) };\n"
 },
 {
  "file": "artifacts/api-server/src/lib/access-control.ts",
  "name": "access control: decideAccess knows who is asking",
  "done": "memberId?: number;",
  "find": "export async function decideAccess(args: {\n  isCloudAdmin: boolean;\n  method: string;\n  apiPath: string;\n}): Promise<AccessDecision> {",
  "put": "export async function decideAccess(args: {\n  isCloudAdmin: boolean;\n  method: string;\n  apiPath: string;\n  memberId?: number;\n}): Promise<AccessDecision> {"
 },
 {
  "file": "artifacts/api-server/src/lib/access-control.ts",
  "name": "access control: enforce the per-user rule on the API",
  "done": "const mine = page && args.memberId",
  "find": "  const control = page ? snap.pages.get(page) : undefined;\n  if (!page || !control) return { allowed: true };\n",
  "put": "  const control = page ? snap.pages.get(page) : undefined;\n  const mine = page && args.memberId ? userPageDecision(snap.users.get(userControlKey(args.memberId, page))) : null;\n  if (mine) return { allowed: false, status: mine.status, body: mine.body };\n  if (!page || !control) return { allowed: true };\n"
 },
 {
  "file": "artifacts/api-server/src/lib/access-control.ts",
  "name": "access control: browser view includes this person's own rules",
  "done": "export async function publicAccessView(memberId",
  "find": "export async function publicAccessView() {",
  "put": "export async function publicAccessView(memberId?: number | null) {"
 },
 {
  "file": "artifacts/api-server/src/lib/access-control.ts",
  "name": "access control: browser view returns userPages",
  "done": "userPages: userFlags(",
  "find": "    pages,\n  };\n}\n\nexport async function publicMaintenanceView() {",
  "put": "    pages,\n    userPages: userFlags(snap.users.values(), memberId),\n  };\n}\n\nexport async function publicMaintenanceView() {"
 },
 {
  "file": "artifacts/api-server/src/lib/access-control.ts",
  "name": "access control: list and save per-user rules",
  "done": "export async function listUserPageControls(",
  "find": "export async function getMaintenance() {",
  "put": "export async function listUserPageControls(memberId?: number): Promise<UserPageControl[]> {\n  const snap = await loadSnapshot();\n  return [...snap.users.values()].filter((c) => !memberId || c.memberId === memberId);\n}\n\n/** Append-only: every change is a new record, the newest per person + page is current (a record with no flag is a reset). */\nexport async function saveUserPageControl(\n  memberId: number,\n  pageId: string,\n  patch: { hidden?: boolean; disabled?: boolean },\n  by: string,\n): Promise<UserPageControl | null> {\n  invalidateAccessCache();\n  const snap = await loadSnapshot();\n  const next = mergeUserControl(snap.users.get(userControlKey(memberId, pageId)), memberId, pageId, patch);\n  await db.insert(operationRecordsTable).values({\n    entity: USER_PAGE_ENTITY,\n    payload: { memberId, pageId, hidden: next?.hidden ?? false, disabled: next?.disabled ?? false, updatedBy: by, updatedAt: new Date().toISOString() },\n  });\n  invalidateAccessCache();\n  publish({ type: \"access-changed\" });\n  return next;\n}\n\nexport async function getMaintenance() {"
 },
 {
  "file": "artifacts/operation-database-system/src/App.tsx",
  "name": "menu: Finance for the CEO (and the Cloud Administrator who runs the desk) only",
  "done": "(!item.financeOnly || [\"ceo\", \"superadmin\"].includes(me?.role)) &&",
  "count": 2,
  "doneCount": 2,
  "find": "(!item.financeOnly || [\"finance_manager\", \"ceo\", \"director\"].includes(me?.role)) &&",
  "put": "(!item.financeOnly || [\"ceo\", \"superadmin\"].includes(me?.role)) &&"
 },
 {
  "file": "artifacts/operation-database-system/src/App.tsx",
  "name": "menu: HR for the CEO (and the Cloud Administrator) only",
  "done": "(!item.hrOnly || [\"ceo\", \"superadmin\"].includes(me?.role)) &&",
  "count": 2,
  "doneCount": 2,
  "find": "(!item.hrOnly || [\"hr_manager\", \"ceo\", \"director\"].includes(me?.role)) &&",
  "put": "(!item.hrOnly || [\"ceo\", \"superadmin\"].includes(me?.role)) &&"
 },
 {
  "file": "artifacts/operation-database-system/src/App.tsx",
  "name": "page guard: Finance",
  "done": "/** Finance workspace: the CEO (plus the Cloud Administrator",
  "find": "function FinanceOnly({ children }: { children: React.ReactNode }) {\n  const { member, isLoading } = useCurrentMemberState();\n  if (isLoading) return <AuthLoading />;\n  return member?.role === \"finance_manager\" || isExecViewer(member?.role) ? <>{children}</> : <NotFound />;",
  "put": "/** Finance workspace: the CEO (plus the Cloud Administrator who runs the desk). The API enforces the same rule. */\nfunction FinanceOnly({ children }: { children: React.ReactNode }) {\n  const { member, isLoading } = useCurrentMemberState();\n  if (isLoading) return <AuthLoading />;\n  return member?.role === \"ceo\" || member?.role === \"superadmin\" ? <>{children}</> : <NotFound />;"
 },
 {
  "file": "artifacts/operation-database-system/src/App.tsx",
  "name": "page guard: HR",
  "done": "/** HR workspace: the CEO (plus the Cloud Administrator",
  "find": "/** HR workspace: the HR Manager, the CEO and Director Operations (the API enforces the same rule). */\nfunction HrOnly({ children }: { children: React.ReactNode }) {\n  const { member, isLoading } = useCurrentMemberState();\n  if (isLoading) return <AuthLoading />;\n  return member?.role === \"hr_manager\" || isExecViewer(member?.role) ? <>{children}</> : <NotFound />;",
  "put": "/** HR workspace: the CEO (plus the Cloud Administrator who runs the desk). The API enforces the same rule. */\nfunction HrOnly({ children }: { children: React.ReactNode }) {\n  const { member, isLoading } = useCurrentMemberState();\n  if (isLoading) return <AuthLoading />;\n  return member?.role === \"ceo\" || member?.role === \"superadmin\" ? <>{children}</> : <NotFound />;"
 },
 {
  "file": "artifacts/operation-database-system/src/App.tsx",
  "name": "imports: notice banner and meeting window",
  "done": "from \"@/lib/meeting-window\"",
  "find": "import SettingsCenter from \"./components/settings-center\";\n",
  "put": "import SettingsCenter from \"./components/settings-center\";\nimport { NoticeBanner } from \"@/components/notice-banner\";\nimport { meetingInView, sortMeetings, viewForNewMeeting } from \"@/lib/meeting-window\";\n"
 },
 {
  "file": "artifacts/operation-database-system/src/App.tsx",
  "name": "every module page: the small notice-board banner",
  "done": "<NoticeBanner level={1} eyebrow={eyebrow}",
  "find": "function PageIntro({\n  eyebrow,\n  title,\n  detail,\n  action,\n}: {\n  eyebrow: string;\n  title: string;\n  detail: string;\n  action?: React.ReactNode;\n}) {\n  return (\n    <div className=\"premium-page-intro animate-rise mb-7 flex flex-col justify-between gap-5 rounded-[28px] border border-border/70 bg-card/80 p-5 shadow-[0_18px_60px_hsl(222_40%_10%/.06)] backdrop-blur-xl sm:p-6 lg:flex-row lg:items-end\">\n      <div className=\"min-w-0\">\n        <div className=\"flex flex-wrap items-center gap-2\">\n          <span className=\"rounded-full border border-primary/20 bg-primary/8 px-2.5 py-1 font-mono text-[9px] font-bold uppercase tracking-[.2em] text-primary\">\n            {eyebrow}\n          </span>\n          <span className=\"h-1.5 w-1.5 rounded-full bg-emerald-400\" />\n          <span className=\"text-[10px] font-semibold uppercase tracking-[.15em] text-muted-foreground\">\n            Live workspace\n          </span>\n        </div>\n        <h2 className=\"mt-3 text-2xl font-extrabold tracking-[-.04em] sm:text-3xl lg:text-4xl\">\n          {title}\n        </h2>\n        <p className=\"mt-2 max-w-3xl text-sm leading-6 text-muted-foreground\">\n          {detail}\n        </p>\n      </div>\n      {action && <div className=\"shrink-0\">{action}</div>}\n    </div>\n  );\n}\n\n",
  "put": "function PageIntro({\n  eyebrow,\n  title,\n  detail,\n  action,\n}: {\n  eyebrow: string;\n  title: string;\n  detail: string;\n  action?: React.ReactNode;\n}) {\n  // One small notice-board note with a paper clip on every module page (see components/notice-banner.tsx).\n  return <NoticeBanner level={1} eyebrow={eyebrow} title={title} detail={detail} action={action} />;\n}\n\n"
 },
 {
  "file": "artifacts/operation-database-system/src/App.tsx",
  "name": "meetings: Upcoming uses the grace window and sorts by time",
  "done": "const visibleMeetings = sortMeetings(",
  "find": "  const visibleMeetings = (list.data ?? []).filter((meeting: any) => {\n    if (meetingSearch.trim() && !String(meeting.title ?? \"\").toLowerCase().includes(meetingSearch.trim().toLowerCase())) return false;\n    const scheduled = Date.parse(String(meeting.scheduledAt ?? \"\"));\n    return meetingView === \"all\" || (meetingView === \"upcoming\" ? !Number.isFinite(scheduled) || scheduled >= Date.now() : Number.isFinite(scheduled) && scheduled < Date.now());\n  });\n",
  "put": "  const visibleMeetings = sortMeetings(\n    (list.data ?? []).filter((meeting: any) => {\n      if (meetingSearch.trim() && !String(meeting.title ?? \"\").toLowerCase().includes(meetingSearch.trim().toLowerCase())) return false;\n      return meetingInView(meeting.scheduledAt, meetingView);\n    }),\n    meetingView,\n  );\n"
 },
 {
  "file": "artifacts/operation-database-system/src/App.tsx",
  "name": "meetings: after creating, switch to the view that lists the new meeting",
  "done": "setMeetingView(viewForNewMeeting(",
  "find": "        onSuccess: () => {\n          setTitle(\"\");\n          setScheduledAt(\"\");\n          setProvider(\"internal\");",
  "put": "        onSuccess: () => {\n          setMeetingSearch(\"\");\n          setMeetingView(viewForNewMeeting(scheduledAt));\n          setTitle(\"\");\n          setScheduledAt(\"\");\n          setProvider(\"internal\");"
 },
 {
  "file": "artifacts/operation-database-system/src/index.css",
  "name": "notice-board banner styles (the banner component had none)",
  "done": "/* notice-board banner */",
  "append": true,
  "find": "",
  "put": "\n\n/* notice-board banner */\n.nb-wrap { position: relative; margin: 10px 2px 16px; }\n.nb-card { position: relative; display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 8px 14px;\n  padding: 10px 16px 10px 46px; border: 1px solid hsl(var(--border)); border-radius: 6px;\n  background: repeating-linear-gradient(180deg, transparent 0 21px, hsl(var(--primary) / .05) 21px 22px), linear-gradient(180deg, hsl(var(--card)), hsl(var(--accent) / .6));\n  box-shadow: 0 1px 0 hsl(0 0% 100% / .45) inset, 0 8px 16px -10px hsl(222 40% 10% / .4), 0 1px 2px hsl(222 40% 10% / .12);\n  transform: rotate(-.15deg); }\n.nb-card::after { content: \"\"; position: absolute; right: 0; bottom: 0; width: 14px; height: 14px; border-radius: 6px 0 0 0;\n  background: linear-gradient(135deg, hsl(var(--muted)) 50%, transparent 50%); opacity: .7; }\n.nb-clip { position: absolute; left: 14px; top: -13px; transform: rotate(-5deg); pointer-events: none; filter: drop-shadow(0 2px 1px hsl(0 0% 0% / .28)); }\n.nb-clip svg { width: 16px; height: 42px; display: block; }\n.nb-main { display: flex; align-items: center; gap: 10px; min-width: 0; flex: 1 1 260px; }\n.nb-icon { display: grid; place-items: center; flex: none; width: 32px; height: 32px; border-radius: 8px; background: hsl(var(--primary) / .1); color: hsl(var(--primary)); }\n.nb-text { min-width: 0; }\n.nb-titleline { display: flex; flex-wrap: wrap; align-items: baseline; gap: 4px 10px; }\n.nb-title { margin: 0; font-size: 18px; font-weight: 800; line-height: 1.2; letter-spacing: -.02em; }\n.nb-eyebrow { font: 700 9px/1 ui-monospace, monospace; text-transform: uppercase; letter-spacing: .16em; color: hsl(var(--primary));\n  border: 1px solid hsl(var(--primary) / .25); border-radius: 999px; padding: 3px 7px; background: hsl(var(--primary) / .06); }\n.nb-detail { margin: 2px 0 0; font-size: 12px; line-height: 1.35; color: hsl(var(--muted-foreground)); display: -webkit-box; -webkit-line-clamp: 1; -webkit-box-orient: vertical; overflow: hidden; }\n.nb-actions { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; }\n@media (max-width: 640px) { .nb-card { padding-left: 38px; transform: none; } .nb-detail { -webkit-line-clamp: 2; } .nb-title { font-size: 16px; } }\n@media (prefers-reduced-motion: reduce) { .nb-card { transform: none; } }\n"
 }
].map((e) => ({ ...e, file: join(root, e.file), count: e.count ?? 1, doneCount: e.doneCount ?? 1 }));

const occurrences = (text, needle) => (needle ? text.split(needle).length - 1 : 0);
const text = new Map();
for (const f of new Set(edits.map((e) => e.file))) {
  try { text.set(f, readFileSync(f, "utf8")); } catch { console.error(`ERROR: cannot read ${f}. Run this from the workspace root.`); process.exit(1); }
}
let changed = 0, skipped = 0;
for (const e of edits) {
  const t = text.get(e.file);
  if (occurrences(t, e.done) >= e.doneCount) { skipped++; console.log(`  already applied: ${e.name}`); continue; }
  if (e.append) { text.set(e.file, t + e.put); changed++; console.log(`  appended: ${e.name}`); continue; }
  const n = occurrences(t, e.find);
  if (n !== e.count) { console.error(`ERROR: "${e.name}": expected ${e.count} match(es) in ${e.file}, found ${n}. The file differs from the version this patch was made for. Nothing was changed.`); process.exit(1); }
  text.set(e.file, t.split(e.find).join(e.put));
  changed++; console.log(`  matched: ${e.name}`);
}
for (const [f, t] of text) writeFileSync(f, t);
console.log(`Phase 16 repair: ${changed} edit(s) written, ${skipped} already in place.`);
