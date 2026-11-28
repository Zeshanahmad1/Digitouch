#!/usr/bin/env bash
# Phase 17: NOC commands for the in-app assistant. Run from the Replit workspace root:  bash artifacts/PHASE17-INJECT.sh
set -Eeuo pipefail
ROOT="$(git rev-parse --show-toplevel 2>/dev/null || pwd)"
cd "$ROOT"
test -f pnpm-workspace.yaml || { echo "ERROR: pnpm-workspace.yaml not found. Run this from the Replit workspace root."; exit 1; }
echo "[1/4] Wiring (idempotent, all-or-nothing)..."
test -f artifacts/api-server/src/routes/war-room.ts || { echo "ERROR: Incident War Room (Phase 12) is missing."; exit 1; }
node artifacts/PHASE17-APPLY.mjs
echo "[2/4] Tests (older known failure is reported, not blocking)"
pnpm --filter @workspace/api-server run test || echo "WARNING: api-server tests reported failures. Known older one: billing.test.ts. Any assistant failure is new."
echo "[3/4] Typecheck"
pnpm --filter @workspace/api-server run typecheck
echo "[4/4] Build"
pnpm --filter @workspace/api-server run build
echo "Done. Restart the app, open the assistant and type: noc status"
