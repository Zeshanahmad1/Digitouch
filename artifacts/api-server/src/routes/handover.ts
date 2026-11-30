/**
 * Shift handover sign-off (the "Shift handover" page).
 *   GET  /handover?box=received|sent|all   list
 *   POST /handover                          { toId, summary }  hand over: in-app alert + e-mail to the colleague
 *   POST /handover/:id/ack                  the colleague acknowledges
 *   POST /handover/delete                   { ids }  acknowledged ones (management: any)
 * Rules live in ../lib/handover-sign.ts. Stored in the records store as entity "handover".
 */
import { Router, type IRouter, type Request, type Response } from "express";
import { create, one, records, remove, update, type Stored } from "./operation";
import { notifyMember } from "../lib/noc-engine";
import { sendSupportAlertEmail } from "../lib/support-inbox";
import { logger } from "../lib/logger";
import { BOXES, HANDOVER_ENTITY, acknowledge, canDelete, isManagement, parseHandover, snapshotOf, visible } from "../lib/handover-sign";
import type { Box, HandoverData } from "../lib/handover-sign";
import { orgSettings } from "./org-settings";

const router: IRouter = Router();
const clean = (v: unknown): string => String(v ?? "").trim();
const me = (req: Request): Stored | undefined => (req as Request & { member?: Stored }).member;
const role = (req: Request): string => clean(me(req)?.payload.role);
function team(req: Request, res: Response): Stored | null {
  const m = me(req);
  if (!m || !role(req) || role(req) === "read_only_member") { res.status(403).json({ error: "Forbidden" }); return null; }
  return m;
}
const idParam = (v: string | string[] | undefined): number => { const n = Number(Array.isArray(v) ? v[0] : v); return Number.isInteger(n) && n > 0 ? n : 0; };
const view = (r: Stored) => ({ id: r.id, ...(r.payload as unknown as HandoverData) });

router.get("/handover", async (req, res): Promise<void> => {
  const m = team(req, res); if (!m) return;
  const box: Box = (BOXES as readonly string[]).includes(clean(req.query.box)) ? (clean(req.query.box) as Box) : "received";
  const rows = (await records(HANDOVER_ENTITY)).filter((r) => visible(r.payload as unknown as HandoverData, box, m.id, isManagement(role(req))));
  res.set("Cache-Control", "no-store").json(rows.sort((a, b) => b.id - a.id).slice(0, 200).map(view));
});

router.post("/handover", async (req, res): Promise<void> => {
  const m = team(req, res); if (!m) return;
  const parsed = parseHandover(req.body);
  if (!parsed.ok) { res.status(400).json({ error: parsed.error }); return; }
  if (parsed.toId === m.id) { res.status(400).json({ error: "Choose a colleague, not yourself." }); return; }
  const to = await one("team-member", parsed.toId);
  if (!to || clean(to.payload.role) === "read_only_member") { res.status(404).json({ error: "That colleague was not found." }); return; }
  const fromName = clean(m.payload.name) || clean(m.payload.email) || "A colleague";
  const toName = clean(to.payload.name) || clean(to.payload.email) || "Colleague";
  const now = new Date();
  const tickets = await records("ticket");
  const data: HandoverData = { fromId: m.id, fromName, toId: to.id, toName, summary: parsed.summary, status: "pending", createdAt: now.toISOString(), ackAt: "", snapshot: snapshotOf(tickets.map((t) => t.payload), now) };
  const item = await create(HANDOVER_ENTITY, data as unknown as Record<string, unknown>);
  await notifyMember(to.id, `Shift handover from ${fromName}`, parsed.summary.slice(0, 140), "/handover").catch((err) => logger.error({ err }, "handover alert failed"));
  let emailed = false;
  const address = clean(to.payload.email);
  if (address) {
    try {
      const r = await sendSupportAlertEmail({ to: [address], subject: `Shift handover from ${fromName}`, text: `${fromName} handed their shift to you.\n\n${parsed.summary}\n\nOpen Shift handover in the app and press Acknowledge.`, fromName: (await orgSettings()).companyName });
      emailed = Boolean(r.ok);
    } catch (err) { logger.error({ err }, "handover e-mail failed"); }
  }
  res.status(201).json({ ...view(item), emailed });
});

router.post("/handover/:id/ack", async (req, res): Promise<void> => {
  const m = team(req, res); if (!m) return;
  const rec = await one(HANDOVER_ENTITY, idParam(req.params.id));
  if (!rec) { res.status(404).json({ error: "Not found" }); return; }
  try {
    const next = acknowledge(rec.payload as unknown as HandoverData, m.id, new Date());
    const saved = await update(HANDOVER_ENTITY, rec.id, next as unknown as Record<string, unknown>);
    res.json(saved ? view(saved) : { ok: true });
  } catch (err) { res.status(403).json({ error: err instanceof Error ? err.message : "Not allowed." }); }
});

router.post("/handover/delete", async (req, res): Promise<void> => {
  const m = team(req, res); if (!m) return;
  const ids = (Array.isArray(req.body?.ids) ? req.body.ids : []).map(Number).filter((n: number) => Number.isInteger(n) && n > 0).slice(0, 200);
  let deleted = 0;
  for (const id of ids) {
    const rec = await one(HANDOVER_ENTITY, id);
    if (rec && canDelete(rec.payload as unknown as HandoverData, m.id, isManagement(role(req))) && (await remove(HANDOVER_ENTITY, id))) deleted++;
  }
  res.json({ deleted });
});

export default router;
