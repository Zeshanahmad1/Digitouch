# Phase 8: Finance Plus, HR Plus, Direction Center

No table or migration. No new dependency. Records live in the existing record store; nothing is edited or deleted (a record is created once; its life is a list of events).

## What already existed and was reused (not rebuilt)
Finance (receivables, expenses, budgets, audit, CSV), HR (roster, departments, checklists, leave, entitlements, clock-in/out, training, recruitment, offers), Employee lifecycle (approved salary history, probation, exits), Performance reviews, NOC shifts, Traffic & Money four-eyes approvals, CEO Desk, Executive brief, weekly board pack. Their code is untouched except one small tab list/render line per page (Finance, HR) applied by `PHASE8-APPLY.mjs`.

## New
| Area | Where | Who |
|---|---|---|
| Payables: vendor bills, approval, part/full payment, aging "what we owe" | Finance > Payables | Finance Manager enters and pays; CEO / Director Operations approve (never their own entry) |
| Payroll: runs from approved salary + approved unpaid leave + named adjustments; frozen lines; transfer CSV | Finance > Payroll | Finance Manager prepares and marks paid; **CEO only approves** (never the preparer). Director sees totals only |
| Payslips (PDF) | My Pay & Appraisals | each employee, own only, after CEO approval |
| P&L and cash movement per currency/month, CSV | Finance > P&L & cash | Finance Manager, CEO, Director |
| Appraisal cycles + employee self-assessment (reviews stay in Performance) | HR > Appraisals; employee side in My Pay & Appraisals | HR Manager opens/closes; CEO/Director read |
| Attendance vs duty roster (on time / late / no clock-in recorded) | HR > Roster attendance | HR Manager, CEO, Director |
| Direction Center: cockpit, approvals inbox (expenses, bills, payroll, leave, salary, promotions, selections, Traffic & Money approvals, App Requests, CEO shares, escalations), monthly board report (screen + PDF) | /direction-center | CEO and Director Operations only |

The inbox never decides anything itself: Approve/Reject call the owning module's own endpoint, so its rules still apply. Bonus data is never read or shown.

## Rules and honest limits
* **Payroll has no tax / pension / social-security calculation.** The Finance Manager enters those as named deductions.
* Salary in force on the **last day** of the month is used; a mid-month raise is not split (use an adjustment). Mid-month joiners/leavers are prorated by calendar days; unpaid leave is deducted by calendar days.
* Currencies are never converted. A person paid in another currency is listed under "Left out" with the reason.
* Confidentiality: the existing rule was "salary: HR Manager and CEO only". Payroll necessarily shows pay to the **Finance Manager** preparing it. HR Manager does not see payroll. Change `PAYROLL_LINE_ROLES` in `lib/finance-plus.ts` if you want it stricter.
* Cash movement = receipts minus payments recorded in the app. It is **not a bank balance** (no bank feed).
* "No clock-in recorded" is not absence. Only rostered NOC shifts are compared; shift times follow the server clock.
* The CEO inbox shows Traffic & Money approvals, App Requests, CEO shares and escalations as links (decided on their own pages).

## Install
`bash artifacts/PHASE8-INJECT.sh` (apply, tests, typecheck, build). Restart. Needs Phase 7 or not: independent.

## Checked here / not checked here
Checked: backend logic tests (9), full existing suites unchanged (the same 4 older failures before and after), type check of all new backend files, syntax of every new/edited frontend file, apply script twice on a copy (15 edits, then 0).
**Not run here (needs your Replit):** typecheck/build in the real workspace, real database data, Clerk roles, the screens in a browser (Tailwind/dark/mobile), PDF output on real data, and the live end-to-end approvals. Please try once: enter a bill > approve as CEO > pay; a payroll run > approve as CEO > payslip as the employee; open a cycle > self-assessment; Direction Center inbox Approve on an expense.
