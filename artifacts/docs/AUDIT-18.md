# Audit of artifacts_18 and the Phase 16 repair

## Found (and repaired by PHASE16-APPLY.mjs)
1. **API build broke.** `routes/cloud.ts` imported `isUserControllablePageId`, `listUserPageControls`, `saveUserPageControl` from `lib/access-control.ts`, which did not export them (esbuild: "No matching export"). Added them.
2. **Per-user hide/disable was not enforced on the server.** `decideAccess` ignored `memberId`; `userPageDecision` was never called. Now enforced (hidden = 404, disabled = 403); `/access/state` returns `userPages`. Saves are append-only. `/hr`, `/finance`, `/direction-center` now have an API area (staff self-service `/hr/my` stays open).
3. **Finance/HR menu and page guards** still allowed finance/HR managers and the Director; now CEO + Cloud Administrator only (matches the server and the existing test).
4. **Notice-board banner had no CSS** and was used by 5 pages only. Styles added; `PageIntro` (used by all module pages) now renders it.
5. **Meetings:** `lib/meeting-window.ts` was never imported. Wired: Upcoming keeps a meeting for 30 min after its start, sorted soonest first; after creating, the page switches to the right view.

## Checked and fine
Syntax of every changed file; backend 655/656 tests (billing.test.ts cannot run in the sandbox), frontend 185/185; chat messages now sorted oldest to newest on the server; organiser always sees their own meeting; My Connections hides providers nobody enabled.
