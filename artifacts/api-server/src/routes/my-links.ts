/**
 * My Connected Accounts: each person's own saved social / professional links (stored in the generic records table, entity "social-link"; no migration).
 *
 *   GET    /my/links               my links
 *   POST   /my/links               add one (private by default)
 *   PATCH  /my/links/:id           edit (owner only)
 *   DELETE /my/links/:id           remove (owner only)
 *   POST   /my/links/reorder       { ids: [...] } new order
 *   GET    /links/of/:memberId     another person's links that THEY chose to share with me (HR / everyone)
 *
 * Plain links only: no passwords, no tokens, nothing is claimed to be "connected".
 */
import { Router, type IRouter, type Request } from "express";
import { activity, create, one, records, remove, update, type Stored } from "./operation";
import { LINK_ENTITY, MAX_LINKS_PER_USER, buildLink, canViewLink, compareLinks, type LinkData } from "../lib/social-links";

const router: IRouter = Router();
const clean = (v: unknown) => String(v ?? "").trim();
const memberOf = (req: Request) => (req as Request & { member?: Stored }).member;
const idParam = (v: string | string[] | undefined) => { const n = Number(Array.isArray(v) ? v[0] : v); return Number.isInteger(n) && n > 0 ? n : 0; };
const data = (s: Stored) => s.payload as unknown as LinkData;
const view = (s: Stored) => ({ id: s.id, ...data(s), updatedAt: s.updatedAt.toISOString() });
const mine = async (id: number) => (await records(LINK_ENTITY)).filter((s) => data(s).ownerId === id);

router.get("/my/links", async (req, res) => {
  const m = memberOf(req); if (!m) return void res.status(401).json({ error: "Sign in required." });
  res.set("Cache-Control", "no-store");
  res.json((await mine(m.id)).sort((a, b) => compareLinks(data(a), data(b))).map(view));
});

router.post("/my/links", async (req, res) => {
  const m = memberOf(req); if (!m) return void res.status(401).json({ error: "Sign in required." });
  const list = await mine(m.id);
  if (list.length >= MAX_LINKS_PER_USER) return void res.status(400).json({ error: `You can save up to ${MAX_LINKS_PER_USER} links.` });
  const next = list.reduce((mx, s) => Math.max(mx, data(s).order + 1), 0);
  const built = buildLink((req.body ?? {}) as Record<string, unknown>, undefined, m.id, next);
  if (!built.ok) return void res.status(400).json({ error: built.error });
  if (list.some((s) => data(s).url === built.value.url)) return void res.status(409).json({ error: "You already saved this address." });
  const saved = await create(LINK_ENTITY, built.value as never);
  res.status(201).json(view(saved));
});

router.patch("/my/links/:id", async (req, res) => {
  const m = memberOf(req); if (!m) return void res.status(401).json({ error: "Sign in required." });
  const id = idParam(req.params.id);
  const cur = id ? await one(LINK_ENTITY, id) : undefined;
  if (!cur || data(cur).ownerId !== m.id) return void res.status(404).json({ error: "Link not found." });
  const built = buildLink((req.body ?? {}) as Record<string, unknown>, data(cur), m.id, data(cur).order);
  if (!built.ok) return void res.status(400).json({ error: built.error });
  const saved = await update(LINK_ENTITY, id, built.value as never);
  if (!saved) return void res.status(404).json({ error: "Link not found." });
  if (built.value.visibility !== data(cur).visibility) await activity("Link visibility changed", "profile", `${built.value.platform}: ${built.value.visibility}`);
  res.json(view(saved));
});

router.delete("/my/links/:id", async (req, res) => {
  const m = memberOf(req); if (!m) return void res.status(401).json({ error: "Sign in required." });
  const id = idParam(req.params.id);
  const cur = id ? await one(LINK_ENTITY, id) : undefined;
  if (!cur || data(cur).ownerId !== m.id) return void res.status(404).json({ error: "Link not found." });
  await remove(LINK_ENTITY, id);
  res.json({ ok: true });
});

router.post("/my/links/reorder", async (req, res) => {
  const m = memberOf(req); if (!m) return void res.status(401).json({ error: "Sign in required." });
  const ids = Array.isArray(req.body?.ids) ? (req.body.ids as unknown[]).map(Number) : [];
  const list = await mine(m.id);
  const own = new Set(list.map((s) => s.id));
  if (!ids.length || ids.some((i) => !own.has(i))) return void res.status(400).json({ error: "Invalid order." });
  for (const [i, id] of ids.entries()) {
    const s = list.find((x) => x.id === id)!;
    if (data(s).order !== i) await update(LINK_ENTITY, id, { ...s.payload, order: i } as never);
  }
  res.json({ ok: true });
});

router.get("/links/of/:memberId", async (req, res) => {
  const m = memberOf(req); if (!m) return void res.status(401).json({ error: "Sign in required." });
  const target = idParam(req.params.memberId);
  if (!target) return void res.status(400).json({ error: "Invalid person." });
  const role = clean(m.payload.role) || "member";
  res.set("Cache-Control", "no-store");
  res.json((await mine(target)).filter((s) => canViewLink(data(s), m.id, role)).sort((a, b) => compareLinks(data(a), data(b))).map((s) => ({ id: s.id, platform: data(s).platform, label: data(s).label, url: data(s).url, note: data(s).note })));
});

export default router;
