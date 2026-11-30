/**
 * NOC shifts / duty roster — ONE schedule record per shift (`noc-shift`), used by
 *   • the notification bell (persisted internal notice)  and
 *   • the e-mail to each assigned person
 * and read by the NOC engine: people with scheduled shifts are only "on duty"
 * inside their shift, which the router uses when picking an agent and the
 * dashboard / profile display.
 *
 *   GET    /shifts?from=YYYY-MM-DD&to=YYYY-MM-DD   Cloud Admin / Super Admin / Admin: all · NOC: own
 *   POST   /shifts                                  Cloud Admin + Super Admin
 *   PATCH  /shifts/:id                              Cloud Admin + Super Admin
 *   DELETE /shifts/:id                              Cloud Admin + Super Admin (instant, no confirmation)
 */
import { Router, type IRouter, type Request, type Response } from "express";
import { roleRank } from "../lib/roles";
import { SHIFT, expandShift, getLevels, getRow, insertRow, invalidateDuty, notifyMember, rows, saveRow, deleteRow, type Row } from "../lib/noc-engine";
import { publicOrigin } from "../lib/support-chat";
import { activity, type Stored } from "./operation";
import { orgSettings } from "./org-settings";

const router: IRouter = Router();
const clean = (v: unknown) => String(v ?? "").trim();
const asId = (v: unknown) => { const n = Number(Array.isArray(v) ? v[0] : v); return Number.isInteger(n) && n > 0 ? n : 0; };
const ids = (v: unknown) => (Array.isArray(v) ? [...new Set(v.map(Number).filter((n) => Number.isInteger(n) && n > 0))] : []);
const actor = (req: Request) => (req as Request & { member?: Stored }).member;
const rank = (req: Request) => roleRank(actor(req)?.payload.role);
const canManage = (req: Request) => rank(req) >= 2;
const nf = (res: Response) => void res.status(404).json({ error: "Not found" });
const DATE = /^\d{4}-\d{2}-\d{2}$/, TIME = /^([01]\d|2[0-3]):[0-5]\d$/;

async function view(r: Row, from: Date, to: Date) {
  const members = await rows("team-member");
  const name = (id: unknown) => clean(members.find((m) => m.id === Number(id))?.payload.name) || "—";
  const p = r.payload;
  const memberIds = ids(p.memberIds);
  return expandShift(r, from, to).map((o) => ({
    id: r.id, date: o.date, start: clean(p.start), end: clean(p.end), startsAt: o.start.toISOString(), endsAt: o.end.toISOString(),
    levelKey: clean(p.levelKey) || null, teamId: p.teamId ? Number(p.teamId) : null, memberIds, memberNames: memberIds.map(name),
    duty: clean(p.duty), supervisorId: p.supervisorId ? Number(p.supervisorId) : null, supervisorName: p.supervisorId ? name(p.supervisorId) : "",
    managerId: p.managerId ? Number(p.managerId) : null, managerName: p.managerId ? name(p.managerId) : "",
    status: clean(p.status) || "scheduled", notes: clean(p.notes), recurrence: clean(p.recurrence) || "none", recurUntil: clean(p.recurUntil), baseDate: clean(p.date),
  }));
}

router.get("/shifts", async (req, res) => {
  const me = actor(req);
  if (!me) { res.status(401).json({ error: "Unauthorized" }); return; }
  const from = DATE.test(clean(req.query.from)) ? new Date(`${clean(req.query.from)}T00:00:00`) : new Date(Date.now() - 86_400_000);
  const to = DATE.test(clean(req.query.to)) ? new Date(`${clean(req.query.to)}T23:59:59`) : new Date(Date.now() + 14 * 86_400_000);
  if (to.getTime() - from.getTime() > 120 * 86_400_000) { res.status(400).json({ error: "Choose a range of 120 days or less." }); return; }
  const seeAll = rank(req) >= 1;
  const out = [];
  for (const r of await rows(SHIFT)) {
    if (!seeAll && !ids(r.payload.memberIds).includes(me.id)) continue;
    out.push(...(await view(r, from, to)));
  }
  out.sort((a, b) => a.startsAt.localeCompare(b.startsAt));
  res.set("Cache-Control", "no-store");
  res.json({ canManage: canManage(req), shifts: out });
});

async function validate(b: Record<string, unknown>, cur?: Record<string, unknown>) {
  const v = (k: string) => (b[k] !== undefined ? b[k] : cur?.[k]);
  const date = clean(v("date")), start = clean(v("start")), end = clean(v("end"));
  if (!DATE.test(date)) return "Choose a valid date.";
  if (!TIME.test(start) || !TIME.test(end)) return "Start and end use HH:MM.";
  if (start === end) return "Start and end cannot be the same.";
  const memberIds = ids(v("memberIds"));
  if (!memberIds.length) return "Select at least one NOC person.";
  const members = await rows("team-member");
  if (memberIds.some((id) => !members.some((m) => m.id === id))) return "Unknown NOC person selected.";
  const levelKey = clean(v("levelKey"));
  if (levelKey && !(await getLevels()).some((l) => l.key === levelKey)) return "Unknown NOC level.";
  const recurrence = ["none", "daily", "weekly"].includes(clean(v("recurrence"))) ? clean(v("recurrence")) : "none";
  const recurUntil = clean(v("recurUntil"));
  if (recurrence !== "none") {
    if (!DATE.test(recurUntil) || recurUntil < date) return "Recurring shifts need an end date on or after the start date.";
    if ((Date.parse(recurUntil) - Date.parse(date)) / 86_400_000 > 366) return "A recurring shift can span at most 366 days.";
  }
  const status = ["scheduled", "completed", "cancelled"].includes(clean(v("status"))) ? clean(v("status")) : "scheduled";
  return {
    date, start, end, memberIds, levelKey, teamId: asId(v("teamId")) || null, duty: clean(v("duty")).slice(0, 120),
    supervisorId: asId(v("supervisorId")) || null, managerId: asId(v("managerId")) || null,
    notes: clean(v("notes")).slice(0, 1000), recurrence, recurUntil: recurrence === "none" ? "" : recurUntil, status,
  };
}

/** Same person cannot hold two overlapping shifts. */
async function overlap(p: Record<string, unknown>, ignoreId?: number) {
  const probe = { id: -1, payload: p, createdAt: new Date(), updatedAt: new Date() } as Row;
  const from = new Date(`${p.date}T00:00:00`);
  const to = new Date(from.getTime() + Math.min(60, Number(p.recurrence === "none" ? 1 : 60)) * 86_400_000);
  const mine = expandShift(probe, from, to);
  for (const r of await rows(SHIFT)) {
    if (r.id === ignoreId || clean(r.payload.status) === "cancelled") continue;
    const shared = ids(r.payload.memberIds).filter((id) => (p.memberIds as number[]).includes(id));
    if (!shared.length) continue;
    for (const a of expandShift(r, from, to)) for (const m of mine) if (a.start < m.end && m.start < a.end) return `Overlaps an existing shift on ${a.date} for the same person.`;
  }
  return null;
}

async function announce(req: Request, r: Row, memberIds: number[], kind: "assigned" | "updated" | "cancelled") {
  const p = r.payload;
  const members = await rows("team-member");
  const origin = publicOrigin(req);
  const base = (process.env.APP_BASE_PATH || "").replace(/\/$/, "");
  const link = "/noc-operations";
  const when = `${clean(p.date)} ${clean(p.start)}–${clean(p.end)}${clean(p.recurrence) !== "none" ? ` (${clean(p.recurrence)} until ${clean(p.recurUntil)})` : ""}`;
  const title = kind === "cancelled" ? "Shift cancelled" : kind === "updated" ? "Shift updated" : "New shift assigned";
  const detail = `${when}${clean(p.duty) ? ` · ${clean(p.duty)}` : ""}${clean(p.notes) ? `\n${clean(p.notes)}` : ""}`;
  for (const id of memberIds) {
    await notifyMember(id, title, `${when}${clean(p.duty) ? ` · ${clean(p.duty)}` : ""}`, link);
    const email = clean(members.find((m) => m.id === id)?.payload.email);
    if (email) {
      void import("../lib/support-inbox").then(async ({ sendSupportAlertEmail }) => {
        const companyName = (await orgSettings()).companyName;
        return sendSupportAlertEmail({
          to: [email], fromName: `${companyName} NOC`, subject: `${title}: ${clean(p.date)} ${clean(p.start)}–${clean(p.end)}`,
          text: `${title}\n\n${detail}\n${origin ? `\nOpen NOC Operations: ${origin}${base}${link}` : ""}`,
        });
      }).catch(() => undefined);
    }
  }
}

router.post("/shifts", async (req, res) => {
  if (!canManage(req)) return nf(res);
  const p = await validate((req.body ?? {}) as Record<string, unknown>);
  if (typeof p === "string") { res.status(400).json({ error: p }); return; }
  const clash = await overlap(p);
  if (clash) { res.status(409).json({ error: clash }); return; }
  const row = await insertRow(SHIFT, { ...p, createdBy: clean(actor(req)?.payload.name), notifiedAt: new Date().toISOString() });
  invalidateDuty();
  await announce(req, row, p.memberIds, "assigned");
  await activity("Shift scheduled", "team", `${p.date} ${p.start}–${p.end} · ${p.memberIds.length} person(s) · by ${clean(actor(req)?.payload.name)}`).catch(() => undefined);
  res.status(201).json({ id: row.id });
});

router.patch("/shifts/:id", async (req, res) => {
  if (!canManage(req)) return nf(res);
  const r = await getRow(SHIFT, asId(req.params.id)); if (!r) return nf(res);
  const p = await validate((req.body ?? {}) as Record<string, unknown>, r.payload);
  if (typeof p === "string") { res.status(400).json({ error: p }); return; }
  if (p.status !== "cancelled") { const clash = await overlap(p, r.id); if (clash) { res.status(409).json({ error: clash }); return; } }
  const before = ids(r.payload.memberIds);
  const saved = await saveRow(SHIFT, r.id, { ...r.payload, ...p });
  invalidateDuty();
  if (saved) {
    if (p.status === "cancelled" && clean(r.payload.status) !== "cancelled") await announce(req, saved, p.memberIds, "cancelled");
    else {
      await announce(req, saved, p.memberIds, before.length && p.memberIds.some((x) => before.includes(x)) ? "updated" : "assigned");
      const removed = before.filter((x) => !p.memberIds.includes(x));
      if (removed.length) await announce(req, saved, removed, "cancelled");
    }
  }
  await activity("Shift updated", "team", `#${r.id} ${p.date} ${p.start}–${p.end} · by ${clean(actor(req)?.payload.name)}`).catch(() => undefined);
  res.json({ ok: true });
});

router.delete("/shifts/:id", async (req, res) => {
  if (!canManage(req)) return nf(res);
  const r = await getRow(SHIFT, asId(req.params.id)); if (!r) return nf(res);
  await announce(req, r, ids(r.payload.memberIds), "cancelled");
  await deleteRow(SHIFT, r.id);
  invalidateDuty();
  await activity("Shift deleted", "team", `#${r.id} ${clean(r.payload.date)} · by ${clean(actor(req)?.payload.name)}`).catch(() => undefined);
  res.status(204).end();
});

export default router;
