/**
 * Runbooks that fit an incident (read-only). Used by the War Room to show the steps next to the room.
 *   GET /runbook-suggest?text=...   up to 3 runbooks whose keywords appear in the text
 * Same viewers as the War Room. Ticking a step is an ordinary War Room post (no new data is stored here).
 */
import { Router, type IRouter } from "express";
import { type Stored } from "./operation";
import { canView } from "../lib/war-room";
import { loadRunbooks } from "../lib/playbook-store";
import { matchByText } from "../lib/runbooks-carrier";

const router: IRouter = Router();

router.get("/runbook-suggest", async (req, res) => {
  const m = (req as typeof req & { member?: Stored }).member;
  const raw = String(m?.payload.role ?? "member") || "member";
  if (!m || !(canView(raw) || m.payload.nocLevel)) { res.status(404).json({ error: "Not found" }); return; }
  const text = String(Array.isArray(req.query.text) ? req.query.text[0] : req.query.text ?? "").slice(0, 3000);
  const list = matchByText(await loadRunbooks(), text, 3);
  res.set("Cache-Control", "no-store");
  res.json({ runbooks: list.map((r) => ({ id: r.id, title: r.title, notes: r.notes ?? "", steps: r.steps })) });
});

export default router;
