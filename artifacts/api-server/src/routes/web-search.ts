/** POST /web-search { query } -> { answer, sources[] }. Any signed-in member. 10 searches a minute each. */
import { Router, type IRouter, type Request } from "express";
import type { Stored } from "./operation";
import { askWeb, cleanQuery, webSearchEnabled, webSearchMode } from "../lib/web-search";
import { makeLimiter } from "../lib/assistant";

const router: IRouter = Router();
const allowed = makeLimiter(10, 60_000);
const memberOf = (req: Request) => (req as Request & { member?: Stored }).member;

router.get("/web-search/status", (req, res) => {
  if (!memberOf(req)) return void res.status(401).json({ error: "Sign in required." });
  res.json({ enabled: webSearchEnabled(), mode: webSearchMode() });
});

router.post("/web-search", async (req, res) => {
  const m = memberOf(req);
  if (!m) return void res.status(401).json({ error: "Sign in required." });
  const query = cleanQuery((req.body as { query?: unknown })?.query);
  if (query.length < 3) return void res.status(400).json({ error: "Type at least 3 characters." });
  if (!allowed(m.id)) return void res.status(429).json({ error: "Too many searches. Wait a minute." });
  const offset = Math.max(0, Math.min(9, Number((req.body as { offset?: unknown })?.offset) || 0));
  const out = await askWeb(query, offset);
  if ("error" in out) return void res.status(out.status).json({ error: out.error });
  res.json({ query, ...out });
});

export default router;
