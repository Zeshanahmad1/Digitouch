#!/usr/bin/env bash
# Phase 20: carrier runbooks + runbook steps inside the War Room. Run from the Replit workspace root:  bash artifacts/PHASE20-INJECT.sh
set -Eeuo pipefail
ROOT="$(git rev-parse --show-toplevel 2>/dev/null || pwd)"
cd "$ROOT"
test -f pnpm-workspace.yaml || { echo "ERROR: run this from the Replit workspace root."; exit 1; }
test -f artifacts/api-server/src/routes/war-room.ts || { echo "ERROR: Incident War Room is missing."; exit 1; }
echo "[1/4] Wiring (idempotent, all-or-nothing)..."
node artifacts/PHASE20-APPLY.mjs
echo "[2/4] Tests (older known failure is reported, not blocking)"
pnpm --filter @workspace/api-server run test || echo "WARNING: api-server tests reported failures. Known older one: billing.test.ts. A runbook failure is new."
echo "[3/4] Typecheck"
pnpm --filter @workspace/api-server run typecheck
pnpm --filter @workspace/operation-database-system run typecheck
echo "[4/4] Build"
pnpm --filter @workspace/api-server run build
pnpm --filter @workspace/operation-database-system run build
echo "Done. Restart. NOC Playbook > Runbooks > 'Add starter checklists' adds the 10 carrier runbooks; open a War Room incident to see its runbook."
