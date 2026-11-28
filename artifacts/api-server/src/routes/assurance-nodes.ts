/**
 * Android SIM test nodes: management API for people (signed in). Devices use routes/assurance-node-agent.ts.
 *   GET  /assurance/nodes                  list with online/offline, battery, signal, SIMs, health   view
 *   POST /assurance/nodes                  register a node; returns a ONE-TIME enrollment code        configure
 *   POST /assurance/nodes/:id/edit         new revision of name, SIMs, heartbeat interval             configure
 *   POST /assurance/nodes/:id/code         new enrollment code (revokes the old device key)           configure
 *   POST /assurance/nodes/:id/disable | enable                                                        configure
 *   GET  /assurance/nodes/:id/evidence     recent events the node reported                            investigate
 * Append-only: registration, enrollment, state changes, heartbeats (throttled) and evidence are rows; nothing is edited or deleted.
 */
import { Router, type IRouter, type Request, type Response } from "express";
import { create, records } from "./operation";
import { audit, clean, idOf, need } from "./assurance-core";
import { AS } from "./assurance-core";
import { CODE_TTL_MS, hashCode, healthFlags, newEnrollmentCode, presence, sanitizeHeartbeat, validateNode, type Heartbeat, type NodeInput } from "../lib/assurance-node";
import { can } from "../lib/assurance";
import { logger } from "../lib/logger";

export const NODE_LOG = "assurance-node-log";
export const NODE_EVT = "assurance-node-evt";
export const NODE_TASK = "assurance-node-task";

type Row = { id: number; payload: Record<string, unknown> };
const num = (v: unknown) => Number(v) || 0;
const byId = (a: Row, b: Row) => a.id - b.id;

/** The latest heartbeat of every node, kept in memory (fast "online" checks) and written to the record store at most every 10 minutes. */
export const lastBeat = new Map<number, Heartbeat>();
const lastPersisted = new Map<number, number>();
export async function recordHeartbeat(nodeId: number, hb: Heartbeat, ignored: number): Promise<void> {
  lastBeat.set(nodeId, hb);
  const prev = lastPersisted.get(nodeId) ?? 0; const flags = healthFlags(hb).length > 0;
  if (Date.now() - prev < 10 * 60_000 && !flags) return;
  lastPersisted.set(nodeId, Date.now());
  await create(NODE_LOG, { nodeId, type: "heartbeat", at: hb.at, hb, ignored });
}

export type NodeView = {
  id: number; input: NodeInput; createdBy: string; at: string; enrolled: boolean; publicKey: string; enabled: boolean; codePending: boolean; codeExpiresAt: string;
  lastSeen: string; hb: Heartbeat | null; presence: ReturnType<typeof presence>; flags: string[]; ignored: number; device: string;
};
export async function loadNodes(now = Date.now()): Promise<NodeView[]> {
  const [nodes, log] = await Promise.all([records(AS.node), records(NODE_LOG)]);
  const latest = new Map<number, Row>();
  for (const r of [...nodes].sort(byId)) latest.set(num(r.payload.revisionOf) || r.id, r);
  const logs = new Map<number, Row[]>();
  for (const l of [...log].sort(byId)) (logs.get(num(l.payload.nodeId)) ?? logs.set(num(l.payload.nodeId), []).get(num(l.payload.nodeId))!).push(l);
  return nodes.filter((r) => !r.payload.revisionOf).sort(byId).map((root) => {
    const input = latest.get(root.id)!.payload as unknown as NodeInput; const ls = logs.get(root.id) ?? [];
    const last = (t: string) => [...ls].reverse().find((l) => l.payload.type === t);
    const enrolled = last("enrolled"); const revoked = last("revoked"); const key = enrolled && (!revoked || revoked.id < enrolled.id) ? clean(enrolled.payload.publicKey, 400) : "";
    const code = last("code_issued"); const codeUsed = code && enrolled && enrolled.id > code.id;
    const dis = last("disabled"), en = last("enabled");
    const persistedHb = last("heartbeat"); const hb = lastBeat.get(root.id) ?? ((persistedHb?.payload.hb as Heartbeat | undefined) ?? null);
    return {
      id: root.id, input, createdBy: clean(root.payload.createdBy), at: clean(root.payload.at), enrolled: Boolean(key), publicKey: key,
      enabled: !dis || Boolean(en && en.id > dis.id), codePending: Boolean(code && !codeUsed && clean(code.payload.expiresAt) > new Date(now).toISOString()),
      codeExpiresAt: clean(code?.payload.expiresAt), lastSeen: hb?.at ?? "", hb, presence: presence(hb?.at, input.heartbeatSeconds, now), flags: healthFlags(hb), ignored: num(persistedHb?.payload.ignored),
      device: hb ? [hb.model, hb.osVersion && `Android ${hb.osVersion}`, hb.appVersion && `agent ${hb.appVersion}`].filter(Boolean).join(" · ") : "",
    };
  });
}

const router: IRouter = Router();
const guard = (fn: (req: Request, res: Response) => Promise<void>) => (req: Request, res: Response): void => {
  fn(req, res).catch((err) => { logger.error({ err }, "Messaging Assurance node request failed"); if (!res.headersSent) res.status(500).json({ error: "Something went wrong. Nothing was lost; please try again." }); });
};
const mask = (v: string) => (v.length > 6 ? `${v.slice(0, 3)}***${v.slice(-2)}` : v);
const issueCode = async (nodeId: number, by: string) => {
  const code = newEnrollmentCode(); const expiresAt = new Date(Date.now() + CODE_TTL_MS).toISOString();
  await create(NODE_LOG, { nodeId, type: "code_issued", codeHash: hashCode(code), expiresAt, by, at: new Date().toISOString() });
  return { code, expiresAt };
};

router.get("/assurance/nodes", guard(async (req, res) => {
  const a = await need(req, res, "view"); if (!a) return;
  const full = can(a.profile, "investigate") || can(a.profile, "configure");
  const list = await loadNodes();
  res.json({ canManage: can(a.profile, "configure"), canSeeEvidence: can(a.profile, "investigate"), nodes: list.map((n) => ({
    id: n.id, name: n.input.name, country: n.input.country, operator: n.input.operator, heartbeatSeconds: n.input.heartbeatSeconds, enrolled: n.enrolled, enabled: n.enabled, codePending: n.codePending, codeExpiresAt: n.codeExpiresAt,
    presence: n.enabled ? n.presence : "disabled", lastSeen: n.lastSeen, battery: n.hb?.battery ?? null, charging: n.hb?.charging ?? null, signalDbm: n.hb?.signalDbm ?? null, network: n.hb?.network ?? "", device: n.device,
    flags: n.flags, errors: n.hb?.errors ?? [], ignored: n.ignored, sims: n.input.sims.map((s) => ({ ...s, msisdn: full ? s.msisdn : mask(s.msisdn), live: n.hb?.sims.find((x) => x.slot === s.slot) ?? null })),
  })) });
}));

router.post("/assurance/nodes", guard(async (req, res) => {
  const a = await need(req, res, "configure"); if (!a) return;
  const v = validateNode(req.body);
  if (!v.ok) { res.status(400).json({ error: v.error }); return; }
  const taken = new Set((await loadNodes()).flatMap((n) => n.input.sims.map((s) => s.msisdn)));
  const dup = v.value.sims.find((s) => taken.has(s.msisdn));
  if (dup) { res.status(409).json({ error: "A node already uses the number ending " + dup.msisdn.slice(-3) + "." }); return; }
  const row = await create(AS.node, { ...v.value, createdBy: a.name, createdById: a.id, at: new Date().toISOString() });
  const c = await issueCode(row.id, a.name);
  await audit(a.name, "node.create", { id: row.id, sims: v.value.sims.length });
  res.status(201).json({ id: row.id, enrollmentCode: c.code, expiresAt: c.expiresAt });
}));

router.post("/assurance/nodes/:id/edit", guard(async (req, res) => {
  const a = await need(req, res, "configure"); if (!a) return;
  const n = (await loadNodes()).find((x) => x.id === idOf(req.params.id));
  if (!n) { res.status(404).json({ error: "Not found" }); return; }
  const v = validateNode(req.body);
  if (!v.ok) { res.status(400).json({ error: v.error }); return; }
  const others = new Set((await loadNodes()).filter((x) => x.id !== n.id).flatMap((x) => x.input.sims.map((s) => s.msisdn)));
  if (v.value.sims.some((s) => others.has(s.msisdn))) { res.status(409).json({ error: "Another node already uses one of these numbers." }); return; }
  await create(AS.node, { ...v.value, revisionOf: n.id, by: a.name, at: new Date().toISOString() });
  await audit(a.name, "node.edit", { id: n.id });
  res.json({ ok: true });
}));

router.post("/assurance/nodes/:id/code", guard(async (req, res) => {
  const a = await need(req, res, "configure"); if (!a) return;
  const n = (await loadNodes()).find((x) => x.id === idOf(req.params.id));
  if (!n) { res.status(404).json({ error: "Not found" }); return; }
  if (n.enrolled) await create(NODE_LOG, { nodeId: n.id, type: "revoked", by: a.name, at: new Date().toISOString() }); // the old device key stops working now
  lastBeat.delete(n.id);
  const c = await issueCode(n.id, a.name);
  await audit(a.name, "node.recode", { id: n.id, revoked: n.enrolled });
  res.json({ enrollmentCode: c.code, expiresAt: c.expiresAt });
}));

for (const [verb, type] of [["disable", "disabled"], ["enable", "enabled"]] as const) {
  router.post(`/assurance/nodes/:id/${verb}`, guard(async (req, res) => {
    const a = await need(req, res, "configure"); if (!a) return;
    const n = (await loadNodes()).find((x) => x.id === idOf(req.params.id));
    if (!n) { res.status(404).json({ error: "Not found" }); return; }
    if (n.enabled === (verb === "enable")) { res.status(409).json({ error: `Already ${verb}d.` }); return; }
    await create(NODE_LOG, { nodeId: n.id, type, by: a.name, at: new Date().toISOString() });
    await audit(a.name, `node.${verb}`, { id: n.id });
    res.json({ ok: true });
  }));
}

router.get("/assurance/nodes/:id/evidence", guard(async (req, res) => {
  const a = await need(req, res, "investigate"); if (!a) return;
  const id = idOf(req.params.id);
  const ev = (await records(NODE_EVT)).filter((e) => num(e.payload.nodeId) === id).sort((x, y) => y.id - x.id).slice(0, 100);
  res.json({ events: ev.map((e) => ({ id: e.id, kind: clean(e.payload.kind), correlationId: clean(e.payload.correlationId), from: clean(e.payload.from), slot: num(e.payload.slot), receivedAt: clean(e.payload.receivedAt), snippet: clean(e.payload.snippet, 160), senderMismatch: e.payload.senderMismatch === true, taskId: clean(e.payload.taskId), ok: e.payload.ok === true, error: clean(e.payload.error) })) });
}));

export default router;
