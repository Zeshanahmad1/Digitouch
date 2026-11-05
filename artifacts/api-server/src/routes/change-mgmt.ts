/**
 * Change Management: request, risk, approval and result for network and platform changes. Builds on the NOC Playbook
 * (planned-work windows and the change log); it does not replace them.
 *
 *   GET  /changes?status=active|all       list (newest first)                                         NOC desk, managers, CEO (read only)
 *   POST /changes/risk                    { ...request }  the risk and the reasons, nothing is saved
 *   POST /changes                         submit a change (needs a rollback plan)                     NOC desk and managers (not the CEO)
 *   GET  /changes/:id                     the change, its risk, approvals, conflicts and history
 *   POST /changes/:id/decision            { decision: "approve"|"reject", note }  never your own change; high / critical risk needs a senior role and two people
 *   POST /changes/:id/start               requester or manager, once approved
 *   POST /changes/:id/complete            { outcome: success|rolled_back|failed, note }   a success is written to the Playbook change log
 *   POST /changes/:id/cancel              the requester, before it starts
 *
 * When the last needed approval arrives and "silence alarms" was ticked, the planned-work window is created (alarms for those targets are recorded
 * but open no tickets during the change). Nothing is edited or deleted: every step is a new record.
 */
import { Router, type IRouter, type Request, type Response } from "express";
import { create, records, type Stored } from "./operation";
import { insertRow, notifyMember } from "../lib/noc-engine";
import { WINDOW, invalidatePlaybook, logChange } from "../lib/playbook-store";
import { validateWindow } from "../lib/planned-work";
import { logger } from "../lib/logger";
import { CH, OUTCOMES, SENIOR_ROLES, approvalsNeeded, canRequest, canView, conflictsWith, isActive, mayDecide, mayRun, riskOf, statusOf, validateChange, type ChangeIn, type Risk, type Status } from "../lib/change-mgmt";

const router: IRouter = Router();
type Actor = { id: number; name: string; role: string };
const clean = (v: unknown) => String(v ?? "").trim();
const idOf = (v: unknown) => { const n = Number(Array.isArray(v) ? v[0] : v); return Number.isInteger(n) && n > 0 ? n : 0; };

function actorOf(req: Request, res: Response): Actor | null {
  const m = (req as Request & { member?: Stored }).member;
  if (!m) { res.status(401).json({ error: "Sign in required." }); return null; }
  const raw = clean(m.payload.role) || "member";
  const role = canView(raw) ? raw : m.payload.nocLevel ? "member" : raw; // an agent with a NOC level counts as a desk member
  if (!canView(role)) { res.status(404).json({ error: "Not found" }); return null; }
  res.set("Cache-Control", "no-store");
  return { id: m.id, name: clean(m.payload.name) || clean(m.payload.email) || "User", role };
}
const guard = (fn: (req: Request, res: Response) => Promise<void>) => (req: Request, res: Response): void => {
  fn(req, res).catch((err) => { logger.error({ err }, "Change management request failed"); if (!res.headersSent) res.status(500).json({ error: "Something went wrong. Nothing was lost; please try again." }); });
};

type Event = { id: number; type: string; at: string; byId: number; by: string; note: string; outcome?: string };
async function load() {
  const [heads, evs] = await Promise.all([records(CH.req), records(CH.ev)]);
  const by = new Map<number, Event[]>();
  for (const e of evs) { const k = Number(e.payload.changeId); const l = by.get(k) ?? []; l.push({ id: e.id, type: clean(e.payload.type), at: clean(e.payload.at), byId: Number(e.payload.byId), by: clean(e.payload.byName), note: clean(e.payload.note), outcome: clean(e.payload.outcome) || undefined }); by.set(k, l); }
  return heads.sort((a, b) => b.id - a.id).map((h) => {
    const p = h.payload as unknown as ChangeIn & { requestedById: number; requestedByName: string; requestedAt: string; risk: Risk; score: number; needed: number; reasons: string[] };
    const events = (by.get(h.id) ?? []).sort((a, b) => a.id - b.id);
    const st = statusOf(p.needed, events);
    return { id: h.id, ...p, status: st.status as Status, approvals: st.approvals, approvedBy: events.filter((e) => e.type === "approved").map((e) => e.byId), events };
  });
}
type Change = Awaited<ReturnType<typeof load>>[number];
const addEvent = (id: number, a: Actor, type: string, note = "", extra: Record<string, unknown> = {}) =>
  create(CH.ev, { changeId: id, type, at: new Date().toISOString(), byId: a.id, byName: a.name, byRole: a.role, note: note.slice(0, 1000), ...extra });
const slots = (list: Change[]) => list.filter((c) => isActive(c.status)).map((c) => ({ id: c.id, startsAt: c.startsAt, endsAt: c.endsAt, targets: c.targets }));
const summary = (c: Change) => ({ id: c.id, title: c.title, type: c.type, risk: c.risk, status: c.status, approvals: c.approvals, needed: c.needed, requestedBy: c.requestedByName, startsAt: c.startsAt, endsAt: c.endsAt, targets: c.targets });

router.get("/changes", guard(async (req, res) => {
  const a = actorOf(req, res); if (!a) return;
  const all = clean(req.query.status) === "all";
  res.json({ changes: (await load()).filter((c) => all || isActive(c.status)).slice(0, 150).map((c) => ({ ...summary(c), mine: c.requestedById === a.id, awaitingMe: c.status === "pending_approval" && mayDecide(a.role, a.id, c.requestedById, c.status, c.risk, c.approvedBy).ok })), can: { request: canRequest(a.role) } });
}));

router.post("/changes/risk", guard(async (req, res) => {
  const a = actorOf(req, res); if (!a) return;
  const v = validateChange(req.body, Date.now());
  if (!v.ok) { res.status(400).json({ error: v.error }); return; }
  const r = riskOf(v.value);
  const conflicts = conflictsWith(v.value, slots(await load()));
  res.json({ ...r, needed: approvalsNeeded(r.risk, v.value.type), seniorOnly: r.risk === "high" || r.risk === "critical", conflicts });
}));

router.post("/changes", guard(async (req, res) => {
  const a = actorOf(req, res); if (!a) return;
  if (!canRequest(a.role)) { res.status(403).json({ error: "Your role cannot submit changes." }); return; }
  const v = validateChange(req.body, Date.now());
  if (!v.ok) { res.status(400).json({ error: v.error }); return; }
  const r = riskOf(v.value), needed = approvalsNeeded(r.risk, v.value.type);
  const existing = await load();
  if (existing.some((c) => isActive(c.status) && c.title.toLowerCase() === v.value.title.toLowerCase())) { res.status(409).json({ error: "An active change with this title already exists." }); return; }
  const row = await create(CH.req, { ...v.value, risk: r.risk, score: r.score, reasons: r.reasons, needed, requestedById: a.id, requestedByName: a.name, requestedAt: new Date().toISOString() });
  void (async () => { for (const m of await records("team-member")) { const role = clean(m.payload.role); if (m.id !== a.id && (r.risk === "high" || r.risk === "critical" ? SENIOR_ROLES.includes(role) : ["admin", ...SENIOR_ROLES].includes(role))) await notifyMember(m.id, `Change waiting: ${v.value.title}`.slice(0, 160), `${r.risk} risk, requested by ${a.name}`, "/change-management", r.risk === "critical" || v.value.type === "emergency" ? "danger" : "info"); } })().catch(() => undefined);
  res.status(201).json({ id: row.id, risk: r.risk, needed, conflicts: conflictsWith(v.value, slots(existing)) });
}));

async function changeOf(req: Request, res: Response): Promise<{ c: Change; all: Change[] } | null> {
  const all = await load(); const c = all.find((x) => x.id === idOf(req.params.id));
  if (!c) { res.status(404).json({ error: "Not found" }); return null; }
  return { c, all };
}
router.get("/changes/:id", guard(async (req, res) => {
  const a = actorOf(req, res); if (!a) return;
  const f = await changeOf(req, res); if (!f) return;
  const { c, all } = f;
  const step = (s: "start" | "complete" | "cancel") => mayRun(a.role, a.id, c.requestedById, c.status, s).ok;
  res.json({
    ...summary(c), description: c.description, impact: c.impact, customerImpact: c.customerImpact, tested: c.tested, rollbackPlan: c.rollbackPlan, validation: c.validation, silenceAlarms: c.silenceAlarms, reasons: c.reasons, score: c.score,
    requestedAt: c.requestedAt, conflicts: conflictsWith(c, slots(all.filter((x) => x.id !== c.id))), emergencyReview: c.type === "emergency" && c.status !== "pending_approval" && c.status !== "rejected" && c.status !== "cancelled",
    events: c.events.map((e) => ({ id: e.id, type: e.type, at: e.at, by: e.by, note: e.note, outcome: e.outcome })),
    can: { decide: c.status === "pending_approval" && mayDecide(a.role, a.id, c.requestedById, c.status, c.risk, c.approvedBy).ok, start: step("start"), complete: step("complete"), cancel: step("cancel") },
  });
}));

router.post("/changes/:id/decision", guard(async (req, res) => {
  const a = actorOf(req, res); if (!a) return;
  const f = await changeOf(req, res); if (!f) return;
  const { c } = f, b = (req.body ?? {}) as Record<string, unknown>, decision = clean(b.decision), note = clean(b.note).slice(0, 1000);
  if (decision !== "approve" && decision !== "reject") { res.status(400).json({ error: "Choose approve or reject." }); return; }
  const g = mayDecide(a.role, a.id, c.requestedById, c.status, c.risk, c.approvedBy);
  if (!g.ok) { res.status(g.status).json({ error: g.error }); return; }
  if (decision === "reject") { if (note.length < 5) { res.status(400).json({ error: "Say why it is rejected (at least 5 characters)." }); return; } await addEvent(c.id, a, "rejected", note); res.json({ status: "rejected" }); return; }
  await addEvent(c.id, a, "approved", note);
  const after = statusOf(c.needed, [...c.events, { id: Number.MAX_SAFE_INTEGER, type: "approved", byId: a.id, at: "", by: "", note: "" }]);
  let windowNote = "";
  if (after.status === "approved" && c.silenceAlarms) {
    // the window is created only now, when the change is fully approved; a rejected or cancelled change never silences anything
    const w = validateWindow({ title: `Change #${c.id}: ${c.title}`.slice(0, 120), startsAt: c.startsAt, endsAt: c.endsAt, targets: c.targets, note: `Approved change #${c.id}` }, Date.now());
    if (w.ok) { const row = await insertRow(WINDOW, { ...w.value, createdBy: `Change #${c.id}` }); invalidatePlaybook(); await addEvent(c.id, a, "window_created", `Planned-work window #${row.id} created.`); windowNote = "window created"; }
    else { await addEvent(c.id, a, "window_skipped", w.error); windowNote = "window not created"; }
  }
  res.json({ status: after.status, approvals: after.approvals, needed: c.needed, ...(windowNote ? { window: windowNote } : {}) });
}));

router.post("/changes/:id/start", guard(async (req, res) => {
  const a = actorOf(req, res); if (!a) return;
  const f = await changeOf(req, res); if (!f) return;
  const g = mayRun(a.role, a.id, f.c.requestedById, f.c.status, "start");
  if (!g.ok) { res.status(g.status).json({ error: g.error }); return; }
  await addEvent(f.c.id, a, "started"); res.json({ status: "in_progress" });
}));
router.post("/changes/:id/complete", guard(async (req, res) => {
  const a = actorOf(req, res); if (!a) return;
  const f = await changeOf(req, res); if (!f) return;
  const g = mayRun(a.role, a.id, f.c.requestedById, f.c.status, "complete");
  if (!g.ok) { res.status(g.status).json({ error: g.error }); return; }
  const b = (req.body ?? {}) as Record<string, unknown>, outcome = clean(b.outcome), note = clean(b.note).slice(0, 1000);
  if (!(OUTCOMES as readonly string[]).includes(outcome)) { res.status(400).json({ error: "Choose success, rolled_back or failed." }); return; }
  if (note.length < 10) { res.status(400).json({ error: "Write what happened (at least 10 characters)." }); return; }
  await addEvent(f.c.id, a, "completed", note, { outcome });
  await logChange({ title: `Change #${f.c.id} ${outcome === "success" ? "completed" : outcome === "rolled_back" ? "rolled back" : "failed"}: ${f.c.title}`.slice(0, 160), kind: "change", target: f.c.targets.join(", "), description: note, by: a.name, auto: true }).catch(() => undefined);
  res.json({ status: outcome === "success" ? "completed" : outcome });
}));
router.post("/changes/:id/cancel", guard(async (req, res) => {
  const a = actorOf(req, res); if (!a) return;
  const f = await changeOf(req, res); if (!f) return;
  const g = mayRun(a.role, a.id, f.c.requestedById, f.c.status, "cancel");
  if (!g.ok) { res.status(g.status).json({ error: g.error }); return; }
  await addEvent(f.c.id, a, "cancelled", clean((req.body ?? {}).note)); res.json({ status: "cancelled" });
}));

export default router;
