// AI triage of new tickets (suggestions by default) + the SLA time follows a priority change.
// Apply fix-esc-ladder, fix-sla and fix-chase first. Run from the project root:   node fix-ai-triage/apply_ai_triage.mjs
// Safe to run twice.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const root = process.cwd();
const API = "artifacts/api-server/src";
const WEB = "artifacts/operation-database-system/src";
if (!fs.existsSync(path.join(root, API, "lib/auto-chase.ts"))) {
  console.error("Apply fix-esc-ladder, fix-sla and fix-chase first, then run this again.");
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

for (const rel of [`${API}/lib/ai-triage.ts`, `${API}/lib/ai-triage.test.ts`, `${API}/lib/ai-triage-llm.ts`, `${WEB}/components/ai-triage-card.tsx`]) copyNew(rel);

// ---- engine ----
{
  const f = `${API}/lib/noc-engine.ts`;
  const ok = patch(f, "noc-engine.ts: AI triage", "export async function runAiTriage",
    "/* ----------------------- customer follow-up chaser ----------------------- */",
`/* ----------------------------- AI triage ----------------------------- */
const NOT_TRIAGED = new Set(["alarm", "internal", "monitoring"]);
let triageHits: number[] = [];
const triageAllowed = (now: number): boolean => {
  triageHits = triageHits.filter((t) => now - t < 60_000);
  if (triageHits.length >= 30) return false; // at most 30 AI calls a minute
  triageHits.push(now);
  return true;
};

/** Writes category / priority / skills into a ticket payload. A changed priority moves an automatic SLA time with it. */
function withTriageFields(p: Payload, createdAt: string, fields: { category?: string; priority?: string; skills?: string[] }): Payload {
  const next: Payload = { ...p };
  if (fields.category) next.category = fields.category;
  if (fields.skills?.length) next.nocRequiredSkills = fields.skills;
  if (fields.priority) {
    next.priority = fields.priority;
    if (clean(p.slaDueSource) === "auto") {
      const due = slaDueFor(createdAt, fields.priority, TICKET_SLA);
      if (due) next.slaDueAt = due;
    }
  }
  return next;
}

/**
 * Asks the AI about one ticket and stores the answer on it (payload.aiTriage). Never throws, never sends anything to the customer.
 * apply: also writes the cautious part of the answer (see autoApplyPlan). force: ignore the on/off switch (used by "try it").
 */
export async function runAiTriage(ticketId: number, opts: { apply?: boolean; force?: boolean } = {}): Promise<Triage | null> {
  try {
    if (!triageEnabled()) return null;
    if (!opts.force && (await getSettings()).aiTriage !== true) return null;
    const row = await getRow(ENTITY.ticket, ticketId);
    if (!row || row.payload.aiTriage) return null;
    const t = adapt("ticket", row);
    if (NOT_TRIAGED.has(t.source.toLowerCase()) || (!t.subject.trim() && !t.body.trim())) return null;
    if (!triageAllowed(Date.now())) return null;
    const skills = (await rows(E.skill)).filter((r) => r.payload.active !== false).map((r) => clean(r.payload.name)).filter(Boolean);
    const articles = (await rows("kb-article")).filter((r) => r.payload.published === true).map((r) => r.payload as unknown as Article);
    const kb = searchArticles(articles, \`\${t.subject} \${t.body.slice(0, 400)}\`, 3).map((a) => ({ title: a.title, snippet: a.body.slice(0, 300) }));
    const { system, prompt } = buildTriagePrompt({ subject: t.subject, body: t.body, firstName: t.requesterName.split(" ")[0] ?? "", knownSkills: skills, kb });
    const result = parseTriage(await triageLLM(system, prompt), skills);
    if (!result) {
      await saveRow(ENTITY.ticket, ticketId, { ...row.payload, aiTriageFailAt: new Date().toISOString() });
      return null;
    }
    const plan = opts.apply ? autoApplyPlan(result, { category: t.category, priority: t.priority, skills: t.requiredSkills }) : {};
    const applied = Object.keys(plan);
    const fresh = (await getRow(ENTITY.ticket, ticketId)) ?? row;
    await saveRow(ENTITY.ticket, ticketId, {
      ...withTriageFields(fresh.payload, t.createdAt, plan),
      aiTriage: { ...result, kb: kb.map((k) => k.title), at: new Date().toISOString(), model: triageModel(), applied },
    });
    await logEvent("ticket", ticketId, "AI triage", "AI", \`\${result.category} · \${result.priority} · \${Math.round(result.confidence * 100)}% · \${result.summary}\${applied.length ? \` · applied: \${applied.join(", ")}\` : " · suggestion only"}\`);
    return result;
  } catch (err) {
    logger.warn({ err: err instanceof Error ? err.message : err, ticketId }, "AI triage skipped");
    return null;
  }
}

/** A person pressed "Apply": category, priority and skills from the stored suggestion go onto the ticket. */
export async function applyAiTriage(ticketId: number, by: string): Promise<{ applied: string[] } | null> {
  const row = await getRow(ENTITY.ticket, ticketId);
  const ai = row?.payload.aiTriage as Partial<Triage> | undefined;
  if (!row || !ai?.category) return null;
  const t = adapt("ticket", row);
  const priority = ["low", "medium", "high", "urgent"].includes(clean(ai.priority)) ? clean(ai.priority) : undefined;
  const skills = Array.isArray(ai.skills) ? ai.skills.map(clean).filter(Boolean) : [];
  const applied = ["category", ...(priority ? ["priority"] : []), ...(skills.length ? ["skills"] : [])];
  await saveRow(ENTITY.ticket, ticketId, {
    ...withTriageFields(row.payload, t.createdAt, { category: clean(ai.category), priority, skills }),
    aiTriage: { ...ai, applied, appliedBy: by, appliedAt: new Date().toISOString() },
  });
  await logEvent("ticket", ticketId, "AI suggestion applied", by, \`\${clean(ai.category)}\${priority ? \` · \${priority}\` : ""}\`);
  return { applied };
}

/** The latest tickets that have an AI suggestion. */
export async function recentAiTriage(limit = 25) {
  const out: Array<{ id: number; ref: string; subject: string; at: string; current: { category: string; priority: string }; ai: Payload }> = [];
  for (const row of await rows(ENTITY.ticket)) {
    const ai = row.payload.aiTriage as Payload | undefined;
    if (!ai || typeof ai !== "object") continue;
    const t = adapt("ticket", row);
    out.push({ id: row.id, ref: t.ref, subject: t.subject, at: clean(ai.at), current: { category: t.category, priority: t.priority }, ai });
  }
  return out.sort((a, b) => Date.parse(b.at) - Date.parse(a.at)).slice(0, limit);
}

/** "Try it": triage up to n of the newest open tickets that have no suggestion yet (suggestions only). */
export async function runRecentAiTriage(n = 5): Promise<{ done: number }> {
  let done = 0;
  for (const row of await rows(ENTITY.ticket)) {
    if (done >= n) break;
    if (row.payload.aiTriage || !adapt("ticket", row).open) continue;
    if (await runAiTriage(row.id, { force: true })) done += 1;
  }
  return { done };
}

/* ----------------------- customer follow-up chaser ----------------------- */`);

  // before routing (so routing sees the category / skills), only when automatic apply is on; after routing otherwise
  const ok2 = patch(f, "noc-engine.ts: triage runs for new tickets", "runAiTriage(id, { apply: true })",
    '    await routeTicket(kind, id, { by: "Router" });',
    '    if (kind === "ticket" && s.aiTriage === true && s.aiTriageAutoApply === true) await runAiTriage(id, { apply: true });\n    await routeTicket(kind, id, { by: "Router" });\n    if (kind === "ticket") void runAiTriage(id); // suggestions only; does nothing when already done or switched off');

  // a manual priority change moves an automatic SLA time with it
  patch(f, "noc-engine.ts: management priority change moves the SLA time", 'clean(payload.slaDueSource) === "auto"',
    '    payload = { ...payload, priority: kind === "complaint" ? p : p };',
    '    payload = { ...payload, priority: kind === "complaint" ? p : p };\n    if (kind === "ticket" && clean(payload.slaDueSource) === "auto") {\n      const due = slaDueFor(ticket.createdAt, p, TICKET_SLA);\n      if (due) payload = { ...payload, slaDueAt: due };\n    }');

  if (ok && ok2) {
    addImport(f, 'import { autoApplyPlan, buildTriagePrompt, parseTriage, type Triage } from "./ai-triage";');
    addImport(f, 'import { triageEnabled, triageLLM, triageModel } from "./ai-triage-llm";');
    addImport(f, 'import { searchArticles, type Article } from "./kb";');
  }
}

// ---- routes ----
{
  const r = `${API}/routes/noc.ts`;
  patch(r, "noc.ts: AI triage settings are saved", "aiTriageAutoApply: b.aiTriageAutoApply",
    '    autoChase: b.autoChase === undefined ? cur?.payload.autoChase === true : b.autoChase === true,',
    '    autoChase: b.autoChase === undefined ? cur?.payload.autoChase === true : b.autoChase === true,\n' +
    '    aiTriage: b.aiTriage === undefined ? cur?.payload.aiTriage === true : b.aiTriage === true,\n' +
    '    aiTriageAutoApply: b.aiTriageAutoApply === undefined ? cur?.payload.aiTriageAutoApply === true : b.aiTriageAutoApply === true,');
  const ok = patch(r, "noc.ts: AI triage endpoints", "/noc/ai-triage/recent",
    'router.get("/noc/config/:name", async (req, res) => {',
`router.get("/noc/ai-triage/recent", async (req, res) => {
  if (!requireMgmt(req, res)) return;
  res.set("Cache-Control", "no-store");
  res.json({ configured: triageEnabled(), items: await recentAiTriage(25) });
});

router.post("/noc/ai-triage/run-recent", async (req, res) => {
  if (!requireMgmt(req, res)) return;
  if (!triageEnabled()) return void res.status(503).json({ error: "The AI key (ANTHROPIC_API_KEY) is not set on the server." });
  res.json(await runRecentAiTriage(5));
});

router.post("/noc/ai-triage/:id/apply", async (req, res) => {
  if (!requireMgmt(req, res)) return;
  const id = asId(req.params.id);
  const out = id ? await applyAiTriage(id, clean(memberOf(req)?.payload.name) || "Manager") : null;
  if (!out) return void res.status(404).json({ error: "There is no AI suggestion for that ticket." });
  res.json(out);
});

router.get("/noc/config/:name", async (req, res) => {`);
  if (ok) {
    addImport(r, 'import { applyAiTriage, recentAiTriage, runRecentAiTriage } from "../lib/noc-engine";');
    addImport(r, 'import { triageEnabled } from "../lib/ai-triage-llm";');
  }
}

// ---- NOC Setup > Settings tab ----
{
  const f = `${WEB}/components/noc-setup.tsx`;
  const ok = patch(f, "noc-setup.tsx: AI triage card", "<AiTriageCard meta={m} />",
    '{tab === "settings" && <AutoChaseCard meta={m} />}',
    '{tab === "settings" && <AiTriageCard meta={m} />}\n      {tab === "settings" && <AutoChaseCard meta={m} />}');
  if (ok) addImport(f, 'import { AiTriageCard } from "@/components/ai-triage-card";');
}

console.log("\nDONE");
for (const d of done) console.log("  + " + d);
if (skipped.length) { console.log("ALREADY DONE / UNCHANGED"); for (const d of skipped) console.log("  = " + d); }
if (failed.length) { console.log("\nNEEDS ATTENTION"); for (const d of failed) console.log("  ! " + d); process.exit(2); }
console.log("\nNext: pnpm --filter @workspace/api-server run check   and   pnpm --filter @workspace/operation-database-system run typecheck");
