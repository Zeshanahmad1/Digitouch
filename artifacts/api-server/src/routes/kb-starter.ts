/**
 * Starter knowledge base loader (staff only).
 *   GET  /support-hub/starter           { total, loaded }  how many starter articles exist and how many are already in
 *   POST /support-hub/starter { publish } adds the missing ones (matched by title, so running it twice adds nothing)
 * Articles are added as drafts unless publish is true. Published articles are what the Support Brain answers from
 * and what the public help centre shows. Nothing is changed or deleted.
 */
import { Router, type IRouter, type Request } from "express";
import { activity, create, records, type Stored } from "./operation";
import { roleRank } from "../lib/roles";
import { STARTER_ARTICLES } from "../lib/kb-starter";

const router: IRouter = Router();
const clean = (v: unknown) => String(v ?? "").trim();
const memberOf = (req: Request) => (req as Request & { member?: Stored }).member;
const isStaff = (m: Stored | undefined) => Boolean(m) && roleRank(clean(m!.payload.role) || "member") >= 1 && clean(m!.payload.role) !== "read_only_member";

async function loadedTitles(): Promise<Set<string>> {
  return new Set((await records("kb-article")).map((r) => clean(r.payload.title).toLowerCase()));
}

router.get("/support-hub/starter", async (req, res) => {
  if (!isStaff(memberOf(req))) { res.status(404).json({ error: "Not found" }); return; }
  const have = await loadedTitles();
  res.set("Cache-Control", "no-store");
  res.json({ total: STARTER_ARTICLES.length, loaded: STARTER_ARTICLES.filter((s) => have.has(s.title.toLowerCase())).length });
});

router.post("/support-hub/starter", async (req, res) => {
  const m = memberOf(req);
  if (!isStaff(m)) { res.status(404).json({ error: "Not found" }); return; }
  const publish = ((req.body ?? {}) as Record<string, unknown>).publish === true;
  const have = await loadedTitles();
  let added = 0;
  for (const s of STARTER_ARTICLES) {
    if (have.has(s.title.toLowerCase())) continue;
    await create("kb-article", { title: s.title, category: s.category, body: s.body, keywords: s.keywords, published: publish, starter: true, createdBy: clean(m!.payload.name) || "Staff", createdById: m!.id });
    added += 1;
  }
  await activity("Starter knowledge base loaded", "tickets", `${clean(m!.payload.name)}: ${added} added${publish ? " and published" : " as drafts"}`).catch(() => undefined);
  res.status(201).json({ added, skipped: STARTER_ARTICLES.length - added, published: publish });
});

export default router;
