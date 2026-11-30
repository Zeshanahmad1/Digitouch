# Digi-Touch

A licensed telecom/communications operations platform: Team Chat, Finance, HR,
NOC/network monitoring, Messaging Assurance campaigns, recruitment, and more.
React + Vite frontend, Express 5 backend, Postgres via Drizzle ORM, Clerk auth.

This file is written so that whoever (person or AI) next connects this repo
to a new host can rebuild and run the app **without re-asking the basics**.
Read this file fully before doing anything else.

## Repo layout

This is a pnpm workspace (`pnpm-workspace.yaml`). The two apps that actually
run are:

- `artifacts/api-server` — Express 5 backend, built with esbuild to a single
  `dist/index.mjs`. Talks to Postgres through `@workspace/db` (`lib/db`).
- `artifacts/operation-database-system` — the React/Vite frontend.

Shared packages: `lib/db` (Drizzle schema + client), `lib/*` (other shared
libraries), `scripts` (workspace-level scripts). Everything your code needs
lives under `artifacts/`, `lib/`, and `scripts/` — nothing outside those three
is imported by the app.

## Moving to a new host (Render, Railway, Replit, Codespaces, anything)

1. **Clone/import this repo.** `pnpm install` at the repo root installs all
   workspace packages.
2. **Set environment variables.** Copy `.env.example` → fill in real values on
   the new host's secrets/env screen. The REQUIRED section at the top of that
   file is the minimum to get a working sign-in; everything below it is
   optional and the matching feature just stays off if unset.
3. **Create the database schema.** Point `DATABASE_URL` at any Postgres
   (Neon, Supabase, Railway, Render Postgres...), then from the repo root run:
   ```
   pnpm --filter @workspace/db run push
   ```
   This reads the Drizzle schema in `lib/db/src/schema/` and creates/syncs
   every table. There is no separate migrations folder — the schema code
   *is* the source of truth, so this one command is the entire "database
   migration" step on a brand-new database.
4. **Build and start.**
   ```
   pnpm --filter @workspace/api-server run build && pnpm --filter @workspace/api-server run start
   pnpm --filter @workspace/operation-database-system run build   # serve dist/ as a static site
   ```
   `render.yaml` at the repo root already encodes steps 2-4 as a Render
   Blueprint (two services: `digitouch-api` + `digitouch-app`) — if the new
   host is Render, just point it at this repo and it reads that file.
5. **First sign-in.** Whoever signs in with the email in `SUPERADMIN_EMAIL`
   becomes Cloud Administrator automatically — no manual role assignment
   needed. See `CLOUD-ADMIN-RECOVERY.md` for how that seat works and how to
   recover it if it's ever lost.
6. **Verify before relying on it:** run the test suites
   (`pnpm --filter @workspace/api-server run test`,
   `pnpm --filter @workspace/operation-database-system run test`), typecheck
   (`pnpm run typecheck`), and build, exactly as above. A fresh clone with a
   real `pnpm install` (real network access) should show all tests passing.

## What does NOT migrate automatically

- **Database contents.** Step 3 above only creates empty tables/schema. Rows
  (users, campaigns, messages, billing records...) only move if you dump and
  restore the old Postgres yourself (`pg_dump` / `pg_restore`, or your host's
  own backup/restore tool). This repo never stores a copy of production data.
- **Secrets.** Clerk keys, Brave Search key, Twilio/WhatsApp/Viber tokens,
  Anthropic API key, etc. are never committed (see `.env.example` — it's a
  template with no real values). Pull the real ones from each service's own
  dashboard and re-enter them on the new host.

## Day-to-day development

```
pnpm --filter @workspace/api-server run dev              # backend, port 8080
pnpm --filter @workspace/operation-database-system run dev   # frontend, port 19263
pnpm run typecheck
pnpm run build
```

## Docs

`artifacts/docs/` has detailed per-feature design docs (Messaging Assurance,
War Room, Alaris Hub, Change Management, Performance, etc.) — read the one
matching whatever you're changing before editing it.

## Giving this to an AI to add a new feature (importing a zip/patch)

This app is in active, real production use (a licensed telecom business).
"Never break an existing feature" matters more than finishing any one patch
quickly. When handing a new feature request, a zip, or a design doc to an AI
assistant (Claude, Gemini, anything) to implement against this repo, give it
these instructions — copy/paste as-is:

```
Before writing or changing any code:
1. Clone/read the actual current repository — do not assume a diff, patch
   script, or design doc matches what is already here. Read every file you
   are about to touch, as it exists right now, first.
2. If a provided patch/zip/diff assumes a prior state that isn't actually in
   the repo (a different baseline, a function that doesn't exist yet, a
   file already changed differently), STOP and re-derive the same intent by
   hand against the real, current files. Do not force-apply a patch that
   doesn't match reality.
3. Make the change additively wherever possible: existing roles, routes,
   pages, and permissions must keep working exactly as before. Nobody who
   could do something yesterday should lose the ability to do it today,
   unless the person asking explicitly asked for that restriction.
4. After changing code, run the real verification for this repo:
   - pnpm --filter @workspace/api-server run test
   - pnpm --filter @workspace/operation-database-system run test (if present)
   - a syntax/type check on every changed file
   All of the above must pass (or fail only with the two pre-existing,
   known, sandbox-only failures this repo already has — billing.test.ts and
   gzip-json.test.ts — nothing else).
5. Do not leave TODO/FIXME/mock/placeholder code in place of a real
   implementation. If something genuinely cannot be finished safely in one
   pass (too large, too risky, depends on something not yet decided), say so
   explicitly and leave it out cleanly, rather than half-wiring it in a way
   that looks done but isn't.
6. Commit with a clear message explaining what changed and why, then push,
   then verify the push actually reached GitHub (git fetch + compare HEAD to
   origin/main) — don't just assume `git push` succeeded.
7. Report back in plain language: what was added, what was verified, what
   (if anything) was deliberately deferred and why, and what to do next.
```

The short version: **read reality first, change additively, test before you
call it done, never silently mock or skip, and verify the push actually
landed on GitHub before saying so.**
