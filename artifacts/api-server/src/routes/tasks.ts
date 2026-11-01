/**
 * Tasks API (stored in the generic records table, entity "task"; no migration).
 *
 *   GET    /tasks?scope=mine|created|all&status=&q=   list (all = management only)
 *   GET    /tasks/summary                            counters for "my" open tasks
 *   POST   /tasks                                    create (owner defaults to you)
 *   PATCH  /tasks/:id                                edit / change status (owner, creator or management)
 *   DELETE /tasks/:id                                owner, creator or management
 *
 * Finishing a repeating task creates the next one. Assigning a task to someone else notifies them.
 */
import { Router, type IRouter, type Request, type Response } from "express";
import { create, one, records, remove, update, type Stored } from "./operation";
import { notifyMember } from "../lib/noc-engine";
import { publish } from "../lib/realtime";
import { roleRank } from "../lib/roles";
import { TASK_ENTITY, STATUSES, addComment, buildTask, canEditTask, compareTasks, matchesQuery, nextDue, summarize, taskState, visibleTo, type TaskData } from "../lib/tasks";
import { completionAlert } from "../lib/task-alerts";

const router: IRouter = Router();
const clean = (v: unknown) => String(v ?? "").trim();
const memberOf = (req: Request) => (req as Request & { member?: Stored }).member;
const roleOf = (req: Request) => clean(memberOf(req)?.payload.role) || "member";
const isMgmt = (req: Request) => roleRank(roleOf(req)) >= 1;
const idParam = (v: string | string[] | undefined) => { const n = Number(Array.isArray(v) ? v[0] : v); return Number.isInteger(n) && n > 0 ? n : 0; };
const data = (s: Stored) => s.payload as unknown as TaskData;
const view = (s: Stored, now = Date.now()) => ({ id: s.id, createdAt: s.createdAt.toISOString(), updatedAt: s.updatedAt.toISOString(), ...data(s), state: taskState(data(s), now) });

function actor(req: Request, res: Response) {
  const m = memberOf(req);
  if (!m) { res.status(401).json({ error: "Sign in required." }); return null; }
  if (roleOf(req) === "read_only_member") { res.status(403).json({ error: "Read-only members cannot change tasks." }); return null; }
  return { id: m.id, name: clean(m.payload.name) || "User" };
}

async function ownerNameFor(ownerId: number | null, fallback: string) {
  if (!ownerId) return fallback;
  const m = await one("team-member", ownerId);
  return clean(m?.payload.name) || fallback;
}

router.get("/tasks/summary", async (req, res) => {
  const m = memberOf(req);
  if (!m) return void res.status(401).json({ error: "Sign in required." });
  const mine = (await records(TASK_ENTITY)).map(data).filter((t) => t.ownerId === m.id);
  res.set("Cache-Control", "no-store");
  res.json(summarize(mine, Date.now()));
});

router.get("/tasks", async (req, res) => {
  const m = memberOf(req);
  if (!m) return void res.status(401).json({ error: "Sign in required." });
  const scope = clean(req.query.scope) || "mine";
  if (scope === "all" && !isMgmt(req)) return void res.status(403).json({ error: "Only management can see every task." });
  const status = clean(req.query.status);
  const q = clean(req.query.q);
  const now = Date.now();
  const out = (await records(TASK_ENTITY))
    .filter((s) => visibleTo(data(s), m.id, isMgmt(req), scope))
    .filter((s) => (STATUSES.includes(status as never) ? data(s).status === status : true))
    .filter((s) => matchesQuery(data(s), q))
    .sort((a, b) => compareTasks(data(a), data(b), now))
    .slice(0, 500)
    .map((s) => view(s, now));
  res.set("Cache-Control", "no-store");
  res.json(out);
});

router.post("/tasks", async (req, res) => {
  const me = actor(req, res); if (!me) return;
  const body = (req.body ?? {}) as Record<string, unknown>;
  const built = buildTask(body, undefined, me, Date.now());
  if (!built.ok) return void res.status(400).json({ error: built.error });
  built.value.ownerName = await ownerNameFor(built.value.ownerId, me.name);
  const saved = await create(TASK_ENTITY, built.value as never);
  if (built.value.ownerId && built.value.ownerId !== me.id) {
    void notifyMember(built.value.ownerId, `New task from ${me.name}`, built.value.title, "/tasks");
  }
  publish({ type: "tasks-changed" });
  res.status(201).json(view(saved));
});

router.patch("/tasks/:id", async (req, res) => {
  const me = actor(req, res); if (!me) return;
  const id = idParam(req.params.id);
  const cur = id ? await one(TASK_ENTITY, id) : undefined;
  if (!cur) return void res.status(404).json({ error: "Task not found." });
  if (!canEditTask(data(cur), me.id, isMgmt(req))) return void res.status(403).json({ error: "Only the owner, the creator or management can change this task." });
  const now = Date.now();
  const built = buildTask((req.body ?? {}) as Record<string, unknown>, data(cur), me, now);
  if (!built.ok) return void res.status(400).json({ error: built.error });
  const before = data(cur);
  if (built.value.ownerId !== before.ownerId) built.value.ownerName = await ownerNameFor(built.value.ownerId, built.value.ownerName);
  const saved = await update(TASK_ENTITY, id, built.value as never);
  if (!saved) return void res.status(404).json({ error: "Task not found." });
  if (built.value.ownerId && built.value.ownerId !== before.ownerId && built.value.ownerId !== me.id) {
    void notifyMember(built.value.ownerId, `Task assigned to you by ${me.name}`, built.value.title, "/tasks");
  }
  // Completion alert with a real colour: green = finished on time (or no due time), yellow = finished after the due time.
  // It goes to the owner, to whoever created the task, and to the person who finished it.
  if (built.value.status === "done" && before.status !== "done") {
    const a = completionAlert({ title: built.value.title, dueAt: built.value.dueAt }, now);
    const to = new Set<number>([built.value.ownerId, built.value.createdById, me.id].filter((x): x is number => typeof x === "number" && x > 0));
    for (const id of to) void notifyMember(id, a.title, id === me.id ? a.body : `${me.name}: ${a.body}`, "/tasks", a.level);
  }
  // Finishing a repeating task schedules the next one (once: only on the open -> done change).
  if (built.value.status === "done" && before.status !== "done" && built.value.repeat !== "none") {
    const due = nextDue(built.value.dueAt, built.value.repeat, now);
    await create(TASK_ENTITY, { ...built.value, status: "todo", dueAt: due, completedAt: null, checklist: built.value.checklist.map((c) => ({ ...c, done: false })) } as never);
  }
  publish({ type: "tasks-changed" });
  res.json(view(saved));
});

router.post("/tasks/:id/comments", async (req, res) => {
  const me = actor(req, res); if (!me) return;
  const id = idParam(req.params.id);
  const cur = id ? await one(TASK_ENTITY, id) : undefined;
  if (!cur) return void res.status(404).json({ error: "Task not found." });
  const t = data(cur);
  if (!(t.ownerId === me.id || t.createdById === me.id || isMgmt(req))) return void res.status(403).json({ error: "You can comment on tasks you own, created, or manage." });
  const added = addComment(t.comments, (req.body as { body?: unknown })?.body, me, Date.now());
  if (!added.ok) return void res.status(400).json({ error: added.error });
  const saved = await update(TASK_ENTITY, id, { ...cur.payload, comments: added.comments } as never);
  if (!saved) return void res.status(404).json({ error: "Task not found." });
  for (const to of new Set([t.ownerId, t.createdById])) {
    if (to && to !== me.id) void notifyMember(to, `${me.name} commented on “${t.title.slice(0, 60)}”`, added.comment.body.slice(0, 200), "/board");
  }
  publish({ type: "tasks-changed" });
  res.status(201).json(view(saved));
});

router.delete("/tasks/:id", async (req, res) => {
  const me = actor(req, res); if (!me) return;
  const id = idParam(req.params.id);
  const cur = id ? await one(TASK_ENTITY, id) : undefined;
  if (!cur) return void res.status(404).json({ error: "Task not found." });
  if (!canEditTask(data(cur), me.id, isMgmt(req))) return void res.status(403).json({ error: "Only the owner, the creator or management can delete this task." });
  await remove(TASK_ENTITY, id);
  publish({ type: "tasks-changed" });
  res.json({ ok: true });
});

export default router;
