/**
 * Messaging Assurance: foundation API (access, approved test scope, integrations, settings, audit). Everything append-only.
 *
 *   GET  /assurance/me                       who you are here, what you may do
 *   GET  /assurance/integrations             honest status of every adapter (env names and whether they are set, never values)
 *   GET  /assurance/assets                   approved test scope (numbers, SIMs, endpoints, senders, environments)
 *   POST /assurance/assets                   approve an item                       (configure)
 *   POST /assurance/assets/:id/revoke        withdraw approval                     (configure)
 *   POST /assurance/assets/:id/edit | /withdraw (many) | /:id/remove   change note or expiry; withdraw several; hide a withdrawn row   (configure)
 *   GET  /assurance/settings, POST           retention, retries, production approval  (configure)
 *   GET  /assurance/grants, POST             give a NOC member the Supervisor or Fraud Analyst profile   (users)
 *   GET  /assurance/audit                    audit trail with chain check          (investigate or configure)
 */
import { Router, type IRouter, type Request, type Response } from "express";
import { create, records } from "./operation";
import { ADAPTERS, GRANTABLE, PERMISSIONS, PROFILE_LABEL, adapterView, can, parseBulk, permsOf, sanitizeSettings, validateAsset } from "../lib/assurance";
import { AS, assets, audit, auditList, clean, idOf, lastHealth, need, settings } from "./assurance-core";
import { logger } from "../lib/logger";

const router: IRouter = Router();
const guard = (fn: (req: Request, res: Response) => Promise<void>) => (req: Request, res: Response): void => {
  fn(req, res).catch((err) => { logger.error({ err }, "Messaging Assurance request failed"); if (!res.headersSent) res.status(500).json({ error: "Something went wrong. Nothing was lost; please try again." }); });
};

router.get("/assurance/me", guard(async (req, res) => {
  const a = await need(req, res, "view"); if (!a) return;
  res.json({ id: a.id, name: a.name, role: a.role, profile: a.profile, profileLabel: PROFILE_LABEL[a.profile], permissions: permsOf(a.profile), all: PERMISSIONS, settings: await settings() });
}));

router.get("/assurance/integrations", guard(async (req, res) => {
  const a = await need(req, res, "view"); if (!a) return;
  const health = await lastHealth();
  const canSeeEnv = can(a.profile, "integrations") || can(a.profile, "configure");
  res.json({ adapters: ADAPTERS.map((ad) => { const v = adapterView(ad, process.env, health.get(ad.id)); return canSeeEnv ? v : { ...v, env: [], optionalEnv: [] }; }), canConfigure: canSeeEnv });
}));

router.get("/assurance/assets", guard(async (req, res) => {
  const a = await need(req, res, "view"); if (!a) return;
  res.json({ assets: await assets(), canEdit: can(a.profile, "configure") });
}));
router.post("/assurance/assets", guard(async (req, res) => {
  const a = await need(req, res, "configure"); if (!a) return;
  const v = validateAsset(req.body?.kind, req.body?.value, req.body?.expiresAt);
  if (!v.ok) { res.status(400).json({ error: v.error }); return; }
  if ((await assets()).some((x) => x.kind === v.kind && x.value === v.value && !x.revoked)) { res.status(409).json({ error: "That item is already approved." }); return; }
  const row = await create(AS.asset, { kind: v.kind, value: v.value, label: clean(req.body?.label, 80), expiresAt: v.expiresAt, approvedBy: a.name, approvedById: a.id, at: new Date().toISOString() });
  await audit(a.name, "scope.approve", { id: row.id, kind: v.kind, value: v.kind === "msisdn" ? `${v.value.slice(0, 3)}***${v.value.slice(-2)}` : v.value });
  res.status(201).json({ id: row.id });
}));
/** Approve many numbers / caller IDs / senders at once. The person must confirm the items belong to the company (or the holders agreed to be tested); that confirmation is stored and audited. */
router.post("/assurance/assets/bulk", guard(async (req, res) => {
  const a = await need(req, res, "configure"); if (!a) return;
  if (req.body?.attested !== true) { res.status(400).json({ error: "Please confirm that these numbers belong to the company or that their holders agreed to be tested." }); return; }
  const list = await assets();
  const p = parseBulk(req.body?.kind, req.body?.values, list, req.body?.expiresAt);
  if (!p.ok) { res.status(400).json({ error: p.error }); return; }
  const label = clean(req.body?.label, 80); const at = new Date().toISOString();
  for (const value of p.fresh) await create(AS.asset, { kind: p.kind, value, label, expiresAt: p.expiresAt, approvedBy: a.name, approvedById: a.id, at, attested: true, bulk: true });
  await audit(a.name, "scope.bulk_approve", { kind: p.kind, added: p.fresh.length, already: p.already.length, invalid: p.invalid.length, attested: true });
  res.status(201).json({ added: p.fresh.length, already: p.already.length, invalid: p.invalid });
}));
router.post("/assurance/assets/:id/revoke", guard(async (req, res) => {
  const a = await need(req, res, "configure"); if (!a) return;
  const id = idOf(req.params.id); const hit = (await assets()).find((x) => x.id === id);
  if (!hit) { res.status(404).json({ error: "Not found" }); return; }
  if (hit.revoked) { res.status(409).json({ error: "Already withdrawn." }); return; }
  await create(AS.asset, { revokes: id, by: a.name, at: new Date().toISOString() });
  await audit(a.name, "scope.revoke", { id, kind: hit.kind });
  res.json({ ok: true });
}));

/** Change the note or the expiry of an approved item. The approval itself (kind + value) never changes: that is a new approval. */
router.post("/assurance/assets/:id/edit", guard(async (req, res) => {
  const a = await need(req, res, "configure"); if (!a) return;
  const id = idOf(req.params.id); const hit = (await assets()).find((x) => x.id === id);
  if (!hit) { res.status(404).json({ error: "Not found" }); return; }
  if (hit.revoked) { res.status(409).json({ error: "A withdrawn item cannot be edited. Approve it again instead." }); return; }
  const v = validateAsset(hit.kind, hit.value, req.body?.expiresAt);
  if (!v.ok) { res.status(400).json({ error: v.error }); return; }
  const row = await create(AS.asset, { kind: hit.kind, value: hit.value, label: clean(req.body?.label, 80), expiresAt: v.expiresAt, approvedBy: hit.approvedBy, approvedById: 0, at: hit.at || new Date().toISOString(), editedBy: a.name, editedFrom: id });
  await create(AS.asset, { revokes: id, by: a.name, at: new Date().toISOString(), reason: "edited" });
  await create(AS.asset, { removes: id, by: a.name, at: new Date().toISOString() });
  await audit(a.name, "scope.edit", { id, newId: row.id, kind: hit.kind });
  res.json({ ok: true, id: row.id });
}));
/** Withdraw several at once (stops use immediately). */
router.post("/assurance/assets/withdraw", guard(async (req, res) => {
  const a = await need(req, res, "configure"); if (!a) return;
  const ids: number[] = (Array.isArray(req.body?.ids) ? req.body.ids : []).map(idOf).filter(Boolean).slice(0, 500);
  if (!ids.length) { res.status(400).json({ error: "Select at least one item." }); return; }
  const list = await assets(); let done = 0;
  for (const id of ids) { const hit = list.find((x) => x.id === id); if (!hit || hit.revoked) continue; await create(AS.asset, { revokes: id, by: a.name, at: new Date().toISOString() }); done += 1; }
  await audit(a.name, "scope.revoke_many", { count: done });
  res.json({ withdrawn: done });
}));
/** Remove a WITHDRAWN item from the table. The approval history stays in the audit trail; an active item must be withdrawn first. */
router.post("/assurance/assets/:id/remove", guard(async (req, res) => {
  const a = await need(req, res, "configure"); if (!a) return;
  const id = idOf(req.params.id); const hit = (await assets()).find((x) => x.id === id);
  if (!hit) { res.status(404).json({ error: "Not found" }); return; }
  if (!hit.revoked) { res.status(409).json({ error: "Withdraw it first, then remove it." }); return; }
  await create(AS.asset, { removes: id, by: a.name, at: new Date().toISOString() });
  await audit(a.name, "scope.remove", { id, kind: hit.kind });
  res.json({ ok: true });
}));

router.get("/assurance/settings", guard(async (req, res) => {
  const a = await need(req, res, "view"); if (!a) return;
  res.json({ settings: await settings(), canEdit: can(a.profile, "configure") });
}));
router.post("/assurance/settings", guard(async (req, res) => {
  const a = await need(req, res, "configure"); if (!a) return;
  const cur = await settings();
  const next = sanitizeSettings(req.body, cur);
  // Turning production approval OFF is a sensitive change: only Admin and above.
  if (cur.productionNeedsApproval && !next.productionNeedsApproval && !can(a.profile, "integrations")) { res.status(403).json({ error: "Only an Admin can switch production approval off." }); return; }
  await create(AS.setting, { ...next, by: a.name, at: new Date().toISOString() });
  await audit(a.name, "settings.change", { from: cur, to: next });
  res.json({ settings: next });
}));

router.get("/assurance/grants", guard(async (req, res) => {
  const a = await need(req, res, "users"); if (!a) return;
  const newest = new Map<number, { profile: string; at: string; by: string }>();
  for (const r of (await records(AS.grant)).sort((x, y) => x.id - y.id)) newest.set(Number(r.payload.memberId), { profile: clean(r.payload.profile), at: clean(r.payload.at), by: clean(r.payload.by) });
  const members = (await records("team-member")).filter((m) => clean(m.payload.role) === "member").map((m) => ({ id: m.id, name: clean(m.payload.name) || clean(m.payload.email), email: clean(m.payload.email), granted: newest.get(m.id)?.profile || "" }));
  res.json({ members, profiles: GRANTABLE.map((p) => ({ id: p, label: PROFILE_LABEL[p] })) });
}));
router.post("/assurance/grants", guard(async (req, res) => {
  const a = await need(req, res, "users"); if (!a) return;
  const memberId = idOf(req.body?.memberId); const profile = clean(req.body?.profile);
  const target = (await records("team-member")).find((m) => m.id === memberId);
  if (!target || clean(target.payload.role) !== "member") { res.status(400).json({ error: "Choose a NOC member." }); return; }
  if (profile && !GRANTABLE.includes(profile as never)) { res.status(400).json({ error: "Unknown profile." }); return; }
  await create(AS.grant, { memberId, profile, by: a.name, at: new Date().toISOString() }); // empty profile = remove the grant
  await audit(a.name, profile ? "access.grant" : "access.remove", { memberId, profile });
  res.json({ ok: true });
}));

router.get("/assurance/audit", guard(async (req, res) => {
  const a = await need(req, res, "view"); if (!a) return;
  if (!can(a.profile, "investigate") && !can(a.profile, "configure")) { res.status(403).json({ error: "Your role does not allow this action." }); return; }
  res.json(await auditList(200));
}));

export default router;
