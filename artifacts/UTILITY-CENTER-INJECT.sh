#!/usr/bin/env bash
# Utility Center: apply the wiring, install the two browser libraries, then verify and build.
# Run from the Replit workspace root:  bash artifacts/UTILITY-CENTER-INJECT.sh
set -Eeuo pipefail
ROOT="$(git rev-parse --show-toplevel 2>/dev/null || pwd)"
cd "$ROOT"
test -f pnpm-workspace.yaml || { echo "ERROR: pnpm-workspace.yaml not found. Run this from the Replit workspace root."; exit 1; }

echo "[1/6] Wiring (idempotent)..."
node artifacts/PHASE7-APPLY.mjs

echo "[2/6] Installing dependencies (adds pdf-lib; updates pnpm-lock.yaml)..."
pnpm install --no-frozen-lockfile

echo "[3/6] Tests: api-server + operation-database-system"
pnpm --filter @workspace/api-server run test
pnpm --filter @workspace/operation-database-system run test

echo "[4/6] Typecheck"
pnpm --filter @workspace/api-server run typecheck
pnpm --filter @workspace/operation-database-system run typecheck

echo "[5/6] Build"
pnpm --filter @workspace/api-server run build
pnpm --filter @workspace/operation-database-system run build

echo "[6/6] Done. Restart the app, then open Utility Center (header wrench icon)."
echo "Optional server settings are listed in artifacts/docs/UTILITY-CENTER.md (UTILITY_QR_SECRET is needed for QR labels)."
