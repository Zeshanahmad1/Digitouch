/**
 * Support Hub: customer feedback (CSAT), the knowledge base and the public status page.
 *
 *  Public (no sign-in, rate-limited):
 *    GET /api/public/status                    node names, places and states for nodes marked "show on status page" + the current notice
 *    GET /api/public/kb?q=                     published articles
 *    GET /api/public/kb/:id                    one published article
 *  Signed in (NOC desk; the CEO may read):
 *    GET    /support-hub/overview              CSAT summary (everyone: own; Admin and above and the CEO: all + per agent), articles, status notice
 *    POST   /support-hub/articles              any desk member writes a draft; Admin and above can publish
 *    PATCH|DELETE /support-hub/articles/:id    Admin and above; an agent may change or delete their OWN drafts
 *    POST|DELETE /support-hub/notice           Admin and above: set / clear the notice on the public status page
 * Ratings themselves are given by customers from their private tracking link (see complaints.ts).
 */
import { Router, type IRouter, type Request, type Response } from "express";
import { deleteRow, getRow, insertRow, rows, saveRow, type Payload, type Row } from "../lib/noc-engine";
import { isExecutiveViewer, roleRank } from "../lib/roles";
import { byAgent, summarize, type Rated } from "../lib/csat";
import { searchArticles, validateArticle, type Article } from "../lib/kb";
import { overallStatus, publicStatusOf, validateNotice, type PublicNode } from "../lib/status-page";
import { requireDesk } from "./ops-center";
import { requireView } from "./playbook";
import { activity, type Stored } from "./operation";

export const publicSupportHubRouter: IRouter = Router();
const router: IRouter = Router();
const TICKET = "complaint-ticket", ARTICLE = "kb-article", NOTICE = "status-notice", NODE = "gateway-node";
const clean = (v: unknown) => String(v ?? "").trim();
const asId = (v: unknown) => { const n = Number(Array.isArray(v) ? v[0] : v); return Number.isInteger(n) && n > 0 ? n : 0; };
const memberOf = (req: Request) => (req as Request & { member?: Stored }).member;
const roleOf = (req: Request) => clean(memberOf(req)?.payload.role) || "member";
const nameOf = (req: Request) => clean(memberOf(req)?.payload.name) || "User";
const isStaff = (req: Request) => roleRank(roleOf(req)) >= 1;
const notFound = (res: Response) => { res.status(404).json({ error: "Not found" }); return false as const; };

/* --------------------------- public: rate limit + cache --------------------------- */
const hits = new Map<string, number[]>();
function limited(key: string, max: number): boolean {
  const now = Date.now();
  const list = (hits.get(key) ?? []).filter((t) => now - t < 60_000);
  list.push(now);
  hits.set(key, list);
  if (hits.size > 5000) hits.clear();
  return list.length > max;
}
let statusCache: { at: number; body: unknown } | null = null;

async function latestNotice() {
  const all = (await rows(NOTICE)).filter((r) => r.payload.active === true);
  return all[0] ?? null;
}

publicSupportHubRouter.get("/public/status", async (req, res): Promise<void> => {
  if (limited(`status:${req.ip}`, 60)) { res.status(429).json({ error: "Too many requests." }); return; }
  if (!statusCache || Date.now() - statusCache.at > 15_000) {
    const [nodes, notice] = await Promise.all([rows(NODE), latestNotice()]);
    const list: PublicNode[] = nodes
      .filter((n) => n.payload.publicStatus === true)
      .map((n) => ({ name: clean(n.payload.name), place: [clean(n.payload.city), clean(n.payload.country)].filter(Boolean).join(", "), status: publicStatusOf((n.payload.health as { status?: string } | undefined)?.status) }))
      .sort((a, b) => a.name.localeCompare(b.name));
    const level = notice ? clean(notice.payload.level) : undefined;
    statusCache = { at: Date.now(), body: { overall: overallStatus(list, level), nodes: list, notice: notice ? { message: clean(notice.payload.message), level, at: clean(notice.payload.at) } : null, updatedAt: new Date().toISOString() } };
  }
  res.set("Cache-Control", "public, max-age=15");
  res.json(statusCache.body);
});

const published = async () => (await rows(ARTICLE)).filter((r) => r.payload.published === true);
const asArticle = (r: Row) => ({ ...(r.payload as unknown as Article), id: r.id, updatedAt: r.updatedAt.toISOString() });

publicSupportHubRouter.get("/public/kb", async (req, res): Promise<void> => {
  if (limited(`kb:${req.ip}`, 120)) { res.status(429).json({ error: "Too many requests." }); return; }
  const list = searchArticles((await published()).map(asArticle), clean(req.query.q).slice(0, 120), 30);
  res.set("Cache-Control", "public, max-age=30");
  res.json(list.map((a) => ({ id: a.id, title: a.title, category: a.category, snippet: a.body.replace(/\s+/g, " ").slice(0, 180) })));
});

publicSupportHubRouter.get("/public/kb/:id", async (req, res): Promise<void> => {
  if (limited(`kb:${req.ip}`, 120)) { res.status(429).json({ error: "Too many requests." }); return; }
  const row = await getRow(ARTICLE, asId(req.params.id));
  if (!row || row.payload.published !== true) { res.status(404).json({ error: "Article not found." }); return; }
  const a = asArticle(row);
  res.json({ id: a.id, title: a.title, category: a.category, body: a.body, updatedAt: a.updatedAt });
});

/* ------------------------------ staff: overview ------------------------------ */
router.get("/support-hub/overview", async (req, res): Promise<void> => {
  if (!(await requireView(req, res))) return;
  const me = memberOf(req);
  const all = isExecutiveViewer(roleOf(req)) || isStaff(req);
  const rated: Array<Rated & { comment: string; ref: string; subject: string }> = [];
  for (const t of await rows(TICKET)) {
    const c = t.payload.csat as Payload | undefined;
    if (!c || !Number(c.score)) continue;
    const agentId = c.agentId == null ? null : Number(c.agentId);
    if (!all && agentId !== me?.id) continue;
    rated.push({ score: Number(c.score), agentId, agentName: clean(c.agentName), at: clean(c.at), comment: clean(c.comment), ref: clean(c.ref), subject: clean(c.subject) });
  }
  rated.sort((a, b) => b.at.localeCompare(a.at));
  const articles = (await rows(ARTICLE))
    .filter((r) => isExecutiveViewer(roleOf(req)) || isStaff(req) || r.payload.published === true || Number(r.payload.createdById) === me?.id)
    .map((r) => ({ ...asArticle(r), createdBy: clean(r.payload.createdBy), mine: Number(r.payload.createdById) === me?.id }));
  const notice = await latestNotice();
  res.set("Cache-Control", "no-store");
  res.json({
    scope: all ? "all" : "own",
    canManage: isStaff(req),
    canWrite: !isExecutiveViewer(roleOf(req)) && roleOf(req) !== "read_only_member",
    csat: { summary: summarize(rated), perAgent: all ? byAgent(rated) : [], recent: rated.slice(0, 20).map((r) => ({ score: r.score, comment: r.comment, ref: r.ref, subject: r.subject, agentName: r.agentName, at: r.at })) },
    articles,
    notice: notice ? { message: clean(notice.payload.message), level: clean(notice.payload.level), at: clean(notice.payload.at), by: clean(notice.payload.by) } : null,
    statusNodes: isStaff(req) ? (await rows(NODE)).filter((n) => n.payload.publicStatus === true).map((n) => clean(n.payload.name)) : [],
  });
});

/* ------------------------------ staff: articles ------------------------------ */
router.post("/support-hub/articles", async (req, res): Promise<void> => {
  if (!(await requireDesk(req, res))) return;
  if (roleOf(req) === "read_only_member") { notFound(res); return; }
  const v = validateArticle((req.body ?? {}) as Payload, isStaff(req));
  if (!v.ok) { res.status(400).json({ error: v.error }); return; }
  const row = await insertRow(ARTICLE, { ...v.value, createdBy: nameOf(req), createdById: memberOf(req)?.id ?? null });
  await activity("Knowledge base article saved", "tickets", `${nameOf(req)}: ${v.value.title}`.slice(0, 200)).catch(() => undefined);
  res.status(201).json({ id: row.id, published: v.value.published });
});

async function editable(req: Request, res: Response): Promise<Row | null> {
  if (!(await requireDesk(req, res))) return null;
  const row = await getRow(ARTICLE, asId(req.params.id));
  if (!row) { notFound(res); return null; }
  const ownDraft = Number(row.payload.createdById) === memberOf(req)?.id && row.payload.published !== true;
  if (!isStaff(req) && !ownDraft) { notFound(res); return null; }
  return row;
}

router.patch("/support-hub/articles/:id", async (req, res): Promise<void> => {
  const row = await editable(req, res);
  if (!row) return;
  const v = validateArticle((req.body ?? {}) as Payload, isStaff(req), row.payload as never);
  if (!v.ok) { res.status(400).json({ error: v.error }); return; }
  await saveRow(ARTICLE, row.id, { ...row.payload, ...v.value, updatedBy: nameOf(req) });
  res.json({ id: row.id, published: v.value.published });
});

router.delete("/support-hub/articles/:id", async (req, res): Promise<void> => {
  const row = await editable(req, res);
  if (!row) return;
  await deleteRow(ARTICLE, row.id);
  res.status(204).end();
});

/* -------------------------------- status notice -------------------------------- */
router.post("/support-hub/notice", async (req, res): Promise<void> => {
  if (!(await requireDesk(req, res))) return;
  if (!isStaff(req)) { notFound(res); return; }
  const v = validateNotice((req.body ?? {}) as Payload);
  if (!v.ok) { res.status(400).json({ error: v.error }); return; }
  for (const r of await rows(NOTICE)) if (r.payload.active === true) await saveRow(NOTICE, r.id, { ...r.payload, active: false });
  await insertRow(NOTICE, { ...v.value, active: true, by: nameOf(req), at: new Date().toISOString() });
  statusCache = null;
  await activity("Status page notice set", "noc", `${nameOf(req)}: ${v.value.message}`.slice(0, 200)).catch(() => undefined);
  res.status(201).json({ ok: true });
});

router.delete("/support-hub/notice", async (req, res): Promise<void> => {
  if (!(await requireDesk(req, res))) return;
  if (!isStaff(req)) { notFound(res); return; }
  for (const r of await rows(NOTICE)) if (r.payload.active === true) await saveRow(NOTICE, r.id, { ...r.payload, active: false });
  statusCache = null;
  res.status(204).end();
});

export default router;
