# Operation Database System

A Clerk-authenticated operations workspace for database management, duplicate detection, support, collaboration, notices, monitoring, role management, and meetings.

## Run & Operate

- Replit starts the web app and API through their managed artifact workflows.
- `pnpm --filter @workspace/operation-database-system run dev` — run the Vite web app.
- `pnpm --filter @workspace/api-server run dev` — build and run the Express API.
- `pnpm run typecheck` — typecheck workspace packages.
- `pnpm run build` — typecheck and build workspace packages.
- `pnpm --filter @workspace/db run push` — apply the Drizzle schema to the development database only.
- The web app is available at `/`; API routes and health check are under `/api` (`/api/healthz`).
- PostgreSQL is supplied by Replit through `DATABASE_URL`. Clerk development keys are provisioned as Replit Secrets.

## Stack

- pnpm workspaces, Node.js 22, TypeScript 5.9
- Web: React, Vite, Clerk
- API: Express 5, Clerk
- DB: PostgreSQL + Drizzle ORM
- Validation: Zod (`zod/v4`), `drizzle-zod`
- API codegen: Orval (from OpenAPI spec)
- Build: esbuild (ESM bundle)

## Where things live

- `artifacts/operation-database-system` — React/Vite application.
- `artifacts/api-server` — Express API and routes.
- `lib/db/src/schema` — Drizzle database schema.
- `lib/api-spec` — OpenAPI source for generated API clients and validation.

## Product

- Sign in or create an account with Clerk to access the workspace.
- The development database schema is initialized by `pnpm --filter @workspace/db run push`.
- Without `SUPERADMIN_EMAIL`, the first account created in an empty workspace receives the superadmin role. Set this variable to the intended owner's email before inviting others or publishing.

## Gotchas

- Preserve the uploaded Database Manager and Duplicate Search Engine legacy modules; keep changes additive and isolated.
- API startup runs a build before launching the server.
- Do not expose development Clerk keys in a published deployment; Replit-managed Clerk handles production keys when published.

## Pointers

- See the `pnpm-workspace` skill for workspace structure, TypeScript setup, and package details
