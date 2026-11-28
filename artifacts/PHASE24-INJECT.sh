#!/usr/bin/env bash
# Phase 24: Messaging Assurance foundation. Run from the workspace root:  bash artifacts/PHASE24-INJECT.sh
set -Eeuo pipefail
cd "$(git rev-parse --show-toplevel 2>/dev/null || pwd)"
test -f pnpm-workspace.yaml || { echo "ERROR: run this from the workspace root."; exit 1; }
test -f artifacts/api-server/src/routes/webhook-setup.ts || { echo "ERROR: this is made for artifacts_20 (Phase 22 is missing)."; exit 1; }
echo "[1/5] Wiring (idempotent, all-or-nothing)"; node artifacts/PHASE24-APPLY.mjs
echo "[2/5] Backend tests (known older failure: billing.test.ts)"
pnpm --filter @workspace/api-server run test || echo "WARNING: failures reported. billing.test.ts is the known older one; an assurance failure is new."
echo "[3/5] Frontend tests"
pnpm --filter @workspace/operation-database-system run test || echo "WARNING: frontend tests reported failures."
echo "[4/5] Typecheck"
pnpm --filter @workspace/api-server run typecheck
pnpm --filter @workspace/operation-database-system run typecheck
echo "[5/5] Build"
pnpm --filter @workspace/api-server run build
pnpm --filter @workspace/operation-database-system run build
echo "Done. Restart. Menu > Monitoring > Messaging Assurance."
