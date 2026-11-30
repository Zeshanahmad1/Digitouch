/**
 * NOC Operations API — configuration (levels, designations, teams, skills,
 * routing + escalation rules, auto reply), agent profiles, the unified ticket
 * queue (e-mail tickets + portal/staff complaints), router / escalation /
 * override actions and the management dashboard.
 *
 * Permissions
 *   Cloud Administrator ("superadmin") : everything
 *   Admin / Operations management      : designations, agent profiles, all tickets, route / escalate / override
 *   Agent (member with a NOC level)    : own + team tickets, escalate upward, notes, own availability
 *   everyone else                      : 404
 */
import { Router, type IRouter, type Request, type Response } from "express";
import { applySelfProfile } from "../lib/self-profile";
import {
  AVAILABILITY, E, ENTITY, adapt, apply, buildDashboard, notifyMember, deleteRow, deescalateTicket, escalateTicket, getAgents, getLevels,
  autoLevelAgent, getRow, getSettings, insertRow, loadTicket, logEvent, overrideTicket, routeTicket, rows, runAutoEscalation, saveRow,
  sendAutoReply, touchAgentActivity, ensureSeed, expandShift, type Kind, type Payload, type Row,
} from "../lib/noc-engine";
import { one as opOne, type Stored } from "./operation";
import { roleRank } from "../lib/roles";
import { OVERALL_LABEL, buildAlert, eligibleTargets, emptyTargetsReason, ladderAbove, pickNext, mayDeleteEscalation, ladderLabel, summarizeDelivery, validateEscalationInput, type Channel, type EmailChannel } from "../lib/escalation";
import { installLadderPreset, previewAutoEscalation } from "../lib/noc-engine";
import { backfillSlaDue } from "../lib/noc-engine";
import { previewAutoChase } from "../lib/noc-engine";
import { applyAiTriage, recentAiTriage, runRecentAiTriage } from "../lib/noc-engine";
import { triageEnabled } from "../lib/ai-triage-llm";
import { setMailboxFlag } from "../lib/mailbox-flag";
import { orgSettings } from "./org-settings";

const router: IRouter = Router();
const ASSISTANT_MANAGER_KEY = "assistant_manager";
const clean = (v: unknown) => String(v ?? "").trim();
const asId = (v: unknown) => { const n = Number(Array.isArray(v) ? v[0] : v); return Number.isInteger(n) && n > 0 ? n : 0; };
const list = (v: unknown, max = 40) => (Array.isArray(v) ? [...new Set(v.map((x) => clean(x)).filter(Boolean))].slice(0, max) : []);
const ids = (v: unknown) => (Array.isArray(v) ? [...new Set(v.map(Number).filter((n) => Number.isInteger(n) && n > 0))] : []);

const memberOf = (req: Request) => (req as Request & { member?: Stored }).member;
const roleOf = (req: Request) => clean(memberOf(req)?.payload.role) || "member";
const isCloud = (req: Request) => roleOf(req) === "superadmin";
const isMgmt = (req: Request) => roleRank(roleOf(req)) >= 1;
const nameOf = (req: Request) => clean(memberOf(req)?.payload.name) || "User";
const notFound = (res: Response) => { res.status(404).json({ error: "Not found" }); return false as const; };

async function myAgent(req: Request) {
  const m = memberOf(req);
  return m ? (await getAgents()).find((a) => a.id === m.id) : undefined;
}
/** Management or anyone holding a NOC level may use the NOC pages. */
async function requireDesk(req: Request, res: Response) {
  if (isMgmt(req)) {
    const agent = await myAgent(req);
    if (!agent) { res.status(403).json({ error: "Your account has no NOC profile yet. Ask an administrator to add you to the team." }); return null; }
    return { agent, mgmt: true };
  }
  const a = await myAgent(req);
  if (a?.levelKey) return { agent: a, mgmt: false };
  const m = memberOf(req);
  // Every NOC Agent (role "member") starts on L1 and sees the NOC desk and Escalations, whatever the setting says; admins then promote to L2, L3.
  if (m && (await autoLevelAgent(m.id, true))) {
    const b = await myAgent(req);
    if (b?.levelKey) return { agent: b, mgmt: false };
  }
  notFound(res);
  return null;
}
const requireCloud = (req: Request, res: Response) => (isCloud(req) ? true : notFound(res));
const requireMgmt = (req: Request, res: Response) => (isMgmt(req) ? true : notFound(res));

/* ------------------------------ config CRUD ------------------------------ */
type Cfg = { entity: string; cloudOnly: boolean; clean: (b: Payload, cur?: Payload) => Payload | string };
const slug = (v: unknown) => clean(v).toLowerCase().replace(/[^a-z0-9_]/g, "_").slice(0, 24);
const CONFIG: Record<string, Cfg> = {
  levels: { entity: E.level, cloudOnly: false, clean: (b, c) => {
    const name = clean(b.name ?? c?.name), key = clean(c?.key) || slug(b.key || b.name), rank = Number(b.rank ?? c?.rank);
    if (!name || !key) return "Level name is required.";
    if (!Number.isFinite(rank) || rank < 1 || rank > 99) return "Rank must be between 1 and 99.";
    return { key, name: name.slice(0, 60), rank, active: b.active === undefined ? c?.active !== false : b.active === true };
  } },
  designations: { entity: E.designation, cloudOnly: false, clean: (b, c) => {
    const name = clean(b.name ?? c?.name);
    if (!name) return "Designation name is required.";
    return { name: name.slice(0, 80), levelKey: clean(b.levelKey ?? c?.levelKey), teamIds: b.teamIds === undefined ? c?.teamIds ?? [] : ids(b.teamIds), description: clean(b.description ?? c?.description).slice(0, 300), active: b.active === undefined ? c?.active !== false : b.active === true };
  } },
  teams: { entity: E.team, cloudOnly: false, clean: (b, c) => {
    const name = clean(b.name ?? c?.name);
    if (!name) return "Team name is required.";
    return { name: name.slice(0, 80), leadMemberId: b.leadMemberId === undefined ? c?.leadMemberId ?? null : asId(b.leadMemberId) || null, levelKeys: b.levelKeys === undefined ? c?.levelKeys ?? [] : list(b.levelKeys), skills: b.skills === undefined ? c?.skills ?? [] : list(b.skills), description: clean(b.description ?? c?.description).slice(0, 300), active: b.active === undefined ? c?.active !== false : b.active === true };
  } },
  skills: { entity: E.skill, cloudOnly: false, clean: (b, c) => {
    const name = clean(b.name ?? c?.name);
    if (!name) return "Skill name is required.";
    return { name: name.slice(0, 40), active: b.active === undefined ? c?.active !== false : b.active === true };
  } },
  rules: { entity: E.rule, cloudOnly: false, clean: (b, c) => {
    const name = clean(b.name ?? c?.name);
    if (!name) return "Rule name is required.";
    const m = (b.match ?? c?.match ?? {}) as Payload, a = (b.action ?? c?.action ?? {}) as Payload;
    return { name: name.slice(0, 80), order: Number(b.order ?? c?.order) || 100, active: b.active === undefined ? c?.active !== false : b.active === true,
      match: { priorities: list(m.priorities), categories: list(m.categories), sources: list(m.sources), keywords: list(m.keywords), customers: list(m.customers) },
      action: { levelKey: clean(a.levelKey) || null, teamId: asId(a.teamId) || null, skills: list(a.skills) } };
  } },
  escalation: { entity: E.esc, cloudOnly: false, clean: (b, c) => {
    const name = clean(b.name ?? c?.name);
    if (!name) return "Rule name is required.";
    const t = (b.trigger ?? c?.trigger ?? {}) as Payload, g = (b.target ?? c?.target ?? {}) as Payload;
    const type = ["inactive", "sla-breach", "sla-percent"].includes(clean(t.type)) ? clean(t.type) : "inactive";
    const percent = Math.max(0, Math.min(500, Number(t.percent) || 0));
    if (type === "sla-percent" && percent < 1) return "Enter the percent of the SLA time that must be used (1 to 500).";
    const kind = ["next-level", "level", "team", "agent", "admin"].includes(clean(g.kind)) ? clean(g.kind) : "next-level";
    return { name: name.slice(0, 100), active: b.active === undefined ? c?.active !== false : b.active === true,
      trigger: { type, minutes: Math.max(0, Math.min(100000, Number(t.minutes) || 0)), fromLevelKey: clean(t.fromLevelKey), priorities: list(t.priorities), percent },
      target: { kind, levelKey: clean(g.levelKey), teamId: asId(g.teamId) || null, agentId: asId(g.agentId) || null } };
  } },
};

router.get("/noc/meta", async (req, res) => {
  const desk = await requireDesk(req, res); if (!desk) return;
  await ensureSeed();
  const pick = async (name: string) => (await rows(CONFIG[name].entity)).map((r) => ({ id: r.id, ...r.payload }));
  const [levels, designations, teams, skills, rules, escalation, settings, agents] = await Promise.all([
    getLevels(), pick("designations"), pick("teams"), pick("skills"), pick("rules"), pick("escalation"), getSettings(), getAgents(),
  ]);
  res.set("Cache-Control", "no-store");
  res.json({
    me: { id: memberOf(req)!.id, role: roleOf(req), mgmt: desk.mgmt, cloud: isCloud(req), assistantManager: desk.agent?.levelKey === ASSISTANT_MANAGER_KEY, levelKey: desk.agent?.levelKey ?? null, levelRank: desk.agent?.levelRank ?? 0 },
    levels, designations, teams, skills,
    rules: isMgmt(req) ? rules : [], escalation: isMgmt(req) ? escalation : [], settings: isMgmt(req) ? settings : { autoReplyMode: settings.autoReplyMode },
    agents: agents.map((a) => ({ ...a })),
    availability: AVAILABILITY,
  });
});

router.get("/noc/escalation-rules/preview", async (req, res) => {
  if (!requireMgmt(req, res)) return;
  res.set("Cache-Control", "no-store");
  res.json({ items: await previewAutoEscalation() });
});

router.post("/noc/escalation-rules/install-ladder", async (req, res) => {
  if (!requireMgmt(req, res)) return;
  const replaceLegacy = ((req.body ?? {}) as Payload).replaceLegacy !== false;
  res.json(await installLadderPreset({ replaceLegacy }));
});

router.post("/noc/sla/backfill", async (req, res) => {
  if (!requireMgmt(req, res)) return;
  res.json(await backfillSlaDue(Number(((req.body ?? {}) as Payload).days) || 3));
});

router.get("/noc/chase/preview", async (req, res) => {
  if (!requireMgmt(req, res)) return;
  res.set("Cache-Control", "no-store");
  res.json({ items: await previewAutoChase() });
});

router.get("/noc/ai-triage/recent", async (req, res) => {
  if (!requireMgmt(req, res)) return;
  res.set("Cache-Control", "no-store");
  res.json({ configured: true, paidAi: triageEnabled(), items: await recentAiTriage(25) });
});

router.post("/noc/ai-triage/run-recent", async (req, res) => {
  if (!requireMgmt(req, res)) return;
  res.json(await runRecentAiTriage(5));
});

router.post("/noc/ai-triage/:id/apply", async (req, res) => {
  if (!requireMgmt(req, res)) return;
  const id = asId(req.params.id);
  const out = id ? await applyAiTriage(id, clean(memberOf(req)?.payload.name) || "Manager") : null;
  if (!out) return void res.status(404).json({ error: "There is no AI suggestion for that ticket." });
  res.json(out);
});

router.get("/noc/config/:name", async (req, res) => {
  const cfg = CONFIG[req.params.name]; if (!cfg) return void notFound(res);
  if (!(await requireDesk(req, res))) return;
  await ensureSeed();
  res.json((await rows(cfg.entity)).map((r) => ({ id: r.id, ...r.payload })));
});

router.post("/noc/config/:name", async (req, res) => {
  const cfg = CONFIG[req.params.name]; if (!cfg) return void notFound(res);
  if (!(cfg.cloudOnly ? requireCloud(req, res) : requireMgmt(req, res))) return;
  const out = cfg.clean((req.body ?? {}) as Payload);
  if (typeof out === "string") { res.status(400).json({ error: out }); return; }
  if (req.params.name === "levels" && (await rows(cfg.entity)).some((r) => r.payload.key === out.key)) { res.status(409).json({ error: "A level with this key already exists." }); return; }
  const dupe = ["designations", "teams", "skills"].includes(req.params.name) && (await rows(cfg.entity)).some((r) => clean(r.payload.name).toLowerCase() === clean(out.name).toLowerCase());
  if (dupe) { res.status(409).json({ error: "That name already exists." }); return; }
  const row = await insertRow(cfg.entity, out);
  res.status(201).json({ id: row.id, ...row.payload });
});

router.patch("/noc/config/:name/:id", async (req, res) => {
  const cfg = CONFIG[req.params.name]; if (!cfg) return void notFound(res);
  if (!(cfg.cloudOnly ? requireCloud(req, res) : requireMgmt(req, res))) return;
  const row = await getRow(cfg.entity, asId(req.params.id)); if (!row) return void notFound(res);
  const out = cfg.clean((req.body ?? {}) as Payload, row.payload);
  if (typeof out === "string") { res.status(400).json({ error: out }); return; }
  const saved = await saveRow(cfg.entity, row.id, out);
  // Keep the denormalised designation title on profiles in sync when renamed.
  if (req.params.name === "designations") {
    for (const m of await rows("team-member")) if (Number(m.payload.designationId) === row.id) await saveRow("team-member", m.id, { ...m.payload, designation: out.name });
  }
  res.json({ id: row.id, ...(saved?.payload ?? out) });
});

router.delete("/noc/config/:name/:id", async (req, res) => {
  const cfg = CONFIG[req.params.name]; if (!cfg) return void notFound(res);
  if (!(cfg.cloudOnly ? requireCloud(req, res) : requireMgmt(req, res))) return;
  const id = asId(req.params.id);
  const row = await getRow(cfg.entity, id); if (!row) return void notFound(res);
  const members = await rows("team-member");
  if (req.params.name === "designations") {
    const users = members.filter((m) => Number(m.payload.designationId) === id);
    const to = asId(req.query.reassignTo);
    if (users.length && !to) { res.status(409).json({ error: `${users.length} user(s) still hold this designation. Reassign them first, or disable it instead.`, inUse: users.length }); return; }
    if (users.length) {
      const target = await getRow(E.designation, to);
      if (!target || to === id) { res.status(400).json({ error: "Choose a different designation to reassign to." }); return; }
      for (const m of users) await saveRow("team-member", m.id, { ...m.payload, designationId: to, designation: clean(target.payload.name) });
    }
  } else if (req.params.name === "levels") {
    const key = clean(row.payload.key);
    const used = members.filter((m) => clean(m.payload.nocLevel) === key).length + (await rows(E.designation)).filter((d) => clean(d.payload.levelKey) === key).length;
    if (used) { res.status(409).json({ error: "This level is still used by agents or designations. Disable it instead.", inUse: used }); return; }
  } else if (req.params.name === "teams") {
    for (const m of members) if (Array.isArray(m.payload.teamIds) && m.payload.teamIds.map(Number).includes(id)) await saveRow("team-member", m.id, { ...m.payload, teamIds: m.payload.teamIds.map(Number).filter((t: number) => t !== id) });
  } else if (req.params.name === "skills") {
    const name = clean(row.payload.name).toLowerCase();
    for (const m of members) if (Array.isArray(m.payload.skills) && m.payload.skills.some((s: unknown) => clean(s).toLowerCase() === name)) await saveRow("team-member", m.id, { ...m.payload, skills: m.payload.skills.filter((s: unknown) => clean(s).toLowerCase() !== name) });
  }
  await deleteRow(cfg.entity, id);
  res.status(204).end();
});

router.put("/noc/settings", async (req, res) => {
  if (!requireMgmt(req, res)) return;
  await ensureSeed();
  const b = (req.body ?? {}) as Payload;
  const [cur] = await rows(E.settings);
  const mode = ["off", "manual", "automatic"].includes(clean(b.autoReplyMode)) ? clean(b.autoReplyMode) : clean(cur?.payload.autoReplyMode) || "manual";
  const next = { ...(cur?.payload ?? {}), autoReplyMode: mode,
    autoReplySubject: clean(b.autoReplySubject ?? cur?.payload.autoReplySubject).slice(0, 200),
    autoReplyBody: clean(b.autoReplyBody ?? cur?.payload.autoReplyBody).slice(0, 4000),
    defaultTeamId: b.defaultTeamId === undefined ? cur?.payload.defaultTeamId ?? null : asId(b.defaultTeamId) || null,
    defaultLevelKey: clean(b.defaultLevelKey ?? cur?.payload.defaultLevelKey),
    maxLoad: Math.max(1, Math.min(200, Number(b.maxLoad ?? cur?.payload.maxLoad) || 15)),
    autoEscalation: b.autoEscalation === undefined ? cur?.payload.autoEscalation !== false : b.autoEscalation === true,
    autoLevelNewAgents: b.autoLevelNewAgents === undefined ? cur?.payload.autoLevelNewAgents !== false : b.autoLevelNewAgents === true,
    agentsCanEditMailbox: b.agentsCanEditMailbox === undefined ? cur?.payload.agentsCanEditMailbox === true : b.agentsCanEditMailbox === true,
    autoChase: b.autoChase === undefined ? cur?.payload.autoChase === true : b.autoChase === true,
    aiTriage: b.aiTriage === undefined ? cur?.payload.aiTriage === true : b.aiTriage === true,
    aiTriageAutoApply: b.aiTriageAutoApply === undefined ? cur?.payload.aiTriageAutoApply === true : b.aiTriageAutoApply === true,
    supportBotAuto: b.supportBotAuto === undefined ? cur?.payload.supportBotAuto === true : b.supportBotAuto === true,
    chaseFirstHours: Math.max(1, Math.min(2160, Math.round(Number(b.chaseFirstHours ?? cur?.payload.chaseFirstHours) || 48))),
    chaseSecondHours: Math.max(2, Math.min(2160, Math.round(Number(b.chaseSecondHours ?? cur?.payload.chaseSecondHours) || 96))),
    chaseCloseHours: Math.max(3, Math.min(2160, Math.round(Number(b.chaseCloseHours ?? cur?.payload.chaseCloseHours) || 168))),
    complaintSoundRoles: Array.isArray(b.complaintSoundRoles)
      ? b.complaintSoundRoles.map(clean).filter((r) => ["member", "read_only_member", "admin", "super_admin", "director", "ceo", "superadmin"].includes(r))
      : (Array.isArray(cur?.payload.complaintSoundRoles) ? cur.payload.complaintSoundRoles : []) };
  if (cur) await saveRow(E.settings, cur.id, next); else await insertRow(E.settings, next);
  setMailboxFlag(next.agentsCanEditMailbox === true);
  res.json(next);
});

/* ------------------------------ agent profiles ------------------------------ */
router.patch("/noc/agents/:id", async (req, res) => {
  if (!requireMgmt(req, res)) return;
  const m = await getRow("team-member", asId(req.params.id)); if (!m) return void notFound(res);
  // Hierarchy: you can only edit people BELOW your own role (Cloud Administrator: anyone).
  if (!isCloud(req) && roleRank(m.payload.role) >= roleRank(roleOf(req))) return void notFound(res);
  const b = (req.body ?? {}) as Payload;
  const levels = await getLevels();
  const next: Payload = { ...m.payload };
  if (b.designationId !== undefined) {
    const id = asId(b.designationId);
    if (!id) { next.designationId = null; }
    else {
      const d = await getRow(E.designation, id);
      if (!d || d.payload.active === false) { res.status(400).json({ error: "Choose an active designation." }); return; }
      next.designationId = id; next.designation = clean(d.payload.name);
      if (b.nocLevel === undefined && clean(d.payload.levelKey)) next.nocLevel = clean(d.payload.levelKey);
    }
  }
  if (b.nocLevel !== undefined) {
    const k = clean(b.nocLevel);
    if (k && !levels.some((l) => l.key === k)) { res.status(400).json({ error: "Unknown NOC level." }); return; }
    next.nocLevel = k || null;
  }
  if (b.teamIds !== undefined) next.teamIds = ids(b.teamIds);
  if (b.skills !== undefined) next.skills = list(b.skills);
  if (b.availability !== undefined) { if (!(AVAILABILITY as readonly string[]).includes(clean(b.availability))) { res.status(400).json({ error: "Invalid availability." }); return; } next.availability = clean(b.availability); }
  for (const k of ["shiftStart", "shiftEnd"]) if (b[k] !== undefined) { const v = clean(b[k]); if (v && !/^([01]\d|2[0-3]):[0-5]\d$/.test(v)) { res.status(400).json({ error: "Shift times use HH:MM." }); return; } next[k] = v; }
  if (b.managerId !== undefined) { const id = asId(b.managerId); if (id === m.id) { res.status(400).json({ error: "A person cannot manage themselves." }); return; } next.managerId = id || null; }
  if (b.portalAccess !== undefined) next.portalAccess = b.portalAccess === true;
  if (b.notifyEmail !== undefined) next.notifyEmail = b.notifyEmail === true;
  await saveRow("team-member", m.id, next);
  res.json((await getAgents()).find((a) => a.id === m.id));
});

/** Anyone may set their own availability + notification preference. */
/** Self-service: any signed-in person edits THEIR OWN operational profile (rules in lib/self-profile.ts). Admin-owned fields are ignored. */
router.patch("/noc/me", async (req, res) => {
  const m = memberOf(req); if (!m) { res.status(401).json({ error: "Unauthorized" }); return; }
  const row = await getRow("team-member", m.id); if (!row) return void notFound(res);
  const r = applySelfProfile(row.payload, (req.body ?? {}) as Payload);
  if (!r.ok) { res.status(400).json({ error: r.error }); return; }
  if (r.changed.length || (req.body as Payload | undefined)?.notifyEmail !== undefined) await saveRow("team-member", m.id, r.next);
  const agent = (await getAgents()).find((a) => a.id === m.id);
  res.json({ ...agent, changed: r.changed });
});

router.get("/noc/me", async (req, res) => {
  const a = await myAgent(req); if (!a) return void notFound(res);
  const [levels, teams, mgr] = await Promise.all([getLevels(), rows(E.team), a.managerId ? getAgents() : Promise.resolve([])]);
  // Next scheduled shift (from the canonical shift records) for the profile page.
  const now = new Date();
  const upcoming = (await rows("noc-shift"))
    .filter((r) => Array.isArray(r.payload.memberIds) && r.payload.memberIds.map(Number).includes(a.id))
    .flatMap((r) => expandShift(r, now, new Date(now.getTime() + 30 * 86_400_000)))
    .sort((x, y) => x.start.getTime() - y.start.getTime());
  const nextShift = upcoming.find((o) => o.start > now) ?? null;
  res.json({ ...a, nextShift: nextShift ? { startsAt: nextShift.start.toISOString(), endsAt: nextShift.end.toISOString() } : null, levelName: levels.find((l) => l.key === a.levelKey)?.name ?? null,
    teams: teams.filter((t) => a.teamIds.includes(t.id)).map((t) => clean(t.payload.name)),
    managerName: (mgr as Awaited<ReturnType<typeof getAgents>>).find((x) => x.id === a.managerId)?.name ?? null });
});

/* ------------------------------ tickets ------------------------------ */
async function canSee(req: Request, t: ReturnType<typeof adapt>) {
  if (isMgmt(req)) return true;
  const a = await myAgent(req);
  // Agents also see the unrouted pool (no team, nobody assigned) so a new portal complaint is never invisible.
  return Boolean(a && a.levelKey && (t.assigneeId === a.id || (t.teamId != null && a.teamIds.includes(t.teamId)) || (!t.assigneeId && t.teamId == null)));
}
const kindOf = (v: unknown): Kind | null => (v === "ticket" || v === "complaint" ? v : null);

router.get("/noc/tickets", async (req, res) => {
  const desk = await requireDesk(req, res); if (!desk) return;
  const q = clean(req.query.q).toLowerCase(), level = clean(req.query.level), team = asId(req.query.team);
  const assignee = clean(req.query.assignee), state = clean(req.query.state) || "open";
  const [t1, t2] = await Promise.all([rows(ENTITY.ticket), rows(ENTITY.complaint)]);
  const me = desk.agent;
  const out = [...t1.map((r) => adapt("ticket", r)), ...t2.map((r) => adapt("complaint", r))].filter((t) => {
    if (!desk.mgmt && !(me && (t.assigneeId === me.id || (t.teamId != null && me.teamIds.includes(t.teamId)) || (!t.assigneeId && t.teamId == null)))) return false;
    if (state === "open" && !t.open) return false;
    if (state === "closed" && t.open) return false;
    if (level === "none" ? t.level : level && t.level !== level) return false;
    if (team && t.teamId !== team) return false;
    if (assignee === "unassigned" ? t.assigneeId : assignee === "me" ? t.assigneeId !== me?.id : assignee && String(t.assigneeId) !== assignee) return false;
    if (q && !`${t.ref} ${t.subject} ${t.requesterName} ${t.requesterEmail} ${t.company}`.toLowerCase().includes(q)) return false;
    return true;
  }).sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt)).slice(0, 500)
    .map(({ body, ...rest }) => ({ ...rest, snippet: body.slice(0, 160) }));
  res.set("Cache-Control", "no-store");
  res.json(out);
});

router.get("/noc/tickets/:kind/:id", async (req, res) => {
  const kind = kindOf(req.params.kind); if (!kind) return void notFound(res);
  if (!(await requireDesk(req, res))) return;
  const loaded = await loadTicket(kind, asId(req.params.id)); if (!loaded) return void notFound(res);
  if (!(await canSee(req, loaded.ticket))) return void notFound(res);
  const events = (await rows(E.event)).filter((r) => r.payload.kind === kind && Number(r.payload.ticketId) === loaded.row.id)
    .map((r) => ({ at: r.createdAt.toISOString(), type: clean(r.payload.type), by: clean(r.payload.by), detail: clean(r.payload.detail) }));
  const extra = (await rows(kind === "complaint" ? "complaint-activity" : "ticket-activity")).filter((r) => Number(r.payload.ticketId) === loaded.row.id)
    .map((r) => ({ at: clean(r.payload.timestamp) || r.createdAt.toISOString(), type: clean(r.payload.action ?? r.payload.event ?? r.payload.type ?? r.payload.message) || "Activity", by: clean(r.payload.by ?? r.payload.actorName), detail: clean(r.payload.detail) }));
  const timeline = [...events, ...extra].sort((a, b) => Date.parse(a.at) - Date.parse(b.at));
  res.json({ ticket: loaded.ticket, timeline, routeReason: clean(loaded.row.payload.nocRouteReason) });
});

/** An agent picks up an unrouted, unassigned ticket (first come, first served). */
router.post("/noc/tickets/:kind/:id/claim", async (req, res) => {
  const kind = kindOf(req.params.kind); if (!kind) return void notFound(res);
  const desk = await requireDesk(req, res); if (!desk) return;
  const me = desk.agent;
  if (!me?.levelKey) { res.status(400).json({ error: "Your profile has no NOC level yet." }); return; }
  const loaded = await loadTicket(kind, asId(req.params.id)); if (!loaded) return void notFound(res);
  const t = loaded.ticket;
  if (!t.open) { res.status(400).json({ error: "This ticket is already closed." }); return; }
  if (t.assigneeId || t.teamId != null) { res.status(409).json({ error: "Someone already picked this up." }); return; }
  try {
    res.json(await overrideTicket(kind, loaded.row.id, { agentId: me.id, levelKey: me.levelKey, teamId: me.teamIds[0] ?? null }, nameOf(req)));
  } catch (e) { res.status(400).json({ error: e instanceof Error ? e.message : "Could not pick this up." }); }
});

router.post("/noc/tickets/:kind/:id/route", async (req, res) => {
  const kind = kindOf(req.params.kind); if (!kind || !requireMgmt(req, res)) return void (kind || notFound(res));
  const r = await routeTicket(kind, asId(req.params.id), { by: nameOf(req), force: true });
  res.json(r);
});

router.post("/noc/tickets/:kind/:id/escalate", async (req, res) => {
  const kind = kindOf(req.params.kind); if (!kind) return void notFound(res);
  const desk = await requireDesk(req, res); if (!desk) return;
  const loaded = await loadTicket(kind, asId(req.params.id)); if (!loaded || !(await canSee(req, loaded.ticket))) return void notFound(res);
  const b = (req.body ?? {}) as Payload;
  const tg = (b.target ?? {}) as Payload;
  const type = (["next", "level", "agent", "team", "admin", "super_admin", "cloud_admin"].includes(clean(tg.type)) ? clean(tg.type) : "next") as "next" | "level" | "agent" | "team" | "admin" | "super_admin" | "cloud_admin";
  const actorRole = roleOf(req);
  if (type === "cloud_admin" && !isCloud(req) && actorRole !== "super_admin") { res.status(403).json({ error: "Only Super Admin or Cloud Administrator can escalate to Cloud Administrator." }); return; }
  if (type === "super_admin" && !isCloud(req) && actorRole !== "super_admin" && actorRole !== "admin") { res.status(403).json({ error: "Only Admin, Super Admin or Cloud Administrator can escalate to Super Admin." }); return; }
  if (type === "admin" && desk.mgmt && !isCloud(req)) { res.status(403).json({ error: "Admin is the receiving management layer for NOC escalations." }); return; }
  if (type === "admin" && !desk.mgmt && !desk.agent?.levelKey) { res.status(403).json({ error: "NOC users must have a NOC level to escalate to Admin." }); return; }
  if (!desk.mgmt && (type === "team" || (type === "agent" && !(await getAgents()).find((a) => a.id === asId(tg.agentId) && a.levelRank > (desk.agent?.levelRank ?? 0)))))
    { res.status(403).json({ error: "NOC users can escalate upward to the next/higher NOC level or Admin." }); return; }
  try {
    const t = await escalateTicket(kind, loaded.row.id, { type, levelKey: clean(tg.levelKey), agentId: asId(tg.agentId), teamId: asId(tg.teamId) || undefined }, { by: nameOf(req), reason: clean(b.reason).slice(0, 400), allowDown: false });
    res.json(t);
  } catch (e) { res.status(400).json({ error: e instanceof Error ? e.message : "Could not escalate." }); }
});

/* ------------------------------ escalation desk ------------------------------
 * One place to hand a ticket you cannot resolve to a named person on a higher layer.
 * Every escalation is stored with the people, the reason and the REAL delivery result of its alert
 * (in-app alert saved? e-mail accepted by the mail server?), so the table never guesses.
 */
const ESC_ENTITY = "noc-escalation";
const MGMT_LEVEL_KEY: Record<string, string> = { admin: "manager", super_admin: "senior_manager", superadmin: "cloud_admin" };
type AgentRec = Awaited<ReturnType<typeof getAgents>>[number];
const errText = (e: unknown) => (e instanceof Error ? e.message : String(e)).slice(0, 300);
const escView = (r: Row): Payload & { id: number; createdAt: string; updatedAt: string } => ({ ...r.payload, id: r.id, createdAt: r.createdAt.toISOString(), updatedAt: r.updatedAt.toISOString() });
async function levelNameMap() { return new Map((await getLevels()).map((l) => [l.key, l.name])); }

async function deliverEscalationAlert(target: AgentRec, p: Payload): Promise<Payload> {
  const alert = buildAlert({
    ref: clean(p.ticketRef), subject: clean(p.subject), priority: clean(p.priority) || "medium", status: clean(p.ticketStatus),
    requesterName: clean(p.requesterName), requesterEmail: clean(p.requesterEmail), company: clean(p.company),
    fromName: clean(p.fromName), fromLabel: clean(p.fromLabel), toName: clean(p.toName), toLabel: clean(p.toLabel),
    reason: clean(p.reason), problem: clean(p.problem), actionsTaken: clean(p.actionsTaken),
  });
  let inApp: Channel;
  try {
    const saved = await insertRow("noc-notification", { memberId: target.id, title: alert.title, body: alert.body, link: "/escalations" });
    inApp = saved?.id ? { ok: true } : { ok: false, error: "The in-app alert could not be saved." };
  } catch (e) { inApp = { ok: false, error: errText(e) }; }
  let email: EmailChannel;
  if (!target.email) email = { status: "skipped", message: "This person has no e-mail address on file; the in-app alert was used." };
  else if (!target.notifyEmail) email = { status: "skipped", message: "This person turned off e-mail alerts; the in-app alert was used." };
  else {
    try {
      const { sendSupportAlertEmail } = await import("../lib/support-inbox");
      const sent = await sendSupportAlertEmail({ to: [target.email], fromName: `${(await orgSettings()).companyName} NOC`, subject: alert.subject, text: alert.text });
      email = sent.ok ? { status: "sent", message: sent.message } : { status: "failed", message: sent.message };
    } catch (e) { email = { status: "failed", message: errText(e) }; }
  }
  return { overall: summarizeDelivery(inApp, email), label: OVERALL_LABEL[summarizeDelivery(inApp, email)], inApp, email, at: new Date().toISOString() };
}

/** Who this person may escalate to (higher layers only), with designation and availability. */
router.get("/noc/escalations/targets", async (req, res) => {
  const desk = await requireDesk(req, res); if (!desk || !desk.agent) return;
  const names = await levelNameMap();
  const everyone = await getAgents();
  const emptyReason = emptyTargetsReason(desk.agent, everyone, { levelName: names.get(desk.agent.levelKey ?? "") });
  const targets = eligibleTargets(desk.agent, everyone).map((a) => ({
    id: a.id, name: a.name, designation: a.designation, label: ladderLabel(a, names.get(a.levelKey ?? "")), role: a.role, levelKey: a.levelKey,
    availability: a.availability, onDuty: a.onDuty, load: a.load, canEmail: Boolean(a.email && a.notifyEmail),
  }));
  res.set("Cache-Control", "no-store");
  const nextAgent = pickNext(desk.agent, everyone);
  const ladder = ladderAbove(desk.agent, everyone, (a) => ladderLabel(a, names.get(a.levelKey ?? "")));
  res.json({ nextId: nextAgent?.id ?? null, ladder, from: { name: desk.agent.name, label: ladderLabel(desk.agent, names.get(desk.agent.levelKey ?? "")), designation: desk.agent.designation }, targets, emptyReason });
});

router.get("/noc/escalations", async (req, res) => {
  const desk = await requireDesk(req, res); if (!desk || !desk.agent) return;
  const scope = clean(req.query.scope) || "sent";
  if (scope === "all" && !desk.mgmt) return void res.status(403).json({ error: "Only management can see every escalation." });
  const me = desk.agent.id;
  const out = (await rows(ESC_ENTITY)).map(escView).filter((r) => (scope === "all" ? true : scope === "received" ? Number(r.toId) === me : Number(r.fromId) === me)).slice(0, 300);
  res.set("Cache-Control", "no-store");
  res.json(out);
});

router.post("/noc/escalations", async (req, res) => {
  const desk = await requireDesk(req, res); if (!desk || !desk.agent) return;
  const b = (req.body ?? {}) as Payload;
  const kind = kindOf(b.kind), ticketId = asId(b.ticketId);
  // "Next level": the nearest higher layer (L1 -> L2 -> L3 ...), chosen by the server so nobody can skip a level by accident.
  const toId = b.next === true ? (pickNext(desk.agent, await getAgents())?.id ?? 0) : asId(b.toAgentId);
  if (!kind || !ticketId || !toId) return void res.status(400).json({ error: "Choose a ticket and the person to escalate to (or nobody is active above you)." });
  const input = validateEscalationInput(b);
  if (!input.ok) return void res.status(400).json({ error: input.error });
  const loaded = await loadTicket(kind, ticketId);
  if (!loaded || !(await canSee(req, loaded.ticket))) return void notFound(res);
  const t = loaded.ticket;
  if (!t.open) return void res.status(400).json({ error: "This ticket is already closed." });
  const actor = desk.agent;
  const target = eligibleTargets(actor, await getAgents()).find((a) => a.id === toId);
  if (!target) return void res.status(403).json({ error: "You can only escalate upward, to an active person on a higher layer." });
  if (t.assigneeId === target.id) return void res.status(400).json({ error: "This ticket is already assigned to that person." });

  const names = await levelNameMap();
  const fromLabel = ladderLabel(actor, names.get(actor.levelKey ?? ""));
  const toLabel = ladderLabel(target, names.get(target.levelKey ?? ""));
  const record: Payload = {
    kind, ticketId, ticketRef: t.ref, subject: t.subject, description: t.body.slice(0, 1000), priority: t.priority, ticketStatus: t.status,
    requesterName: t.requesterName, requesterEmail: t.requesterEmail, company: t.company, category: t.category,
    reason: input.value.reason, problem: input.value.problem, actionsTaken: input.value.actionsTaken,
    fromId: actor.id, fromName: actor.name, fromRole: actor.role, fromLevel: actor.levelKey, fromLabel, fromDesignation: actor.designation,
    toId: target.id, toName: target.name, toRole: target.role, toLevel: target.levelKey, toLabel, toDesignation: target.designation,
    hop: `${fromLabel} → ${toLabel}`, status: "open", delivery: { overall: "pending", label: "Sending" },
  };
  const created = await insertRow(ESC_ENTITY, record);
  try {
    await apply(kind, loaded.row, { teamId: t.teamId, level: target.levelKey ?? MGMT_LEVEL_KEY[target.role] ?? null, agent: target }, nameOf(req),
      `Escalated ${fromLabel} → ${toLabel}`, `${nameOf(req)} escalated ${t.ref} to ${target.name} (${toLabel}) — ${input.value.reason}`.slice(0, 400),
      { nocEscalationCount: t.escalationCount + 1 }, { notify: false });
  } catch (e) {
    await deleteRow(ESC_ENTITY, created.id).catch(() => undefined);
    return void res.status(500).json({ error: `The ticket could not be handed over: ${errText(e)}` });
  }
  const delivery = await deliverEscalationAlert(target, record);
  const saved = await saveRow(ESC_ENTITY, created.id, { ...record, delivery: { ...delivery, attempts: 1 } });
  res.status(201).json(escView(saved ?? created));
});

/** Send the alert again (for example after fixing the mail settings). Sender or management only. */
router.post("/noc/escalations/:id/retry", async (req, res) => {
  const desk = await requireDesk(req, res); if (!desk || !desk.agent) return;
  const row = await getRow(ESC_ENTITY, asId(req.params.id)); if (!row) return void notFound(res);
  if (!desk.mgmt && Number(row.payload.fromId) !== desk.agent.id) return void notFound(res);
  const target = (await getAgents()).find((a) => a.id === Number(row.payload.toId));
  if (!target || !target.active) return void res.status(400).json({ error: "The person this was escalated to is no longer active." });
  const delivery = await deliverEscalationAlert(target, row.payload);
  const attempts = (Number((row.payload.delivery as Payload | undefined)?.attempts) || 1) + 1;
  const saved = await saveRow(ESC_ENTITY, row.id, { ...row.payload, delivery: { ...delivery, attempts } });
  res.json(escView(saved ?? row));
});

/** The receiving person confirms they have it; the sender is told. */
router.post("/noc/escalations/:id/ack", async (req, res) => {
  const desk = await requireDesk(req, res); if (!desk || !desk.agent) return;
  const row = await getRow(ESC_ENTITY, asId(req.params.id)); if (!row) return void notFound(res);
  if (Number(row.payload.toId) !== desk.agent.id) return void notFound(res);
  if (row.payload.status === "acknowledged") return void res.json(escView(row));
  const saved = await saveRow(ESC_ENTITY, row.id, { ...row.payload, status: "acknowledged", ackAt: new Date().toISOString(), ackBy: desk.agent.name });
  if (Number(row.payload.fromId)) void notifyMember(Number(row.payload.fromId), `Escalation acknowledged: ${clean(row.payload.ticketRef)}`, `${desk.agent.name} acknowledged your escalation.`, "/escalations");
  res.json(escView(saved ?? row));
});

/** Delete escalations (bulk). Management: any. Everyone else: only closed ones they sent or received. */
router.post("/noc/escalations/delete", async (req, res) => {
  const desk = await requireDesk(req, res); if (!desk || !desk.agent) return;
  const wanted = ids((req.body ?? {}).ids).slice(0, 200);
  if (!wanted.length) return void res.status(400).json({ error: "Choose at least one escalation." });
  let deleted = 0, skipped = 0;
  for (const id of wanted) {
    const row = await getRow(ESC_ENTITY, id);
    if (!row || !mayDeleteEscalation(row.payload, desk.agent.id, desk.mgmt)) { skipped += 1; continue; }
    if (await deleteRow(ESC_ENTITY, id)) deleted += 1; else skipped += 1;
  }
  res.json({ deleted, skipped });
});

router.post("/noc/tickets/:kind/:id/deescalate", async (req, res) => {
  const kind = kindOf(req.params.kind); if (!kind || !requireMgmt(req, res)) return void (kind || notFound(res));
  try { res.json(await deescalateTicket(kind, asId(req.params.id), nameOf(req))); }
  catch (e) { res.status(400).json({ error: e instanceof Error ? e.message : "Could not de-escalate." }); }
});

router.post("/noc/tickets/:kind/:id/override", async (req, res) => {
  const kind = kindOf(req.params.kind); if (!kind) return void notFound(res);
  const b = (req.body ?? {}) as Payload;
  if (!isMgmt(req)) {
    // An Assistant Manager may reassign inside their own team only (no priority change, no moving it to another team).
    const me = await myAgent(req);
    const loaded = me?.levelKey === ASSISTANT_MANAGER_KEY ? await loadTicket(kind, asId(req.params.id)) : null;
    const teamNow = loaded?.ticket.teamId ?? null;
    const teamNext = b.teamId === undefined ? teamNow : asId(b.teamId) || null;
    const ok = Boolean(me && loaded && teamNow != null && me.teamIds.includes(teamNow) && teamNext != null && me.teamIds.includes(teamNext) && b.priority === undefined);
    if (!ok) return void notFound(res);
  }
  try {
    res.json(await overrideTicket(kind, asId(req.params.id), {
      teamId: b.teamId === undefined ? undefined : asId(b.teamId) || null,
      levelKey: b.levelKey === undefined ? undefined : clean(b.levelKey) || null,
      agentId: b.agentId === undefined ? undefined : asId(b.agentId) || null,
      priority: b.priority === undefined ? undefined : clean(b.priority),
    }, nameOf(req)));
  } catch (e) { res.status(400).json({ error: e instanceof Error ? e.message : "Override failed." }); }
});

router.post("/noc/tickets/:kind/:id/auto-reply", async (req, res) => {
  const kind = kindOf(req.params.kind); if (!kind) return void notFound(res);
  const desk = await requireDesk(req, res); if (!desk) return;
  const loaded = await loadTicket(kind, asId(req.params.id)); if (!loaded || !(await canSee(req, loaded.ticket))) return void notFound(res);
  const sent = await sendAutoReply(kind, loaded.row.id, nameOf(req));
  res.json({ sent });
});

/** Internal note: never customer-visible. */
router.post("/noc/tickets/:kind/:id/note", async (req, res) => {
  const kind = kindOf(req.params.kind); if (!kind) return void notFound(res);
  if (!(await requireDesk(req, res))) return;
  const loaded = await loadTicket(kind, asId(req.params.id)); if (!loaded || !(await canSee(req, loaded.ticket))) return void notFound(res);
  const text = clean((req.body as Payload)?.text).slice(0, 4000);
  if (!text) { res.status(400).json({ error: "Write a note." }); return; }
  await logEvent(kind, loaded.row.id, "Internal note", nameOf(req), text);
  if (kind === "complaint") await insertRow("complaint-message", { ticketId: loaded.row.id, authorType: "agent", authorName: nameOf(req), internal: true, body: text, attachments: [] });
  await touchAgentActivity(kind, loaded.row.id);
  res.status(201).json({ ok: true });
});

router.get("/noc/dashboard", async (req, res) => {
  const desk = await requireDesk(req, res); if (!desk) return;
  res.set("Cache-Control", "no-store");
  res.json(await buildDashboard({ all: desk.mgmt, memberId: memberOf(req)!.id, teamIds: desk.agent?.teamIds ?? [] }));
});

router.post("/noc/run-escalation", async (req, res) => {
  if (!requireCloud(req, res)) return;
  res.json({ escalated: await runAutoEscalation() });
});

void opOne;
export default router;
