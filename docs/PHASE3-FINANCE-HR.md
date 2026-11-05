# Phase 3 — Finance & HR

**No database migration.** Everything uses the existing `operation_records` table (record types `finance-budget`, `finance-expense`, `finance-event`, `finance-audit`, `hr-department`, `hr-profile`, `hr-checklist`, `hr-leave`, `hr-training`, `hr-event`, `hr-audit`). Nothing is seeded and nothing existing is touched or re-imported.

## Two new roles (assigned by the Cloud Administrator, Users page)
`finance_manager` and `hr_manager`. Both are rank 0 like the CEO: no NOC, admin, people or settings powers, no bonus access (bonus stays CEO-only), no access to each other's desk.

## Finance (`/finance`) — Finance Manager works it; CEO and Director Operations view and approve
Reuses what already exists: invoices, payments, credit notes, vendor reconciliation, disputes and the four-eyes approvals stay in **Traffic & Money**, which the Finance Manager role now reaches (issue / payments / credit notes, FIN_VIEW + FIN_MANAGE). The Finance Manager does **not** get route-staging (NOC-style) rights: that action now uses its own set (`ROUTE_MANAGE`).
- **Receivables & reconciliation**: every issued invoice vs its recorded payments and credit notes: outstanding, overdue days, flags (paid, partly paid, overdue, overpaid, payments without a reference). Aging buckets per currency. No currency conversion.
- **Collections** per month from recorded payments.
- **Expenses (new, maker-checker)**: the Finance Manager submits; only the CEO or Director Operations approves or rejects, never the person who submitted; the Finance Manager records payment (reference required); cancel needs a reason.
- **Budgets (new)** per category and period, versioned, shown against approved + paid expenses (waiting ones shown separately).
- Void invoice / credit-limit change: the Finance Manager can *request*; approval stays with Director / CEO / Super Admin (existing four-eyes rule).
- CSV export (expenses, receivables; formula-injection safe) and an append-only audit trail.

## HR (`/hr`) — HR Manager works it; CEO and Director Operations read
Builds on the existing team roster.
- **Employees**: HR profile per person (department, job title, type, dates, status), versioned; days of approved leave taken this year.
- **Departments**: versioned, with optional head.
- **Onboarding / offboarding**: checklists whose steps HR writes (an editable standard list can be pre-filled); each tick is a recorded event.
- **Leave**: any employee requests their own leave at **My Leave** (`/leave`); HR Manager, CEO or Director Operations decides; nobody decides their own (the HR Manager's own request goes to CEO/Director). Overlaps are blocked. The reason is visible to the HR Manager only (CEO/Director see leave without it).
- **Training & development**: real records per employee (course, certification, workshop, mentoring; planned / in progress / completed with date and certificate reference), versioned; overdue shown from real due dates. Training Library files stay in the Library (Phase 5 adds access; Phase 6 connects skills).
- **Performance reviews**: the HR Manager now has access to the Phase 1 Performance page and can record reviews for employees (never for the CEO, a Director or the Cloud Administrator, and never for themselves). Bonus is not part of it.
- Audit trail.

## Attendance and leave balances (added after the first Phase 3 delivery)
- **Leave balances**: HR sets a yearly entitlement per leave type (for everyone, or one employee; the person-specific figure wins) under *Leave policy*. A balance (days left, and waiting requests shown separately) appears only for types that have an entitlement; without one only days taken are shown. A request over the entitlement is **flagged to HR, not blocked**.
- **Attendance**: employees clock in and out themselves (*My Leave* page). The **server clock is the only time source**; the browser cannot send a time. The data starts the day clock-in is first used (no back-fill). HR sees who is clocked in now and, per month, days with a record and hours from closed sessions. A session left open for more than 20 hours is shown as "not clocked out" and never counted as hours, and it does not block the next clock-in. **Absences are never inferred**: a day with no record is just a day with no record. Dates are UTC.

## Honest limits
- Payment reconciliation is a **report with flags**; there is no bank-statement import, so "reconciled" is not stamped.
- No salary or payroll data exists in HR (and bonus is CEO-only).
- Expense approval is by CEO/Director only; the Finance Manager can never approve.
- Performance reviews can only be written for people the Performance module scores (NOC agents and managers).
- Attendance has no shift-based lateness or overtime rules (there is no agreed policy to apply).
- Phase 4 surfaces `finance-audit` and `hr-audit` inside Audit & Compliance.
