# NOC Feature Integration and SaaS UI Redesign

**Date:** 2026-10-09  
**Status:** Proposed design — awaiting user review

## Outcome

Integrate the useful new NOC, customer-service, and workforce-management features from the uploaded project snapshot into the existing Replit monorepo, then redesign the existing and new screens as one responsive operations SaaS. Keep the active Replit artifacts, Clerk sign-in, workflows, and current records as the application foundation.

## Approved direction

- Deploy target: the existing Replit project and its registered web/API artifacts.
- Visual direction: warm light surfaces, a deep ink/teal navigation rail, and restrained teal actions.
- Typography: retain the current Inter and JetBrains Mono setup; add no font or UI-library dependency.
- Sidebar groups:
  - **Overview:** dashboard.
  - **Data:** databases, duplicates, translator.
  - **Service:** tickets, live support, complaints, customers, chat, notices.
  - **Operations:** NOC operations, monitoring, meetings, shifts.
  - **Administration:** NOC setup, team/roles, cloud administration, settings, profile.
- Preserve existing route names, action handlers, role gates, and live data sources unless an approved ZIP feature requires an additive route or API contract.
- Preserve the existing Database Manager and Duplicate Search Engine legacy HTML files byte-for-byte.

## Archive reconciliation

The two `noc-live-wired-artifacts-marquee-fixed` ZIPs are duplicate full snapshots. The fixed snapshot includes every source file found in `changes_v3`, with later revisions to some of those files, and includes additional frontend/API files. The other `changes*.zip` archives overlap and do not form a safe sequential patch chain.

Use one fixed full snapshot as the source reference, but reconcile its application files selectively into the current monorepo:

- Keep the existing artifact and package boundaries, artifact registration, workflows, scripts, and Replit Clerk proxy/auth configuration.
- Do not replace the current app or API artifact wholesale with the standalone ZIP folder layout.
- Do not copy Google Firebase/Cloud Run deployment configuration into the Replit target.
- Do not ship the mockup sandbox as a product route.
- Preserve relevant brand assets where they fit the current app.
- Use the remaining overlapping archives only to cross-check feature differences, not as overlays.

No database schema/migration package is included in the selected snapshot. The feature code uses the existing generic operation-record storage pattern. Do not add a schema migration unless integration proves one is required.

## Workstreams and order

### 1. API and access foundation

Keep Replit Clerk authentication and member resolution. Public token-based portal/support endpoints remain before the authenticated router; authenticated feature routes continue to use the Clerk identity and canonical `team-member` record.

Use this role hierarchy:

| Stored role | Meaning |
| --- | --- |
| `member` | Member; displayed as an NOC Agent when assigned an NOC level |
| `admin` | Admin / Operations Manager |
| `super_admin` | Super Admin |
| `superadmin` | Existing highest Cloud Administrator role |

The existing `superadmin` identity and `SUPERADMIN_EMAIL` bootstrap behavior remain intact. The new role is additive. The browser may hide inaccessible links, but authorization remains enforced by the API.

Integrate the ZIP’s global per-page controls (enabled, locked, read-only), scheduled maintenance controls, access-state endpoint, and Cloud Administrator endpoints. Enforce controls at both API and UI boundaries. Keep public customer-portal access token-based and available during maintenance as implemented by the selected feature source.

Suspended and disabled member records must remain blocked on the next authenticated API request. Integrate the ZIP’s fix that avoids resetting an existing member’s status to `active` during routine member refresh. Preserve server-side safeguards against self-escalation and demoting the last Cloud Administrator.

**Data preservation:** preserve any saved legacy `lockedPages` fields. Do not call the ZIP’s `purgeLegacyLocks` function or otherwise delete/convert those values automatically. Add the new global control records separately in the existing operation-record store.

### 2. NOC and customer-service workflow

Keep the existing support ticket entity and the ZIP’s complaint entity separate:

- Existing manual/email support tickets remain `ticket` records.
- Portal/staff complaints remain `complaint-ticket` records.
- The NOC engine adapts both into one cross-source queue for assignment, routing, escalation, and review. Do not duplicate records or merge historical rows.

Complaints route to NOC first. NOC configuration covers levels, designations, teams, skills, routing rules, and escalation rules. Escalating or re-routing updates the current ticket/complaint and its event history rather than creating a replacement.

Keep the existing email follow-up behavior attached to its original ticket/thread. Portal invitations, customer replies, tracking URLs, and ticket/complaint CTAs use the ZIP’s token mechanism; public routes must not reveal staff-only fields. Customer directory entries link to the related service history.

Connect the feature screens and APIs for NOC operations/setup, complaints, customers, customer portal/tracking, and support follow-ups to the existing app. Preserve existing mailbox configuration and message templates except where a ZIP feature adds a separate portal/role notification. Do not send setup or test email while integrating or verifying; app-generated mail should only occur when its corresponding user action is invoked.

### 3. Staff and shift management

Use the same `team-member` records for identity and workforce attributes. Keep role, NOC level, designation, team membership, manager/supervisor, availability, skills, and shift preferences as separate fields.

Apply the approved authority boundaries:

- Cloud Administrator manages other accounts and system-wide settings.
- Super Admin manages Admin and NOC/member accounts and may grant only Admin or Member.
- Admin/Operations Manager may operate NOC workflows and view the full shift roster.
- NOC members can view their own shifts.
- Only Super Admin and Cloud Administrator can create, edit, or delete shifts.
- Users cannot change their own role/status; the last Cloud Administrator cannot be demoted.

The `noc-shift` record remains the single source for the roster, on-duty calculation, NOC assignment, internal notice, and assigned-person email. Keep the schedule recurrence and validation rules in the selected feature source. Role/status changes retain their audit activity and notifications.

Connect the organization/user-management, profile, Cloud Administrator, NOC setup, and shift screens to these server-enforced permissions.

### 4. App-wide visual redesign

Use the existing central stylesheet and shared React components as the design-system boundary. Update tokens and shared styles rather than layering another theme or replacing the application framework.

- Warm off-white workspace (preview reference `#F5F4EE`), soft white cards, deep ink/teal sidebar (preview reference `#16333A`), and restrained teal primary action (preview reference `#16877E`).
- Keep status colors semantically distinct for success, warning, information, and destructive states.
- Use restrained borders, compact spacing, modest radii, minimal shadows, and no full-app dark theme or gratuitous gradients.
- Reuse shared page headers, panels, stat cards, buttons, tables, forms, badges, dialogs, and loading/empty/error states.
- Keep the sidebar collapsible on desktop and a keyboard-accessible drawer on mobile. Preserve role-driven navigation visibility.
- Keep the header to existing context, notification, and account controls. Do not add a non-functional global search.
- Retain the live notice marquee because it displays real published notices; style it as a restrained, accessible live region and respect reduced-motion preferences.
- Dashboard metrics, alerts, notices, and activity remain backed by existing API data; no mock KPI cards or sample operational records.
- Keep table sorting, filters, pagination, row selection, exports, and row actions intact. Maintain readable dense layouts with accessible overflow handling where unavoidable.
- Adapt ticket/complaint list-detail views, forms, and dialogs for desktop, tablet, and narrow phones without dropping actions.
- Keep sign-in components and authentication behavior unchanged while aligning their surrounding visual shell where applicable.
- Do not restyle inline-styled outgoing email HTML templates as part of the app CSS redesign.

## Data flow and boundaries

- Existing and new screens use the existing API client, authenticated request path, React Query patterns, and invalidation/realtime behavior.
- New public portal routes remain token-gated and separate from authenticated staff endpoints.
- No client-supplied role or permission value may authorize an operation.
- New global access settings default to the existing usable state (enabled, unlocked, writable) until a Cloud Administrator changes them.
- Do not delete user, ticket, complaint, schedule, or access data during startup or integration.
- Replit secrets, Clerk configuration, workflow commands, production database, and deployment settings are not changed by the UI or source integration.

## Loading, errors, and security behavior

- Keep initial loading, successful-empty, populated, maintenance, disabled, locked, read-only, and request-failure states distinct.
- API authorization failures remain explicit and do not appear as empty lists or successful saves.
- Where an existing query can be retried safely, retain or expose its retry path.
- Prevent duplicate writes while a mutation is pending and refresh only the related active data.
- Public portal lookups require valid tokens and return only the customer’s permitted information.
- Role, status, and page-control enforcement is validated on the server, not only through hidden navigation.
- Never bypass Clerk authentication for screenshots or tests.

## Validation and acceptance criteria

1. Reconcile the complete feature set into the current Replit monorepo without overwriting its artifact/workflow/auth structure.
2. The four stored role values resolve to the approved labels and rank order; existing `superadmin` bootstrap behavior remains unchanged.
3. A suspended/disabled account remains blocked on its next API request; role changes cannot be self-applied or used to demote the final Cloud Administrator.
4. Global page controls are enforced by the API and reflected in the UI. Existing `lockedPages` fields remain untouched.
5. Public portal access is token-gated; staff endpoints require the existing Clerk-backed member context.
6. Support tickets remain `ticket` records and complaints remain `complaint-ticket` records; both appear in the shared NOC view and preserve their history.
7. Follow-ups update the existing support thread; NOC routing/escalation does not create duplicate work items.
8. Shift visibility and write permissions match the approved role boundaries; assignment uses the canonical schedule record.
9. Existing controls remain functional across the redesigned screens; no placeholder KPI/data is introduced.
10. Verify API and web typechecks/builds, available tests, `/api/healthz`, role/access/portal/shift checks, and responsive layouts at desktop, tablet, and phone sizes.
11. Confirm the legacy Database Manager and Duplicate Search Engine HTML files have no content changes.
12. The preview browser is Clerk-gated; do not claim protected signed-in screens were visually verified if no authenticated preview session is available.
13. Do not publish automatically. After implementation and verification, offer the Replit Publish action; the user initiates publication.

## Out of scope

- Replacing Replit Clerk auth, changing auth providers, or changing hosting to Google/Firebase.
- Replacing the project’s monorepo or artifact/workflow structure.
- Deleting or migrating legacy per-user page-lock data.
- Rewriting the legacy Database Manager or Duplicate Search Engine modules.
- Adding a new database schema, external UI framework, or non-functional controls without a demonstrated feature requirement.
- Sending email during setup or tests.
- Publishing the app without the user initiating publication.

## Review note

This proposal covers the expanded ZIP-feature integration and visual redesign. It is separate from the earlier proposed usability-repair document; that older document is not edited by this design proposal.
