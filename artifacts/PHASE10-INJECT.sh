#!/usr/bin/env bash
# Phase 10: speed for ~100 users (record read cache + database indexes). Run from the Replit workspace root:  bash artifacts/PHASE10-INJECT.sh
set -Eeuo pipefail
ROOT="$(git rev-parse --show-toplevel 2>/dev/null || pwd)"
cd "$ROOT"
test -f pnpm-workspace.yaml || { echo "ERROR: pnpm-workspace.yaml not found. Run this from the Replit workspace root."; exit 1; }
echo "[1/5] Wiring (idempotent, all-or-nothing)..."
node artifacts/PHASE10-APPLY.mjs
echo "[2/5] Database indexes (adds indexes only; skipped with a warning if psql or DATABASE_URL is missing)"
if command -v psql >/dev/null 2>&1 && [ -n "${DATABASE_URL:-}" ]; then psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f artifacts/schema/perf-indexes.sql || echo "WARNING: index step failed (the app still works, just not as fast). Run artifacts/schema/perf-indexes.sql by hand."; else echo "WARNING: psql or DATABASE_URL not available here. Run artifacts/schema/perf-indexes.sql in the database console."; fi
echo "[3/5] Tests (older known failures are reported, not blocking)"
pnpm --filter @workspace/api-server run test || echo "WARNING: api-server tests reported failures. Known older one: billing.test.ts. Any 'records-cache' failure is new."
echo "[4/5] Typecheck"
pnpm --filter @workspace/api-server run typecheck
echo "[5/5] Build"
pnpm --filter @workspace/api-server run build
echo "Done. Restart the app. Optional load check: see artifacts/docs/PERFORMANCE.md"
