#!/usr/bin/env bash
# Run from the Replit workspace root:
#   unzip -o icon-fix.zip -d .iconfix && bash .iconfix/ICON-FIX.sh
set -Eeuo pipefail
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ROOT="$(git rev-parse --show-toplevel 2>/dev/null || pwd)"
cd "$ROOT"
test -f pnpm-workspace.yaml || { echo "ERROR: run this from the Replit workspace root."; exit 1; }
D=artifacts/operation-database-system/src/components
for f in global-operations-panel.tsx quick-tools-tab.tsx; do test -f "$D/$f" || { echo "ERROR: $D/$f not found. Is the Utility Center in this workspace?"; exit 1; }; done
BK=".backup-iconfix-$(date +%Y%m%d-%H%M%S)"; mkdir -p "$BK"; cp "$D/global-operations-panel.tsx" "$D/quick-tools-tab.tsx" "$BK/"
if patch -p1 -R --dry-run -s < "$HERE/icon-fix.patch" >/dev/null 2>&1; then echo "Already fixed, nothing to do."
elif patch -p1 --dry-run -s < "$HERE/icon-fix.patch" >/dev/null 2>&1; then patch -p1 -s < "$HERE/icon-fix.patch"; echo "Fixed."
else echo "ERROR: these files differ from the version this fix was made for. Nothing was changed."; patch -p1 --dry-run < "$HERE/icon-fix.patch" || true; exit 1; fi
echo "Check:"; grep -n "TabIcon size\|<g.icon" "$D/global-operations-panel.tsx" "$D/quick-tools-tab.tsx"
echo "Still calling an icon like a function (should print nothing):"; grep -n "Icon as typeof Clock)(\|g\.icon(" "$D/global-operations-panel.tsx" "$D/quick-tools-tab.tsx" || true
echo "Done. The preview reloads by itself; if not, press Ctrl+Shift+R."
