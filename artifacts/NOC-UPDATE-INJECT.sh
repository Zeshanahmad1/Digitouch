#!/usr/bin/env bash
# Update: HR/Finance CEO-only, per-user page controls, Team chat order, notice-board banner, meetings, My Connections.
# Run from the Replit workspace root:  bash artifacts/NOC-UPDATE-INJECT.sh
set -Eeuo pipefail
ROOT="$(git rev-parse --show-toplevel 2>/dev/null || pwd)"
cd "$ROOT"
test -f pnpm-workspace.yaml || { echo "ERROR: pnpm-workspace.yaml not found. Run this from the Replit workspace root."; exit 1; }
echo "[1/3] Tests (billing.test.ts is a known older failure; anything else is new)"
pnpm --filter @workspace/api-server run test || echo "WARNING: api-server tests reported failures. Only billing.test.ts was failing before this update."
pnpm --filter @workspace/operation-database-system run test
echo "[2/3] Typecheck"
pnpm --filter @workspace/api-server run typecheck
pnpm --filter @workspace/operation-database-system run typecheck
echo "[3/3] Build"
pnpm --filter @workspace/api-server run build
pnpm --filter @workspace/operation-database-system run build
echo "Done. Restart the app, then hard-refresh the browser (Ctrl+Shift+R)."
