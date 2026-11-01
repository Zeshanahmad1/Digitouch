# Phase 5/6 — Type-error fixes, Training Library managers, leader moderation, My tasks and task alerts

Applied by `artifacts/PHASE6-APPLY.mjs` (idempotent, all-or-nothing). `PHASE5-APPLY.mjs` is now a no-op kept only for old commands.

## Type errors fixed (they blocked `pnpm typecheck`)
- `lib/interviews.ts`: `clean(b.date)` / `clean(b.time)` were called without the length argument.
- `lib/recruitment.ts`: `g("showSalary", false) === true` compared `false` with `true`; typed as `g<boolean>`.
- `routes/recruitment.ts`: `let status = j.status` narrowed away `"pending_approval"`, so editing a material field of an approved vacancy could not be typed; now `string`.

## Who may create and who may moderate (meetings, team-chat groups, notices)
- **Create:** everyone who can collaborate, from NOC agent up to the CEO (not read-only). This was already so in the current files (`requireCollab`).
- **Edit / delete / pin others' items:** the owner, or a **leader**: Admin, Super Admin, **Director Operations, CEO** and the Cloud Administrator. Before this change the CEO and Director could only manage their own items, because the owner-or-admin check did not include them. The pages show the moderation controls to the same roles.

## Training Library
CEO, Director Operations, HR Manager and Cloud Administrator now have full Library rights (view, search, upload, download, organize, edit, manage), enforced by the backend. No other privilege comes with it.

## My tasks and completion alerts
- **Workspace → My tasks:** anyone who can use tasks adds a task for themselves (title, due time, priority), sees open tasks and marks them done. Same records as the Tasks page.
- Finishing a task alerts the owner, the creator and the person who finished it: **green** "Task completed on time" (or no due time) or **yellow** "Task completed late" with the real hours late. The bell shows a green / yellow / red dot from the alert level; on-time completions play the success sound.

## Not changed
Alerts cover completion only; due-soon and overdue warnings belong to the Early Warning centre (not built yet).
