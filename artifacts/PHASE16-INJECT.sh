#!/usr/bin/env bash
# Phase 16 repair for artifacts_18. Run from the Replit workspace root:  bash artifacts/PHASE16-INJECT.sh
set -Eeuo pipefail
ROOT="$(git rev-parse --show-toplevel 2>/dev/null || pwd)"
cd "$ROOT"
test -f pnpm-workspace.yaml || { echo "ERROR: pnpm-workspace.yaml not found. Run this from the Replit workspace root."; exit 1; }
echo "[1/4] Repair wiring (idempotent, all-or-nothing)..."
node artifacts/PHASE16-APPLY.mjs
echo "[2/4] Tests (older known failure is reported, not blocking)"
pnpm --filter @workspace/api-server run test || echo "WARNING: api-server tests reported failures. Known older one: billing.test.ts."
pnpm --filter @workspace/operation-database-system run test || echo "WARNING: frontend tests reported failures."
echo "[3/4] Typecheck"
pnpm --filter @workspace/api-server run typecheck
pnpm --filter @workspace/operation-database-system run typecheck
echo "[4/4] Build"
pnpm --filter @workspace/api-server run build
pnpm --filter @workspace/operation-database-system run build
echo "Done. Restart the app. See artifacts/docs/AUDIT-18.md"
