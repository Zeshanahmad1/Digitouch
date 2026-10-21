# Cloud Administrator setup & recovery

## How the seat works (enforced in `api-server/src/routes/operation.ts`)
- The Cloud Administrator is the account whose **Clerk-verified** email equals `SUPERADMIN_EMAIL`
  (default if the secret is unset: `zeshantechnologylab@gmail.com`).
- On every sign-in that verified email is re-checked and the role is re-asserted, so signing out,
  changing roles, or deleting the roster row never removes it.
- There is NO "first signup wins" fallback. An empty roster or deleted profile cannot reopen setup.
- Every other new account starts as `member` (NOC Agent). Promotions/demotions are done only in the
  Cloud Administrator panel.
- A sign-up using the owner email WITHOUT a verified email address gets no privileges.

## Forgot password
Use "Forgot password?" on the sign-in page (Clerk sends a code to the verified email).
Required Clerk dashboard settings (cannot be verified from code — please check once):
1. User & Authentication → Email → "Verify at sign-up" ON (email code or link).
2. User & Authentication → Password ON, and "Reset password with email code" ON.

## Profile deleted / disabled in the app
Just sign in again with the owner email: the profile is re-created or re-activated as Cloud
Administrator. No data is deleted or reset.

## Clerk user deleted or banned
- Deleted: sign up again with zeshantechnologylab@gmail.com and verify the email code → Cloud Administrator.
- Banned/locked: Clerk Dashboard → Users → unban / unlock.

## Emergency backend route (optional)
Set secret `SUPERADMIN_BOOTSTRAP_KEY` (any long random value), sign in, then:

    curl -X POST https://<app>/api/admin/bootstrap-superadmin -H "x-bootstrap-key: <key>" \
         -H "Authorization: Bearer <your session token>"

It works only for the caller whose stored verified email is the owner address, and re-activates the
account. Remove the secret afterwards; with no key the route returns 404.

## Platform Owner (optional, top layer)
Set the server secret `PLATFORM_OWNER_EMAIL` to the Platform Owner's address. That person signs in with a verified
e-mail and becomes Platform Owner / Root Owner (a Cloud Administrator with extra authority). Only the Platform Owner can
then change a Cloud Administrator. To move the role, change the secret and restart; the old flag is cleared at the next sign-in.
Leave it unset to keep the current behaviour. Integration secrets: add them under server secrets with names that start with INTEGRATION_.
