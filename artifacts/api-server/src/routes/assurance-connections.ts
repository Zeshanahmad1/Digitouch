/**
 * Messaging Assurance: "My providers" and company providers (the connections a test can be sent through), and the "Send using" choices.
 *   GET  /assurance/sources?channel=&profile=       the valid choices for a campaign (company gateway, company SIM nodes, saved providers)
 *   GET  /assurance/connections[?all=1]             yours and the company's (managers: everybody's, tokens never shown)
 *   POST /assurance/connections                     add  (personal for L2 and above; company-wide needs Integrations/Configure)
 *   POST /assurance/connections/:id/edit | enable | disable | delete | test | rotate-webhook
 * Every rule is enforced here; the screen only hides what would be refused. Tokens are sealed before storage and never returned.
 */
import { Router, type IRouter, type Request, type Response } from "express";
import { create } from "./operation";
import { audit, clean, idOf, need, type Actor } from "./assurance-core";
import { CONN, connEvent, getConnectionForUse, loadConnections, newWebhookToken, seal, hint, visibleList } from "./assurance-conn-store";
import { loadNodes } from "./assurance-nodes";
import { realDeps } from "./assurance-engine";
import { guardUrl, check } from "../lib/assurance-adapters";
import { vaultReady } from "../lib/assurance-vault";
import { KIND_META, MAX_PERSONAL, canAddPersonal, canEditConn, validateConnection, visibleTo, usableBy, type ConnView } from "../lib/assurance-connections";
import { can } from "../lib/assurance";
import { RateWindow } from "../lib/assurance-node";
import { logger } from "../lib/logger";

const router: IRouter = Router();
const guard = (fn: (req: Request, res: Response) => Promise<void>) => (req: Request, res: Response): void => {
  fn(req, res).catch((err) => { logger.error({ err }, "Assurance connections request failed"); if (!res.headersSent) res.status(500).json({ error: "Something went wrong. Please try again." }); });
};
const manages = (a: Actor) => can(a.profile, "integrations") || can(a.profile, "configure");
const viewer = (a: Actor) => ({ id: a.id, profile: a.profile, sees: manages(a) });
const testLimit = new RateWindow(10, 60_000);
const VAULT_OFF = "Secure storage is not set up yet. Ask an Admin to add the server secret ASSURANCE_VAULT_KEY (32 or more random characters). Until then no provider token is saved.";

const present = (c: ConnView, a: Actor) => ({ ...c, mine: c.ownerType === "user" && c.ownerId === a.id, canEdit: canEditConn(c, viewer(a)), canUse: usableBy(c, a.id) });

router.get("/assurance/sources", guard(async (req, res) => {
  const a = await need(req, res, "view"); if (!a) return;
  const channel = clean(req.query.channel, 20) === "voice" ? "voice" : "sms";
  const isCall = channel === "voice" && clean(req.query.profile, 20) === "call";
  const out: { id: string; group: "mine" | "company" | "node" | "default"; label: string; detail: string; warn?: string }[] = [];
  const env = process.env;
  const defaultReady = channel === "sms" ? Boolean(env.ASSURANCE_SMS_URL && env.ASSURANCE_SMS_TOKEN) : Boolean((env.TWILIO_ACCOUNT_SID && env.TWILIO_AUTH_TOKEN) || (env.ASSURANCE_VOICE_URL && env.ASSURANCE_VOICE_TOKEN));
  if (defaultReady) out.push({ id: "company", group: "default", label: "Company default gateway", detail: "Set up by an Admin in the server secrets" });
  const conns = (await visibleList()).filter((c) => usableBy(c, a.id) && c.channel === channel && (channel === "sms" || isCall));
  for (const c of conns) out.push({ id: `conn:${c.id}`, group: c.ownerType === "company" ? "company" : "mine", label: c.label, detail: `${c.ownerType === "company" ? "Company provider" : "My provider"} · ${KIND_META[c.kind].label}`, warn: c.status === "failed" ? "Last test failed" : c.status === "not_tested" ? "Not tested yet" : undefined });
  if (channel === "sms") for (const n of await loadNodes()) if (n.enabled && n.enrolled && (n.presence === "online" || n.presence === "stale")) out.push({ id: `node:${n.id}`, group: "node", label: n.input.name, detail: `Company SIM node · ${n.input.operator || "SIM"} ${n.input.country || ""}`.trim(), warn: n.presence === "stale" ? "Seen a while ago" : undefined });
  res.json({ options: out, canAddPersonal: canAddPersonal(a.profile), canAddCompany: manages(a) });
}));

router.get("/assurance/connections", guard(async (req, res) => {
  const a = await need(req, res, "view"); if (!a) return;
  const v = viewer(a); const all = req.query.all === "1" && v.sees;
  const list = (await visibleList()).filter((c) => (all ? visibleTo(c, v) : c.ownerType === "company" || c.ownerId === a.id));
  res.json({ connections: list.map((c) => present(c, a)), vaultReady: vaultReady(), canAddPersonal: canAddPersonal(a.profile), canAddCompany: manages(a), kinds: Object.entries(KIND_META).map(([id, m]) => ({ id, ...m })) });
}));

router.post("/assurance/connections", guard(async (req, res) => {
  const a = await need(req, res, "view"); if (!a) return;
  const p = validateConnection(req.body, true);
  if (!p.ok) { res.status(400).json({ error: p.error }); return; }
  const company = p.value.ownerType === "company";
  if (company ? !manages(a) : !canAddPersonal(a.profile)) { res.status(403).json({ error: company ? "Only Admins can add company-wide providers." : "Your role can use company options but cannot save its own provider." }); return; }
  if (!vaultReady()) { res.status(503).json({ error: VAULT_OFF }); return; }
  if (!company && (await visibleList()).filter((c) => c.ownerType === "user" && c.ownerId === a.id).length >= MAX_PERSONAL) { res.status(400).json({ error: `You can keep up to ${MAX_PERSONAL} providers. Delete one first.` }); return; }
  if (p.value.apiUrl) { const g = await guardUrl(p.value.apiUrl, realDeps().lookup); if (!g.ok) { res.status(400).json({ error: g.error }); return; } }
  const webhookToken = newWebhookToken();
  const row = await create(CONN, {
    ownerType: p.value.ownerType, ownerId: company ? 0 : a.id, ownerName: company ? "Company" : a.name, kind: p.value.kind, label: p.value.label, apiUrl: p.value.apiUrl, senderId: p.value.senderId, bodyTemplate: p.value.bodyTemplate, accountSid: p.value.accountSid,
    tokenEnc: seal(p.value.token), tokenHint: hint(p.value.token), webhookEnc: seal(webhookToken), createdAt: new Date().toISOString(), createdBy: a.name,
  });
  await audit(a.name, "provider.create", { id: row.id, kind: p.value.kind, owner: company ? "company" : "user", label: p.value.label });
  res.status(201).json({ id: row.id, webhookToken, webhookNote: "Shown once. Give it to the provider as the x-webhook-token header (or sign the body with it) so delivery receipts reach this app." });
}));

async function target(req: Request, res: Response, a: Actor) {
  const id = idOf(req.params.id);
  const c = (await loadConnections()).find((x) => x.view.id === id && !x.deleted);
  if (!c || !visibleTo(c.view, viewer(a))) { res.status(404).json({ error: "Provider not found." }); return null; }
  if (!canEditConn(c.view, viewer(a))) { res.status(403).json({ error: "This provider belongs to someone else." }); return null; }
  return c;
}

router.post("/assurance/connections/:id/edit", guard(async (req, res) => {
  const a = await need(req, res, "view"); if (!a) return;
  const c = await target(req, res, a); if (!c) return;
  const p = validateConnection({ ...req.body, kind: c.view.kind, ownerType: c.view.ownerType, accountSid: req.body?.accountSid ?? c.view.accountSid }, false);
  if (!p.ok) { res.status(400).json({ error: p.error }); return; }
  if (p.value.token && !vaultReady()) { res.status(503).json({ error: VAULT_OFF }); return; }
  if (p.value.apiUrl) { const g = await guardUrl(p.value.apiUrl, realDeps().lookup); if (!g.ok) { res.status(400).json({ error: g.error }); return; } }
  const prev = (await loadConnections()).find((x) => x.view.id === c.view.id)!;
  await create(CONN, {
    revisionOf: c.view.id, ownerType: c.view.ownerType, ownerId: c.view.ownerId, ownerName: c.view.ownerName, kind: c.view.kind, label: p.value.label, apiUrl: p.value.apiUrl, senderId: p.value.senderId,
    bodyTemplate: req.body?.bodyTemplate === undefined ? prev.bodyTemplate : p.value.bodyTemplate, accountSid: p.value.accountSid,
    tokenEnc: p.value.token ? seal(p.value.token) : prev.tokenEnc, tokenHint: p.value.token ? hint(p.value.token) : c.view.tokenHint, webhookEnc: prev.webhookEnc, editedBy: a.name, editedAt: new Date().toISOString(),
  });
  // A changed address or token invalidates the old "connected" proof.
  if (p.value.token || p.value.apiUrl !== c.view.apiUrl || p.value.accountSid !== c.view.accountSid) await connEvent(c.view.id, "tested", a.name, { ok: false, detail: "Settings changed. Test it again.", at: new Date().toISOString() });
  await audit(a.name, "provider.edit", { id: c.view.id, tokenChanged: Boolean(p.value.token) });
  res.json({ ok: true });
}));

for (const verb of ["enable", "disable"] as const) {
  router.post(`/assurance/connections/:id/${verb}`, guard(async (req, res) => {
    const a = await need(req, res, "view"); if (!a) return;
    const c = await target(req, res, a); if (!c) return;
    await connEvent(c.view.id, verb === "enable" ? "enabled" : "disabled", a.name);
    await audit(a.name, `provider.${verb}`, { id: c.view.id });
    res.json({ ok: true });
  }));
}

/** Delete = gone from every list and unusable at once; the stored token is overwritten with nothing (history rows stay but hold only sealed text). */
router.post("/assurance/connections/:id/delete", guard(async (req, res) => {
  const a = await need(req, res, "view"); if (!a) return;
  const c = await target(req, res, a); if (!c) return;
  await create(CONN, { revisionOf: c.view.id, ownerType: c.view.ownerType, ownerId: c.view.ownerId, ownerName: c.view.ownerName, kind: c.view.kind, label: c.view.label, apiUrl: "", senderId: "", bodyTemplate: "", accountSid: "", tokenEnc: "", tokenHint: "", webhookEnc: "", editedBy: a.name, editedAt: new Date().toISOString() });
  await connEvent(c.view.id, "deleted", a.name);
  await audit(a.name, "provider.delete", { id: c.view.id, label: c.view.label });
  res.json({ ok: true });
}));

/** The test only checks the credentials with the provider. It never sends a message or places a call. */
router.post("/assurance/connections/:id/test", guard(async (req, res) => {
  const a = await need(req, res, "view"); if (!a) return;
  const c = await target(req, res, a); if (!c) return;
  if (!testLimit.hit(`u:${a.id}`)) { res.status(429).json({ error: "Too many tests. Wait a minute." }); return; }
  const cu = await getConnectionForUse(c.view.id);
  if (!cu) { res.status(409).json({ error: vaultReady() ? "The saved token cannot be opened. Edit the provider and enter the token again." : VAULT_OFF }); return; }
  const adapter = c.view.kind === "sms_http" ? "sms_http" : "voice_call";
  const r = await check(adapter, { ...realDeps(), env: cu.env });
  await connEvent(c.view.id, "tested", a.name, { ok: r.outcome === "ok", detail: r.detail, ms: r.ms, at: new Date().toISOString() });
  await audit(a.name, "provider.test", { id: c.view.id, ok: r.outcome === "ok" });
  res.json({ outcome: r.outcome, detail: r.detail, ms: r.ms });
}));

router.post("/assurance/connections/:id/rotate-webhook", guard(async (req, res) => {
  const a = await need(req, res, "view"); if (!a) return;
  const c = await target(req, res, a); if (!c) return;
  if (!vaultReady()) { res.status(503).json({ error: VAULT_OFF }); return; }
  const prev = (await loadConnections()).find((x) => x.view.id === c.view.id)!;
  const webhookToken = newWebhookToken();
  await create(CONN, { revisionOf: c.view.id, ownerType: c.view.ownerType, ownerId: c.view.ownerId, ownerName: c.view.ownerName, kind: c.view.kind, label: c.view.label, apiUrl: c.view.apiUrl, senderId: c.view.senderId, bodyTemplate: prev.bodyTemplate, accountSid: c.view.accountSid, tokenEnc: prev.tokenEnc, tokenHint: c.view.tokenHint, webhookEnc: seal(webhookToken), editedBy: a.name, editedAt: new Date().toISOString() });
  await connEvent(c.view.id, "webhook_rotated", a.name);
  await audit(a.name, "provider.rotate_webhook", { id: c.view.id });
  res.json({ webhookToken, webhookPath: c.view.webhookPath });
}));

export default router;
