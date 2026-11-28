/**
 * Android SIM test nodes: the device API (no sign-in; every request is authenticated by the device's own signature).
 *   POST /v1/assurance/node/enroll      one-time enrollment code + the device's PUBLIC key
 *   POST /v1/assurance/node/heartbeat   battery, signal, SIM and error status
 *   GET  /v1/assurance/node/tasks       what to expect and what to send
 *   POST /v1/assurance/node/events      received test messages and task results
 * Signed headers: x-node-id, x-node-ts, x-node-nonce, x-node-signature (Ed25519 over: id, ts, nonce, SHA-256 of the exact body).
 * Privacy: a message is stored only if it carries one of OUR test reference codes AND was sent to one of this node's own SIM numbers.
 * Everything else is counted and discarded without being stored.
 */
import { Router, type IRouter, type Request, type Response } from "express";
import { create, records } from "./operation";
import { AS, assets, clean } from "./assurance-core";
import { NODE_EVT, NODE_LOG, NODE_TASK, loadNodes, recordHeartbeat, type NodeView } from "./assurance-nodes";
import { applyReceipts, snapshot, writeTestEvent } from "./assurance-engine";
import { NonceCache, RateWindow, canonical, hashCode, ownsNumber, parseEvents, publicKeyFrom, referenceIn, sanitizeHeartbeat, senderCheck, simForNumber, snippet, timestampOk, verifySignature, type Expect, type SendTask } from "../lib/assurance-node";
import { strike } from "../lib/ip-guard";
import { logger } from "../lib/logger";

export const publicAssuranceNodeRouter: IRouter = Router();
const nonces = new NonceCache(); const perNode = new RateWindow(180); const enrollRate = new RateWindow(10); const ignoredCount = new Map<number, number>();
const raw = (req: Request) => (req as Request & { rawBody?: string }).rawBody ?? "";
const h = (req: Request, k: string) => String(req.headers[k] ?? "");

/** Verifies the signed request. Sends the refusal itself and returns null, or returns the node. */
async function authNode(req: Request, res: Response): Promise<NodeView | null> {
  const id = Number(h(req, "x-node-id")); const ts = h(req, "x-node-ts"); const nonce = h(req, "x-node-nonce"); const sig = h(req, "x-node-signature");
  const refuse = (code: number, msg: string) => { if (code === 401) strike(req, "bad-token"); res.status(code).json({ error: msg }); return null; };
  if (!Number.isInteger(id) || id <= 0 || !ts || nonce.length < 8 || nonce.length > 64 || !sig) return refuse(401, "Unauthorized");
  if (!perNode.hit(String(id))) return refuse(429, "Too many requests");
  if (!timestampOk(ts)) return refuse(401, "Unauthorized (check the device clock)");
  const node = (await loadNodes()).find((n) => n.id === id);
  if (!node || !node.enrolled || !node.enabled) return refuse(401, "Unauthorized");
  if (!verifySignature(node.publicKey, canonical(id, ts, nonce, raw(req)), sig)) return refuse(401, "Unauthorized");
  if (!nonces.take(`${id}:${nonce}`)) return refuse(401, "Unauthorized (repeated request)");
  return node;
}

publicAssuranceNodeRouter.post("/v1/assurance/node/enroll", async (req, res): Promise<void> => {
  try {
    if (!enrollRate.hit(String(req.ip ?? "unknown"))) { res.status(429).json({ error: "Too many requests" }); return; }
    const code = clean(req.body?.code, 60); const key = clean(req.body?.publicKey, 400);
    if (!code || !publicKeyFrom(key)) { res.status(400).json({ error: "An enrollment code and an Ed25519 public key (base64) are required." }); return; }
    const want = hashCode(code); const now = new Date().toISOString();
    const log = [...(await records(NODE_LOG))].sort((a, b) => a.id - b.id);
    const issued = [...log].reverse().find((l) => l.payload.type === "code_issued" && l.payload.codeHash === want);
    const nodeId = Number(issued?.payload.nodeId);
    // The code works once: it must be the newest code of its node, unexpired, and not followed by an enrollment.
    const newest = issued && [...log].reverse().find((l) => Number(l.payload.nodeId) === nodeId && l.payload.type === "code_issued");
    const used = issued && log.some((l) => Number(l.payload.nodeId) === nodeId && l.payload.type === "enrolled" && l.id > issued.id);
    if (!issued || newest?.id !== issued.id || used || clean(issued.payload.expiresAt) < now) { strike(req, "bad-token"); res.status(401).json({ error: "The enrollment code is not valid (wrong, used or expired)." }); return; }
    const d = (req.body?.device && typeof req.body.device === "object" ? req.body.device : {}) as Record<string, unknown>;
    await create(NODE_LOG, { nodeId, type: "enrolled", publicKey: key, device: { model: clean(d.model, 60), os: clean(d.os, 30), appVersion: clean(d.appVersion, 20) }, at: now });
    const node = (await loadNodes()).find((n) => n.id === nodeId);
    res.status(201).json({ nodeId, heartbeatSeconds: node?.input.heartbeatSeconds ?? 60, serverTime: now });
  } catch (err) { logger.error({ err }, "Node enrollment failed"); res.status(500).json({ error: "Could not enroll." }); }
});

publicAssuranceNodeRouter.post("/v1/assurance/node/heartbeat", async (req, res): Promise<void> => {
  try {
    const node = await authNode(req, res); if (!node) return;
    await recordHeartbeat(node.id, sanitizeHeartbeat(req.body), ignoredCount.get(node.id) ?? 0);
    res.json({ ok: true, serverTime: new Date().toISOString(), heartbeatSeconds: node.input.heartbeatSeconds });
  } catch (err) { logger.error({ err }, "Node heartbeat failed"); res.status(500).json({ error: "Could not store the heartbeat." }); }
});

publicAssuranceNodeRouter.get("/v1/assurance/node/tasks", async (req, res): Promise<void> => {
  try {
    const node = await authNode(req, res); if (!node) return;
    const now = new Date().toISOString();
    const [tasks, evts, snap] = await Promise.all([records(NODE_TASK), records(NODE_EVT), snapshot()]);
    const done = new Set(evts.filter((e) => Number(e.payload.nodeId) === node.id && e.payload.kind === "task_result").map((e) => clean(e.payload.taskId)));
    const send: SendTask[] = tasks.filter((t) => Number(t.payload.nodeId) === node.id && !done.has(clean(t.payload.taskId)) && clean(t.payload.expiresAt) > now)
      .sort((a, b) => a.id - b.id).slice(0, 20).map((t) => ({ taskId: clean(t.payload.taskId), to: clean(t.payload.to, 30), text: clean(t.payload.text, 320), correlationId: clean(t.payload.correlationId), expiresAt: clean(t.payload.expiresAt) }));
    const campaigns = new Map(snap.campaigns.map((c) => [c.id, c]));
    const since = Date.now() - 24 * 3600_000;
    const expect: Expect[] = snap.tests.filter((t) => t.channel === "sms" && ["pending", "running", "delayed", "inconclusive"].includes(t.d.status) && Date.parse(t.createdAt) > since && ownsNumber(node.input.sims, t.target))
      .slice(-100).map((t) => ({ correlationId: t.correlationId, target: t.target, senderId: campaigns.get(t.campaignId)?.input.senderId ?? "", since: t.createdAt }));
    res.json({ send, expect, serverTime: now });
  } catch (err) { logger.error({ err }, "Node tasks failed"); res.status(500).json({ error: "Could not load tasks." }); }
});

publicAssuranceNodeRouter.post("/v1/assurance/node/events", async (req, res): Promise<void> => {
  try {
    const node = await authNode(req, res); if (!node) return;
    const events = parseEvents(req.body);
    const [seenRows, tests, tasks, snap] = await Promise.all([records(NODE_EVT), records(AS.test), records(NODE_TASK), snapshot()]);
    const seen = new Set(seenRows.filter((e) => Number(e.payload.nodeId) === node.id).map((e) => clean(e.payload.eventId)));
    const testByRef = new Map(tests.map((t) => [clean(t.payload.correlationId), t]));
    const taskById = new Map(tasks.filter((t) => Number(t.payload.nodeId) === node.id).map((t) => [clean(t.payload.taskId), t]));
    const campaigns = new Map(snap.campaigns.map((c) => [c.id, c]));
    const out = { stored: 0, duplicates: 0, dropped: 0 };
    for (const e of events) {
      if (seen.has(e.eventId)) { out.duplicates += 1; continue; }
      if (e.kind === "sms_in") {
        const ref = referenceIn(e.text); const t = ref ? testByRef.get(ref) : undefined;
        // Not one of our test messages, or not for this node's own SIM: counted, never stored.
        if (!ref || !t || clean(t.payload.channel) !== "sms" || !ownsNumber(node.input.sims, clean(t.payload.target))) { out.dropped += 1; ignoredCount.set(node.id, (ignoredCount.get(node.id) ?? 0) + 1); continue; }
        const camp = campaigns.get(Number(t.payload.campaignId)); const chk = senderCheck(camp?.input.senderId ?? "", e.from);
        const sim = simForNumber(node.input.sims, clean(t.payload.target));
        await create(NODE_EVT, { nodeId: node.id, eventId: e.eventId, kind: "sms_in", correlationId: ref, testRowId: t.id, from: e.from, slot: sim?.slot ?? e.slot, receivedAt: e.receivedAt, snippet: snippet(e.text), senderMismatch: !chk.ok, at: new Date().toISOString() });
        seen.add(e.eventId); out.stored += 1;
        await applyReceipts([{ key: ref, keyKind: "correlationId", receipt: "delivered", at: e.receivedAt, detail: `Received on node "${node.input.name}" (SIM ${sim?.slot ?? e.slot}${sim?.operator ? `, ${sim.operator}` : ""}) from "${e.from}"${chk.ok ? "" : `; ${chk.note}`}` }]);
      } else {
        const task = taskById.get(e.taskId);
        if (!task) { out.dropped += 1; continue; }
        await create(NODE_EVT, { nodeId: node.id, eventId: e.eventId, kind: "task_result", taskId: e.taskId, ok: e.ok, error: e.error, testRowId: Number(task.payload.testRowId), receivedAt: e.receivedAt, at: new Date().toISOString() });
        seen.add(e.eventId); out.stored += 1;
        const testRowId = Number(task.payload.testRowId);
        if (testRowId) await writeTestEvent(testRowId, e.ok ? { type: "status", status: "running", detail: `Sent from node "${node.input.name}". Waiting for the receiving side to confirm.`, providerRef: e.taskId } : { type: "status", status: "failed", detail: `Node could not send: ${e.error || "unknown error"}`, submission: true });
      }
    }
    res.json(out);
  } catch (err) { logger.error({ err }, "Node events failed"); res.status(500).json({ error: "Could not store the events." }); }
});
