#!/usr/bin/env node
/**
 * ODS phase 1: (1) who sees HR and Finance: the HR Manager owns HR, the Finance Manager owns Finance, the CEO sees both and is the only
 * approver; nobody else. (2) Speed: API answers are gzipped, timers relax while the live stream is on and pause in hidden tabs, and parts
 * nobody needs on the first screen load when opened. Needs the security patch (ods-sec.zip) applied first.
 * Idempotent and all-or-nothing: every anchor is checked first, and if any is missing NOTHING is written. Run from the workspace root.
 */
import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { join } from "node:path";
const root = process.cwd();
const edits = [
 {
  "file": "artifacts/api-server/src/lib/hr.ts",
  "find": "export const HR_WRITE_ROLES = new Set([\"ceo\"]);",
  "put": "export const HR_WRITE_ROLES = new Set([\"hr_manager\", \"ceo\"]);",
  "count": 1
 },
 {
  "file": "artifacts/api-server/src/lib/hr.ts",
  "find": "export const HR_VIEW_ROLES = new Set([\"ceo\"]);",
  "put": "export const HR_VIEW_ROLES = new Set([\"hr_manager\", \"ceo\"]);",
  "count": 1
 },
 {
  "file": "artifacts/api-server/src/lib/hr.ts",
  "find": "export const LEAVE_DECIDERS = new Set([\"ceo\"]);",
  "put": "export const LEAVE_DECIDERS = new Set([\"hr_manager\", \"ceo\"]);",
  "count": 1
 },
 {
  "file": "artifacts/api-server/src/lib/finance.ts",
  "find": "export const FIN_WRITE_ROLES = new Set([\"ceo\"]);",
  "put": "export const FIN_WRITE_ROLES = new Set([\"finance_manager\", \"ceo\"]);",
  "count": 1
 },
 {
  "file": "artifacts/api-server/src/lib/finance.ts",
  "find": "export const FIN_VIEW_ROLES = new Set([\"ceo\"]);",
  "put": "export const FIN_VIEW_ROLES = new Set([\"finance_manager\", \"ceo\"]);",
  "count": 1
 },
 {
  "file": "artifacts/api-server/src/lib/finance-plus.ts",
  "find": "export const PAYROLL_LINE_ROLES = new Set([\"ceo\"]);",
  "put": "export const PAYROLL_LINE_ROLES = new Set([\"finance_manager\", \"ceo\"]);",
  "count": 1
 },
 {
  "file": "artifacts/api-server/src/lib/finance-plus.ts",
  "find": "export const PAYROLL_TOTAL_ROLES = new Set([\"ceo\"]);",
  "put": "export const PAYROLL_TOTAL_ROLES = new Set([\"finance_manager\", \"ceo\"]);",
  "count": 1
 },
 {
  "file": "artifacts/api-server/src/lib/lifecycle.ts",
  "find": "export const LC_VIEW_ROLES = new Set([\"ceo\"]);",
  "put": "export const LC_VIEW_ROLES = new Set([\"hr_manager\", \"ceo\"]);",
  "count": 1
 },
 {
  "file": "artifacts/api-server/src/lib/lifecycle.ts",
  "find": "export const LC_WRITE_ROLES = new Set([\"ceo\"]);",
  "put": "export const LC_WRITE_ROLES = new Set([\"hr_manager\", \"ceo\"]);",
  "count": 1
 },
 {
  "file": "artifacts/api-server/src/lib/lifecycle.ts",
  "find": "export const SALARY_VIEW_ROLES = new Set([\"ceo\"]);",
  "put": "export const SALARY_VIEW_ROLES = new Set([\"hr_manager\", \"ceo\"]);",
  "count": 1
 },
 {
  "file": "artifacts/api-server/src/lib/recruitment.ts",
  "find": "export const RC_WRITE_ROLES = new Set([\"ceo\"]);",
  "put": "export const RC_WRITE_ROLES = new Set([\"hr_manager\", \"ceo\"]);",
  "count": 1
 },
 {
  "file": "artifacts/api-server/src/lib/recruitment.ts",
  "find": "export const RC_VIEW_ROLES = new Set([\"ceo\"]);",
  "put": "export const RC_VIEW_ROLES = new Set([\"hr_manager\", \"ceo\"]);",
  "count": 1
 },
 {
  "file": "artifacts/api-server/src/routes/performance.ts",
  "find": "const READERS = new Set([\"ceo\"]);",
  "put": "const READERS = new Set([\"hr_manager\", \"ceo\"]);",
  "count": 1
 },
 {
  "file": "artifacts/api-server/src/lib/performance.ts",
  "find": "  if (reviewerRole !== \"ceo\") return { ok: false, reason: \"Only the CEO can record performance reviews.\" };",
  "put": "  if (reviewerRole !== \"ceo\" && reviewerRole !== \"hr_manager\") return { ok: false, reason: \"Only the HR Manager or the CEO can record performance reviews.\" };",
  "count": 1
 },
 {
  "file": "artifacts/api-server/src/lib/finance.ts",
  "find": "{ ok: false, reason: \"Only the CEO records payments.\" }",
  "put": "{ ok: false, reason: \"Only the Finance Manager or the CEO records payments.\" }",
  "count": 1
 },
 {
  "file": "artifacts/api-server/src/lib/finance.ts",
  "find": "return FIN_APPROVER_ROLES.has(actor.role) ? { ok: true } : { ok: false, reason: \"Only the CEO can cancel an expense.\" };",
  "put": "return (actor.id === submitterId && FIN_WRITE_ROLES.has(actor.role)) || FIN_APPROVER_ROLES.has(actor.role) ? { ok: true } : { ok: false, reason: \"Only the person who submitted it or the CEO can cancel this expense.\" };",
  "count": 1
 },
 {
  "file": "artifacts/api-server/src/lib/hr.ts",
  "find": "{ ok: false, reason: \"Only the CEO can decide leave.\" }",
  "put": "{ ok: false, reason: \"Only the HR Manager or the CEO can decide leave.\" }",
  "count": 1
 },
 {
  "file": "artifacts/api-server/src/routes/hr.ts",
  "find": "Only the CEO can change HR records.",
  "put": "Only the HR Manager or the CEO can change HR records.",
  "count": 1
 },
 {
  "file": "artifacts/api-server/src/routes/hr-plus.ts",
  "find": "Only the CEO can change HR records.",
  "put": "Only the HR Manager or the CEO can change HR records.",
  "count": 1
 },
 {
  "file": "artifacts/api-server/src/routes/finance.ts",
  "find": "Only the CEO can change finance records.",
  "put": "Only the Finance Manager or the CEO can change finance records.",
  "count": 1
 },
 {
  "file": "artifacts/api-server/src/routes/finance-plus.ts",
  "find": "Only the CEO can change finance records.",
  "put": "Only the Finance Manager or the CEO can change finance records.",
  "count": 1
 },
 {
  "file": "artifacts/api-server/src/routes/lifecycle.ts",
  "find": "\"Only the CEO can do this.\"",
  "put": "\"Only the HR Manager or the CEO can do this.\"",
  "count": 1
 },
 {
  "file": "artifacts/api-server/src/routes/recruitment.ts",
  "find": "Only the CEO can change recruitment records.",
  "put": "Only the HR Manager or the CEO can change recruitment records.",
  "count": 1
 },
 {
  "file": "artifacts/api-server/src/routes/offers.ts",
  "find": "\"Only the CEO can do this.\"",
  "put": "\"Only the HR Manager or the CEO can do this.\"",
  "count": 1
 },
 {
  "file": "artifacts/api-server/src/routes/interviews.ts",
  "find": "Only the CEO can change interviews.",
  "put": "Only the HR Manager or the CEO can change interviews.",
  "count": 1
 },
 {
  "file": "artifacts/api-server/src/routes/assessments.ts",
  "find": "\"Only the CEO can do this.\"",
  "put": "\"Only the HR Manager or the CEO can do this.\"",
  "count": 1
 },
 {
  "file": "artifacts/operation-database-system/src/App.tsx",
  "find": "/** Finance workspace: the CEO alone. The API enforces the same rule. */\nfunction FinanceOnly({ children }: { children: React.ReactNode }) {\n  const { member, isLoading } = useCurrentMemberState();\n  if (isLoading) return <AuthLoading />;\n  return member?.role === \"ceo\" ? <>{children}</> : <NotFound />;",
  "put": "/** Finance workspace: the Finance Manager and the CEO. The API enforces the same rule. */\nfunction FinanceOnly({ children }: { children: React.ReactNode }) {\n  const { member, isLoading } = useCurrentMemberState();\n  if (isLoading) return <AuthLoading />;\n  return member?.role === \"ceo\" || member?.role === \"finance_manager\" ? <>{children}</> : <NotFound />;",
  "count": 1
 },
 {
  "file": "artifacts/operation-database-system/src/App.tsx",
  "find": "/** HR workspace: the CEO alone. The API enforces the same rule. */\nfunction HrOnly({ children }: { children: React.ReactNode }) {\n  const { member, isLoading } = useCurrentMemberState();\n  if (isLoading) return <AuthLoading />;\n  return member?.role === \"ceo\" ? <>{children}</> : <NotFound />;",
  "put": "/** HR workspace: the HR Manager and the CEO. The API enforces the same rule. */\nfunction HrOnly({ children }: { children: React.ReactNode }) {\n  const { member, isLoading } = useCurrentMemberState();\n  if (isLoading) return <AuthLoading />;\n  return member?.role === \"ceo\" || member?.role === \"hr_manager\" ? <>{children}</> : <NotFound />;",
  "count": 1
 },
 {
  "file": "artifacts/operation-database-system/src/App.tsx",
  "find": "/** Performance Intelligence: the CEO only (the API enforces the same rule; this only hides the page). */\nfunction PerformanceOnly({ children }: { children: React.ReactNode }) {\n  const { member, isLoading } = useCurrentMemberState();\n  if (isLoading) return <AuthLoading />;\n  return member?.role === \"ceo\" ? <>{children}</> : <NotFound />;",
  "put": "/** Performance Intelligence: the HR Manager and the CEO (the API enforces the same rule; this only hides the page). */\nfunction PerformanceOnly({ children }: { children: React.ReactNode }) {\n  const { member, isLoading } = useCurrentMemberState();\n  if (isLoading) return <AuthLoading />;\n  return member?.role === \"ceo\" || member?.role === \"hr_manager\" ? <>{children}</> : <NotFound />;",
  "count": 1
 },
 {
  "file": "artifacts/operation-database-system/src/App.tsx",
  "find": "(!item.performanceOnly || me?.role === \"ceo\") &&",
  "put": "(!item.performanceOnly || me?.role === \"ceo\" || me?.role === \"hr_manager\") &&",
  "count": 2
 },
 {
  "file": "artifacts/operation-database-system/src/App.tsx",
  "find": "(!item.financeOnly || me?.role === \"ceo\") &&",
  "put": "(!item.financeOnly || me?.role === \"ceo\" || me?.role === \"finance_manager\") &&",
  "count": 2
 },
 {
  "file": "artifacts/operation-database-system/src/App.tsx",
  "find": "(!item.hrOnly || me?.role === \"ceo\") &&",
  "put": "(!item.hrOnly || me?.role === \"ceo\" || me?.role === \"hr_manager\") &&",
  "count": 2
 },
 {
  "file": "artifacts/operation-database-system/src/App.tsx",
  "find": "  // Finance Manager: Traffic & Money billing pages only. The Finance workspace is the CEO's alone. No NOC, admin or people powers.\n  if (role === \"finance_manager\") {\n    return [\n      { id: \"traffic-money\"",
  "put": "  // Finance Manager: the Finance workspace and the Traffic & Money billing pages. No NOC, admin or people powers.\n  if (role === \"finance_manager\") {\n    return [\n      { id: \"finance\", label: \"Finance\", icon: BarChart3, items: [\"/finance\"] },\n      { id: \"traffic-money\"",
  "count": 1
 },
 {
  "file": "artifacts/operation-database-system/src/App.tsx",
  "find": "  // HR Manager: HR is the CEO's alone now, so this role only has the shared workspace tools.\n  if (role === \"hr_manager\") {\n    return [\n      translation, communication, workspace,",
  "put": "  // HR Manager: the whole HR workspace (employees, recruitment, performance). No NOC, admin or billing powers.\n  if (role === \"hr_manager\") {\n    return [\n      { id: \"hr\", label: \"HR\", icon: UserRound, items: [\"/hr\", \"/performance\"] },\n      translation, communication, workspace,",
  "count": 1
 },
 {
  "file": "artifacts/operation-database-system/src/components/finance-page.tsx",
  "find": "if (role !== \"ceo\") return null;\n  const write = role === \"ceo\", approve = role === \"ceo\";",
  "put": "if (role !== \"ceo\" && role !== \"finance_manager\") return null;\n  const write = role === \"finance_manager\" || role === \"ceo\", approve = role === \"ceo\";",
  "count": 1
 },
 {
  "file": "artifacts/operation-database-system/src/components/hr-page.tsx",
  "find": "if (role !== \"ceo\") return null;\n  return <Inner write={role === \"ceo\"} showReason={role === \"ceo\"} role={role} me={member?.id} />;",
  "put": "if (role !== \"ceo\" && role !== \"hr_manager\") return null;\n  return <Inner write={role === \"hr_manager\" || role === \"ceo\"} showReason={role === \"hr_manager\" || role === \"ceo\"} role={role} me={member?.id} />;",
  "count": 1
 },
 {
  "file": "artifacts/operation-database-system/src/components/hr-page.tsx",
  "find": "Only the CEO decides leave, and only the CEO sees leave reasons. A balance",
  "put": "The HR Manager decides leave (the CEO decides the HR Manager's own), and only the HR Manager and the CEO see leave reasons. A balance",
  "count": 1
 },
 {
  "file": "artifacts/operation-database-system/src/hooks/use-nav-badges.ts",
  "find": "const HR_ROLES = [\"hr_manager\", \"ceo\", \"director\"];",
  "put": "const HR_ROLES = [\"hr_manager\", \"ceo\"];",
  "count": 1
 },
 {
  "file": "artifacts/operation-database-system/src/hooks/use-nav-badges.ts",
  "find": "const FIN_ROLES = [\"finance_manager\", \"ceo\", \"director\"];",
  "put": "const FIN_ROLES = [\"finance_manager\", \"ceo\"];",
  "count": 1
 },
 {
  "file": "artifacts/api-server/src/lib/finance-hr-auth.test.ts",
  "find": "test(\"role sets: HR and Finance belong to the CEO alone; nobody else (not even the Cloud Administrator) gets in\", () => {\n  assert.deepEqual([...FIN_VIEW_ROLES], [\"ceo\"]);\n  assert.deepEqual([...FIN_WRITE_ROLES], [\"ceo\"]);\n  assert.deepEqual([...FIN_APPROVER_ROLES], [\"ceo\"]);\n  assert.deepEqual([...HR_VIEW_ROLES], [\"ceo\"]);\n  assert.deepEqual([...HR_WRITE_ROLES], [\"ceo\"]);\n  assert.deepEqual([...LEAVE_DECIDERS], [\"ceo\"]);\n  for (const set of [FIN_VIEW_ROLES, FIN_WRITE_ROLES, HR_VIEW_ROLES, HR_WRITE_ROLES, LEAVE_DECIDERS]) for (const r of [\"superadmin\", \"director\", \"finance_manager\", \"hr_manager\", \"super_admin\", \"admin\", \"member\", \"read_only_member\"]) assert.equal(set.has(r), false, r);",
  "put": "test(\"role sets: HR belongs to the HR Manager and the CEO, Finance to the Finance Manager and the CEO; nobody else (not even the Cloud Administrator) gets in\", () => {\n  assert.deepEqual([...FIN_VIEW_ROLES].sort(), [\"ceo\", \"finance_manager\"]);\n  assert.deepEqual([...FIN_WRITE_ROLES].sort(), [\"ceo\", \"finance_manager\"]);\n  assert.deepEqual([...FIN_APPROVER_ROLES], [\"ceo\"]);   // the Finance Manager prepares, only the CEO approves\n  assert.deepEqual([...HR_VIEW_ROLES].sort(), [\"ceo\", \"hr_manager\"]);\n  assert.deepEqual([...HR_WRITE_ROLES].sort(), [\"ceo\", \"hr_manager\"]);\n  assert.deepEqual([...LEAVE_DECIDERS].sort(), [\"ceo\", \"hr_manager\"]);\n  for (const r of [\"superadmin\", \"director\", \"super_admin\", \"admin\", \"member\", \"read_only_member\"]) for (const set of [FIN_VIEW_ROLES, FIN_WRITE_ROLES, HR_VIEW_ROLES, HR_WRITE_ROLES, LEAVE_DECIDERS]) assert.equal(set.has(r), false, r);\n  for (const set of [HR_VIEW_ROLES, HR_WRITE_ROLES, LEAVE_DECIDERS]) assert.equal(set.has(\"finance_manager\"), false, \"Finance does not see HR\");\n  for (const set of [FIN_VIEW_ROLES, FIN_WRITE_ROLES]) assert.equal(set.has(\"hr_manager\"), false, \"HR does not see Finance\");",
  "count": 1
 },
 {
  "file": "artifacts/api-server/src/lib/finance-hr-auth.test.ts",
  "find": "  assert.match(app, /return member\\?\\.role === \"ceo\" \\? <>\\{children\\}<\\/> : <NotFound \\/>;/); // FinanceOnly and HrOnly: the CEO alone",
  "put": "  assert.match(app, /return member\\?\\.role === \"ceo\" \\|\\| member\\?\\.role === \"finance_manager\" \\? <>\\{children\\}<\\/> : <NotFound \\/>;/); // FinanceOnly\n  assert.match(app, /return member\\?\\.role === \"ceo\" \\|\\| member\\?\\.role === \"hr_manager\" \\? <>\\{children\\}<\\/> : <NotFound \\/>;/); // HrOnly",
  "count": 1
 },
 {
  "file": "artifacts/api-server/src/lib/finance-hr-auth.test.ts",
  "find": "  assert.match(fp, /if \\(role !== \"ceo\"\\) return null/);\n  assert.match(hp, /if \\(role !== \"ceo\"\\) return null/);",
  "put": "  assert.match(fp, /if \\(role !== \"ceo\" && role !== \"finance_manager\"\\) return null/);\n  assert.match(hp, /if \\(role !== \"ceo\" && role !== \"hr_manager\"\\) return null/);",
  "count": 1
 },
 {
  "file": "artifacts/api-server/src/lib/finance.test.ts",
  "find": "test(\"expenses: only the CEO decides, pays and cancels them (the CEO is the only person in Finance)\", () => {\n  assert.equal(mayDecideExpense(\"approve\", { id: 1, role: \"ceo\" }, 9).ok, true);\n  assert.equal(mayDecideExpense(\"approve\", { id: 9, role: \"ceo\" }, 9).ok, true); // the CEO may decide their own entry: nobody else can see Finance\n  for (const role of [\"superadmin\", \"super_admin\", \"admin\", \"member\", \"hr_manager\", \"finance_manager\", \"director\"]) {\n    assert.equal(mayDecideExpense(\"approve\", { id: 3, role }, 9).ok, false, role);\n    assert.equal(mayDecideExpense(\"paid\", { id: 3, role }, 9).ok, false, role);\n    assert.equal(mayDecideExpense(\"cancel\", { id: 9, role }, 9).ok, false, role);\n  }\n  assert.equal(mayDecideExpense(\"paid\", { id: 1, role: \"ceo\" }, 9).ok, true);\n  assert.equal(mayDecideExpense(\"cancel\", { id: 1, role: \"ceo\" }, 9).ok, true);\n});",
  "put": "test(\"expenses: the Finance Manager prepares and pays, only the CEO approves; nobody approves their own\", () => {\n  assert.equal(mayDecideExpense(\"approve\", { id: 1, role: \"ceo\" }, 9).ok, true);\n  assert.equal(mayDecideExpense(\"approve\", { id: 9, role: \"ceo\" }, 9).ok, true); // the CEO may decide their own entry\n  for (const role of [\"superadmin\", \"super_admin\", \"admin\", \"member\", \"hr_manager\", \"finance_manager\", \"director\"]) assert.equal(mayDecideExpense(\"approve\", { id: 3, role }, 9).ok, false, `${role} never approves`);\n  assert.equal(mayDecideExpense(\"paid\", { id: 4, role: \"finance_manager\" }, 9).ok, true);\n  assert.equal(mayDecideExpense(\"paid\", { id: 1, role: \"ceo\" }, 9).ok, true);\n  for (const role of [\"superadmin\", \"super_admin\", \"admin\", \"member\", \"hr_manager\", \"director\"]) assert.equal(mayDecideExpense(\"paid\", { id: 3, role }, 9).ok, false, `${role} never pays`);\n  assert.equal(mayDecideExpense(\"cancel\", { id: 9, role: \"finance_manager\" }, 9).ok, true, \"the Finance Manager can cancel their own expense\");\n  assert.equal(mayDecideExpense(\"cancel\", { id: 4, role: \"finance_manager\" }, 9).ok, false, \"but not somebody else's\");\n  assert.equal(mayDecideExpense(\"cancel\", { id: 1, role: \"ceo\" }, 9).ok, true);\n  assert.equal(mayDecideExpense(\"cancel\", { id: 9, role: \"hr_manager\" }, 9).ok, false);\n});",
  "count": 1
 },
 {
  "file": "artifacts/api-server/src/lib/hr.test.ts",
  "find": "test(\"leave decisions: only the CEO decides (including their own); everyone else may only cancel their own request\", () => {",
  "put": "test(\"leave decisions: the HR Manager and the CEO decide; nobody decides their own except the CEO; everyone else may only cancel their own request\", () => {",
  "count": 1
 },
 {
  "file": "artifacts/api-server/src/lib/hr.test.ts",
  "find": "  assert.equal(mayDecideLeave(\"approve\", { id: 1, role: \"ceo\" }, 9).ok, true);\n  assert.equal(mayDecideLeave(\"approve\", { id: 9, role: \"ceo\" }, 9).ok, true); // the CEO is the only decider\n  assert.equal(mayDecideLeave(\"approve\", { id: 1, role: \"superadmin\" }, 9).ok, false);\n  assert.equal(mayDecideLeave(\"approve\", { id: 9, role: \"superadmin\" }, 9).ok, false);\n  for (const role of [\"member\", \"admin\", \"super_admin\", \"director\", \"hr_manager\", \"finance_manager\"])",
  "put": "  assert.equal(mayDecideLeave(\"approve\", { id: 1, role: \"ceo\" }, 9).ok, true);\n  assert.equal(mayDecideLeave(\"approve\", { id: 9, role: \"ceo\" }, 9).ok, true); // the CEO is the top decider\n  assert.equal(mayDecideLeave(\"approve\", { id: 7, role: \"hr_manager\" }, 9).ok, true);\n  assert.equal(mayDecideLeave(\"reject\", { id: 9, role: \"hr_manager\" }, 9).ok, false, \"the HR Manager never decides their own leave: the CEO does\");\n  assert.equal(mayDecideLeave(\"approve\", { id: 1, role: \"superadmin\" }, 9).ok, false);\n  for (const role of [\"member\", \"admin\", \"super_admin\", \"director\", \"finance_manager\"])",
  "count": 1
 },
 {
  "file": "artifacts/api-server/src/lib/performance.test.ts",
  "find": "  // HR Manager: no longer reviews anyone (HR is the CEO's alone)\n  assert.equal(mayReview(\"hr_manager\", 7, \"member\", 2).ok, false);\n  assert.equal(mayReview(\"hr_manager\", 7, \"admin\", 2).ok, false);",
  "put": "  // HR Manager: may review employees, never executives or themselves\n  assert.equal(mayReview(\"hr_manager\", 7, \"member\", 2).ok, true);\n  assert.equal(mayReview(\"hr_manager\", 7, \"admin\", 2).ok, true);",
  "count": 1
 },
 {
  "file": "artifacts/api-server/src/lib/performance-routes-auth.test.ts",
  "find": "test(\"only the CEO can read or write\", () => {\n  assert.match(src, /const READERS = new Set\\(\\[\"ceo\"\\]\\)/);",
  "put": "test(\"only the HR Manager and the CEO can read or write\", () => {\n  assert.match(src, /const READERS = new Set\\(\\[\"hr_manager\", \"ceo\"\\]\\)/);",
  "count": 1
 },
 {
  "file": "artifacts/api-server/src/lib/phase8.test.ts",
  "find": "test(\"payroll: run validation, only the CEO decides and pays, payslip only after approval, per-person lines never reach anyone but the CEO\", () => {",
  "put": "test(\"payroll: run validation, the Finance Manager prepares and pays, only the CEO approves, payslip only after approval, per-person lines reach only Finance and the CEO\", () => {",
  "count": 1
 },
 {
  "file": "artifacts/api-server/src/lib/phase8.test.ts",
  "find": "  assert.equal(mayDecideRun(\"approve\", { id: 2, role: \"ceo\" }, 2).ok, true); // the CEO may decide their own run\n  assert.equal(mayDecideRun(\"approve\", { id: 3, role: \"director\" }, 2).ok, false);\n  assert.equal(mayDecideRun(\"paid\", { id: 1, role: \"ceo\" }, 2).ok, true);\n  assert.equal(mayDecideRun(\"paid\", { id: 2, role: \"superadmin\" }, 2).ok, false);",
  "put": "  assert.equal(mayDecideRun(\"approve\", { id: 2, role: \"ceo\" }, 2).ok, true); // the CEO may decide their own run\n  assert.equal(mayDecideRun(\"approve\", { id: 2, role: \"finance_manager\" }, 2).ok, false); // the preparer never approves\n  assert.equal(mayDecideRun(\"approve\", { id: 3, role: \"director\" }, 2).ok, false);\n  assert.equal(mayDecideRun(\"paid\", { id: 1, role: \"ceo\" }, 2).ok, true);\n  assert.equal(mayDecideRun(\"paid\", { id: 4, role: \"finance_manager\" }, 2).ok, true);\n  assert.equal(mayDecideRun(\"paid\", { id: 2, role: \"superadmin\" }, 2).ok, false);",
  "count": 1
 },
 {
  "file": "artifacts/api-server/src/lib/phase8.test.ts",
  "find": "assert.deepEqual([...PAYROLL_LINE_ROLES], [\"ceo\"]);",
  "put": "assert.deepEqual([...PAYROLL_LINE_ROLES].sort(), [\"ceo\", \"finance_manager\"]);",
  "count": 1
 },
 {
  "file": "artifacts/api-server/src/lib/phase16-wiring.test.ts",
  "find": "test(\"Finance and HR menu and pages: the CEO alone\", () => {\n  assert.equal((APP.match(/\\(!item\\.financeOnly \\|\\| me\\?\\.role === \"ceo\"\\)/g) ?? []).length, 2);\n  assert.equal((APP.match(/\\(!item\\.hrOnly \\|\\| me\\?\\.role === \"ceo\"\\)/g) ?? []).length, 2);\n  assert.doesNotMatch(APP, /member\\?\\.role === \"(finance|hr)_manager\" \\|\\| isExecViewer/);",
  "put": "test(\"Finance and HR menu and pages: Finance for the Finance Manager and the CEO, HR for the HR Manager and the CEO\", () => {\n  assert.equal((APP.match(/\\(!item\\.financeOnly \\|\\| me\\?\\.role === \"ceo\" \\|\\| me\\?\\.role === \"finance_manager\"\\)/g) ?? []).length, 2);\n  assert.equal((APP.match(/\\(!item\\.hrOnly \\|\\| me\\?\\.role === \"ceo\" \\|\\| me\\?\\.role === \"hr_manager\"\\)/g) ?? []).length, 2);\n  assert.doesNotMatch(APP, /member\\?\\.role === \"(finance|hr)_manager\" \\|\\| isExecViewer/);",
  "count": 1
 },
 {
  "file": "artifacts/operation-database-system/src/lib/nav-structure.test.ts",
  "find": "test(\"HR, Finance, Performance and the Direction Center open for the CEO alone, in the route guards and in every menu filter\", () => {\n  const app = readFileSync(new URL(\"../App.tsx\", import.meta.url), \"utf8\");\n  for (const g of [\"FinanceOnly\", \"HrOnly\", \"PerformanceOnly\"]) {\n    const i = app.indexOf(`function ${g}(`);\n    const body = app.slice(i, app.indexOf(\"\\n}\\n\", i));\n    assert.match(body, /member\\?\\.role === \"ceo\" \\? <>\\{children\\}<\\/> : <NotFound \\/>/, g);\n    assert.doesNotMatch(body, /superadmin|hr_manager|isExecViewer/, g);\n  }\n  for (const flag of [\"financeOnly\", \"hrOnly\", \"performanceOnly\"]) {\n    const hits = app.match(new RegExp(`\\\\(!item\\\\.${flag} \\\\|\\\\| me\\\\?\\\\.role === \"ceo\"\\\\)`, \"g\")) ?? [];\n    assert.equal(hits.length, 2, `${flag} filter (sidebar + mobile)`);\n  }\n  assert.ok(!app.includes('if (role === \"hr_manager\") {\\n    return [\\n      { id: \"hr\"'), \"HR Manager has no HR group left\");\n});",
  "put": "test(\"HR and Performance open for the HR Manager and the CEO, Finance for the Finance Manager and the CEO, the Direction Center for the CEO alone\", () => {\n  const app = readFileSync(new URL(\"../App.tsx\", import.meta.url), \"utf8\");\n  const ROLES = { FinanceOnly: \"finance_manager\", HrOnly: \"hr_manager\", PerformanceOnly: \"hr_manager\" };\n  for (const [g, who] of Object.entries(ROLES)) {\n    const i = app.indexOf(`function ${g}(`);\n    const body = app.slice(i, app.indexOf(\"\\n}\\n\", i));\n    assert.ok(body.includes(`member?.role === \"ceo\" || member?.role === \"${who}\" ? <>{children}</> : <NotFound />`), g);\n    assert.doesNotMatch(body, /superadmin|isExecViewer|director/, g);\n  }\n  const flags = { financeOnly: \"finance_manager\", hrOnly: \"hr_manager\", performanceOnly: \"hr_manager\" };\n  for (const [flag, who] of Object.entries(flags)) assert.equal(app.split(`(!item.${flag} || me?.role === \"ceo\" || me?.role === \"${who}\")`).length - 1, 2, `${flag} filter (sidebar + mobile)`);\n  const direction = app.match(/href: \"\\/direction-center\"[^}]*}/)?.[0] ?? \"\";\n  assert.ok(direction.includes(\"financeOnly: true\") && direction.includes(\"hrOnly: true\"), \"Direction Center needs both, so only the CEO passes\");\n  assert.ok(app.includes('if (role === \"hr_manager\") {\\n    return [\\n      { id: \"hr\", label: \"HR\"'), \"HR Manager has the HR group\");\n  assert.ok(app.includes('if (role === \"finance_manager\") {\\n    return [\\n      { id: \"finance\", label: \"Finance\"'), \"Finance Manager has the Finance group\");\n});",
  "count": 1
 },
 {
  "file": "artifacts/api-server/src/lib/ceo-only.test.ts",
  "find": "test(\"every HR, Finance, payroll, lifecycle, recruitment and performance role set is the CEO alone\", () => {\n  const sets = { HR_VIEW_ROLES, HR_WRITE_ROLES, LEAVE_DECIDERS, FIN_VIEW_ROLES, FIN_WRITE_ROLES, FIN_APPROVER_ROLES, PAYROLL_LINE_ROLES, PAYROLL_TOTAL_ROLES, PAYROLL_APPROVER_ROLES,\n    LC_VIEW_ROLES, LC_WRITE_ROLES, SALARY_VIEW_ROLES, CHANGE_DECIDERS, RC_VIEW_ROLES, RC_WRITE_ROLES, RC_APPROVERS, SELECTION_APPROVERS };\n  for (const [name, set] of Object.entries(sets)) assert.deepEqual([...set], [\"ceo\"], name);\n  assert.match(route(\"performance.ts\"), /const READERS = new Set\\(\\[\"ceo\"\\]\\)/);\n});",
  "put": "test(\"who may do what: HR Manager and CEO in HR, Finance Manager and CEO in Finance, and ONLY the CEO approves\", () => {\n  const hr = { HR_VIEW_ROLES, HR_WRITE_ROLES, LEAVE_DECIDERS, LC_VIEW_ROLES, LC_WRITE_ROLES, SALARY_VIEW_ROLES, RC_VIEW_ROLES, RC_WRITE_ROLES };\n  const finance = { FIN_VIEW_ROLES, FIN_WRITE_ROLES, PAYROLL_LINE_ROLES, PAYROLL_TOTAL_ROLES };\n  const approvers = { FIN_APPROVER_ROLES, PAYROLL_APPROVER_ROLES, CHANGE_DECIDERS, RC_APPROVERS, SELECTION_APPROVERS };\n  for (const [name, set] of Object.entries(hr)) assert.deepEqual([...set].sort(), [\"ceo\", \"hr_manager\"], name);\n  for (const [name, set] of Object.entries(finance)) assert.deepEqual([...set].sort(), [\"ceo\", \"finance_manager\"], name);\n  for (const [name, set] of Object.entries(approvers)) assert.deepEqual([...set], [\"ceo\"], `${name}: proposals are made by HR / Finance, decided by the CEO`);\n  assert.match(route(\"performance.ts\"), /const READERS = new Set\\(\\[\"hr_manager\", \"ceo\"\\]\\)/);\n  for (const r of [\"superadmin\", \"director\", \"super_admin\", \"admin\", \"member\", \"read_only_member\"]) for (const set of [...Object.values(hr), ...Object.values(finance)]) assert.equal(set.has(r), false, r);\n});",
  "count": 1
 },
 {
  "file": "artifacts/api-server/src/app.ts",
  "find": "import router from \"./routes\";\n",
  "put": "import router from \"./routes\";\nimport { gzipJson } from \"./lib/gzip-json\";\n",
  "count": 1
 },
 {
  "file": "artifacts/api-server/src/app.ts",
  "find": "app.use(\"/api\", router);\n",
  "put": "app.use(\"/api\", gzipJson()); // smaller JSON answers (gzip) + ETag/304; live streams and downloads are untouched\napp.use(\"/api\", router);\n",
  "count": 1
 },
 {
  "file": "artifacts/operation-database-system/src/components/alaris-hub.tsx",
  "find": "refetchInterval: 30_000",
  "put": "refetchInterval: poll(30_000)",
  "count": 1
 },
 {
  "file": "artifacts/operation-database-system/src/components/alaris-hub.tsx",
  "find": "refetchInterval: 60_000",
  "put": "refetchInterval: poll(60_000)",
  "count": 1
 },
 {
  "file": "artifacts/operation-database-system/src/components/alaris-hub.tsx",
  "find": "import { useState } from \"react\";\n",
  "put": "import { useState } from \"react\";\nimport { poll } from \"@/lib/poll\";\n",
  "count": 1
 },
 {
  "file": "artifacts/operation-database-system/src/components/alarms-panel.tsx",
  "find": "refetchInterval: 10000",
  "put": "refetchInterval: poll(10000)",
  "count": 1
 },
 {
  "file": "artifacts/operation-database-system/src/components/alarms-panel.tsx",
  "find": "import { useState } from \"react\";\n",
  "put": "import { useState } from \"react\";\nimport { poll } from \"@/lib/poll\";\n",
  "count": 1
 },
 {
  "file": "artifacts/operation-database-system/src/components/change-management.tsx",
  "find": "refetchInterval: 15_000",
  "put": "refetchInterval: poll(15_000)",
  "count": 1
 },
 {
  "file": "artifacts/operation-database-system/src/components/change-management.tsx",
  "find": "refetchInterval: 20_000",
  "put": "refetchInterval: poll(20_000)",
  "count": 1
 },
 {
  "file": "artifacts/operation-database-system/src/components/change-management.tsx",
  "find": "import { useState } from \"react\";\n",
  "put": "import { useState } from \"react\";\nimport { poll } from \"@/lib/poll\";\n",
  "count": 1
 },
 {
  "file": "artifacts/operation-database-system/src/components/cloud-admin-extras.tsx",
  "find": "refetchInterval: 15000",
  "put": "refetchInterval: poll(15000)",
  "count": 1
 },
 {
  "file": "artifacts/operation-database-system/src/components/cloud-admin-extras.tsx",
  "find": "refetchInterval: 30000",
  "put": "refetchInterval: poll(30000)",
  "count": 3
 },
 {
  "file": "artifacts/operation-database-system/src/components/direction-center.tsx",
  "find": "refetchInterval: 120_000",
  "put": "refetchInterval: poll(120_000)",
  "count": 2
 },
 {
  "file": "artifacts/operation-database-system/src/components/direction-center.tsx",
  "find": "refetchInterval: 60_000",
  "put": "refetchInterval: poll(60_000)",
  "count": 1
 },
 {
  "file": "artifacts/operation-database-system/src/components/direction-center.tsx",
  "find": "import { useState } from \"react\";\n",
  "put": "import { useState } from \"react\";\nimport { poll } from \"@/lib/poll\";\n",
  "count": 1
 },
 {
  "file": "artifacts/operation-database-system/src/components/executive-desk.tsx",
  "find": "refetchInterval: 20000",
  "put": "refetchInterval: poll(20000)",
  "count": 1
 },
 {
  "file": "artifacts/operation-database-system/src/components/executive-desk.tsx",
  "find": "refetchInterval: 30000",
  "put": "refetchInterval: poll(30000)",
  "count": 1
 },
 {
  "file": "artifacts/operation-database-system/src/components/hr-page.tsx",
  "find": "refetchInterval: 60000",
  "put": "refetchInterval: poll(60000)",
  "count": 1
 },
 {
  "file": "artifacts/operation-database-system/src/components/hr-page.tsx",
  "find": "import { lazy, Suspense, useState } from \"react\";\n",
  "put": "import { lazy, Suspense, useState } from \"react\";\nimport { poll } from \"@/lib/poll\";\n",
  "count": 1
 },
 {
  "file": "artifacts/operation-database-system/src/components/layer-bar.tsx",
  "find": "refetchInterval: 30000",
  "put": "refetchInterval: poll(30000)",
  "count": 1
 },
 {
  "file": "artifacts/operation-database-system/src/components/layer-bar.tsx",
  "find": "import { useEffect, useState } from \"react\";\n",
  "put": "import { useEffect, useState } from \"react\";\nimport { poll } from \"@/lib/poll\";\n",
  "count": 1
 },
 {
  "file": "artifacts/operation-database-system/src/components/leave-page.tsx",
  "find": "refetchInterval: 60000",
  "put": "refetchInterval: poll(60000)",
  "count": 1
 },
 {
  "file": "artifacts/operation-database-system/src/components/leave-page.tsx",
  "find": "import { useState } from \"react\";\n",
  "put": "import { useState } from \"react\";\nimport { poll } from \"@/lib/poll\";\n",
  "count": 1
 },
 {
  "file": "artifacts/operation-database-system/src/components/messaging-assurance.tsx",
  "find": "refetchInterval: 10000",
  "put": "refetchInterval: poll(10000)",
  "count": 1
 },
 {
  "file": "artifacts/operation-database-system/src/components/messaging-assurance.tsx",
  "find": "refetchInterval: 15000",
  "put": "refetchInterval: poll(15000)",
  "count": 1
 },
 {
  "file": "artifacts/operation-database-system/src/components/messaging-assurance.tsx",
  "find": "refetchInterval: 5000",
  "put": "refetchInterval: poll(5000)",
  "count": 2
 },
 {
  "file": "artifacts/operation-database-system/src/components/messaging-assurance.tsx",
  "find": "import { useState, Fragment } from \"react\";\n",
  "put": "import { useState, Fragment } from \"react\";\nimport { poll } from \"@/lib/poll\";\n",
  "count": 1
 },
 {
  "file": "artifacts/operation-database-system/src/components/network-guard.tsx",
  "find": "refetchInterval: 15000",
  "put": "refetchInterval: poll(15000)",
  "count": 1
 },
 {
  "file": "artifacts/operation-database-system/src/components/network-guard.tsx",
  "find": "refetchInterval: 20000",
  "put": "refetchInterval: poll(20000)",
  "count": 1
 },
 {
  "file": "artifacts/operation-database-system/src/components/network-guard.tsx",
  "find": "import { useEffect, useState } from \"react\";\n",
  "put": "import { useEffect, useState } from \"react\";\nimport { poll } from \"@/lib/poll\";\n",
  "count": 1
 },
 {
  "file": "artifacts/operation-database-system/src/components/telemetry-panel.tsx",
  "find": "refetchInterval: 15000",
  "put": "refetchInterval: poll(15000)",
  "count": 1
 },
 {
  "file": "artifacts/operation-database-system/src/components/telemetry-panel.tsx",
  "find": "refetchInterval: 30000",
  "put": "refetchInterval: poll(30000)",
  "count": 1
 },
 {
  "file": "artifacts/operation-database-system/src/components/telemetry-panel.tsx",
  "find": "import { useEffect, useState } from \"react\";\n",
  "put": "import { useEffect, useState } from \"react\";\nimport { poll } from \"@/lib/poll\";\n",
  "count": 1
 },
 {
  "file": "artifacts/operation-database-system/src/components/work-tools.tsx",
  "find": "refetchInterval: 15_000",
  "put": "refetchInterval: poll(15_000)",
  "count": 1
 },
 {
  "file": "artifacts/operation-database-system/src/components/work-tools.tsx",
  "find": "refetchInterval: 30_000",
  "put": "refetchInterval: poll(30_000)",
  "count": 1
 },
 {
  "file": "artifacts/operation-database-system/src/components/work-tools.tsx",
  "find": "refetchInterval: 60_000",
  "put": "refetchInterval: poll(60_000)",
  "count": 1
 },
 {
  "file": "artifacts/operation-database-system/src/components/traffic-ui.tsx",
  "find": "import { apiFetch, apiUrl } from \"@/lib/api-fetch\";\n",
  "put": "import { apiFetch, apiUrl } from \"@/lib/api-fetch\";\nimport { isLive } from \"@/lib/live-events\";\nimport { pollMs } from \"@/lib/poll\";\n",
  "count": 1
 },
 {
  "file": "artifacts/operation-database-system/src/components/traffic-ui.tsx",
  "find": "    const t = every ? setInterval(run, every) : null;\n    return () => { live = false; if (t) clearInterval(t); };",
  "put": "    const t = every ? setInterval(() => { if (!document.hidden) run(); }, pollMs(every, isLive())) : null;\n    const back = () => { if (every && !document.hidden) run(); };\n    if (every) document.addEventListener(\"visibilitychange\", back);\n    return () => { live = false; if (t) clearInterval(t); document.removeEventListener(\"visibilitychange\", back); };",
  "count": 1
 },
 {
  "file": "artifacts/operation-database-system/src/App.tsx",
  "find": "import LiveSupportCustomers from \"@/components/live-support-customers\";",
  "put": "const LiveSupportCustomers = lazy(() => import(\"@/components/live-support-customers\"));",
  "count": 1
 },
 {
  "file": "artifacts/operation-database-system/src/App.tsx",
  "find": "import ProfilePage from \"@/components/profile-editor\";",
  "put": "const ProfilePage = lazy(() => import(\"@/components/profile-editor\"));",
  "count": 1
 },
 {
  "file": "artifacts/operation-database-system/src/App.tsx",
  "find": "import { CustomerPortal, LiveSupportPortal, PortalTrack } from \"@/components/portal\";",
  "put": "const CustomerPortal = lazy(() => import(\"@/components/portal\").then((m) => ({ default: m.CustomerPortal })));\nconst LiveSupportPortal = lazy(() => import(\"@/components/portal\").then((m) => ({ default: m.LiveSupportPortal })));\nconst PortalTrack = lazy(() => import(\"@/components/portal\").then((m) => ({ default: m.PortalTrack })));",
  "count": 1
 },
 {
  "file": "artifacts/operation-database-system/src/App.tsx",
  "find": "import TelemetryPanel from \"@/components/telemetry-panel\";",
  "put": "const TelemetryPanel = lazy(() => import(\"@/components/telemetry-panel\"));",
  "count": 1
 },
 {
  "file": "artifacts/operation-database-system/src/App.tsx",
  "find": "import MeetingCalendar from \"@/components/meeting-calendar\";",
  "put": "const MeetingCalendar = lazy(() => import(\"@/components/meeting-calendar\"));",
  "count": 1
 },
 {
  "file": "artifacts/operation-database-system/src/App.tsx",
  "find": "import MyWorkspace from \"@/components/my-workspace\";",
  "put": "const MyWorkspace = lazy(() => import(\"@/components/my-workspace\"));",
  "count": 1
 },
 {
  "file": "artifacts/operation-database-system/src/App.tsx",
  "find": "<ProfilePage />",
  "put": "<Suspense fallback={<AuthLoading />}><ProfilePage /></Suspense>",
  "count": 1
 },
 {
  "file": "artifacts/operation-database-system/src/App.tsx",
  "find": "<MyWorkspace />",
  "put": "<Suspense fallback={<AuthLoading />}><MyWorkspace /></Suspense>",
  "count": 1
 },
 {
  "file": "artifacts/operation-database-system/src/App.tsx",
  "find": "<Route path=\"/portal\" component={CustomerPortal} />",
  "put": "<Route path=\"/portal\" component={() => <Suspense fallback={<AuthLoading />}><CustomerPortal /></Suspense>} />",
  "count": 1
 },
 {
  "file": "artifacts/operation-database-system/src/App.tsx",
  "find": "<Route path=\"/live-support-portal\" component={LiveSupportPortal} />",
  "put": "<Route path=\"/live-support-portal\" component={() => <Suspense fallback={<AuthLoading />}><LiveSupportPortal /></Suspense>} />",
  "count": 1
 },
 {
  "file": "artifacts/operation-database-system/src/App.tsx",
  "find": "component={({ params }) => <PortalTrack token={params.token} />}",
  "put": "component={({ params }) => <Suspense fallback={<AuthLoading />}><PortalTrack token={params.token} /></Suspense>}",
  "count": 1
 },
 {
  "file": "artifacts/operation-database-system/src/App.tsx",
  "find": "<div className=\"mb-4\"><TelemetryPanel /></div>",
  "put": "<div className=\"mb-4\"><Suspense fallback={null}><TelemetryPanel /></Suspense></div>",
  "count": 1
 },
 {
  "file": "artifacts/operation-database-system/src/App.tsx",
  "find": "<div className=\"mb-5\"><MeetingCalendar meetings={list.data ?? []} /></div>",
  "put": "<div className=\"mb-5\"><Suspense fallback={null}><MeetingCalendar meetings={list.data ?? []} /></Suspense></div>",
  "count": 1
 },
 {
  "file": "artifacts/operation-database-system/src/App.tsx",
  "find": "{me && me.role !== \"read_only_member\" && <LiveSupportCustomers canDelete={me.role === \"superadmin\"} />}",
  "put": "{me && me.role !== \"read_only_member\" && <Suspense fallback={null}><LiveSupportCustomers canDelete={me.role === \"superadmin\"} /></Suspense>}",
  "count": 1
 }
];
const need = ["artifacts/api-server/src/lib/gzip-json.ts", "artifacts/api-server/src/lib/gzip-json.test.ts", "artifacts/api-server/src/lib/app-gzip.test.ts", "artifacts/operation-database-system/src/lib/speed.test.ts"];
for (const f of need) if (!existsSync(join(root, f))) { console.error("Missing new file (unzip first): " + f); process.exit(1); }
const read = (f) => { try { return readFileSync(join(root, f), "utf8"); } catch { console.error("Missing file: " + f); process.exit(1); } };
if (read("artifacts/api-server/src/app.ts").includes("gzipJson")) { console.log("ODS phase 1: already applied."); process.exit(0); }
if (!read("artifacts/api-server/src/lib/hr.ts").includes('HR_VIEW_ROLES = new Set(["ceo"])')) {
  console.error("The security patch (ods-sec.zip) must be applied first. NOTHING written."); process.exit(1);
}
const files = new Map();
for (const e of edits) {
  const cur = files.get(e.file) ?? read(e.file);
  const n = cur.split(e.find).length - 1;
  if (n !== e.count) { console.error("Anchor mismatch, NOTHING written: " + e.file + " (expected " + e.count + ", found " + n + "): " + e.find.slice(0, 90).replace(/\n/g, " ")); process.exit(1); }
  files.set(e.file, cur.split(e.find).join(e.put));
}
for (const [f, t] of files) writeFileSync(join(root, f), t);
console.log("ODS phase 1: " + edits.length + " edits applied in " + files.size + " files.");
