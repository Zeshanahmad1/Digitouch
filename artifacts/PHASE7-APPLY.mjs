#!/usr/bin/env node
/**
 * Phase 7 (Universal Operations Utility Center): wires the new files into the existing app with a few small edits,
 * instead of shipping whole copies of App.tsx / routes/index.ts (they may have changed since the ZIP was prepared).
 *
 *  - idempotent: running it twice changes nothing the second time
 *  - all-or-nothing: if any expected line is not found exactly once, NOTHING is written and the script exits with an error
 *  - never touches data; it only edits source files (App.tsx, routes/index.ts) and adds one dependency (pdf-lib) to package.json
 *
 * Run from the Replit workspace root:   node artifacts/PHASE7-APPLY.mjs
 * Then install pdf-lib (see UTILITY-CENTER.md):  bash artifacts/UTILITY-CENTER-INJECT.sh
 */
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const root = process.cwd();
const APP = "artifacts/operation-database-system/src/App.tsx";
const edits = [
 { file: "artifacts/api-server/src/routes/index.ts", name: "utility router import", done: "from \"./utility\"",
   find: "import performanceRouter from \"./performance\";\n", put: "import performanceRouter from \"./performance\";\nimport utilityRouter from \"./utility\";\n" },
 { file: "artifacts/api-server/src/routes/index.ts", name: "mount utility router (after sign-in is resolved)", done: "router.use(utilityRouter);",
   find: "router.use(myToolsRouter);\n", put: "router.use(myToolsRouter);\n// Utility Center: network checks, exchange rates, status, QR labels, spreadsheet preview (all under /my/utility, sign-in required).\nrouter.use(utilityRouter);\n" },

 { file: APP, name: "lazy Utility Center page", done: "const UtilityCenterPage = lazy(",
   find: "const WorkToolsPage = lazy(() => import(\"@/components/work-tools\"));\n", put: "const WorkToolsPage = lazy(() => import(\"@/components/work-tools\"));\nconst UtilityCenterPage = lazy(() => import(\"@/components/utility-center\"));\n" },
 { file: APP, name: "import header Tools icon", done: "components/utility-quick-access",
   find: "import { GoShortcuts, OnboardingTour, PageSkeleton, PageTransitionStyles, ShortcutsHelp } from \"@/components/shell-extras\";\n",
   put: "import { GoShortcuts, OnboardingTour, PageSkeleton, PageTransitionStyles, ShortcutsHelp } from \"@/components/shell-extras\";\nimport UtilityQuickAccess from \"@/components/utility-quick-access\";\n" },
 { file: APP, name: "nav entry (also feeds Ctrl+K and page access rules)", done: "href: \"/utility-center\"",
   find: "  { href: \"/translator\", label: \"Translator\", icon: Globe2 },\n", put: "  { href: \"/translator\", label: \"Translator\", icon: Globe2 },\n  { href: \"/utility-center\", label: \"Utility Center\", icon: Wrench },\n" },
 { file: APP, name: "sidebar: Utility Center under My Workspace (every role)", done: "items: [\"/workspace\", \"/utility-center\",",
   find: "items: [\"/workspace\", \"/training\",", put: "items: [\"/workspace\", \"/utility-center\", \"/training\"," },
 { file: APP, name: "route component with role and NOC duty", done: "function UtilityCenterRoute()",
   find: "/** Renders one of the connected-account pages for the signed-in role. */\n",
   put: "/** Utility Center: tools shown follow the role; the API enforces the same rules again for the tools that use the server. */\nfunction UtilityCenterRoute() {\n  const { member } = useCurrentMemberState();\n  const noc = useNocMeta();\n  if (!member) return <AuthLoading />;\n  return (\n    <Suspense fallback={<AuthLoading />}>\n      <UtilityCenterPage role={member.role ?? \"\"} isDesk={Boolean(member.isAdmin || noc.data || member.nocLevel)} userId={String(member.id ?? \"\")} />\n    </Suspense>\n  );\n}\n\n/** Renders one of the connected-account pages for the signed-in role. */\n" },
 { file: APP, name: "route /utility-center", done: "path=\"/utility-center\"",
   find: "        <Route\n          path=\"/translator\"\n", put: "        <Route\n          path=\"/utility-center\"\n          component={() => (\n            <ProtectedPage><UtilityCenterRoute /></ProtectedPage>\n          )}\n        />\n        <Route\n          path=\"/translator\"\n" },
 { file: APP, name: "compact Tools icon in the header", done: "<UtilityQuickAccess",
   find: "            {quickActionItems.length > 0 && (\n", put: "            {me && <UtilityQuickAccess role={me.role} isDesk={Boolean(me.isAdmin || noc.data || me.nocLevel)} userId={String(me.id ?? \"\")} go={setLocation} />}\n            {quickActionItems.length > 0 && (\n" },
].map((e) => ({ ...e, file: join(root, e.file), count: 1, doneCount: 1 }));

const occurrences = (text, needle) => (needle ? text.split(needle).length - 1 : 0);
const text = new Map();
for (const f of new Set(edits.map((e) => e.file))) {
  try { text.set(f, readFileSync(f, "utf8")); } catch { console.error(`ERROR: cannot read ${f}. Run this from the workspace root.`); process.exit(1); }
}
let changed = 0, skipped = 0;
for (const e of edits) {
  const t = text.get(e.file);
  if (occurrences(t, e.done) >= e.doneCount) { skipped++; console.log(`  already applied: ${e.name}`); continue; }
  const n = occurrences(t, e.find);
  if (n !== e.count) { console.error(`ERROR: "${e.name}": expected ${e.count} match(es) in ${e.file}, found ${n}. The file differs from the version this patch was made for. Nothing was changed.`); process.exit(1); }
  text.set(e.file, t.split(e.find).join(e.put));
  changed++; console.log(`  matched: ${e.name}`);
}

// One small browser-side library (pdf-lib: merge / split / images to PDF). QR images use the "qr" package and PDF drawing uses "pdfjs-dist", both already in the app. Added to package.json only; "pnpm install" fetches them.
const pkgFile = join(root, "artifacts/operation-database-system/package.json");
let pkgText;
try { pkgText = readFileSync(pkgFile, "utf8"); } catch { console.error(`ERROR: cannot read ${pkgFile}.`); process.exit(1); }
const pkg = JSON.parse(pkgText);
const want = { dependencies: { "pdf-lib": "^1.17.1" } };
let pkgChanged = false;
for (const [section, deps] of Object.entries(want)) for (const [name, ver] of Object.entries(deps)) {
  if (!pkg[section]?.[name]) { pkg[section] = { ...(pkg[section] ?? {}), [name]: ver }; pkgChanged = true; console.log(`  matched: package.json ${section} ${name}`); }
}
if (pkgChanged) {
  for (const s of ["dependencies", "devDependencies"]) if (pkg[s]) pkg[s] = Object.fromEntries(Object.entries(pkg[s]).sort(([a], [b]) => a.localeCompare(b)));
  text.set(pkgFile, JSON.stringify(pkg, null, 2) + (pkgText.endsWith("\n") ? "\n" : ""));
  changed++;
} else skipped++;

for (const [f, t] of text) writeFileSync(f, t);
console.log(`Phase 7 wiring: ${changed} edit(s) written, ${skipped} already in place.`);
