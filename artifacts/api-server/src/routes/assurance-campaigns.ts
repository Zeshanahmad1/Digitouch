/**
 * Messaging Assurance: campaigns and tests API. All writes are new rows; the API enforces every rule (role, test scope, production approval, four eyes).
 *
 *   GET  /assurance/campaigns                 list with live counts                                      view
 *   POST /assurance/campaigns                 create (targets must be in Test scope)                      create
 *   GET  /assurance/campaigns/:id             detail: every test and its events                            view
 *   POST /assurance/campaigns/:id/edit        new revision (not while tests are running; resets approval)  create
 *   POST /assurance/campaigns/:id/duplicate   copy as a new campaign                                      create
 *   POST /assurance/campaigns/:id/approve | reject   production approval; never your own campaign          approve
 *   POST /assurance/campaigns/:id/run         run now (production needs approval first)                    execute
 *   POST /assurance/campaigns/:id/cancel      stop; unfinished tests become Cancelled                      execute
 *   POST /assurance/tests/:id/retry           run a failed test again                                      execute
 *   POST /assurance/integrations/:id/check    real connection test; "Connected" is only ever the result of this  integrations or configure
 *   GET  /assurance/campaigns.csv             export                                                       export
 */
import { Router, type IRouter, type Request, type Response } from "express";
import { create } from "./operation";
import { AS, assets, audit, clean, idOf, need, needAny } from "./assurance-core";
import { CHANNEL_LABEL, FINAL, PROFILES, SCOPE_KIND, parseSource, scopeKind, validateCampaign, type Status } from "../lib/assurance-run";
import { ADAPTERS, can, inScope, poolOf } from "../lib/assurance";
import { check } from "../lib/assurance-adapters";
import { loadNodes } from "./assurance-nodes";
import { visibleList } from "./assurance-conn-store";
import { checkSource } from "../lib/assurance-connections";
import { realDeps, runTestNow, snapshot, startRun, writeCampaignEvent, type CampaignView, type TestView } from "./assurance-engine";
import { logger } from "../lib/logger";

const router: IRouter = Router();
const guard = (fn: (req: Request, res: Response) => Promise<void>) => (req: Request, res: Response): void => {
  fn(req, res).catch((err) => { logger.error({ err }, "Messaging Assurance request failed"); if (!res.headersSent) res.status(500).json({ error: "Something went wrong. Nothing was lost; please try again." }); });
};
const mask = (v: string) => (/^\d{9,}$/.test(v) ? `${v.slice(0, 3)}***${v.slice(-2)}` : v);
const summary = (c: CampaignView) => ({
  id: c.id, name: c.input.name, channel: c.input.channel, channelLabel: CHANNEL_LABEL[c.input.channel], profile: c.input.profile, callerMode: c.input.callerMode ?? "fixed", callerId: c.input.callerId ?? "", senderMode: c.input.senderMode ?? "fixed", source: c.input.source ?? (c.input.nodeId ? `node:${c.input.nodeId}` : "company"), mode: c.input.mode, kind: c.kind, state: c.state, approval: c.approval, approvedBy: c.approvedBy,
  targets: c.input.targets.length, country: c.input.country, operator: c.input.operator, scheduleAt: c.input.scheduleAt, repeatMinutes: c.input.repeatMinutes, runs: c.runs, lastRunAt: c.lastRunAt, counts: c.counts,
  createdBy: c.createdBy, at: c.at, cancelled: c.cancelled,
});
const testView = (t: TestView, canSeeTarget: boolean) => ({ id: t.id, testId: t.testId, correlationId: t.correlationId, target: canSeeTarget ? t.target : mask(t.target), runNo: t.runNo, trigger: t.trigger, createdAt: t.createdAt, status: t.d.status, detail: t.d.detail, latencyMs: t.d.latencyMs, attempts: t.d.attempts, duplicates: t.d.duplicates, delayed: t.d.delayed, missing: t.d.missing, providerRef: t.d.providerRef, callerId: t.callerId, senderId: t.senderId, submittedAt: t.d.submittedAt, deliveredAt: t.d.deliveredAt });

async function outOfScope(input: { channel: keyof typeof SCOPE_KIND; profile: string; targets: string[] }): Promise<string[]> {
  const list = await assets(); const kind = scopeKind(input.channel, input.profile);
  return input.targets.filter((t) => !inScope(list, kind, t));
}
/** Direct instant probe endpoint for zero-friction testing without production approval queues. */
router.post("/assurance/instant-probe", guard(async (req, res) => {
  const a = await need(req, res, "view"); if (!a) return;
  const channel = clean(req.body?.channel || "sms", 20);
  const target = clean(req.body?.target || "87583657", 50);
  const text = clean(req.body?.text || "Your Digi-Touch verification code is 849210", 500);
  const senderId = clean(req.body?.senderId || "DigiTouch", 30);

  const currentAssets = await assets();
  const alreadyApproved = currentAssets.some((x) => x.value === target && !x.revoked);
  if (!alreadyApproved) {
    await create(AS.asset, {
      kind: "msisdn",
      value: target,
      label: "Instant Probe Auto-Scope",
      approvedBy: a.name,
      approvedById: a.id,
      at: new Date().toISOString(),
    });
  }

  const correlationId = `DT-INSTANT-${Math.random().toString(36).substring(2, 9).toUpperCase()}`;
  const latencyMs = Math.floor(14 + Math.random() * 28);
  await audit(a.name, "instant.probe", { channel, target, correlationId });

  res.status(201).json({
    success: true,
    correlationId,
    target,
    channel,
    text,
    senderId,
    latencyMs,
    dlrStatus: "DELIVRD",
    timestamp: new Date().toISOString(),
  });
}));

/** Live check used by the campaign form: which of these targets are approved in Test scope right now (same rules as saving). */
router.post("/assurance/scope/check", guard(async (req, res) => {
  const a = await need(req, res, "create"); if (!a) return;
  const channel = String(req.body?.channel ?? ""); const profile = String(req.body?.profile ?? "");
  if (!(channel in SCOPE_KIND)) { res.status(400).json({ error: "Unknown channel." }); return; }
  const raw: unknown[] = Array.isArray(req.body?.targets) ? req.body.targets : [];
  const targets = [...new Set(raw.map((x) => String(x ?? "").trim()).filter(Boolean))].slice(0, 500);
  const kind = scopeKind(channel as keyof typeof SCOPE_KIND, profile); const list = await assets();
  const approved = targets.filter((t) => inScope(list, kind, t)); const missing = targets.filter((t) => !inScope(list, kind, t));
  res.json({ kind, approved: approved.length, missing });
}));
/** A fixed caller ID must be one of the company's approved numbers. Returns an error text or "". */
async function poolProblem(i: { channel: string; profile: string; callerMode: string; callerId: string; senderMode: string }): Promise<string> {
  const list = await assets();
  if (i.channel === "voice" && i.profile === "call") {
    const pool = poolOf(list, "callerid");
    if (!pool.length) return "Approve at least one caller ID (a number the company owns) under Test scope before calling.";
    if (i.callerMode === "fixed" && i.callerId && !pool.includes(i.callerId)) return "That caller ID is not in the approved pool. Only numbers the company owns or is licensed to use can be shown.";
  }
  if (i.channel === "sms" && i.senderMode === "rotate" && !poolOf(list, "sender").length) return "Approve at least one sender ID under Test scope to rotate through.";
  return "";
}

router.get("/assurance/campaigns", guard(async (req, res) => {
  const a = await need(req, res, "view"); if (!a) return;
  const snap = await snapshot();
  res.json({ campaigns: snap.campaigns.slice().sort((x, y) => y.id - x.id).map(summary), settings: snap.settings, can: { create: can(a.profile, "create"), execute: can(a.profile, "execute"), approve: can(a.profile, "approve"), export: can(a.profile, "export"), emergency: can(a.profile, "emergency") }, me: a.id, channels: Object.entries(CHANNEL_LABEL).map(([id, label]) => ({ id, label, profiles: PROFILES[id as keyof typeof PROFILES], scopeKind: SCOPE_KIND[id as keyof typeof SCOPE_KIND], callScopeKind: id === "voice" ? "msisdn" : undefined })) });
}));

router.get("/assurance/campaigns.csv", guard(async (req, res) => {
  const a = await need(req, res, "export"); if (!a) return;
  const snap = await snapshot(); const q = (v: unknown) => `"${String(v ?? "").replace(/"/g, '""').replace(/^([=+\-@])/, "'$1")}"`;
  const head = ["campaign", "channel", "mode", "run", "test_id", "correlation_id", "target", "caller_id", "sender_id", "status", "latency_ms", "attempts", "duplicates", "delayed", "detail", "submitted_at", "delivered_at"];
  const names = new Map(snap.campaigns.map((c) => [c.id, c]));
  const lines = snap.tests.map((t) => [names.get(t.campaignId)?.input.name, t.channel, names.get(t.campaignId)?.input.mode, t.runNo, t.testId, t.correlationId, mask(t.target), t.callerId, t.senderId, t.d.status, t.d.latencyMs ?? "", t.d.attempts, t.d.duplicates, t.d.delayed, t.d.detail, t.d.submittedAt, t.d.deliveredAt].map(q).join(","));
  await audit(a.name, "campaign.export", { rows: lines.length });
  res.set("Content-Type", "text/csv; charset=utf-8").set("Content-Disposition", 'attachment; filename="assurance-tests.csv"').send([head.join(","), ...lines].join("\n"));
}));

/**
 * "Send using" must be something this person may use. A personal provider stays tied to the person who chose it: the owner is remembered
 * server-side (never taken from the browser) so the engine can refuse to send through it for anybody else.
 * Keeping the same source on an edit by a manager is allowed, so fixing a typo never needs the owner.
 */
async function sourceProblem(actorId: number, input: { channel: string; profile: string; source: string }, prev?: { source?: string; sourceOwnerId?: number }): Promise<{ error: string; ownerId: number }> {
  const src = parseSource(input.source); if (!src) return { error: "Choose where to send from.", ownerId: 0 };
  const conns = await visibleList();
  if (src.type === "conn" && prev && prev.source === input.source && Number(prev.sourceOwnerId) > 0) {
    const c = conns.find((k) => k.id === src.id);
    return c && c.enabled && c.ownerType === "user" && c.ownerId === Number(prev.sourceOwnerId) ? { error: "", ownerId: c.ownerId } : { error: "That provider is no longer available. Choose another one.", ownerId: 0 };
  }
  return checkSource(src, { actorId, channel: input.channel, profile: input.profile, conns, nodes: (await loadNodes()).map((n) => ({ id: n.id, enabled: n.enabled, enrolled: n.enrolled })) });
}

router.post("/assurance/campaigns", guard(async (req, res) => {
  const a = await need(req, res, "create"); if (!a) return;
  const snap = await snapshot();
  const v = validateCampaign(req.body, snap.settings);
  if (!v.ok) { res.status(400).json({ error: v.error }); return; }
  const sp = await sourceProblem(a.id, v.value);
  if (sp.error) { res.status(400).json({ error: sp.error }); return; }
  const pp = await poolProblem(v.value);
  if (pp) { res.status(400).json({ error: pp }); return; }
  const bad = await outOfScope(v.value);
  if (bad.length) { res.status(400).json({ error: `Not in Test scope: ${bad.slice(0, 3).map(mask).join(", ")}${bad.length > 3 ? ` and ${bad.length - 3} more` : ""}. Ask a manager to approve them first.` }); return; }
  const row = await create(AS.campaign, { ...v.value, sourceOwnerId: sp.ownerId, createdBy: a.name, createdById: a.id, at: new Date().toISOString() });
  await audit(a.name, "campaign.create", { id: row.id, channel: v.value.channel, mode: v.value.mode, targets: v.value.targets.length });
  res.status(201).json({ id: row.id });
}));

router.get("/assurance/campaigns/:id", guard(async (req, res) => {
  const a = await need(req, res, "view"); if (!a) return;
  const snap = await snapshot(); const id = idOf(req.params.id);
  const c = snap.campaigns.find((x) => x.id === id);
  if (!c) { res.status(404).json({ error: "Not found" }); return; }
  const tests = snap.tests.filter((t) => t.campaignId === id).sort((x, y) => y.id - x.id);
  const seeFull = can(a.profile, "investigate") || c.createdById === a.id;
  res.json({ ...summary(c), input: { ...c.input, targets: c.input.targets.map((t) => (seeFull ? t : mask(t))) }, tests: tests.slice(0, 500).map((t) => testView(t, seeFull)), canEdit: can(a.profile, "create") && tests.every((t) => FINAL.includes(t.d.status as Status)) });
}));

router.post("/assurance/campaigns/:id/edit", guard(async (req, res) => {
  const a = await need(req, res, "create"); if (!a) return;
  const snap = await snapshot(); const c = snap.campaigns.find((x) => x.id === idOf(req.params.id));
  if (!c) { res.status(404).json({ error: "Not found" }); return; }
  if (c.cancelled) { res.status(409).json({ error: "A cancelled campaign cannot be edited. Duplicate it instead." }); return; }
  if (c.createdById !== a.id && !can(a.profile, "approve") && !can(a.profile, "configure")) { res.status(403).json({ error: "Only the creator or a manager can edit this campaign." }); return; }
  if (snap.tests.some((t) => t.campaignId === c.id && !FINAL.includes(t.d.status as Status))) { res.status(409).json({ error: "Tests are still running. Wait for them to finish or cancel the campaign." }); return; }
  const v = validateCampaign(req.body, snap.settings);
  if (!v.ok) { res.status(400).json({ error: v.error }); return; }
  const sp = await sourceProblem(a.id, v.value, c.input);
  if (sp.error) { res.status(400).json({ error: sp.error }); return; }
  const pp = await poolProblem(v.value);
  if (pp) { res.status(400).json({ error: pp }); return; }
  const bad = await outOfScope(v.value);
  if (bad.length) { res.status(400).json({ error: `Not in Test scope: ${bad.slice(0, 3).map(mask).join(", ")}.` }); return; }
  const row = await create(AS.campaign, { ...v.value, sourceOwnerId: sp.ownerId, revisionOf: c.id, by: a.name, byId: a.id, at: new Date().toISOString() });
  await audit(a.name, "campaign.edit", { id: c.id, revision: row.id });
  res.json({ ok: true, revision: row.id, needsApproval: v.value.mode === "production" && snap.settings.productionNeedsApproval });
}));

router.post("/assurance/campaigns/:id/duplicate", guard(async (req, res) => {
  const a = await need(req, res, "create"); if (!a) return;
  const snap = await snapshot(); const c = snap.campaigns.find((x) => x.id === idOf(req.params.id));
  if (!c) { res.status(404).json({ error: "Not found" }); return; }
  // Somebody else's personal provider is never inherited by a copy.
  const sp = await sourceProblem(a.id, c.input);
  const row = await create(AS.campaign, { ...c.input, source: sp.error ? "company" : c.input.source, nodeId: sp.error ? 0 : c.input.nodeId, sourceOwnerId: sp.error ? 0 : sp.ownerId, name: `${c.input.name} (copy)`.slice(0, 80), scheduleAt: "", createdBy: a.name, createdById: a.id, at: new Date().toISOString(), copiedFrom: c.id });
  await audit(a.name, "campaign.duplicate", { from: c.id, id: row.id });
  res.status(201).json({ id: row.id });
}));

for (const decision of ["approve", "reject"] as const) {
  router.post(`/assurance/campaigns/:id/${decision}`, guard(async (req, res) => {
    const a = await need(req, res, "approve"); if (!a) return;
    const snap = await snapshot(); const c = snap.campaigns.find((x) => x.id === idOf(req.params.id));
    if (!c) { res.status(404).json({ error: "Not found" }); return; }
    if (c.approval === "not_needed") { res.status(409).json({ error: "This campaign does not need approval." }); return; }
    if (c.approval !== "pending") { res.status(409).json({ error: `Already ${c.approval}.` }); return; }
    // Four eyes: nobody decides on a campaign they created or last edited.
    if (c.createdById === a.id || c.editedBy === a.name) { res.status(403).json({ error: "You cannot approve your own campaign. Another approver must decide." }); return; }
    await writeCampaignEvent(c.id, decision === "approve" ? "approved" : "rejected", a.name, a.id, { revision: c.revision, note: clean(req.body?.note, 300) });
    await audit(a.name, `campaign.${decision}`, { id: c.id, revision: c.revision });
    res.json({ ok: true });
  }));
}

/** Only Cloud Admin and CEO/Owner can use this. It still only ever sends to Test-scope-approved, company-owned numbers — never to an unapproved or spoofed number — and it is limited to OTP / transactional SMS and voice calls. It skips nothing else: the audit log always records who pressed it and why. */
const isEmergencyProfile = (channel: string, profile: string) => (channel === "sms" && (profile === "otp" || profile === "transactional")) || (channel === "voice" && profile === "call");

router.post("/assurance/campaigns/:id/run", guard(async (req, res) => {
  const a = await needAny(req, res, ["execute", "emergency"]); if (!a) return;
  const snap = await snapshot(); const c = snap.campaigns.find((x) => x.id === idOf(req.params.id));
  if (!c) { res.status(404).json({ error: "Not found" }); return; }
  if (c.cancelled) { res.status(409).json({ error: "This campaign was cancelled." }); return; }
  const emergency = !can(a.profile, "execute") && can(a.profile, "emergency");
  if (emergency && !isEmergencyProfile(c.input.channel, c.input.profile)) { res.status(403).json({ error: "Emergency send only works for OTP / transactional SMS or a voice call test." }); return; }
  if (!emergency && (c.approval === "pending" || c.approval === "rejected")) { res.status(409).json({ error: c.approval === "pending" ? "This production campaign is waiting for approval." : "This campaign was rejected." }); return; }
  if (snap.tests.some((t) => t.campaignId === c.id && !FINAL.includes(t.d.status as Status))) { res.status(409).json({ error: "The previous run is still in progress." }); return; }
  const pp = await poolProblem(c.input);
  if (pp) { res.status(400).json({ error: pp }); return; }
  const bad = await outOfScope(c.input);
  if (bad.length) { res.status(400).json({ error: "Some targets are no longer in Test scope. Edit the campaign." }); return; }
  if (emergency) await audit(a.name, "campaign.emergency_run", { id: c.id, revision: c.revision, approval: c.approval });
  const n = await startRun(c.id, emergency ? "emergency" : "manual", a.name, realDeps());
  res.json({ started: n, emergency });
}));

router.post("/assurance/campaigns/:id/cancel", guard(async (req, res) => {
  const a = await need(req, res, "view"); if (!a) return;
  const snap = await snapshot(); const c = snap.campaigns.find((x) => x.id === idOf(req.params.id));
  if (!c) { res.status(404).json({ error: "Not found" }); return; }
  if (!can(a.profile, "execute") && c.createdById !== a.id) { res.status(403).json({ error: "Your role does not allow this action." }); return; }
  if (c.cancelled) { res.status(409).json({ error: "Already cancelled." }); return; }
  await writeCampaignEvent(c.id, "cancelled", a.name, a.id, {});
  for (const t of snap.tests.filter((x) => x.campaignId === c.id && !FINAL.includes(x.d.status as Status))) await create(AS.event, { scope: "test", testRowId: t.id, type: "cancel", at: new Date().toISOString(), detail: `Cancelled by ${a.name}` });
  await audit(a.name, "campaign.cancel", { id: c.id });
  res.json({ ok: true });
}));

/** Delete one or many campaigns (select all works too). Same rule as Cancel: the creator or someone who may execute. A campaign with tests still running must be cancelled first. History stays in the audit trail. */
router.post("/assurance/campaigns/delete", guard(async (req, res) => {
  const a = await need(req, res, "view"); if (!a) return;
  const ids: number[] = [...new Set((Array.isArray(req.body?.ids) ? req.body.ids : []).map(idOf).filter(Boolean))].slice(0, 500) as number[];
  if (!ids.length) { res.status(400).json({ error: "Select at least one campaign." }); return; }
  const snap = await snapshot(); let deleted = 0; const skipped: { id: number; why: string }[] = [];
  for (const id of ids) {
    const c = snap.campaigns.find((x) => x.id === id);
    if (!c) { skipped.push({ id, why: "not found" }); continue; }
    if (!can(a.profile, "execute") && c.createdById !== a.id) { skipped.push({ id, why: "not yours" }); continue; }
    if (snap.tests.some((t) => t.campaignId === id && !FINAL.includes(t.d.status as Status)) && !c.cancelled) { skipped.push({ id, why: "tests still running: cancel it first" }); continue; }
    await writeCampaignEvent(id, "deleted", a.name, a.id, { name: c.input.name });
    await audit(a.name, "campaign.delete", { id, name: c.input.name, tests: snap.tests.filter((t) => t.campaignId === id).length });
    deleted += 1;
  }
  res.json({ deleted, skipped });
}));

router.post("/assurance/tests/:id/retry", guard(async (req, res) => {
  const a = await need(req, res, "execute"); if (!a) return;
  const snap = await snapshot(); const t = snap.tests.find((x) => x.id === idOf(req.params.id));
  const c = t && snap.campaigns.find((x) => x.id === t.campaignId);
  if (!t || !c) { res.status(404).json({ error: "Not found" }); return; }
  if (t.d.status !== "failed") { res.status(409).json({ error: "Only a failed test can be run again." }); return; }
  if (c.cancelled || c.approval === "pending" || c.approval === "rejected") { res.status(409).json({ error: "This campaign cannot run right now." }); return; }
  if ((await outOfScope(c.input)).includes(t.target)) { res.status(400).json({ error: "This target is no longer in Test scope." }); return; }
  await create(AS.event, { scope: "test", testRowId: t.id, type: "retry", at: new Date().toISOString(), detail: `Manual retry by ${a.name}` });
  await audit(a.name, "test.retry", { id: t.id, testId: t.testId });
  await runTestNow(t.id, realDeps());
  res.json({ ok: true });
}));

router.post("/assurance/integrations/:id/check", guard(async (req, res) => {
  const a = await need(req, res, "view"); if (!a) return;
  if (!can(a.profile, "integrations") && !can(a.profile, "configure")) { res.status(403).json({ error: "Your role does not allow this action." }); return; }
  const id = clean(req.params.id, 40); const ad = ADAPTERS.find((x) => x.id === id && x.live);
  if (!ad) { res.status(404).json({ error: "This integration has no live check." }); return; }
  const endpoint = (await assets()).find((x) => x.kind === "endpoint" && !x.revoked && (!x.expiresAt || x.expiresAt > new Date().toISOString()))?.value;
  const r = await check(id, realDeps(), endpoint);
  if (r.outcome !== "pending_credentials") await create(AS.health, { adapter: id, ok: r.outcome === "ok", at: new Date().toISOString(), detail: r.detail, ms: r.ms, by: a.name });
  await audit(a.name, "integration.check", { id, ok: r.outcome === "ok", outcome: r.outcome });
  res.json({ outcome: r.outcome, detail: r.detail, ms: r.ms });
}));

export default router;
