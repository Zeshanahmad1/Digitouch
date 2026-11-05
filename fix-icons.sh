cd ~/workspace && node - <<'JS'
const fs = require("fs");
const D = "artifacts/operation-database-system/src/components/";
const edits = [
  [D + "global-operations-panel.tsx", [
    [".map(([id, label, Icon]) => (\n            <button", ".map(([id, label, Icon]) => {\n            const TabIcon = Icon as typeof Clock;\n            return (\n            <button"],
    ["{(Icon as typeof Clock)({ size: 13 })} {label as string}\n            </button>\n          ))}", "<TabIcon size={13} aria-hidden=\"true\" /> {label as string}\n            </button>\n            );\n          })}"],
  ]],
  [D + "quick-tools-tab.tsx", [
    ["{g.icon({ size: 12, className: \"inline\" })} {g.label}", "<g.icon size={12} className=\"inline\" aria-hidden=\"true\" /> {g.label}"],
  ]],
];
let bad = 0;
for (const [file, list] of edits) {
  if (!fs.existsSync(file)) { console.log("NOT FOUND: " + file); bad++; continue; }
  const before = fs.readFileSync(file, "utf8");
  let s = before, failed = false;
  for (const [from, to] of list) {
    if (s.includes(to)) continue;                       // this part is already fixed
    if (!s.includes(from)) { failed = true; break; }
    s = s.replace(from, () => to);
  }
  if (failed) { console.log("CANNOT FIX (the code in this file is different from what I expected, nothing changed): " + file); bad++; }
  else if (s === before) console.log("already fixed: " + file);
  else { fs.writeFileSync(file + ".bak-iconfix", before); fs.writeFileSync(file, s); console.log("FIXED: " + file); }
}
process.exit(bad ? 1 : 0);
JS
echo "--- check: these 2 lines must appear"; grep -n "TabIcon size\|<g.icon" artifacts/operation-database-system/src/components/global-operations-panel.tsx artifacts/operation-database-system/src/components/quick-tools-tab.tsx
echo "--- check: this must print nothing"; grep -n "Icon as typeof Clock)(\|g\.icon(" artifacts/operation-database-system/src/components/global-operations-panel.tsx artifacts/operation-database-system/src/components/quick-tools-tab.tsx
