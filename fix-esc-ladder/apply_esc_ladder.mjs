// Escalation ladder: SLA-percent trigger, breach delay, recommended ladder installer, dry-run preview.
// Run from the project root (the folder that contains "artifacts/"):   node fix-esc-ladder/apply_esc_ladder.mjs
// Safe to run twice. If a file no longer looks the way this script expects, it says which one and changes nothing in it.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const root = process.cwd();
const API = "artifacts/api-server/src";
const WEB = "artifacts/operation-database-system/src";
if (!fs.existsSync(path.join(root, API, "lib/noc-engine.ts"))) {
  console.error('Run this from the project root (the folder that contains "artifacts/"). Not found: ' + API + "/lib/noc-engine.ts");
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
function patch(file, label, marker, find, replace) {
  let s;
  try { s = read(file); } catch { failed.push(`${label}: cannot read ${file}`); return false; }
  if (s.includes(marker)) { skipped.push("already: " + label); return true; }
  const hit = typeof find === "string" ? s.includes(find) : find.test(s);
  if (!hit) { failed.push(`${label}: the expected code was not found in ${file} (the file changed after this fix was written). Send me that file and I will adapt it.`); return false; }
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

for (const rel of [
  `${API}/lib/escalation-rules.ts`, `${API}/lib/escalation-rules.test.ts`,
  `${API}/lib/escalation-ladder.ts`, `${API}/lib/escalation-ladder.test.ts`,
  `${WEB}/components/escalation-ladder-card.tsx`,
]) copyNew(rel);

// ---- engine: one shared "what is due" function for the sweep and the preview, new trigger logic, installer ----
{
  const f = `${API}/lib/noc-engine.ts`;
  const re = /\/\*\* Periodic job: inactivity \+ SLA-breach escalation rules\. Safe to run repeatedly\. \*\/\nexport async function runAutoEscalation\(\): Promise<number> \{[\s\S]*?\n\}\n/;
  const block = `/** What the next sweep would escalate (no writes). Shared by the sweep itself and by the dry-run preview. */
type DueEscalation = { kind: Kind; row: Row; ticket: NocTicket; rule: Row; target: EscTarget; key: string };

async function collectDueEscalations(now: number): Promise<DueEscalation[]> {
  const settings = await getSettings();
  if (settings.autoEscalation === false) return [];
  const rules = (await rows(E.esc)).filter((r) => r.payload.active !== false);
  if (!rules.length) return [];
  const out: DueEscalation[] = [];
  for (const kind of ["ticket", "complaint"] as const) {
    for (const row of await rows(ENTITY[kind])) {
      const t = adapt(kind, row);
      if (!t.open || !t.level) continue;
      const done = new Set(asArray(row.payload.nocAutoKeys));
      for (const rule of rules) {
        const trig = (rule.payload.trigger ?? {}) as Payload;
        const key = \`\${rule.id}@\${t.level}\`;
        if (done.has(key)) continue;
        const facts = { level: t.level, priority: t.priority, createdAt: t.createdAt, dueAt: t.dueAt, routedAt: t.routedAt, lastAgentActivityAt: t.lastAgentActivityAt };
        if (!triggerFires(trig, facts, now)) continue;
        const tg = (rule.payload.target ?? {}) as Payload;
        const target: EscTarget =
          clean(tg.kind) === "level" ? { type: "level", levelKey: clean(tg.levelKey) } :
          clean(tg.kind) === "team" ? { type: "team", teamId: Number(tg.teamId) } :
          clean(tg.kind) === "agent" ? { type: "agent", agentId: Number(tg.agentId) } :
          clean(tg.kind) === "admin" ? { type: "admin" } : { type: "next" };
        out.push({ kind, row, ticket: t, rule, target, key });
        break; // one escalation per ticket per sweep
      }
    }
  }
  return out;
}

/** Periodic job: inactivity, SLA-percent and SLA-breach escalation rules. Safe to run repeatedly. */
export async function runAutoEscalation(): Promise<number> {
  await ensureSeed();
  let count = 0;
  for (const d of await collectDueEscalations(Date.now())) {
    try {
      const fresh = await getRow(ENTITY[d.kind], d.row.id);
      if (fresh) await saveRow(ENTITY[d.kind], d.row.id, { ...fresh.payload, nocAutoKeys: [...asArray(fresh.payload.nocAutoKeys), d.key] });
      await escalateTicket(d.kind, d.row.id, d.target, { by: "Escalation rule", reason: clean(d.rule.payload.name), auto: true });
      count += 1;
    } catch (err) {
      logger.warn({ err: err instanceof Error ? err.message : err, ticket: d.row.id }, "auto-escalation skipped");
    }
  }
  return count;
}

/** Dry run: the tickets the next sweep (within a minute) would escalate, and why. Changes nothing. */
export async function previewAutoEscalation() {
  await ensureSeed();
  return (await collectDueEscalations(Date.now())).map((d) => ({
    kind: d.kind, id: d.row.id, ref: d.ticket.ref, subject: d.ticket.subject, level: d.ticket.level, rule: clean(d.rule.payload.name),
    target: d.target.type === "next" ? "next level" : d.target.type === "level" ? \`level \${d.target.levelKey}\` : d.target.type,
  }));
}

/**
 * Adds the recommended escalation ladder (lib/escalation-ladder.ts). Idempotent: a rule whose name already exists is skipped.
 * With replaceLegacy the factory rule "SLA breached -> Operations Manager" is switched off (not deleted), because it would skip the ladder.
 */
export async function installLadderPreset(opts: { replaceLegacy?: boolean } = {}) {
  await ensureSeed();
  const levels = (await getLevels()).filter((l) => l.active).sort((a, b) => a.rank - b.rank);
  const wanted = ladderPreset(levels.map((l) => l.key));
  const existing = await rows(E.esc);
  const have = new Set(existing.map((r) => clean(r.payload.name).toLowerCase()));
  const added: string[] = [], skipped: string[] = [], deactivated: string[] = [];
  for (const rule of wanted) {
    if (have.has(rule.name.toLowerCase())) { skipped.push(rule.name); continue; }
    await insertRow(E.esc, rule as unknown as Payload);
    added.push(rule.name);
  }
  if (opts.replaceLegacy !== false) {
    for (const r of existing) {
      if (r.payload.active !== false && isLegacySlaJump(r.payload)) {
        await saveRow(E.esc, r.id, { ...r.payload, active: false });
        deactivated.push(clean(r.payload.name));
      }
    }
  }
  return { added, skipped, deactivated };
}
`;
  const ok = patch(f, "noc-engine.ts escalation sweep, preview and installer", "collectDueEscalations(", re, block);
  if (ok) {
    addImport(f, 'import { triggerFires } from "./escalation-rules";');
    addImport(f, 'import { isLegacySlaJump, ladderPreset } from "./escalation-ladder";');
  }
}

// ---- routes: accept the new trigger type, preview + install endpoints ----
{
  const f = `${API}/routes/noc.ts`;
  patch(f, "noc.ts: sla-percent trigger accepted", "const percent = Math.max(0, Math.min(500",
    'const type = ["inactive", "sla-breach"].includes(clean(t.type)) ? clean(t.type) : "inactive";',
    'const type = ["inactive", "sla-breach", "sla-percent"].includes(clean(t.type)) ? clean(t.type) : "inactive";\n    const percent = Math.max(0, Math.min(500, Number(t.percent) || 0));\n    if (type === "sla-percent" && percent < 1) return "Enter the percent of the SLA time that must be used (1 to 500).";');
  patch(f, "noc.ts: percent is saved", "fromLevelKey: clean(t.fromLevelKey), priorities: list(t.priorities), percent",
    "fromLevelKey: clean(t.fromLevelKey), priorities: list(t.priorities) },",
    "fromLevelKey: clean(t.fromLevelKey), priorities: list(t.priorities), percent },");
  const ok = patch(f, "noc.ts: preview and install-ladder endpoints", "/noc/escalation-rules/preview",
    'router.get("/noc/config/:name", async (req, res) => {',
    `router.get("/noc/escalation-rules/preview", async (req, res) => {
  if (!requireMgmt(req, res)) return;
  res.set("Cache-Control", "no-store");
  res.json({ items: await previewAutoEscalation() });
});

router.post("/noc/escalation-rules/install-ladder", async (req, res) => {
  if (!requireMgmt(req, res)) return;
  const replaceLegacy = ((req.body ?? {}) as Payload).replaceLegacy !== false;
  res.json(await installLadderPreset({ replaceLegacy }));
});

router.get("/noc/config/:name", async (req, res) => {`);
  if (ok) addImport(f, 'import { installLadderPreset, previewAutoEscalation } from "../lib/noc-engine";');
}

// ---- NOC Setup screen: new trigger option, percent field, card ----
{
  const f = `${WEB}/components/noc-setup.tsx`;
  patch(f, "noc-setup.tsx: trigger options", "SLA time used reaches N %",
    '{ value: "sla-breach", label: "SLA due time passed" }]',
    '{ value: "sla-breach", label: "SLA due time passed (after N min)" }, { value: "sla-percent", label: "SLA time used reaches N %" }]');
  patch(f, "noc-setup.tsx: minutes label and percent field", 'path: "trigger.percent"',
    '{ path: "trigger.minutes", label: "Minutes (inactive trigger)", type: "number", min: 0 }',
    '{ path: "trigger.minutes", label: "Minutes (no activity · wait after SLA due · least time at this level)", type: "number", min: 0 }, { path: "trigger.percent", label: "SLA time used % (for the SLA % trigger)", type: "number", min: 0 }');
  patch(f, "noc-setup.tsx: blank rule has percent", 'priorities: [], percent: 0 }',
    'trigger: { type: "inactive", minutes: 30, fromLevelKey: "", priorities: [] }',
    'trigger: { type: "inactive", minutes: 30, fromLevelKey: "", priorities: [], percent: 0 }');
  patch(f, "noc-setup.tsx: rule summary", 'SLA ${i.trigger.percent}% used',
    '`${i.trigger.minutes} min inactive` : "SLA breached"}',
    '`${i.trigger.minutes} min inactive` : i.trigger.type === "sla-percent" ? `SLA ${i.trigger.percent}% used` : `SLA breached${i.trigger.minutes ? ` +${i.trigger.minutes} min` : ""}`}');
  const ok = patch(f, "noc-setup.tsx: ladder card above the rules", "<EscalationLadderCard />",
    '{tab === "escalation" && <ConfigSection name="escalation"',
    '{tab === "escalation" && <EscalationLadderCard />}\n      {tab === "escalation" && <ConfigSection name="escalation"');
  if (ok) addImport(f, 'import { EscalationLadderCard } from "@/components/escalation-ladder-card";');
}

console.log("\nDONE");
for (const d of done) console.log("  + " + d);
if (skipped.length) { console.log("ALREADY DONE / UNCHANGED"); for (const d of skipped) console.log("  = " + d); }
if (failed.length) { console.log("\nNEEDS ATTENTION"); for (const d of failed) console.log("  ! " + d); process.exit(2); }
console.log("\nNext: pnpm --filter @workspace/api-server run check   and   pnpm --filter @workspace/operation-database-system run typecheck");
