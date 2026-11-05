#!/usr/bin/env bash
# Run from the Replit workspace root:  bash artifacts/BUTTONS-INJECT.sh ui-buttons-patch.zip
set -Eeuo pipefail
ZIP="${1:-ui-buttons-patch.zip}"
ROOT="$(git rev-parse --show-toplevel 2>/dev/null || pwd)"
cd "$ROOT"
test -f pnpm-workspace.yaml || { echo "ERROR: run from the Replit workspace root."; exit 1; }
test -f "$ZIP" || { echo "ERROR: $ZIP not found in $ROOT. Upload it first."; exit 1; }
echo "[1/3] Unzipping patch ..."; unzip -o "$ZIP" >/dev/null
echo "[2/3] Typecheck"; pnpm --filter @workspace/operation-database-system run typecheck
echo "[3/3] Build"; pnpm --filter @workspace/operation-database-system run build
echo "SUCCESS: Upload / Select all / Clear all / Delete buttons are live in Billing & Routing and Traffic & Money. Restart the workflow."
