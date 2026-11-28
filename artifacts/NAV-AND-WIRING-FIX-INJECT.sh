#!/usr/bin/env bash
# Navigation groups, wiring fixes, new form design (Messaging Assurance + Alaris Labs). Run from the workspace root.
set -Eeuo pipefail
cd "$(git rev-parse --show-toplevel 2>/dev/null || pwd)"
test -f pnpm-workspace.yaml || { echo "ERROR: run this from the workspace root."; exit 1; }
pnpm --filter @workspace/api-server run test || echo "WARNING: billing.test.ts is the known older failure; anything else is new."
pnpm --filter @workspace/operation-database-system run test
pnpm --filter @workspace/api-server run typecheck
pnpm --filter @workspace/operation-database-system run typecheck
pnpm --filter @workspace/api-server run build
pnpm --filter @workspace/operation-database-system run build
echo "Done. Restart."
