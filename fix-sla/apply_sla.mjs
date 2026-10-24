// SLA due time for tickets (they never had one), plus a backfill for tickets that are already open.
// Apply fix-esc-ladder first. Run from the project root (the folder that contains "artifacts/"):   node fix-sla/apply_sla.mjs
// Safe to run twice.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const root = process.cwd();
const API = "artifacts/api-server/src";
const WEB = "artifacts/operation-database-system/src";
if (!fs.existsSync(path.join(root, API, "lib/escalation-rules.ts"))) {
  console.error("Apply fix-esc-ladder first (node fix-esc-ladder/apply_esc_ladder.mjs), then run this again.");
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
  done.push((fs.existsSync(dst) ? "written: " : "new: ") + rel);
}
function patch(file, label, marker, find, replace) {
  let s;
  try { s = read(file); } catch { failed.push(`${label}: cannot read ${file}`); return false; }
  if (s.includes(marker)) { skipped.push("already: " + label); return true; }
  if (!s.includes(find)) { failed.push(`${label}: the expected code was not found in ${file} (the file changed after this fix was written). Send me that file and I will adapt it.`); return false; }
  write(file, s.replace(find, () => replace));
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

for (const rel of [`${API}/lib/sla-policy.ts`, `${API}/lib/sla-policy.test.ts`, `${WEB}/components/escalation-ladder-card.tsx`]) copyNew(rel);

{
  const f = `${API}/lib/noc-engine.ts`;
  const ok = patch(f, "noc-engine.ts: SLA due time for tickets", "export async function stampSlaDue",
    "/** Customer → ticket → [auto reply] → MANDATORY router. Never throws. */",
`const TICKET_SLA = slaHoursFromEnv(process.env);

/**
 * Gives a ticket its SLA due time (created + hours for its priority) unless it already has one.
 * Tickets never had one, so SLA warnings, breach counts and the SLA escalation rules saw nothing on them.
 */
export async function stampSlaDue(ticketId: number): Promise<boolean> {
  try {
    const row = await getRow(ENTITY.ticket, ticketId);
    if (!row || clean(row.payload.slaDueAt)) return false;
    const due = slaDueFor(row.createdAt.toISOString(), normPriority(row.payload.priority), TICKET_SLA);
    if (!due) return false;
    await saveRow(ENTITY.ticket, ticketId, { ...row.payload, slaDueAt: due, slaDueSource: "auto" });
    return true;
  } catch (err) {
    logger.warn({ err: err instanceof Error ? err.message : err, ticketId }, "could not set the SLA time");
    return false;
  }
}

/** Sets the SLA due time on tickets that are still open and were created in the last \`days\` days (1 to 30). */
export async function backfillSlaDue(days = 3): Promise<{ stamped: number; scanned: number }> {
  const since = Date.now() - Math.max(1, Math.min(30, Math.floor(Number(days)) || 3)) * 86_400_000;
  let stamped = 0, scanned = 0;
  for (const row of await rows(ENTITY.ticket)) {
    if (row.createdAt.getTime() < since) continue;
    if (!adapt("ticket", row).open || clean(row.payload.slaDueAt)) continue;
    scanned += 1;
    if (await stampSlaDue(row.id)) stamped += 1;
  }
  return { stamped, scanned };
}

/** Customer → ticket → [auto reply] → MANDATORY router. Never throws. */`);
  const ok2 = patch(f, "noc-engine.ts: new tickets get their SLA time", "await stampSlaDue(id);",
    '    if (kind === "ticket") await linkCustomer(id);',
    '    if (kind === "ticket") await linkCustomer(id);\n    if (kind === "ticket") await stampSlaDue(id);');
  if (ok && ok2) addImport(f, 'import { slaDueFor, slaHoursFromEnv } from "./sla-policy";');

  const r = `${API}/routes/noc.ts`;
  const ok3 = patch(r, "noc.ts: SLA backfill endpoint", "/noc/sla/backfill",
    'router.get("/noc/config/:name", async (req, res) => {',
`router.post("/noc/sla/backfill", async (req, res) => {
  if (!requireMgmt(req, res)) return;
  res.json(await backfillSlaDue(Number(((req.body ?? {}) as Payload).days) || 3));
});

router.get("/noc/config/:name", async (req, res) => {`);
  if (ok3) addImport(r, 'import { backfillSlaDue } from "../lib/noc-engine";');
}

console.log("\nDONE");
for (const d of done) console.log("  + " + d);
if (skipped.length) { console.log("ALREADY DONE / UNCHANGED"); for (const d of skipped) console.log("  = " + d); }
if (failed.length) { console.log("\nNEEDS ATTENTION"); for (const d of failed) console.log("  ! " + d); process.exit(2); }
console.log("\nNext: pnpm --filter @workspace/api-server run check   and   pnpm --filter @workspace/operation-database-system run typecheck");
