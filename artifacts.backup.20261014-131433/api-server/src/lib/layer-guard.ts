import type { Request, Response } from "express";
import { mayActInLayer } from "./layer-lock";

/** For routes that need a promoted Cloud Administrator session: replies 403 and returns false when the lock is on and the session is not promoted. */
export function requireLayer(req: Request, res: Response, what: string): boolean {
  const member = (req as Request & { member?: { payload: Record<string, unknown> } }).member;
  if (mayActInLayer(member?.payload.layerElevatedUntil, Date.now(), process.env.CLOUD_LAYER_LOCK)) return true;
  res.status(403).json({ error: `Promote your Cloud Administrator session to ${what}.`, code: "LAYER_LOCKED" });
  return false;
}
