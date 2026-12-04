/** POST /web-search { query, offset?, mode? } -> { query, answer, sources[], mode, model, searchQueries }. */
import { Router, type IRouter, type Request } from "express";
import type { Stored } from "./operation";
import { askWeb, cleanQuery, geminiSearchEnabled, webSearchEnabled, webSearchMode, webSearchModel } from "../lib/web-search";
import { makeLimiter } from "../lib/assistant";

const router: IRouter = Router();
const allowed = makeLimiter(15, 60_000);
const memberOf = (req: Request) => (req as Request & { member?: Stored }).member;

router.get("/web-search/status", (req, res) => {
  if (!memberOf(req)) return void res.status(401).json({ error: "Sign in required." });
  res.json({
    enabled: webSearchEnabled(),
    mode: webSearchMode(),
    geminiEnabled: geminiSearchEnabled(),
    model: geminiSearchEnabled() ? webSearchModel() : "wikipedia-ddg",
  });
});

router.post("/web-search", async (req, res) => {
  const m = memberOf(req);
  if (!m) return void res.status(401).json({ error: "Sign in required." });
  const body = (req.body ?? {}) as { query?: unknown; offset?: unknown; mode?: unknown };
  const query = cleanQuery(body.query);
  if (query.length < 3) return void res.status(400).json({ error: "Type at least 3 characters." });
  if (!allowed(m.id)) return void res.status(429).json({ error: "Too many searches. Wait a minute." });
  const offset = Math.max(0, Math.min(9, Number(body.offset) || 0));
  const rawMode = String(body.mode ?? "auto").toLowerCase();
  const mode = rawMode === "gemini" || rawMode === "free" ? rawMode : "auto";
  const out = mode === "auto" ? await askWeb(query, offset) : await askWeb(query, offset, 28_000, mode);
  if ("error" in out) return void res.status(out.status).json({ error: out.error });
  res.json({ query, ...out });
});

export default router;
