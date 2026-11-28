/**
 * HR Plus (Phase 8): appraisal cycles with employee self-assessment, and attendance against the duty roster.
 * Built on the EXISTING team roster, Performance reviews (recorded where they always were), the HR audit trail, clock-in/out and NOC shifts.
 *
 *   GET  /hr/appraisals                       cycles with who has done their self-assessment and who has been reviewed (HR Manager, CEO, Director Operations)
 *   POST /hr/appraisals                       open a cycle for everyone or chosen employees (HR Manager)
 *   POST /hr/appraisals/:id/close             close a cycle (HR Manager)
 *   GET  /hr/my/appraisals                    any employee: the open cycles they are in, and their own self-assessment
 *   POST /hr/my/appraisals/:id/self           any employee: submit their own self-assessment, once per cycle
 *   GET  /hr/roster-adherence?from=&to=       rostered NOC shifts against first clock-in: on time, late, no clock-in recorded
 *
 * Reviews are NOT written here: the reviewer records them in Performance (HR Manager, CEO, Director Operations) and the cycle counts them.
 * Nothing is edited or deleted. "No clock-in recorded" is not called absence: not everyone uses clock-in. Shift times use the server's clock.
 */
import { Router, type IRouter, type Request, type Response } from "express";
import { create, records, type Stored } from "./operation";
import { SHIFT, expandShift, getAgents, rows as nocRows } from "../lib/noc-engine";
import { REVIEW_ENTITY } from "./performance";
import { HR_ENTITIES as H, HR_VIEW_ROLES, HR_WRITE_ROLES, sessionOf } from "../lib/hr";
import { today } from "../lib/records-util";
import { HP, adherence, adherenceByPerson, cycleProgress, cycleSummary, validateCycle, validateSelf, type CycleRow, type Occurrence, type ReviewLite, type SelfLite } from "../lib/hr-plus";

const router: IRouter = Router();
type Actor = { id: number; name: string; role: string };
const clean = (v: unknown) => String(v ?? "").trim();
const idParam = (v: unknown) => { const n = Number(Array.isArray(v) ? v[0] : v); return Number.isInteger(n) && n > 0 ? n : 0; };

function me(req: Request): Actor | null {
  const m = (req as Request & { member?: Stored }).member;
  return m ? { id: m.id, name: clean(m.payload.name) || clean(m.payload.email) || "User", role: clean(m.payload.role) || "member" } : null;
}
function desk(req: Request, res: Response, write = false): Actor | null {
  const a = me(req);
  if (!a) { res.status(401).json({ error: "Sign in required." }); return null; }
  if (!HR_VIEW_ROLES.has(a.role)) { res.status(404).json({ error: "Not found" }); return null; }
  if (write && !HR_WRITE_ROLES.has(a.role)) { res.status(403).json({ error: "Only the HR Manager or the Cloud Administrator can change HR records." }); return null; }
  res.set("Cache-Control", "no-store");
  return a;
}
function employee(req: Request, res: Response): Actor | null {
  const a = me(req);
  if (!a) { res.status(401).json({ error: "Sign in required." }); return null; }
  if (a.role === "read_only_member") { res.status(403).json({ error: "Read-only members take no part in appraisals." }); return null; }
  res.set("Cache-Control", "no-store");
  return a;
}
const log = (a: Actor, action: string, detail: Record<string, unknown>) =>
  create(H.audit, { at: new Date().toISOString(), actorId: a.id, actorName: a.name, actorRole: a.role, action, ...detail }).catch(() => undefined);

/* ------------------------------ data access ------------------------------ */
export async function cycles(): Promise<CycleRow[]> {
  const [list, ev] = await Promise.all([records(HP.cycle), records(HP.event)]);
  const closed = new Set(ev.filter((e) => clean(e.payload.type) === "closed").map((e) => Number(e.payload.cycleId)));
  return list.sort((a, b) => b.id - a.id).map((r) => ({
    id: r.id, name: clean(r.payload.name), periodFrom: clean(r.payload.periodFrom), periodTo: clean(r.payload.periodTo), selfDue: clean(r.payload.selfDue), reviewDue: clean(r.payload.reviewDue),
    participants: (Array.isArray(r.payload.participants) ? r.payload.participants : []).map((p: any) => ({ id: Number(p.id), name: clean(p.name) })), closed: closed.has(r.id),
  }));
}
export async function selfs(): Promise<Array<SelfLite & { achievements: string; challenges: string; goals: string }>> {
  return (await records(HP.self)).map((r) => ({ cycleId: Number(r.payload.cycleId), employeeId: Number(r.payload.employeeId), rating: Number(r.payload.rating), at: clean(r.payload.at) || r.createdAt.toISOString(), achievements: clean(r.payload.achievements), challenges: clean(r.payload.challenges), goals: clean(r.payload.goals) }));
}
export async function reviews(): Promise<ReviewLite[]> {
  return (await records(REVIEW_ENTITY)).map((r) => ({ id: r.id, employeeId: Number(r.payload.employeeId), period: clean(r.payload.period), rating: Number(r.payload.rating), supersedes: r.payload.supersedes == null ? null : Number(r.payload.supersedes) }));
}

/* ------------------------------ appraisal cycles ------------------------------ */
router.get("/hr/appraisals", async (req, res): Promise<void> => {
  if (!desk(req, res)) return;
  const [list, sf, rv] = await Promise.all([cycles(), selfs(), reviews()]);
  const t = today(Date.now());
  res.json({
    cycles: list.map((c) => { const progress = cycleProgress(c, sf, rv, t); return { id: c.id, name: c.name, periodFrom: c.periodFrom, periodTo: c.periodTo, selfDue: c.selfDue, reviewDue: c.reviewDue, closed: c.closed, summary: cycleSummary(progress), progress }; }),
    note: "Reviews are written in Performance. A cycle counts a review when it covers a month inside the cycle period and has not been replaced by a newer version.",
  });
});

router.post("/hr/appraisals", async (req, res): Promise<void> => {
  const a = desk(req, res, true); if (!a) return;
  const v = validateCycle(req.body);
  if (!v.ok) { res.status(400).json({ error: v.error }); return; }
  const people = (await getAgents()).filter((p) => p.active && p.role !== "read_only_member");
  const chosen = v.value.participantIds ? people.filter((p) => v.value.participantIds!.includes(p.id)) : people;
  if (v.value.participantIds && chosen.length !== v.value.participantIds.length) { res.status(404).json({ error: "One of the chosen employees was not found or is not active." }); return; }
  if (chosen.length === 0) { res.status(400).json({ error: "There are no active employees to include." }); return; }
  const dup = (await cycles()).find((c) => !c.closed && c.name.toLowerCase() === v.value.name.toLowerCase());
  if (dup) { res.status(409).json({ error: "An open cycle with that name already exists." }); return; }
  const { participantIds: _unused, ...rest } = v.value;
  const row = await create(HP.cycle, { ...rest, participants: chosen.map((p) => ({ id: p.id, name: p.name })), createdById: a.id, createdByName: a.name });
  await log(a, "appraisal_cycle_opened", { cycleId: row.id, name: v.value.name, people: chosen.length, outcome: "recorded" });
  res.status(201).json({ id: row.id });
});

router.post("/hr/appraisals/:id/close", async (req, res): Promise<void> => {
  const a = desk(req, res, true); if (!a) return;
  const c = (await cycles()).find((x) => x.id === idParam(req.params.id));
  if (!c) { res.status(404).json({ error: "Appraisal cycle not found." }); return; }
  if (c.closed) { res.status(409).json({ error: "This cycle is already closed." }); return; }
  await create(HP.event, { cycleId: c.id, type: "closed", at: new Date().toISOString(), byId: a.id, byName: a.name, note: clean(req.body?.note).slice(0, 300) });
  await log(a, "appraisal_cycle_closed", { cycleId: c.id, name: c.name, outcome: "recorded" });
  res.json({ id: c.id, closed: true });
});

router.get("/hr/my/appraisals", async (req, res): Promise<void> => {
  const a = employee(req, res); if (!a) return;
  const [list, sf] = await Promise.all([cycles(), selfs()]);
  res.json({ cycles: list.filter((c) => !c.closed && c.participants.some((p) => p.id === a.id)).map((c) => ({ id: c.id, name: c.name, periodFrom: c.periodFrom, periodTo: c.periodTo, selfDue: c.selfDue, mine: sf.find((s) => s.cycleId === c.id && s.employeeId === a.id) ?? null })) });
});

router.post("/hr/my/appraisals/:id/self", async (req, res): Promise<void> => {
  const a = employee(req, res); if (!a) return;
  const c = (await cycles()).find((x) => x.id === idParam(req.params.id));
  if (!c || !c.participants.some((p) => p.id === a.id)) { res.status(404).json({ error: "Appraisal cycle not found." }); return; }
  if (c.closed) { res.status(409).json({ error: "This cycle is closed." }); return; }
  const v = validateSelf(req.body);
  if (!v.ok) { res.status(400).json({ error: v.error }); return; }
  if ((await selfs()).some((s) => s.cycleId === c.id && s.employeeId === a.id)) { res.status(409).json({ error: "You have already submitted your self-assessment for this cycle." }); return; }
  const row = await create(HP.self, { cycleId: c.id, employeeId: a.id, employeeName: a.name, at: new Date().toISOString(), ...v.value });
  await log(a, "appraisal_self_submitted", { cycleId: c.id, employeeId: a.id, outcome: "recorded" });
  res.status(201).json({ id: row.id });
});

/* ------------------------------ attendance against the roster ------------------------------ */
router.get("/hr/roster-adherence", async (req, res): Promise<void> => {
  if (!desk(req, res)) return;
  const now = Date.now();
  const iso = (v: unknown) => (/^\d{4}-\d{2}-\d{2}$/.test(clean(v)) ? clean(v) : "");
  const to = iso(req.query.to) || today(now), from = iso(req.query.from) || today(now - 13 * 86_400_000);
  if (to < from) { res.status(400).json({ error: "The end date cannot be before the start date." }); return; }
  if ((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000 > 31) { res.status(400).json({ error: "Choose at most 31 days." }); return; }
  const fromD = new Date(`${from}T00:00:00`), toD = new Date(`${to}T23:59:59`);
  const [shiftRows, agents, att, ev] = await Promise.all([nocRows(SHIFT), getAgents(), records(H.attendance), records(H.event)]);
  const occ: Occurrence[] = [];
  for (const r of shiftRows) {
    const members = Array.isArray(r.payload.memberIds) ? r.payload.memberIds.map(Number).filter((n) => Number.isInteger(n) && n > 0) : [];
    for (const o of expandShift(r, fromD, toD)) for (const m of members) occ.push({ shiftId: o.shiftId, memberId: m, date: o.date, startMs: o.start.getTime(), endMs: o.end.getTime() });
  }
  const outs = new Map<number, Array<{ type: string; at: string }>>();
  for (const e of ev) if (e.payload.attendanceId !== undefined) { const k = Number(e.payload.attendanceId); outs.set(k, [...(outs.get(k) ?? []), { type: clean(e.payload.type), at: clean(e.payload.at) }]); }
  const sessions = att.map((r) => sessionOf({ id: r.id, employeeId: Number(r.payload.employeeId), employeeName: clean(r.payload.employeeName), inAt: clean(r.payload.inAt) }, outs.get(r.id) ?? [], now))
    .map((s) => ({ employeeId: s.employeeId, inMs: Date.parse(s.inAt) })).filter((s) => Number.isFinite(s.inMs));
  const names = new Map(agents.map((p) => [p.id, p.name]));
  const rows = adherence(occ, sessions, now);
  res.json({
    from, to, byPerson: adherenceByPerson(rows, names),
    shifts: rows.slice(0, 400).map((r) => ({ shiftId: r.shiftId, memberId: r.memberId, name: names.get(r.memberId) ?? `Member ${r.memberId}`, date: r.date, start: new Date(r.startMs).toISOString(), end: new Date(r.endMs).toISOString(), state: r.state, clockIn: r.clockInMs ? new Date(r.clockInMs).toISOString() : null, lateMinutes: r.lateMinutes })),
    note: "Only rostered NOC shifts are compared. 'No clock-in recorded' means nobody clocked in from two hours before the shift until it ended; it is not proof of absence. Times follow the server clock.",
  });
});

export default router;
