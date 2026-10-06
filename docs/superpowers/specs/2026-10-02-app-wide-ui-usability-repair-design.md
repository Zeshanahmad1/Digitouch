# App-wide UI Usability Repair

**Date:** 2026-10-02  
**Status:** Proposed design — awaiting user review

## Outcome

Repair confirmed accessibility, responsive behavior, and data-state problems across the active Operation Database System UI while preserving its current visual style. Restore the existing support-ticket statistics endpoint by registering its router in the active API route chain.

## User intent and constraints

- Preserve the current visual direction; do not redesign the application.
- Address verified usability and reliability issues across active screens, not only the Support Inbox.
- Do not change the original Database Manager or Duplicate Search Engine HTML, JavaScript, behavior, or local interaction model.
- Avoid unrelated refactors, new UI dependencies, database/schema changes, and changes to mailbox or ticket business logic.
- Do not publish automatically. Production remains on its current build until the user initiates publishing.

## Current findings

1. The frontend requests `/api/support/ticket-stats`; its handler exists in `ticket-automation.ts`, but that router is absent from `routes/index.ts`, so the request falls through to the API 404 handler. The automation router expects to run after `operationRouter`, which establishes the authenticated member context.
2. The mobile sidebar has no announced expanded state, Escape handling, or focus return when closed.
3. Management ticket rows are mouse-clickable but do not provide a keyboard action. Wide tables do not identify their scroll regions to assistive technology.
4. Management and email setup can present failed or pending requests as empty or unconfigured content.
5. Inputs and selects in management, email setup, NOC, Settings, Meetings, Translator, and Chat lack programmatic labels or state in several places.
6. Chat message actions are hidden until pointer hover, and chat/meeting/notice actions have incomplete failure or pending feedback.
7. Notification and dashboard activity fetch failures can look like successful empty states; the translator error lacks a retry action.
8. The shell can show a healthy state before a successful health check, and its “Last sync” display currently shows the render-time clock rather than a sync timestamp.

These are source-level findings. The signed-in application has not been visually inspected because the preview browser is Clerk-gated.

## Design

### API route registration

Import the existing `ticket-automation` router in `routes/index.ts` and mount it after `operationRouter`, preserving the middleware/member context its source comment requires. Do not alter the statistics handler, response fields, or access-control behavior. Confirm that the route is reachable and returns its existing JSON shape rather than falling through to 404.

### Shared application shell

- Keep the existing sidebar and header styling.
- Expose the mobile menu's open state to assistive technology. When open, support Escape to close; when closed, return focus to the menu trigger. Keep the desktop sidebar behavior unchanged.
- Show a neutral checking state until the health query succeeds. Distinguish success from failure.
- Do not describe render time as synchronization time. If the app has no successful-sync timestamp, label the existing clock value as local time rather than “Last sync.”

### Support and management

- In the ticket summary, distinguish initial loading, successful data, and request failure.
- In management, keep the existing table layout and row click behavior, but add a named, keyboard-operable ticket-selection control without replacing native table semantics.
- Add an accessible description for horizontally scrollable tables.
- Track the initial management load separately from a successful empty result. Keep failures visible and retain the existing Refresh action as a recovery path.
- In email setup, show loading and configuration-fetch errors before deciding that no inbox is configured. Associate labels with mailbox/SMTP fields and announce save/test/disconnect results.
- Keep existing ticket, mailbox, and response contracts unchanged.

### Other active screens

- **NOC:** label incident and handover controls, and provide clear pending/success/failure feedback for creation.
- **Settings:** programmatically label controls and expose the selected settings section.
- **Chat:** give the composer and icon-only controls accessible names; reveal message actions on keyboard focus and touch as well as pointer hover; announce send errors.
- **Notifications and notices:** distinguish fetch failure from an empty inbox; announce acknowledgement failures and prevent duplicate pending actions.
- **Meetings:** label all creation fields and announce validation/action failures.
- **Translator:** label the source/target controls and text area; provide retry for translation failures.
- **Dashboard activity:** distinguish query failure from “No activity yet” and provide retry.

All changes should reuse current styles and local query/mutation patterns. No new component framework or visual-system replacement is in scope.

## Error and loading behavior

- A failed request must not be rendered as a successful empty result.
- Initial loading, successful-empty, populated, and failed states must be distinguishable.
- Fetch failures should provide a visible, announced message and a retry action where the screen can safely retry.
- Mutating actions should prevent duplicate submissions while pending and announce success or failure.
- Preserve existing data and interaction behavior unless a listed accessibility or state-handling defect requires an additive control.

## Validation and acceptance criteria

1. Under the app's existing authenticated session flow, `/api/support/ticket-stats` no longer returns the API fallback 404 and retains its current response fields.
2. The mobile menu can be operated by keyboard and reports its expanded state; focus returns to the trigger after closing.
3. Ticket selection is available to keyboard users while native table semantics remain intact; horizontal table regions have accessible context.
4. The listed forms expose programmatic names, and async failures are not mislabeled as empty or successful states.
5. Chat actions are available on focus and touch; pending actions cannot be submitted repeatedly.
6. API and web typechecks/builds pass using the existing scripts:
   - `pnpm --filter @workspace/api-server run typecheck`
   - `pnpm --filter @workspace/api-server run build`
   - `pnpm --filter @workspace/operation-database-system run typecheck`
   - `pnpm --filter @workspace/operation-database-system run build`
7. The API workflow remains running and `/api/healthz` responds successfully after the backend change.
8. The final diff contains no edits to the legacy Database Manager or Duplicate Search Engine assets.

The preview browser cannot sign in to Clerk, so signed-in screens cannot be visually verified there. Do not bypass authentication for screenshots or tests; report this limitation and rely on source, build, endpoint, and available automated checks.

## Out of scope

- Broad visual redesign or global design-token changes.
- Rewriting the legacy Database Manager or Duplicate Search Engine.
- Database/schema migrations, new auth behavior, or changes to ticket/mailbox business rules.
- Deploying or publishing the app. After implementation is verified, the user must initiate publishing; the currently published build will not change until then.