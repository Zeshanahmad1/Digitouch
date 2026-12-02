/**
 * Organization identity — Phase 1 of making this app resellable to other companies.
 *
 *   GET /org-settings   public, no sign-in needed (it's just branding: company name, support
 *                       e-mail, ticket prefix, logo, brand color — nothing sensitive. The
 *                       sign-in/sign-up screen and other public pages need to read it before
 *                       anyone has signed in, same as the public careers/portal pages already do.)
 *   PUT /org-settings   Cloud Administrator only
 *
 * Singleton: this deployment has exactly zero or one "org-settings" record. A field that was
 * never saved falls back to this deployment's built-in default (see lib/org-settings.ts), so
 * adding this feature changes nothing about a running deployment until someone opens Settings
 * and saves a value.
 */
import { Router, type IRouter, type Request, type Response } from "express";
import { create, records, update, type Stored } from "./operation";
import { parseOrgSettings, withDefaults, type OrgSettings } from "../lib/org-settings";

const router: IRouter = Router();
const ENTITY = "org-settings";

type Actor = { id: number; role: string };
function me(req: Request): Actor | null {
  const m = (req as Request & { member?: Stored }).member;
  return m ? { id: m.id, role: String(m.payload.role ?? "member") } : null;
}

async function currentRow(): Promise<Stored | undefined> {
  const rows = await records(ENTITY); // newest first; a singleton never has more than one
  return rows[0];
}

/** For other modules (e-mails, ticket references, the frontend's initial render, etc.) to read the current identity. */
export async function orgSettings(): Promise<OrgSettings> {
  const row = await currentRow();
  return withDefaults(row?.payload as Partial<OrgSettings> | undefined);
}

router.get("/org-settings", async (_req: Request, res: Response) => {
  res.json(await orgSettings());
});

router.put("/org-settings", async (req: Request, res: Response) => {
  const a = me(req);
  if (!a) { res.status(401).json({ error: "Sign in required." }); return; }
  if (a.role !== "superadmin") {
    if (a.role !== "super_admin" && a.role !== "admin") {
      res.status(403).json({ error: "Only administrators can change organization settings." });
      return;
    }
  }
  const parsed = parseOrgSettings(req.body, false);
  if (!parsed.ok) { res.status(400).json({ error: parsed.error }); return; }
  const row = await currentRow();
  const saved = row ? await update(ENTITY, row.id, parsed.value) : await create(ENTITY, parsed.value);
  res.json(withDefaults(saved?.payload as Partial<OrgSettings> | undefined));
});

export default router;
