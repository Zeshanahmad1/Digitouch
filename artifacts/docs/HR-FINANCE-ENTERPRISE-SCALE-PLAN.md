# HR + Finance: scaling idea, 50 → 300 employees

This is a planning document, not yet built. It is a self-analysis of what the
app already has (Phase 8 and later) versus what a company genuinely needs as
headcount grows from a small team (~50) through mid-size (~150) to a larger
enterprise (~300). Nothing here should be built blindly — review and pick
which tier to build next.

## What already exists today (confirmed in code, not re-building this)

**HR** (`lib/hr.ts`, `lib/lifecycle.ts`, `lib/performance.ts`, `lib/bonus.ts`):
departments, employee profiles, onboarding/offboarding checklists, leave
(types, approval flow, balances, entitlements, overlap checks), training
records, attendance/clock-in-out, hire/salary history, probation tracking,
exits, performance scorecards (SLA/quality/throughput/escalation bands), CEO
bonus pool.

**Finance** (`lib/finance.ts`, `lib/finance-plus.ts`): budgets, expenses
(submit → approve/reject/pay), receivables + aging, payables/vendor bills
(submit → approve → part/full payment, aging), payroll runs (from approved
salary + approved unpaid leave + named adjustments, frozen lines, transfer
CSV), payslips (PDF, employee self-view), P&L and cash movement per
currency/month.

**Shared**: compliance/audit ledger (`lib/compliance.ts`), Direction Center
approvals inbox, monthly board report, four-eyes approval pattern (the
preparer can never approve their own entry) already used throughout.

This is a solid **small-company (≈50 employees) foundation** — one HR
Manager, one Finance Manager, one CEO, everything funnels to the CEO for
final approval. The honest limits already documented: no tax/pension/social
security calculation (named manual deductions only), no currency conversion,
no bank feed/reconciliation, no org chart.

## Where that foundation runs into trouble past ~100-150 employees

A single CEO approving every expense, every bill, every payroll run, every
leave request, every promotion does not scale past a certain headcount —
the CEO becomes the bottleneck, and the HR/Finance Managers become more of
a data-entry layer than real managers. The things that break first:

1. **Everything funnels to one approver.** At 50 people this is fine; at 300
   people with multiple departments, a CEO personally approving every
   expense claim is unrealistic. Needs **delegated, tiered approval**.
2. **No department/cost-center budget ownership.** Budgets exist but are
   flat categories, not owned by a department head who can see and manage
   their own team's spend.
3. **No statutory payroll.** Pakistan-specific: income tax slabs, EOBI,
   Provident Fund, Social Security — currently all manual named deductions.
   Fine for 50 people entered by hand; error-prone and slow at 300.
4. **No org chart / headcount planning.** Departments and managers exist as
   data, but there's no visual structure, no "who reports to whom" tree, no
   headcount vs. budget planning.
5. **No asset management.** Laptops, SIM cards, access cards, company
   phones — nothing tracks what's assigned to whom, which matters a lot
   more once IT/ops assets multiply with headcount.
6. **No employee self-service depth.** Employees can see their own payslip
   and clock in/out, but can't update their own documents, see their own
   org position, request an asset, or see a public holiday/leave calendar.
7. **No benefits administration.** Health insurance enrollment, dependents,
   claims — not modeled at all.
8. **No succession/bench planning.** Nothing tracks "who is the backup for
   this role" — important once a company can't just ask the CEO informally.
9. **No multi-branch/multi-entity support.** One flat company. A 300-person
   business is more likely to have 2-3 offices/branches or legal entities.

## Proposed tiers

### Tier A — Small (up to ~75 employees): keep as-is, small additions
- Org chart view (read-only tree built from existing department/manager
  data — no new data model, just a new way to look at what already exists).
- A simple PTO/leave calendar (team-wide view of who's off when) — again,
  built from existing leave records, no new storage.
- Payroll: named statutory deduction *templates* (e.g. a saved "EOBI 1%",
  "Income tax" preset the Finance Manager can apply per employee instead of
  re-typing each run) — still manual entry underneath, just faster.

### Tier B — Growth (≈75-175 employees): delegated approvals + ownership
- **Approval limits/delegation**: a department head or the Finance Manager
  can approve expenses/bills up to a configured amount; only above that
  threshold (or specific categories) escalates to the CEO/Director. Keeps
  the existing four-eyes rule (never approve your own), just adds a second
  rung below the CEO.
- **Department-owned budgets**: a department head sees and manages only
  their own department's budget vs. actual, instead of Finance owning every
  category centrally.
- **Asset management module**: assign/return company assets (laptop, SIM,
  access card) to an employee, with a simple audit trail — reuses the same
  append-only record pattern as every other module here.
- **Leave approval delegation**: a manager approves their direct reports'
  leave; HR Manager/CEO keep override/visibility, same pattern as expenses.

### Tier C — Enterprise (≈175-300 employees): statutory + multi-entity + planning
- **Real statutory payroll** (Pakistan-first, since this is a Karachi-based
  business): income tax slab calculation, EOBI, Provident Fund, Social
  Security contribution — computed, not just named deductions. This is the
  single highest-value, highest-effort item on this list.
- **Multi-branch/cost-center structure**: employees and budgets belong to a
  branch/entity, with branch-level and company-level roll-ups.
  Headcount/budget planning per branch.
- **Benefits administration**: health insurance enrollment, dependents,
  claim submission/tracking.
- **Succession/bench planning**: mark a backup for each key role; surfaced
  in Direction Center as a risk ("3 roles with no named backup").
- **HR analytics/BI**: attrition rate, headcount cost trend, time-to-hire,
  department cost-per-head, leave-balance liability (money owed if everyone
  cashed out unused leave) — dashboards built from data that already exists
  across HR + Finance, nothing new to collect, just new ways to see it.
- **SSO / directory sync** (optional, only if the company actually needs
  it): sign-in via the company's own Google Workspace/Microsoft 365
  instead of (or alongside) Clerk's own sign-in, useful once IT has its own
  identity system to keep in sync.

## What this deliberately does NOT propose
- Full multi-country payroll compliance (only Pakistan is in scope unless
  told otherwise — a different country's payroll law is a much bigger,
  separate effort).
- A general ledger / full double-entry accounting system — this stays a
  **operations-and-approvals** platform, not a replacement for a proper
  accounting system (QuickBooks/Xero/etc.) if the business already uses one
  for statutory bookkeeping.
- Bank integration/auto-reconciliation — flagged as a known limit already;
  real bank-feed integration is its own project, not a quick add-on.

## How to use this document
Pick a tier (or specific items from a tier) to build next. Each item above
is written to be additive — like every phase so far in this codebase,
nothing here should remove or weaken anything that already works. Whichever
item is chosen next should get its own short design note (like
`FINANCE-HR-DIRECTION.md`) before implementation starts, following the
process already written up in `README.md` under "Giving this to an AI to
add a new feature."
