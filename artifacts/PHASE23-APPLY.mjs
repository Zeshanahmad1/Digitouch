#!/usr/bin/env node
/** Phase 23: global search. Idempotent; all-or-nothing. Run: node artifacts/PHASE23-APPLY.mjs */
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
const root = process.cwd();
const edits = [
 {
  "file": "artifacts/operation-database-system/src/App.tsx",
  "name": "imports",
  "done": "search-nav\"",
  "find": "import { goTitle } from \"@/lib/go-shortcuts\";\n",
  "put": "import { goTitle } from \"@/lib/go-shortcuts\";\nimport { SearchLauncher } from \"@/components/search-launcher\";\nimport { flattenResults, moveIndex, targetAt } from \"@/lib/search-nav\";\n"
 },
 {
  "file": "artifacts/operation-database-system/src/App.tsx",
  "name": "flat rows",
  "done": "const recordItems = flattenResults",
  "find": "  const goQuick = (href: string) => {",
  "put": "  // Pages and record results form one list, so the arrow keys and Enter work across both.\n  const recordItems = flattenResults(searchGroups);\n  const totalRows = quickItems.length + recordItems.length;\n  const goQuick = (href: string) => {"
 },
 {
  "file": "artifacts/operation-database-system/src/App.tsx",
  "name": "arrow keys",
  "done": "moveIndex(i, 1, totalRows)",
  "find": "else if (event.key === \"ArrowDown\") { event.preventDefault(); setPaletteIndex((i) => Math.min(i + 1, Math.max(quickItems.length - 1, 0))); }\n                  else if (event.key === \"ArrowUp\") { event.preventDefault(); setPaletteIndex((i) => Math.max(i - 1, 0)); }\n                  else if (event.key === \"Enter\" && quickItems[paletteIndex]) { event.preventDefault(); goQuick(quickItems[paletteIndex].href); }",
  "put": "else if (event.key === \"ArrowDown\") { event.preventDefault(); setPaletteIndex((i) => moveIndex(i, 1, totalRows)); }\n                  else if (event.key === \"ArrowUp\") { event.preventDefault(); setPaletteIndex((i) => moveIndex(i, -1, totalRows)); }\n                  else if (event.key === \"Enter\") { const to = targetAt(paletteIndex, quickItems, recordItems); if (to) { event.preventDefault(); goQuick(to); } }"
 },
 {
  "file": "artifacts/operation-database-system/src/App.tsx",
  "name": "dialog width",
  "done": "max-w-xl overflow-hidden",
  "find": "max-w-md overflow-hidden rounded-xl border border-border bg-card shadow-2xl",
  "put": "max-w-xl overflow-hidden rounded-xl border border-border bg-card shadow-2xl"
 },
 {
  "file": "artifacts/operation-database-system/src/App.tsx",
  "name": "placeholder",
  "done": "Search pages, tickets, alarms, customers",
  "find": "placeholder=\"Jump to a page or search records…  (Esc to close)\"",
  "put": "placeholder=\"Search pages, tickets, alarms, customers, incidents, articles…\""
 },
 {
  "file": "artifacts/operation-database-system/src/App.tsx",
  "name": "record rows",
  "done": "className=\"gs-row\"",
  "find": "                  {searchGroups.map((group) => (\n                    <div key={group.kind}>\n                      <p className=\"px-3 pb-1 pt-2 text-[10px] font-bold uppercase tracking-[.14em] text-muted-foreground\">{group.label}</p>\n                      {group.items.map((item) => (\n                        <button key={`${group.kind}-${item.id}`} type=\"button\" onClick={() => goQuick(item.href)} className=\"flex w-full flex-col rounded-md px-3 py-1.5 text-left text-xs hover:bg-muted\">\n                          <strong className=\"truncate\">{item.title}</strong>\n                          {item.subtitle && <span className=\"truncate text-[11px] text-muted-foreground\">{item.subtitle}</span>}\n                        </button>\n                      ))}\n                    </div>\n                  ))}\n",
  "put": "                  {recordItems.map((item, n) => {\n                    const row = quickItems.length + n;\n                    return (\n                      <div key={`${item.kind}-${item.id}`}>\n                        {item.first && <p className=\"px-3 pb-1 pt-2 text-[10px] font-bold uppercase tracking-[.14em] text-muted-foreground\">{item.label}</p>}\n                        <button type=\"button\" role=\"option\" aria-selected={row === paletteIndex} onClick={() => goQuick(item.href)} onMouseEnter={() => setPaletteIndex(row)} className=\"gs-row\">\n                          <span className=\"gs-chip\">{item.kind}</span>\n                          <span className=\"gs-main\"><strong>{item.title}</strong>{item.subtitle && <span>{item.subtitle}</span>}</span>\n                        </button>\n                      </div>\n                    );\n                  })}\n"
 },
 {
  "file": "artifacts/operation-database-system/src/App.tsx",
  "name": "top-bar box",
  "done": "<SearchLauncher",
  "find": "            <HeaderGlobalClock onOpen={() => setGlobalPanelOpen(true)} />\n",
  "put": "            {me && <SearchLauncher onOpen={() => setPaletteOpen(true)} />}\n            <HeaderGlobalClock onOpen={() => setGlobalPanelOpen(true)} />\n"
 },
 {
  "file": "artifacts/api-server/src/routes/search.ts",
  "name": "import extra groups",
  "done": "from \"./search-more\"",
  "find": "import { matchText, snippet } from \"../lib/search-match\";\n",
  "put": "import { matchText, snippet } from \"../lib/search-match\";\nimport { searchMore } from \"./search-more\";\n"
 },
 {
  "file": "artifacts/api-server/src/routes/search.ts",
  "name": "append extra groups",
  "done": "searchMore(q, me)",
  "find": "  return groups;\n}\n\nrouter.get(\"/v1/search\"",
  "put": "  // Alarms, incidents, changes, runbooks, knowledge base (role-checked inside). A failure here never breaks the rest.\n  groups.push(...(await searchMore(q, me).catch(() => [])));\n\n  return groups;\n}\n\nrouter.get(\"/v1/search\""
 }
];
const text = new Map();
for (const e of edits) {
  const p = join(root, e.file);
  if (!text.has(p)) { try { text.set(p, readFileSync(p, "utf8")); } catch { console.error("Missing file: " + e.file); process.exit(1); } }
}
let n = 0;
for (const e of edits) {
  const p = join(root, e.file), cur = text.get(p);
  if (cur.includes(e.done)) continue;
  if (cur.split(e.find).length !== 2) { console.error("Anchor not found exactly once; nothing written: " + e.file + " :: " + e.name); process.exit(1); }
  text.set(p, cur.replace(e.find, e.put)); n++;
}
for (const [p, s] of text) writeFileSync(p, s);
console.log(n ? `Phase 23: applied ${n} edit(s).` : "Phase 23: already applied.");
