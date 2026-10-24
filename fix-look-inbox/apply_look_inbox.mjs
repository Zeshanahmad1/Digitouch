// 1) Digi-Touch brand backdrop on the sign-in page and the public portals.
// 2) NOC agents can be allowed to set up the shared support inbox from NOC Setup > Settings (no secret needed).
// Run from the project root (the folder that contains "artifacts/"):   node fix-look-inbox/apply_look_inbox.mjs
// Safe to run twice. Independent of the other fixes.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const root = process.cwd();
const API = "artifacts/api-server/src";
const WEB = "artifacts/operation-database-system/src";
if (!fs.existsSync(path.join(root, WEB, "index.css"))) {
  console.error('Run this from the project root (the folder that contains "artifacts/"). Not found: ' + WEB + "/index.css");
  process.exit(1);
}
const done = [], skipped = [], failed = [];
const read = (f) => fs.readFileSync(path.join(root, f), "utf8");
const write = (f, s) => fs.writeFileSync(path.join(root, f), s);
function copyNew(rel) {
  const src = path.join(here, "files", rel), dst = path.join(root, rel);
  fs.mkdirSync(path.dirname(dst), { recursive: true });
  const next = fs.readFileSync(src, "utf8");
  if (fs.existsSync(dst) && fs.readFileSync(dst, "utf8") === next) { skipped.push("same: " + rel); return; }
  fs.writeFileSync(dst, next);
  done.push("new: " + rel);
}
function patch(file, label, marker, find, replace, all = false) {
  let s;
  try { s = read(file); } catch { failed.push(`${label}: cannot read ${file}`); return false; }
  if (s.includes(marker)) { skipped.push("already: " + label); return true; }
  if (!s.includes(find)) { failed.push(`${label}: the expected code was not found in ${file} (the file changed after this fix was written). Send me that file and I will adapt it.`); return false; }
  write(file, all ? s.split(find).join(replace) : s.replace(find, () => replace));
  done.push("patched: " + label);
  return true;
}
function addImport(file, line, marker = line) {
  const s = read(file);
  if (s.includes(marker)) return;
  const re = /^(import[\s\S]*?from\s+["'][^"']+["'];|import\s+["'][^"']+["'];)[ \t]*$/gm;
  let last = null, m;
  while ((m = re.exec(s))) last = m;
  if (!last) throw new Error("no import found in " + file);
  const at = last.index + last[0].length;
  write(file, s.slice(0, at) + "\n" + line + s.slice(at));
}

// ============ 1. brand backdrop ============
for (const rel of [`${WEB}/lib/brand-backdrop.ts`, `${WEB}/lib/brand-backdrop.test.ts`]) copyNew(rel);
{
  const css = fs.readFileSync(path.join(here, "files/brand-backdrop.css"), "utf8");
  const f = `${WEB}/index.css`;
  const s = read(f);
  if (s.includes("/* === Digi-Touch brand backdrop")) skipped.push("already: index.css brand backdrop");
  else { write(f, s.replace(/\s*$/, "\n\n") + css); done.push("patched: index.css brand backdrop (portals + shared variables)"); }

  patch(`${WEB}/lib/auth-lamp-css.ts`, "sign-in scene uses the brand backdrop", "var(--dt-brand-image",
    "  background: radial-gradient(ellipse at 80% 20%, rgba(255, 255, 255, .035), transparent 55%), #09090b; }",
    "  background-color: #06080c; background-image: var(--dt-brand-image, none); background-size: var(--dt-brand-size, auto);\n  background-position: var(--dt-brand-pos, 0 0); background-repeat: var(--dt-brand-repeat, repeat); }");

  const ok = patch(`${WEB}/main.tsx`, "main.tsx loads the optional real picture", "applySiteBackground();",
    "applyUiPrefs(readUiPrefs());", "applyUiPrefs(readUiPrefs());\napplySiteBackground();");
  if (ok) addImport(`${WEB}/main.tsx`, "import { applySiteBackground } from '@/lib/brand-backdrop';");
}

// ============ 2. NOC agents and the shared support inbox ============
for (const rel of [`${API}/lib/mailbox-flag.ts`, `${API}/lib/mailbox-flag.test.ts`, `${WEB}/components/mailbox-access-card.tsx`]) copyNew(rel);
{
  const ENV = 'process.env.NOC_AGENTS_CAN_EDIT_MAILBOX === "true"';
  for (const f of [`${API}/routes/operation.ts`, `${API}/routes/nms.ts`]) {
    const ok = patch(f, `${path.basename(f)}: mailbox flag from settings or secret`, "mailboxFlagOn()", ENV, "mailboxFlagOn()", true);
    if (ok) addImport(f, 'import { mailboxFlagOn } from "../lib/mailbox-flag";');
  }
  const noc = `${API}/routes/noc.ts`;
  patch(noc, "noc.ts: the setting is saved", "agentsCanEditMailbox: b.agentsCanEditMailbox",
    "    autoLevelNewAgents: b.autoLevelNewAgents === undefined ? cur?.payload.autoLevelNewAgents !== false : b.autoLevelNewAgents === true,",
    "    autoLevelNewAgents: b.autoLevelNewAgents === undefined ? cur?.payload.autoLevelNewAgents !== false : b.autoLevelNewAgents === true,\n    agentsCanEditMailbox: b.agentsCanEditMailbox === undefined ? cur?.payload.agentsCanEditMailbox === true : b.agentsCanEditMailbox === true,");
  const ok = patch(noc, "noc.ts: the change takes effect at once", "setMailboxFlag(",
    "  if (cur) await saveRow(E.settings, cur.id, next); else await insertRow(E.settings, next);\n  res.json(next);",
    "  if (cur) await saveRow(E.settings, cur.id, next); else await insertRow(E.settings, next);\n  setMailboxFlag(next.agentsCanEditMailbox === true);\n  res.json(next);");
  if (ok) addImport(noc, 'import { setMailboxFlag } from "../lib/mailbox-flag";');

  const eng = `${API}/lib/noc-engine.ts`;
  const ok2 = patch(eng, "noc-engine.ts: the saved setting is loaded at start-up", "setMailboxFlag(s.agentsCanEditMailbox",
    "export function startAutoEscalation() {\n  if (timer) return;",
    "export function startAutoEscalation() {\n  if (timer) return;\n  void getSettings().then((s) => setMailboxFlag(s.agentsCanEditMailbox === true)).catch(() => undefined);");
  if (ok2) addImport(eng, 'import { setMailboxFlag } from "./mailbox-flag";');

  patch(`${WEB}/components/email-setup-panel.tsx`, "email panel: tells agents what to ask for", "switch on \"NOC agents may set up",
    "The shared support mailbox is view-only for your account. Administrators manage its connection and passwords.",
    'The shared support mailbox is view-only for your account. Ask a manager to switch on "NOC agents may set up and change the shared support inbox" in NOC Setup → Settings, or ask an administrator to set it up.');
  patch(`${WEB}/components/cloud-admin-extras.tsx`, "cloud admin status line", "switch on in NOC Setup",
    '"Yes (NOC_AGENTS_CAN_EDIT_MAILBOX=true)" : "No (view only)"',
    '"Yes" : "No (view only; switch on in NOC Setup → Settings)"');
  const ok3 = patch(`${WEB}/components/noc-setup.tsx`, "NOC Setup: inbox access card", "<MailboxAccessCard",
    '{tab === "settings" && <Settings meta={m} />}',
    '{tab === "settings" && <MailboxAccessCard meta={m} />}\n      {tab === "settings" && <Settings meta={m} />}');
  if (ok3) addImport(`${WEB}/components/noc-setup.tsx`, 'import { MailboxAccessCard } from "@/components/mailbox-access-card";');
}

console.log("\nDONE");
for (const d of done) console.log("  + " + d);
if (skipped.length) { console.log("ALREADY DONE / UNCHANGED"); for (const d of skipped) console.log("  = " + d); }
if (failed.length) { console.log("\nNEEDS ATTENTION"); for (const d of failed) console.log("  ! " + d); process.exit(2); }
console.log("\nNext: pnpm --filter @workspace/api-server run check   and   pnpm --filter @workspace/operation-database-system run typecheck");
