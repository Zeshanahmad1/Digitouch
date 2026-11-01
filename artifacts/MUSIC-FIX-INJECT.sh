#!/usr/bin/env bash
# Run from the Replit workspace root:  bash artifacts/MUSIC-FIX-INJECT.sh music-fix-patch.zip
set -Eeuo pipefail
ZIP="${1:-music-fix-patch.zip}"
ROOT="$(git rev-parse --show-toplevel 2>/dev/null || pwd)"
cd "$ROOT"
test -f pnpm-workspace.yaml || { echo "ERROR: run from the Replit workspace root."; exit 1; }
test -f "$ZIP" || { echo "ERROR: $ZIP not found in $ROOT. Upload it first."; exit 1; }
echo "[1/5] Unzipping patch ..."; unzip -o "$ZIP" >/dev/null
echo "[2/5] Removing the old public/music copy (music is now bundled in src/assets/music)"; rm -rf artifacts/operation-database-system/public/music
echo "[3/5] Music tests"; (cd artifacts/operation-database-system && node --experimental-strip-types --test src/lib/music-theory.test.ts src/lib/alert-sounds.test.ts)
echo "[4/5] Typecheck"; pnpm --filter @workspace/operation-database-system run typecheck
echo "[5/5] Build"; pnpm --filter @workspace/operation-database-system run build
echo "SUCCESS: music is bundled and the new Sound studio is ready. Restart the workflow, then hard-refresh the page (Ctrl+Shift+R)."
