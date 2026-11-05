#!/usr/bin/env bash
# Run from the Replit workspace root:  bash MUSIC-INJECT.sh music-library-patch.zip
set -Eeuo pipefail
ZIP="${1:-music-library-patch.zip}"
ROOT="$(git rev-parse --show-toplevel 2>/dev/null || pwd)"
cd "$ROOT"
test -f pnpm-workspace.yaml || { echo "ERROR: run this from the Replit workspace root (pnpm-workspace.yaml not found)."; exit 1; }
test -f "$ZIP" || { echo "ERROR: $ZIP not found in $ROOT. Upload it first."; exit 1; }
echo "[1/4] Unzipping patch into artifacts/ ..."
unzip -o "$ZIP" -x "*/MUSIC-INJECT.sh" >/dev/null
echo "[2/4] Music tests"
(cd artifacts/operation-database-system && node --experimental-strip-types --test src/lib/alert-sounds.test.ts src/lib/music-theory.test.ts)
echo "[3/4] Typecheck"
pnpm --filter @workspace/operation-database-system run typecheck
echo "[4/4] Build"
pnpm --filter @workspace/operation-database-system run build
echo "SUCCESS: Library tab ready. Restart the workflow / redeploy, then open the music button -> Library."
