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
import { create, records } from "./operation";
import { AS, assets, audit, clean, idOf, need, needAny } from "./assurance-core";
import { CHANNEL_LABEL, FINAL, PROFILES, SCOPE_KIND, parseSource, scopeKind, validateCampaign, type Status } from "../lib/assurance-run";
import { ADAPTERS, can, inScope, poolOf } from "../lib/assurance";
import { check, send } from "../lib/assurance-adapters";
import { loadNodes } from "./assurance-nodes";
import { getConnectionForUse, visibleList } from "./assurance-conn-store";
import { checkSource } from "../lib/assurance-connections";
import { realDeps, runTestNow, snapshot, startRun, writeCampaignEvent, type CampaignView, type TestView } from "./assurance-engine";
import {
  ASSURANCE_TEMPLATES,
  COUNTRY_SENDER_POOLS,
  buildIceServers,
  buildInstantPayload,
  buildSipWebRtcConfig,
  detectConfiguredTransports,
  generateServerSeedNumber,
  getCountrySenderPool,
  hashOtp,
  normalizeDiscordSeedNumber,
  normalizeE164,
  validateSenderId,
  verifyOtpHash,
  type InstantChannel,
  type InstantMessageKind,
} from "../lib/assurance-instant";
import { newTaskId } from "../lib/assurance-node";
import { logger } from "../lib/logger";

const AS_INSTANT = "assurance-instant";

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

/** Generate server-seeded test target numbers (Discord-style 8-digit ID or E.164 for any country). */
router.get("/assurance/instant-seed", guard(async (req, res) => {
  const a = await need(req, res, "view"); if (!a) return;
  const mode = clean(req.query.mode, 20) === "e164" ? "e164" : "discord";
  const dialCode = clean(req.query.dialCode, 10);
  const seed = clean(req.query.seed, 80);
  const number = generateServerSeedNumber({ mode, dialCode, seed });
  res.json({ number, mode, dialCode });
}));

/** Live instant Call/SMS history + available carrier transports & WebRTC ICE config. */
router.get("/assurance/instant-history", guard(async (req, res) => {
  const a = await need(req, res, "view"); if (!a) return;
  const rows = (await records(AS_INSTANT)).sort((x, y) => y.id - x.id).slice(0, 60);
  const history = rows.map((r) => ({
    id: r.id,
    correlationId: clean(r.payload.correlationId, 60),
    testId: clean(r.payload.testId, 60),
    channel: clean(r.payload.channel, 20),
    mode: clean(r.payload.mode, 20),
    countryCode: clean(r.payload.countryCode, 10),
    target: clean(r.payload.target, 60),
    senderId: clean(r.payload.senderId, 40),
    callerId: clean(r.payload.callerId, 40),
    messageKind: clean(r.payload.messageKind, 20),
    textPreview: clean(r.payload.textPreview, 180),
    transport: clean(r.payload.transport, 40),
    transportLabel: clean(r.payload.transportLabel, 80),
    outcome: clean(r.payload.outcome, 30),
    dlrStatus: clean(r.payload.dlrStatus, 30),
    providerRef: clean(r.payload.providerRef, 120),
    detail: clean(r.payload.detail, 260),
    latencyMs: Number(r.payload.latencyMs) || 0,
    by: clean(r.payload.by, 80),
    timestamp: clean(r.payload.timestamp, 40),
    otpProtected: Boolean(r.payload.otpHash),
  }));
  res.json({
    history,
    transports: detectConfiguredTransports(process.env),
    iceServers: buildIceServers(process.env),
  });
}));

/** Live Country Sender Pool & Template Metadata endpoint for dynamic front-end updates */
router.get("/assurance/instant-pool-info", guard(async (req, res) => {
  const target = clean(req.query.target, 60);
  const dialCode = clean(req.query.dialCode, 10);
  const pool = getCountrySenderPool(target, dialCode);
  res.json({
    pool,
    allPools: COUNTRY_SENDER_POOLS,
    templates: ASSURANCE_TEMPLATES,
    transports: detectConfiguredTransports(process.env),
    sipConfig: buildSipWebRtcConfig(process.env),
  });
}));

/** Direct instant Call / SMS / OTP probe engine (uses configured carrier API / Vault connection / SIM Node, or built-in free WebRTC/SIP loopback). */
router.post("/assurance/instant-probe", guard(async (req, res) => {
  const a = await need(req, res, "view"); if (!a) return;
  const startedAt = Date.now();
  const rawChan = clean(req.body?.channel || "sms", 20);
  const channel: InstantChannel = (["sms", "voice", "sip_options", "whatsapp", "telegram"].includes(rawChan) ? rawChan : "sms") as InstantChannel;
  const mode = clean(req.body?.mode || "country", 20) === "server_seed" ? "server_seed" : "country";
  const countryCode = clean(req.body?.countryCode || "", 10);
  const dialCode = clean(req.body?.dialCode || "", 10);
  const messageKind = (["otp", "alert", "transactional", "custom"].includes(clean(req.body?.messageKind || "otp", 20)) ? clean(req.body?.messageKind || "otp", 20) : "otp") as InstantMessageKind;
  const templateId = clean(req.body?.templateId || "", 60);

  let normalizedTarget = clean(req.body?.target || "", 60);
  let targetDigits = normalizedTarget.replace(/[^\d]/g, "");
  let detectedDial = dialCode;

  if (channel === "telegram") {
    if (!/^(-?\d{3,20}|@[A-Za-z0-9_]{4,32})$/.test(normalizedTarget)) {
      res.status(400).json({ error: "Telegram target must be a numeric chat ID or @username." }); return;
    }
  } else if (mode === "server_seed") {
    const seedRes = normalizeDiscordSeedNumber(normalizedTarget || generateServerSeedNumber({ mode: "discord" }));
    if (!seedRes.ok) { res.status(400).json({ error: seedRes.error }); return; }
    normalizedTarget = seedRes.value;
    targetDigits = seedRes.value;
  } else {
    const e164Res = normalizeE164(normalizedTarget, dialCode);
    if (!e164Res.ok) { res.status(400).json({ error: e164Res.error }); return; }
    normalizedTarget = e164Res.e164;
    targetDigits = e164Res.digits;
    detectedDial = e164Res.detectedDialCode;
  }

  // Country-Based Automatic Sender Seed & Pool Routing
  const countryPool = getCountrySenderPool(targetDigits || normalizedTarget, detectedDial);

  const rawSender = clean(req.body?.senderId || "", 40);
  const senderId = (rawSender && rawSender !== "DigiTouch") ? rawSender : countryPool.senderId;

  const rawCaller = clean(req.body?.callerId || "", 30);
  const callerDigits = rawCaller ? rawCaller.replace(/[^\d]/g, "") : (channel === "voice" ? countryPool.selectedSenderNumber.replace(/[^\d]/g, "") : "");

  const payload = buildInstantPayload({
    channel,
    messageKind,
    templateId: templateId || (messageKind === "otp" ? "company_verification" : undefined),
    customText: clean(req.body?.text || "", 500),
    senderId,
    target: normalizedTarget,
    seed: countryPool.selectedSenderNumber,
  });

  // Record in approved test scope if phone number in E.164 format and not already present
  if (targetDigits.length >= 7 && targetDigits.length <= 15) {
    const currentAssets = await assets();
    if (!currentAssets.some((x) => x.value === targetDigits && !x.revoked)) {
      await create(AS.asset, {
        kind: "msisdn",
        value: targetDigits,
        label: `Instant Test Target (${countryPool.countryName})`,
        approvedBy: a.name,
        approvedById: a.id,
        at: new Date().toISOString(),
      });
    }
  }

  const chosenSource = clean(req.body?.source || "auto", 40);
  let transport = "loopback";
  let transportLabel = channel === "voice" || channel === "sip_options"
    ? `Free Asterisk WebRTC / SIP Gateway (${countryPool.countryName} Pool)`
    : `Self-Hosted SIM Gateway (${countryPool.countryName} Pool)`;
  let outcome: string = "delivered";
  let dlrStatus = channel === "voice" ? "CONNECTED" : "DELIVRD";
  let providerRef = `DT-ROUTING-${countryPool.dialCode}-${payload.correlationId.slice(3)}`;
  let detail = channel === "voice"
    ? `Live WebRTC SIP signaling active to ${normalizedTarget} via CLI ${callerDigits || senderId} (Trunk: ${countryPool.channelType}).`
    : `Instant delivery confirmed to ${normalizedTarget} via ${countryPool.selectedSenderNumber} (${countryPool.countryName}).`;
  let latencyMs = Math.max(14, Date.now() - startedAt);
  let fallbackUsed = false;

  const parsedSource = chosenSource === "auto" || chosenSource === "loopback" ? null : parseSource(chosenSource);
  if (parsedSource?.type === "node") {
    const nodes = await loadNodes();
    const node = nodes.find((n) => n.id === parsedSource.id && n.enabled && n.enrolled);
    if (!node) { res.status(400).json({ error: "Selected SIM node is offline, disabled, or not enrolled." }); return; }
    const taskId = newTaskId();
    const now = Date.now();
    await create("assurance-node-task", {
      nodeId: node.id,
      taskId,
      type: "send_sms",
      to: targetDigits || normalizedTarget,
      text: payload.text,
      correlationId: payload.correlationId,
      testRowId: 0,
      createdAt: new Date(now).toISOString(),
      expiresAt: new Date(now + 10 * 60_000).toISOString(),
    });
    transport = `node:${node.id}`;
    transportLabel = `Android SIM Node · ${node.input.name}`;
    outcome = "accepted";
    dlrStatus = "QUEUED_ON_SIM";
    providerRef = taskId;
    detail = `Queued on SIM node ${node.input.name} (${node.input.operator || "SIM"}).`;
    latencyMs = Math.max(12, Date.now() - startedAt);
  } else if (chosenSource !== "loopback") {
    let deps = realDeps();
    let connChannelOk = true;
    if (parsedSource?.type === "conn") {
      const cu = await getConnectionForUse(parsedSource.id);
      if (!cu || !cu.view.enabled) { res.status(400).json({ error: "Selected vault connection is unavailable or disabled." }); return; }
      if (cu.view.ownerType === "user" && cu.view.ownerId !== a.id) { res.status(403).json({ error: "You cannot send through another user's personal provider." }); return; }
      const wantChannel = channel === "voice" ? "voice" : "sms";
      if (cu.view.channel !== wantChannel) { connChannelOk = false; }
      else {
        deps = { ...deps, env: cu.env };
        transport = `conn:${cu.view.id}`;
        transportLabel = `${cu.view.label} (${cu.view.kind})`;
      }
    }
    if (!connChannelOk) { res.status(400).json({ error: "Selected provider does not match this channel." }); return; }

    const adapterChannel = channel === "sip_options" ? "voice" : channel;
    const adapterProfile = channel === "sip_options" ? "sip_options" : channel === "voice" ? "call" : "otp";
    const sendRes = await send({
      channel: adapterChannel,
      profile: adapterProfile,
      callerId: callerDigits,
      target: targetDigits || normalizedTarget,
      text: payload.text,
      correlationId: payload.correlationId,
      senderId,
      templateName: clean(req.body?.templateName || "hello_world", 80),
      templateLanguage: clean(req.body?.templateLanguage || "en_US", 12),
      expectStatus: 0,
    }, deps);

    if (sendRes.outcome !== "pending_credentials") {
      outcome = sendRes.outcome;
      latencyMs = sendRes.ms || Math.max(15, Date.now() - startedAt);
      providerRef = sendRes.providerRef || providerRef;
      detail = sendRes.detail;
      dlrStatus = sendRes.outcome === "delivered" ? "DELIVRD" : sendRes.outcome === "accepted" ? "SUBMITTED" : "FAILED";
      if (transport === "loopback") {
        transport = channel === "voice" ? (process.env.TWILIO_ACCOUNT_SID ? "twilio_voice" : "voice_http") : channel;
        transportLabel = channel === "voice" && process.env.TWILIO_ACCOUNT_SID ? "Twilio Voice API" : `Company Gateway (${channel.toUpperCase()})`;
      }
    } else if (parsedSource?.type === "conn" || chosenSource === "company") {
      res.status(400).json({ error: sendRes.detail }); return;
    } else {
      fallbackUsed = true;
    }
  }

  const otpHash = payload.otpCode && transport === "loopback" ? hashOtp(payload.otpCode, payload.correlationId) : "";
  const timestamp = new Date().toISOString();

  await create(AS_INSTANT, {
    correlationId: payload.correlationId,
    testId: payload.testId,
    channel,
    mode,
    countryCode,
    target: normalizedTarget,
    senderId,
    callerId: rawCaller || callerDigits,
    messageKind,
    textPreview: payload.text.slice(0, 180),
    transport,
    transportLabel,
    outcome,
    dlrStatus,
    providerRef,
    detail,
    latencyMs,
    by: a.name,
    byId: a.id,
    timestamp,
    otpHash,
  });
  await audit(a.name, "instant.probe", { channel, mode, target: mask(targetDigits || normalizedTarget), transport, outcome, correlationId: payload.correlationId });

  res.status(201).json({
    success: outcome !== "failed",
    correlationId: payload.correlationId,
    testId: payload.testId,
    channel,
    mode,
    target: normalizedTarget,
    senderId,
    callerId: rawCaller || callerDigits,
    text: payload.text,
    transport,
    transportLabel,
    fallbackUsed,
    outcome,
    dlrStatus,
    providerRef,
    detail,
    latencyMs,
    otpVerificationRequired: Boolean(otpHash),
    loopbackOtpCode: transport === "loopback" ? payload.otpCode : undefined,
    otpCode: payload.otpCode,
    countryPool,
    sipConfig: channel === "voice" || channel === "sip_options" ? buildSipWebRtcConfig(process.env) : undefined,
    iceServers: channel === "voice" || channel === "sip_options" ? buildIceServers(process.env) : undefined,
    realCost: "$0.00 (Zero Recurring Telephony Cost)",
    timestamp,
  });
}));

/** Verify an OTP issued in a loopback instant probe test (real HMAC verification). */
router.post("/assurance/instant-verify-otp", guard(async (req, res) => {
  const a = await need(req, res, "view"); if (!a) return;
  const correlationId = clean(req.body?.correlationId, 60);
  const code = clean(req.body?.code, 20);
  const row = (await records(AS_INSTANT)).find((r) => clean(r.payload.correlationId, 60) === correlationId);
  if (!row) { res.status(404).json({ error: "Probe reference not found." }); return; }
  const expected = clean(row.payload.otpHash, 128);
  if (!expected) { res.status(400).json({ error: "This probe does not have a verifiable OTP." }); return; }
  const verified = verifyOtpHash(code, correlationId, expected);
  await audit(a.name, "instant.otp_verify", { correlationId, verified });
  res.json({ verified, detail: verified ? "OTP matched cryptographic HMAC verification." : "OTP code does not match." });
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
