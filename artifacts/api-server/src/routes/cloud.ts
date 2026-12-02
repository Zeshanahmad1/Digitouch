/**
 * Cloud Administrator + access-state + own-profile routes.
 *
 *   PUBLIC (no sign-in, mounted before the authenticated router)
 *     GET  /public/maintenance        maintenance flag for the start/sign-in/portal screens
 *
 *   AUTHENTICATED
 *     GET  /access/state              what the signed-in user's UI needs (minimal)
 *     GET  /profile  PUT /profile     the signed-in user's own profile details
 *
 *   CLOUD ADMINISTRATOR ONLY (everybody else receives a plain 404)
 *     GET  /cloud/overview            page controls + maintenance (+ history)
 *     PUT  /cloud/pages               set enabled / locked / readOnly for one page
 *     PUT  /cloud/maintenance         master toggle, note, optional schedule
 *     GET  /cloud/user-pages          per-user hidden / disabled pages (?memberId=)
 *     PUT  /cloud/user-pages          hide or disable one page for one chosen user
 */
import { Router, type IRouter, type Request } from "express";
import { applyNameUpdate, viewName } from "../lib/person-name";
import {
  getMaintenance,
  isRestrictablePageId,
  isUserControllablePageId,
  listPageControls,
  listUserPageControls,
  publicAccessView,
  publicMaintenanceView,
  sanitizePageId,
  saveMaintenance,
  savePageControl,
  saveUserPageControl,
} from "../lib/access-control";
import { activity, one, update, type Stored } from "./operation";

const clean = (v: unknown) => String(v ?? "").trim();

/* ------------------------------ public ------------------------------ */
export const publicAccessRouter: IRouter = Router();

publicAccessRouter.get("/public/maintenance", async (_req, res) => {
  res.set("Cache-Control", "no-store");
  res.json(await publicMaintenanceView());
});

/* --------------------------- authenticated -------------------------- */
const router: IRouter = Router();

const memberOf = (req: Request) => (req as Request & { member?: Stored }).member;
const isCloudAdmin = (req: Request) => memberOf(req)?.payload.role === "superadmin";

function requireCloudAdmin(req: Request, res: any): boolean {
  if (!isCloudAdmin(req)) {
    res.status(404).json({ error: "Not found" });
    return false;
  }
  return true;
}

router.get("/access/state", async (req, res) => {
  res.set("Cache-Control", "no-store");
  res.json({ ...(await publicAccessView(isCloudAdmin(req) ? null : memberOf(req)?.id)), cloudAdmin: isCloudAdmin(req) });
});

/* ------------------------------ profile ------------------------------ */
const PROFILE_LIMITS = { phone: 40, jobTitle: 120, department: 120, location: 120, bio: 600 } as const;

function isValidAvatarUrl(v: string): boolean {
  if (!v) return true;
  if (v.length > 350_000) return false;
  return /^https:\/\/\S+$/.test(v) || /^data:image\/(png|jpeg|jpg|webp|gif);base64,[A-Za-z0-9+/=]+$/.test(v);
}

function profileView(member: Stored) {
  const p = member.payload;
  return {
    id: member.id,
    name: clean(p.name),
    ...viewName(p),
    email: clean(p.email),
    role: clean(p.role) || "member",
    phone: clean(p.phone),
    jobTitle: clean(p.jobTitle),
    department: clean(p.department),
    location: clean(p.location),
    bio: clean(p.bio),
    avatarUrl: clean(p.avatarUrl),
    lastSeenAt: p.lastSeenAt ?? null,
    memberSince: member.createdAt.toISOString(),
  };
}

router.get("/profile", (req, res) => {
  const member = memberOf(req);
  if (!member) { res.status(401).json({ error: "Unauthorized" }); return; }
  res.json(profileView(member));
});

router.put("/profile", async (req, res) => {
  const member = memberOf(req);
  if (!member) { res.status(401).json({ error: "Unauthorized" }); return; }
  const body = (req.body ?? {}) as Record<string, unknown>;
  const next = { ...member.payload } as Record<string, unknown>;
  const named = applyNameUpdate(member.payload, body);
  if (!named.ok) { res.status(400).json({ error: named.error }); return; }
  if (!("unchanged" in named)) { next.firstName = named.firstName; next.lastName = named.lastName; next.name = named.name; }
  for (const [field, max] of Object.entries(PROFILE_LIMITS)) {
    if (body[field] === undefined) continue;
    const value = clean(body[field]);
    if (value.length > max) {
      res.status(400).json({ error: `${field} must be ${max} characters or fewer.` });
      return;
    }
    if (field === "phone" && value && !/^[0-9+()\-.\s]{5,40}$/.test(value)) {
      res.status(400).json({ error: "Enter a valid phone number." });
      return;
    }
    next[field] = value;
  }
  if (body.avatarUrl !== undefined) {
    const avatarUrl = clean(body.avatarUrl);
    if (!isValidAvatarUrl(avatarUrl)) {
      res.status(400).json({ error: "Profile picture must be a smaller PNG, JPEG, WEBP, or GIF image." });
      return;
    }
    next.avatarUrl = avatarUrl;
  }
  const saved = await update("team-member", member.id, next);
  if (!saved) { res.status(404).json({ error: "Profile not found" }); return; }
  res.json(profileView(saved));
});

/* --------------------------- cloud administrator --------------------------- */
router.get("/cloud/overview", async (req, res) => {
  if (!requireCloudAdmin(req, res)) return;
  res.set("Cache-Control", "no-store");
  res.json({
    controls: await listPageControls(),
    maintenance: await getMaintenance(),
  });
});

router.put("/cloud/pages", async (req, res) => {
  if (!requireCloudAdmin(req, res)) return;
  const body = (req.body ?? {}) as Record<string, unknown>;
  const pageId = sanitizePageId(body.pageId);
  if (!pageId || !isRestrictablePageId(pageId)) {
    res.status(400).json({ error: "Choose a supported application page. Cloud Administrator and role-gated pages cannot be granted or changed here." });
    return;
  }
  const patch: { enabled?: boolean; locked?: boolean; readOnly?: boolean } = {};
  for (const key of ["enabled", "locked", "readOnly"] as const) {
    if (body[key] !== undefined) patch[key] = body[key] === true;
  }
  const by = clean(memberOf(req)?.payload.name) || "Cloud Administrator";
  const control = await savePageControl(pageId, patch, by);
  await activity(
    "Page controls changed",
    "security",
    `${pageId}: ${control.enabled ? "on" : "off"}, ${control.locked ? "locked" : "unlocked"}, ${control.readOnly ? "read-only" : "read-write"}`,
  ).catch(() => undefined);
  res.json(control);
});

router.get("/cloud/user-pages", async (req, res) => {
  if (!requireCloudAdmin(req, res)) return;
  res.set("Cache-Control", "no-store");
  const memberId = Number(Array.isArray(req.query.memberId) ? req.query.memberId[0] : req.query.memberId);
  res.json({ controls: await listUserPageControls(Number.isInteger(memberId) && memberId > 0 ? memberId : undefined) });
});

router.put("/cloud/user-pages", async (req, res) => {
  if (!requireCloudAdmin(req, res)) return;
  const body = (req.body ?? {}) as Record<string, unknown>;
  const memberId = Number(body.memberId);
  const pageId = sanitizePageId(body.pageId);
  if (!Number.isInteger(memberId) || memberId <= 0) { res.status(400).json({ error: "Choose a user." }); return; }
  if (!pageId || !isUserControllablePageId(pageId)) { res.status(400).json({ error: "This page cannot be hidden or disabled for a user (the dashboard, profile and Cloud Administrator always stay available)." }); return; }
  const target = await one("team-member", memberId);
  if (!target) { res.status(404).json({ error: "User not found." }); return; }
  if (clean(target.payload.role) === "superadmin") { res.status(400).json({ error: "The Cloud Administrator can never be restricted." }); return; }
  const patch: { hidden?: boolean; disabled?: boolean } = {};
  for (const key of ["hidden", "disabled"] as const) if (body[key] !== undefined) patch[key] = body[key] === true;
  const by = clean(memberOf(req)?.payload.name) || "Cloud Administrator";
  const control = await saveUserPageControl(memberId, pageId, patch, by);
  await activity("User page control changed", "security", `${clean(target.payload.name) || `member ${memberId}`} · ${pageId}: ${control?.hidden ? "hidden" : "visible"}, ${control?.disabled ? "disabled" : "enabled"}`).catch(() => undefined);
  res.json({ memberId, pageId, hidden: control?.hidden ?? false, disabled: control?.disabled ?? false });
});

router.put("/cloud/maintenance", async (req, res) => {
  if (!requireCloudAdmin(req, res)) return;
  const body = (req.body ?? {}) as Record<string, unknown>;
  const by = clean(memberOf(req)?.payload.name) || "Cloud Administrator";
  try {
    const state = await saveMaintenance(
      {
        enabled: body.enabled,
        note: body.note,
        scheduleStart: body.scheduleStart,
        scheduleEnd: body.scheduleEnd,
      },
      by,
    );
    await activity("Maintenance mode updated", "security", state.active ? "ON" : "OFF").catch(() => undefined);
    res.json(state);
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : "Could not save maintenance settings." });
  }
});

export default router;
