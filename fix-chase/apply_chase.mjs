// Customer follow-up automation: reminders + auto-close for tickets that wait for the customer (off until switched on).
// Also: tickets that are "Waiting for Customer" no longer climb the escalation ladder while the ball is in the customer's court.
// Apply fix-esc-ladder and fix-sla first. Run from the project root:   node fix-chase/apply_chase.mjs
// Safe to run twice.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const root = process.cwd();
const API = "artifacts/api-server/src";
const WEB = "artifacts/operation-database-system/src";
if (!fs.existsSync(path.join(root, API, "lib/sla-policy.ts"))) {
  console.error("Apply fix-esc-ladder and fix-sla first (node fix-esc-ladder/apply_esc_ladder.mjs, node fix-sla/apply_sla.mjs), then run this again.");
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

for (const rel of [`${API}/lib/auto-chase.ts`, `${API}/lib/auto-chase.test.ts`, `${WEB}/components/auto-chase-card.tsx`]) copyNew(rel);

// ---- engine ----
{
  const f = `${API}/lib/noc-engine.ts`;
  const ok = patch(f, "noc-engine.ts: customer follow-up chaser", "export async function runAutoChase",
    "let timer: NodeJS.Timeout | null = null;",
`/* ----------------------- customer follow-up chaser ----------------------- */
type DueChase = { row: Row; ticket: NocTicket; action: Exclude<ChaseAction, "none"> };

async function collectDueChases(now: number): Promise<DueChase[]> {
  const policy = chasePolicy(await getSettings());
  if (!policy.enabled) return [];
  const out: DueChase[] = [];
  for (const row of await rows(ENTITY.ticket)) {
    const t = adapt("ticket", row);
    if (!t.open) continue;
    const p = row.payload;
    const action = chaseAction({
      open: t.open, managementStatus: clean(p.managementStatus), pendingReason: clean(p.pendingReason), pendingSince: clean(p.pendingSince) || null,
      lastCustomerReplyAt: clean(p.lastCustomerReplyAt) || null, chaseFor: clean(p.chaseFor) || null, chaseCount: Number(p.chaseCount) || 0,
      lastChaseAt: clean(p.lastChaseAt) || null, lastFailAt: clean(p.chaseFailAt) || null, requesterEmail: t.requesterEmail, source: t.source,
    }, policy, now);
    if (action !== "none") out.push({ row, ticket: t, action });
  }
  return out;
}

const escHtml = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

async function executeChase(d: DueChase): Promise<boolean> {
  const fresh = await getRow(ENTITY.ticket, d.row.id);
  if (!fresh) return false;
  const p = fresh.payload;
  const policy = chasePolicy(await getSettings());
  const nowIso = new Date().toISOString();
  const pendingSince = clean(p.pendingSince);
  const count = clean(p.chaseFor) === pendingSince ? Number(p.chaseCount) || 0 : 0;
  const msg = chaseMessage(d.action, { name: d.ticket.requesterName, ref: d.ticket.ref, subject: d.ticket.subject,
    daysLeft: d.action === "remind1" ? (policy.closeHours - policy.firstHours) / 24 : (policy.closeHours - policy.secondHours) / 24 });
  let token = String(p.trackToken ?? "").trim();
  if (!/^[a-f0-9]{48}$/i.test(token)) token = newPortalTrackToken();
  const { sendSupportEmailReply } = await import("./support-inbox");
  const sent = await sendSupportEmailReply({
    to: d.ticket.requesterEmail, subject: msg.subject, body: msg.body, portalUrl: portalTrackUrl(token),
    html: \`<div style="font-family:Arial,sans-serif;font-size:14px;line-height:22px;color:#202124">\${escHtml(msg.body).replace(/\\n/g, "<br>")}</div>\`,
  }).catch(() => ({ ok: false, message: "send failed" }));
  const activity = (action: string, extra: Payload) => insertRow("ticket-activity", { ticketId: d.row.id, timestamp: nowIso, actorId: null, actorName: "Auto follow-up", actorRole: "system", action, ...extra });

  if (d.action === "close") {
    await saveRow(ENTITY.ticket, d.row.id, {
      ...p, trackToken: token, status: "resolved", managementStatus: "Resolved", progressStage: "Resolved", progressPercent: 100, pendingSince: null,
      resolvedAt: nowIso, resolvedBy: null, resolvedByName: "Auto follow-up", resolutionCategory: "Other",
      resolutionSummary: \`Closed automatically: no reply from the customer after \${Math.round(policy.closeHours / 24)} days of waiting.\`,
      lastAction: "Closed automatically (no customer reply)", lastActionAt: nowIso, chaseFor: pendingSince, chaseCount: count + 1, lastChaseAt: nowIso,
    });
    await logEvent("ticket", d.row.id, "Closed automatically", "Auto follow-up", sent.ok ? "no customer reply; closing notice e-mailed" : "no customer reply; closing notice could not be e-mailed");
    await activity("Status changed", { oldValue: "Pending", newValue: "Resolved", note: "Closed automatically: no customer reply" });
    return true;
  }
  if (!sent.ok) {
    await saveRow(ENTITY.ticket, d.row.id, { ...p, chaseFailAt: nowIso });
    logger.warn({ ticket: d.row.id, why: sent.message }, "customer reminder could not be sent; will retry in 30 minutes");
    return false;
  }
  await saveRow(ENTITY.ticket, d.row.id, { ...p, trackToken: token, chaseFor: pendingSince, chaseCount: count + 1, lastChaseAt: nowIso, chaseFailAt: null });
  const label = d.action === "remind1" ? "Reminder 1 sent to customer" : "Final reminder sent to customer";
  await logEvent("ticket", d.row.id, label, "Auto follow-up", d.ticket.requesterEmail);
  await activity(label, { newValue: d.ticket.requesterEmail });
  return true;
}

/** Periodic job: reminders and auto-close for tickets waiting for the customer. Off until settings.autoChase is on. At most 20 tickets per run. */
export async function runAutoChase(): Promise<number> {
  await ensureSeed();
  let n = 0;
  for (const d of (await collectDueChases(Date.now())).slice(0, 20)) {
    try { if (await executeChase(d)) n += 1; } catch (err) { logger.warn({ err: err instanceof Error ? err.message : err, ticket: d.row.id }, "auto follow-up skipped"); }
  }
  return n;
}

/** Dry run: what the next run would do. Changes nothing. */
export async function previewAutoChase() {
  await ensureSeed();
  return (await collectDueChases(Date.now())).map((d) => ({ id: d.row.id, ref: d.ticket.ref, subject: d.ticket.subject, to: d.ticket.requesterEmail, action: d.action }));
}

let timer: NodeJS.Timeout | null = null;`);
  const ok2 = patch(f, "noc-engine.ts: chaser runs every minute", "runAutoChase().catch",
    '    runSlaWatch().catch((err) => logger.error({ err }, "SLA watch failed"));',
    '    runSlaWatch().catch((err) => logger.error({ err }, "SLA watch failed"));\n    runAutoChase().catch((err) => logger.error({ err }, "auto follow-up failed"));');
  patch(f, "noc-engine.ts: waiting for the customer does not climb the ladder", "pendingReason).toLowerCase().includes",
    '      if (!t.open || !t.level) continue;\n      const done = new Set(asArray(row.payload.nocAutoKeys));',
    '      if (!t.open || !t.level) continue;\n      // The ball is in the customer\'s court: nobody is "inactive" and the SLA clock is paused.\n      if (clean(row.payload.managementStatus) === "Pending" && clean(row.payload.pendingReason).toLowerCase().includes("waiting for customer")) continue;\n      const done = new Set(asArray(row.payload.nocAutoKeys));');
  if (ok && ok2) addImport(f, 'import { chaseAction, chaseMessage, chasePolicy, type ChaseAction } from "./auto-chase";');
}

// ---- routes: settings + preview ----
{
  const r = `${API}/routes/noc.ts`;
  patch(r, "noc.ts: chaser settings are saved", "chaseFirstHours: Math.max",
    '    autoLevelNewAgents: b.autoLevelNewAgents === undefined ? cur?.payload.autoLevelNewAgents !== false : b.autoLevelNewAgents === true,',
    '    autoLevelNewAgents: b.autoLevelNewAgents === undefined ? cur?.payload.autoLevelNewAgents !== false : b.autoLevelNewAgents === true,\n' +
    '    autoChase: b.autoChase === undefined ? cur?.payload.autoChase === true : b.autoChase === true,\n' +
    '    chaseFirstHours: Math.max(1, Math.min(2160, Math.round(Number(b.chaseFirstHours ?? cur?.payload.chaseFirstHours) || 48))),\n' +
    '    chaseSecondHours: Math.max(2, Math.min(2160, Math.round(Number(b.chaseSecondHours ?? cur?.payload.chaseSecondHours) || 96))),\n' +
    '    chaseCloseHours: Math.max(3, Math.min(2160, Math.round(Number(b.chaseCloseHours ?? cur?.payload.chaseCloseHours) || 168))),');
  const ok = patch(r, "noc.ts: chaser preview endpoint", "/noc/chase/preview",
    'router.get("/noc/config/:name", async (req, res) => {',
`router.get("/noc/chase/preview", async (req, res) => {
  if (!requireMgmt(req, res)) return;
  res.set("Cache-Control", "no-store");
  res.json({ items: await previewAutoChase() });
});

router.get("/noc/config/:name", async (req, res) => {`);
  if (ok) addImport(r, 'import { previewAutoChase } from "../lib/noc-engine";');
}

// ---- NOC Setup > Settings tab ----
{
  const f = `${WEB}/components/noc-setup.tsx`;
  const ok = patch(f, "noc-setup.tsx: follow-up automation card", "<AutoChaseCard meta={m} />",
    '{tab === "settings" && <Settings meta={m} />}',
    '{tab === "settings" && <AutoChaseCard meta={m} />}\n      {tab === "settings" && <Settings meta={m} />}');
  if (ok) addImport(f, 'import { AutoChaseCard } from "@/components/auto-chase-card";');
}

console.log("\nDONE");
for (const d of done) console.log("  + " + d);
if (skipped.length) { console.log("ALREADY DONE / UNCHANGED"); for (const d of skipped) console.log("  = " + d); }
if (failed.length) { console.log("\nNEEDS ATTENTION"); for (const d of failed) console.log("  ! " + d); process.exit(2); }
console.log("\nNext: pnpm --filter @workspace/api-server run check   and   pnpm --filter @workspace/operation-database-system run typecheck");
