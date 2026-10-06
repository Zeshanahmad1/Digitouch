# App-wide UI Usability Repair — Implementation Plan

**Based on:** `docs/superpowers/specs/2026-10-02-app-wide-ui-usability-repair-design.md`  
**Status:** Awaiting user review; no product-code changes have started.

## Scope and guardrails

- Preserve the current visual style and component structure.
- Do not edit the original Database Manager or Duplicate Search Engine files or behavior.
- Do not change database schemas, authentication behavior, mailbox settings, or ticket response contracts.
- Avoid new dependencies and unrelated refactors.
- Publish only after the user initiates the Publish action.

## Recommended execution method

Implement the work in one coordinated pass. Several accessibility and state fixes share `App.tsx`, so parallel edits there could conflict. The API router registration is small but should be verified alongside the UI that calls it.

## Steps

### 1. Establish the baseline

- Check the working tree before editing.
- Identify the exact legacy Database Manager and Duplicate Search Engine assets from their current imports/references; record their baseline state so the final diff can prove they were not changed.
- Confirm the active web and API workflows and their existing typecheck/build scripts.

### 2. Restore the ticket-stats route

- In `artifacts/api-server/src/routes/index.ts`, register the existing `ticket-automation` router after `operationRouter`, preserving the member/auth context required by that router.
- Do not alter the endpoint handler or its JSON contract (`total`, `openCount`, `closedCount`, `byStatus`, `byCompany`, `retentionDue`, and `openTickets`).
- Run the API typecheck and build.

### 3. Repair shared-shell behavior

- In `artifacts/operation-database-system/src/App.tsx`, expose the mobile menu's expanded state, support Escape to close it, and restore focus to its trigger.
- Make the service indicator neutral while health is loading and accurate on success or failure.
- Rename the current render-time clock label from “Last sync” to “Local time” unless an actual successful-sync timestamp is available.

### 4. Repair Support and management states

- In `artifacts/operation-database-system/src/components/open-ticket-summary.tsx`, add an explicit failed-query state rather than showing fallback zero values as successful data.
- In `artifacts/operation-database-system/src/components/management-center.tsx`, separate initial loading, successful empty results, and failures; retain the existing Refresh recovery action.
- Preserve native table semantics and row-click behavior while adding a named keyboard-operable ticket-selection control; provide accessible context for horizontally scrolling tables.
- In `artifacts/operation-database-system/src/components/email-setup-panel.tsx`, distinguish configuration loading/error from “not configured,” associate labels with the IMAP/SMTP controls, and announce save/test/disconnect outcomes.

### 5. Repair other active screens

- In `artifacts/operation-database-system/src/components/noc-control-center.tsx`, label incident and handover fields and expose create-operation status.
- In `artifacts/operation-database-system/src/components/settings-center.tsx`, associate labels with controls and expose the active settings section.
- In `artifacts/operation-database-system/src/App.tsx`, add accessible names and feedback for Chat, Meetings, and Notices; make chat actions visible on keyboard focus and touch; prevent duplicate pending acknowledgements.
- In the same `App.tsx`, distinguish notification/dashboard fetch errors from empty states and add retry where safe; label Translator controls and provide a retry action for translation failures.
- Reuse existing styles and query/mutation patterns; do not add a testing or UI dependency solely for these changes.

### 6. Verify the finished change

- Run the existing scripts:
  - `pnpm --filter @workspace/api-server run typecheck`
  - `pnpm --filter @workspace/api-server run build`
  - `pnpm --filter @workspace/operation-database-system run typecheck`
  - `pnpm --filter @workspace/operation-database-system run build`
- Restart the configured API and web workflows once after the complete code batch. Confirm the API workflow remains running and `/api/healthz` responds.
- Verify `/api/support/ticket-stats` with the existing authenticated session flow if available. Do not bypass Clerk or claim an authenticated endpoint smoke test if no session is available; in that case verify router registration/build and state the runtime-test limitation.
- Capture the app preview and inspect available browser logs. Signed-in screens remain unverified if the preview is still Clerk-gated.
- Inspect the final diff to confirm the legacy assets are unchanged and no unrelated files were edited.
- Do not publish. Once verified, present the Publish action so the user can update production.

## Completion criteria

- All work in the approved design spec is implemented without a broad redesign.
- The existing ticket-stats endpoint is registered after the operation auth/member middleware and retains its response contract.
- Keyboard/touch access, labels, accurate async states, and action feedback match the design spec.
- The available typechecks/builds and workflow health checks pass.
- The final diff contains no legacy-module edits; any authenticated visual/runtime verification limitation is reported plainly.