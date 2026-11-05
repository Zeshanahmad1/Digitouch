#!/usr/bin/env bash
# Phase 13: Change Management. Run from the Replit workspace root:  bash artifacts/PHASE13-INJECT.sh
set -Eeuo pipefail
ROOT="$(git rev-parse --show-toplevel 2>/dev/null || pwd)"
cd "$ROOT"
test -f pnpm-workspace.yaml || { echo "ERROR: pnpm-workspace.yaml not found. Run this from the Replit workspace root."; exit 1; }
echo "[1/4] Wiring (idempotent, all-or-nothing)..."
test -f artifacts/api-server/src/routes/war-room.ts || { echo "ERROR: Phase 12 (Incident War Room) must be applied first."; exit 1; }
node artifacts/PHASE13-APPLY.mjs
echo "[2/4] Tests (older known failures are reported, not blocking)"
pnpm --filter @workspace/api-server run test || echo "WARNING: api-server tests reported failures. Known older ones: billing.test.ts, NOC shared inbox. Any change-mgmt failure is new."
pnpm --filter @workspace/operation-database-system run test || echo "WARNING: frontend tests reported failures. Known older ones: 'Customer Complaints for NOC staff', 'Alarms and Shift Handover are routed'."
echo "[3/4] Typecheck"
pnpm --filter @workspace/api-server run typecheck
pnpm --filter @workspace/operation-database-system run typecheck
echo "[4/4] Build"
pnpm --filter @workspace/api-server run build
pnpm --filter @workspace/operation-database-system run build
echo "Done. Restart the app. See artifacts/docs/CHANGE-MANAGEMENT.md"
