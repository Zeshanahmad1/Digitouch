/**
 * NOC Playbook: planned work windows, runbooks and the change log.
 *
 *   GET    /playbook/overview                     NOC desk and CEO (read only for the CEO)
 *   POST|PATCH|DELETE /playbook/windows[/:id]     Admin and above (DELETE cancels; history is kept)
 *   POST|PATCH|DELETE /playbook/runbooks[/:id]    Admin and above
 *   POST   /playbook/runbooks/starter             Admin and above: adds the starter checklists that are not there yet
 *   POST   /playbook/changes                      any NOC desk member (not the CEO): note a change you made
 *   DELETE /playbook/changes/:id                  Admin and above
 *
 * Planned work and runbooks act inside the alarm pipeline (see ingest() in nms.ts and /v1/alarms).
 */
import { Router, type IRouter, type Request, type Response } from "express";
import { deleteRow, getRow, insertRow, rows, saveRow, type Payload } from "../lib/noc-engine";
import { requireDesk } from "./ops-center";
import { roleRank } from "../lib/roles";
import { validateWindow, windowState, type PlannedWindow } from "../lib/planned-work";
import { STARTER_RUNBOOKS, validateRunbook } from "../lib/runbooks";
import { CARRIER_RUNBOOKS } from "../lib/runbooks-carrier";
import { CHANGE, RUNBOOK, WINDOW, invalidatePlaybook, logChange } from "../lib/playbook-store";
import { activity, type Stored } from "./operation";

const router: IRouter = Router();
const clean = (v: unknown) => String(v ?? "").trim();
const asId = (v: unknown) => { const n = Number(Array.isArray(v) ? v[0] : v); return Number.isInteger(n) && n > 0 ? n : 0; };
const memberOf = (req: Request) => (req as Request & { member?: Stored }).member;
const roleOf = (req: Request) => clean(memberOf(req)?.payload.role) || "member";
const nameOf = (req: Request) => clean(memberOf(req)?.payload.name) || "User";
const notFound = (res: Response) => { res.status(404).json({ error: "Not found" }); return false as const; };
const isStaff = (req: Request) => roleRank(roleOf(req)) >= 1;
const requireStaff = (req: Request, res: Response) => (isStaff(req) ? true : notFound(res));

/** NOC desk users, and the CEO and Director Operations who may look but not change anything. */
export async function requireView(req: Request, res: Response): Promise<boolean> {
  if (roleOf(req) === "ceo" || roleOf(req) === "director") return true;
  return requireDesk(req, res);
}

export const CHANGE_KINDS = ["config", "maintenance", "deploy", "route", "security", "other"] as const;

router.get("/playbook/overview", async (req, res): Promise<void> => {
  if (!(await requireView(req, res))) return;
  const [w, r, c] = await Promise.all([rows(WINDOW), rows(RUNBOOK), rows(CHANGE)]);
  const now = Date.now();
  const cutoff = now - 30 * 86_400_000;
  res.set("Cache-Control", "no-store");
  res.json({
    canEdit: isStaff(req),
    canLog: roleOf(req) !== "ceo" && roleOf(req) !== "director" && roleOf(req) !== "read_only_member",
    windows: w
      .map((x) => ({ id: x.id, ...(x.payload as unknown as PlannedWindow), createdBy: clean(x.payload.createdBy), state: windowState(x.payload as unknown as PlannedWindow, now) }))
      .filter((x) => Date.parse(x.endsAt) >= cutoff)
      .sort((a, b) => Date.parse(b.startsAt) - Date.parse(a.startsAt))
      .slice(0, 100),
    runbooks: r.map((x) => ({ id: x.id, title: clean(x.payload.title), keywords: x.payload.keywords ?? [], sources: x.payload.sources ?? [], steps: x.payload.steps ?? [], notes: clean(x.payload.notes) })).sort((a, b) => a.title.localeCompare(b.title)),
    changes: c.slice(0, 150).map((x) => ({ id: x.id, at: clean(x.payload.at) || x.createdAt.toISOString(), title: clean(x.payload.title), kind: clean(x.payload.kind), target: clean(x.payload.target), description: clean(x.payload.description), by: clean(x.payload.by), auto: x.payload.auto === true })),
  });
});

/* ----------------------------- planned work ----------------------------- */
router.post("/playbook/windows", async (req, res): Promise<void> => {
  if (!requireStaff(req, res)) return;
  const v = validateWindow((req.body ?? {}) as Payload, Date.now());
  if (!v.ok) { res.status(400).json({ error: v.error }); return; }
  const row = await insertRow(WINDOW, { ...v.value, createdBy: nameOf(req) });
  invalidatePlaybook();
  await logChange({ title: `Planned work: ${v.value.title}`, kind: "maintenance", target: v.value.targets.join(", "), description: `${v.value.startsAt} to ${v.value.endsAt}. ${v.value.note}`, by: nameOf(req), auto: true });
  await activity("Planned work scheduled", "noc", `${nameOf(req)}: ${v.value.title}`.slice(0, 200)).catch(() => undefined);
  res.status(201).json({ id: row.id });
});

router.patch("/playbook/windows/:id", async (req, res): Promise<void> => {
  if (!requireStaff(req, res)) return;
  const row = await getRow(WINDOW, asId(req.params.id));
  if (!row) { notFound(res); return; }
  const v = validateWindow((req.body ?? {}) as Payload, Date.now(), row.payload as unknown as PlannedWindow);
  if (!v.ok) { res.status(400).json({ error: v.error }); return; }
  await saveRow(WINDOW, row.id, { ...row.payload, ...v.value });
  invalidatePlaybook();
  res.json({ id: row.id });
});

/** Cancels the window right away (alarms still firing are announced by the next sweep). The record stays for history. */
router.delete("/playbook/windows/:id", async (req, res): Promise<void> => {
  if (!requireStaff(req, res)) return;
  const row = await getRow(WINDOW, asId(req.params.id));
  if (!row) { notFound(res); return; }
  await saveRow(WINDOW, row.id, { ...row.payload, cancelledAt: new Date().toISOString() });
  invalidatePlaybook();
  await logChange({ title: `Planned work cancelled: ${clean(row.payload.title)}`, kind: "maintenance", target: Array.isArray(row.payload.targets) ? row.payload.targets.join(", ") : "", by: nameOf(req), auto: true });
  res.status(204).end();
});

/* ------------------------------- runbooks ------------------------------- */
router.post("/playbook/runbooks", async (req, res): Promise<void> => {
  if (!requireStaff(req, res)) return;
  const v = validateRunbook((req.body ?? {}) as Payload);
  if (!v.ok) { res.status(400).json({ error: v.error }); return; }
  const row = await insertRow(RUNBOOK, { ...v.value, updatedBy: nameOf(req) });
  invalidatePlaybook();
  res.status(201).json({ id: row.id });
});

router.patch("/playbook/runbooks/:id", async (req, res): Promise<void> => {
  if (!requireStaff(req, res)) return;
  const row = await getRow(RUNBOOK, asId(req.params.id));
  if (!row) { notFound(res); return; }
  const v = validateRunbook((req.body ?? {}) as Payload, row.payload as never);
  if (!v.ok) { res.status(400).json({ error: v.error }); return; }
  await saveRow(RUNBOOK, row.id, { ...row.payload, ...v.value, updatedBy: nameOf(req) });
  invalidatePlaybook();
  res.json({ id: row.id });
});

router.delete("/playbook/runbooks/:id", async (req, res): Promise<void> => {
  if (!requireStaff(req, res)) return;
  const row = await getRow(RUNBOOK, asId(req.params.id));
  if (!row) { notFound(res); return; }
  await deleteRow(RUNBOOK, row.id);
  invalidatePlaybook();
  res.status(204).end();
});

router.post("/playbook/runbooks/starter", async (req, res): Promise<void> => {
  if (!requireStaff(req, res)) return;
  const have = new Set((await rows(RUNBOOK)).map((r) => clean(r.payload.title).toLowerCase()));
  let added = 0;
  for (const rb of [...STARTER_RUNBOOKS, ...CARRIER_RUNBOOKS]) {
    if (have.has(rb.title.toLowerCase())) continue;
    await insertRow(RUNBOOK, { ...rb, updatedBy: nameOf(req) });
    added += 1;
  }
  invalidatePlaybook();
  res.json({ added });
});

/* ------------------------------ change log ------------------------------ */
router.post("/playbook/changes", async (req, res): Promise<void> => {
  if (!(await requireDesk(req, res))) return;
  if (roleOf(req) === "read_only_member") { notFound(res); return; }
  const b = (req.body ?? {}) as Record<string, unknown>;
  const title = clean(b.title), kind = clean(b.kind).toLowerCase() || "other", target = clean(b.target), description = clean(b.description);
  if (title.length < 3 || title.length > 160) { res.status(400).json({ error: "Title must be 3 to 160 characters." }); return; }
  if (!(CHANGE_KINDS as readonly string[]).includes(kind)) { res.status(400).json({ error: "Choose a change type." }); return; }
  if (target.length > 120 || description.length > 1000) { res.status(400).json({ error: "Target or description is too long." }); return; }
  await logChange({ title, kind, target, description, by: nameOf(req) });
  res.status(201).json({ ok: true });
});

router.delete("/playbook/changes/:id", async (req, res): Promise<void> => {
  if (!requireStaff(req, res)) return;
  const row = await getRow(CHANGE, asId(req.params.id));
  if (!row) { notFound(res); return; }
  await deleteRow(CHANGE, row.id);
  res.status(204).end();
});

export default router;
