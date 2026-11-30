/**
 * Organisation / user management on the ONE canonical profile (`team-member`).
 *
 *   GET   /org/users        Cloud Administrator + Super Admin
 *   PATCH /org/users/:id    role · NOC level · designation · teams · status · manager · shift · availability
 *
 * Hierarchy enforced HERE (not in the browser):
 *   Cloud Administrator → may assign any supported role to another account; cannot change self or demote the last Cloud Admin.
 *   Super Admin         → may manage permitted operational profile fields, but role grants are Cloud-only.
 *   everyone else       → 404
 * Authorization on every other route reads the same record on every request,
 * so a promotion/demotion/suspension takes effect on the very next API call,
 * and a realtime "member-changed" event makes open browsers re-validate.
 * Every changed field is written to the existing activity (audit) log with
 * who / whom / old → new / reason.
 */
import { Router, type IRouter, type Request } from "express";
import { ROLES, ROLE_LABEL, roleRank, type Role } from "../lib/roles";
import { AVAILABILITY, E, getAgents, getLevels, getRow, notifyMember, rows, saveRow } from "../lib/noc-engine";
import { publish } from "../lib/realtime";
import { requireLayer } from "../lib/layer-guard";
import { hasPlatformFlag, mayManageAccount, platformOwnerConfigured } from "../lib/platform-owner";
import { activity, type Stored } from "./operation";
import { orgSettings } from "./org-settings";

const router: IRouter = Router();
const clean = (v: unknown) => String(v ?? "").trim();
const asId = (v: unknown) => { const n = Number(Array.isArray(v) ? v[0] : v); return Number.isInteger(n) && n > 0 ? n : 0; };
const ids = (v: unknown) => (Array.isArray(v) ? [...new Set(v.map(Number).filter((n) => Number.isInteger(n) && n > 0))] : []);
const STATUSES = ["active", "suspended", "disabled"];

const actorOf = (req: Request) => (req as Request & { member?: Stored }).member;
const actorRole = (req: Request) => clean(actorOf(req)?.payload.role) || "member";
const allowed = (req: Request) => roleRank(actorRole(req)) >= 2;

router.get("/org/users", async (req, res) => {
  if (!allowed(req)) { res.status(404).json({ error: "Not found" }); return; }
  const actorRank = roleRank(actorRole(req));
  const agents = await getAgents();
  res.set("Cache-Control", "no-store");
  res.json(agents.map((a) => ({
    ...a,
    roleLabel: ROLE_LABEL[a.role] ?? a.role,
    manageable: actorRank === 3
      ? mayManageAccount(
          { id: actorOf(req)!.id, role: actorRole(req), platformOwner: hasPlatformFlag(actorOf(req)!.payload) },
          { id: a.id, role: a.role, platformOwner: a.platformOwner },
          platformOwnerConfigured(process.env.PLATFORM_OWNER_EMAIL),
        ).ok
      : roleRank(a.role) <= 1,
  })));
});

router.patch("/org/users/:id", async (req, res) => {
  if (!allowed(req)) { res.status(404).json({ error: "Not found" }); return; }
  const actor = actorOf(req)!;
  const cloud = actorRole(req) === "superadmin";
  const target = await getRow("team-member", asId(req.params.id));
  if (!target) { res.status(404).json({ error: "User not found" }); return; }
  const tRole = clean(target.payload.role) || "member";
  if (target.id === actor.id) { res.status(403).json({ error: "You cannot change your own role or status." }); return; }
  if (!cloud && roleRank(tRole) > 1) { res.status(404).json({ error: "Not found" }); return; }
  if (cloud) {
    // Platform Owner layer: a Cloud Administrator (and the Platform Owner account itself) can only be changed by the Platform Owner.
    const verdict = mayManageAccount(
      { id: actor.id, role: actorRole(req), platformOwner: hasPlatformFlag(actor.payload) },
      { id: target.id, role: tRole, platformOwner: hasPlatformFlag(target.payload) },
      platformOwnerConfigured(process.env.PLATFORM_OWNER_EMAIL),
    );
    if (!verdict.ok) { res.status(403).json({ error: verdict.reason }); return; }
  }

  const b = (req.body ?? {}) as Record<string, unknown>;
  const reason = clean(b.reason).slice(0, 300);
  const next = { ...target.payload } as Record<string, unknown>;
  const changes: { action: string; from: string; to: string }[] = [];
  const levels = await getLevels();
  const designations = await rows(E.designation);
  const teams = await rows(E.team);
  const members = await rows("team-member");
  const nameOfMember = (id: unknown) => clean(members.find((m) => m.id === Number(id))?.payload.name) || "—";
  const note = (action: string, from: string, to: string) => { if (from !== to) changes.push({ action, from: from || "—", to: to || "—" }); };

  if (b.role !== undefined) {
    // Role grants are a Cloud Administrator-only privilege. Super Admin may
    // manage permitted profile fields, but cannot promote/demote any account.
    if (!cloud) { res.status(403).json({ error: "Only the Cloud Administrator can change account roles." }); return; }
    if (!requireLayer(req, res, "change roles")) return;
    const role = clean(b.role) as Role;
    if (!ROLES.includes(role)) { res.status(400).json({ error: "Unknown role." }); return; }
    if (tRole === "superadmin" && role !== "superadmin" && members.filter((m) => m.payload.role === "superadmin").length < 2) {
      res.status(409).json({ error: "This is the last Cloud Administrator and cannot be demoted." }); return;
    }
    note("Role changed", ROLE_LABEL[tRole] ?? tRole, ROLE_LABEL[role]);
    next.role = role;
  }
  if (b.designationId !== undefined) {
    const id = asId(b.designationId);
    const d = id ? designations.find((x) => x.id === id) : undefined;
    if (id && (!d || d.payload.active === false)) { res.status(400).json({ error: "Choose an active designation." }); return; }
    note("Designation changed", clean(target.payload.designation), d ? clean(d.payload.name) : "");
    next.designationId = id || null; next.designation = d ? clean(d.payload.name) : "";
    if (d && b.nocLevel === undefined && clean(d.payload.levelKey)) {
      note("NOC level changed", clean(target.payload.nocLevel), clean(d.payload.levelKey)); next.nocLevel = clean(d.payload.levelKey);
    }
  }
  if (b.nocLevel !== undefined) {
    const k = clean(b.nocLevel);
    if (k && !levels.some((l) => l.key === k)) { res.status(400).json({ error: "Unknown NOC level." }); return; }
    note("NOC level changed", clean(target.payload.nocLevel), k); next.nocLevel = k || null;
  }
  if (b.teamIds !== undefined) {
    const t = ids(b.teamIds).filter((id) => teams.some((x) => x.id === id));
    const nm = (list: number[]) => list.map((i) => clean(teams.find((x) => x.id === i)?.payload.name)).join(", ");
    note("Team changed", nm(Array.isArray(target.payload.teamIds) ? target.payload.teamIds.map(Number) : []), nm(t)); next.teamIds = t;
  }
  if (b.status !== undefined) {
    const st = clean(b.status);
    if (!STATUSES.includes(st)) { res.status(400).json({ error: "Status must be active, suspended or disabled." }); return; }
    note("Account status changed", clean(target.payload.status) || "active", st); next.status = st;
  }
  if (b.managerId !== undefined) {
    const id = asId(b.managerId);
    if (id && id === target.id) { res.status(400).json({ error: "A person cannot manage themselves." }); return; }
    if (id && !members.some((m) => m.id === id)) { res.status(400).json({ error: "Unknown manager." }); return; }
    note("Manager / supervisor changed", nameOfMember(target.payload.managerId), id ? nameOfMember(id) : ""); next.managerId = id || null;
  }
  for (const k of ["shiftStart", "shiftEnd"] as const) if (b[k] !== undefined) {
    const v = clean(b[k]);
    if (v && !/^([01]\d|2[0-3]):[0-5]\d$/.test(v)) { res.status(400).json({ error: "Shift times use HH:MM." }); return; }
    note("Shift changed", clean(target.payload[k]), v); next[k] = v;
  }
  if (b.availability !== undefined) {
    if (!(AVAILABILITY as readonly string[]).includes(clean(b.availability))) { res.status(400).json({ error: "Invalid availability." }); return; }
    note("Availability changed", clean(target.payload.availability) || "available", clean(b.availability)); next.availability = clean(b.availability);
  }
  if (b.skills !== undefined && Array.isArray(b.skills)) next.skills = [...new Set(b.skills.map(clean).filter(Boolean))].slice(0, 40);

  if (!changes.length && b.skills === undefined) { res.json({ changed: 0 }); return; }
  const saved = await saveRow("team-member", target.id, next);
  if (!saved) {
    res.status(409).json({ error: "This account changed or was removed before the update could be saved. Refresh the roster and try again." });
    return;
  }

  const who = clean(actor.payload.name) || "Admin";
  const whom = clean(target.payload.name) || clean(target.payload.email);
  for (const c of changes) {
    await activity(c.action, "team", `${whom}: ${c.from} → ${c.to} · by ${who}${reason ? ` · reason: ${reason}` : ""}`).catch(() => undefined);
  }
  publish({ type: "member-changed", memberId: target.id });
  if (changes.length) {
    void notifyMember(target.id, "Your access or profile was updated", changes.map((c) => `${c.action}: ${c.from} → ${c.to}`).join("; "), "/profile");
    if (changes.some((c) => /Role|status/i.test(c.action)) && clean(target.payload.email)) {
      void import("../lib/support-inbox").then(async ({ sendSupportAlertEmail }) => {
        const companyName = (await orgSettings()).companyName;
        return sendSupportAlertEmail({
          to: [clean(target.payload.email)], fromName: `${companyName} Operations`, subject: `Your ${companyName} access was updated`,
          text: `${changes.map((c) => `${c.action}: ${c.from} → ${c.to}`).join("\n")}\n\nChanged by ${who}.${reason ? `\nReason: ${reason}` : ""}`,
        });
      }).catch(() => undefined);
    }
  }
  res.json({ changed: changes.length, user: (await getAgents()).find((a) => a.id === target.id) });
});

export default router;
