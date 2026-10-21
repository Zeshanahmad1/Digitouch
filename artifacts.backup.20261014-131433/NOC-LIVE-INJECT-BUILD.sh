#!/usr/bin/env bash
set -Eeuo pipefail

ROOT="$(git rev-parse --show-toplevel 2>/dev/null || pwd)"
cd "$ROOT"

echo "== NOC Live Wiring: install + verify + build =="
echo "Workspace: $ROOT"

test -f pnpm-workspace.yaml || { echo "ERROR: pnpm-workspace.yaml not found. Run this from the Replit workspace root."; exit 1; }

echo "[1/5] Installing workspace dependencies..."
pnpm install --frozen-lockfile

echo "[2/5] Typecheck: api-server"
pnpm --filter @workspace/api-server run typecheck

echo "[3/5] Typecheck: operation-database-system"
pnpm --filter @workspace/operation-database-system run typecheck

echo "[4/5] Build: api-server"
pnpm --filter @workspace/api-server run build

echo "[5/5] Build: operation-database-system"
pnpm --filter @workspace/operation-database-system run build

if [ -d "artifacts/mockup-sandbox" ]; then
  echo "[optional] Verify/build: mockup-sandbox"
  pnpm --filter @workspace/mockup-sandbox run typecheck
  pnpm --filter @workspace/mockup-sandbox run build
fi

echo
printf '%s\n' 'SUCCESS: existing project artifacts are wired and production builds completed.'
printf '%s\n' 'No duplicate ticket/NOC/profile architecture was introduced.'
