/**
 * Tasks: personal and assigned to-dos with a deadline, priority, checklist and optional repeat.
 * Pure logic only (no database, no express) so it is unit-tested; the route stores the result
 * in the generic records table under entity "task".
 */
export const TASK_ENTITY = "task";
export const STATUSES = ["todo", "in_progress", "blocked", "done"] as const;
export const PRIORITIES = ["low", "medium", "high", "urgent"] as const;
export const REPEATS = ["none", "daily", "weekly", "monthly"] as const;
export type TaskStatus = (typeof STATUSES)[number];
export type TaskPriority = (typeof PRIORITIES)[number];
export type TaskRepeat = (typeof REPEATS)[number];
export type ChecklistItem = { text: string; done: boolean };

export type TaskComment = { id: string; byId: number | null; byName: string; body: string; at: string };

export type TaskData = {
  title: string;
  notes: string;
  ownerId: number | null;
  ownerName: string;
  createdById: number | null;
  createdByName: string;
  priority: TaskPriority;
  status: TaskStatus;
  dueAt: string | null;
  ticketRef: string;
  meetingId: number | null;
  tags: string[];
  repeat: TaskRepeat;
  checklist: ChecklistItem[];
  completedAt: string | null;
  comments?: TaskComment[];
};

export type TaskState = "done" | "overdue" | "due_soon" | "open";
const HOUR = 3_600_000;
const DAY = 24 * HOUR;

const clean = (v: unknown) => String(v ?? "").trim();
const pick = <T extends string>(v: unknown, list: readonly T[], fallback: T): T => (list.includes(clean(v) as T) ? (clean(v) as T) : fallback);

function parseDue(v: unknown): string | null | "invalid" {
  if (v === null || v === "" || v === undefined) return null;
  const t = Date.parse(String(v));
  return Number.isFinite(t) ? new Date(t).toISOString() : "invalid";
}

export function cleanChecklist(v: unknown): ChecklistItem[] {
  if (!Array.isArray(v)) return [];
  return v
    .map((i) => ({ text: clean((i as { text?: unknown })?.text).slice(0, 160), done: (i as { done?: unknown })?.done === true }))
    .filter((i) => i.text)
    .slice(0, 30);
}

export function cleanTags(v: unknown): string[] {
  const list = Array.isArray(v) ? v : clean(v).split(",");
  return [...new Set(list.map((t) => clean(t).toLowerCase().replace(/\s+/g, "-").slice(0, 24)).filter(Boolean))].slice(0, 8);
}

type Who = { id: number | null; name: string };

/** Validate a create (cur undefined) or partial update (cur given). Returns the full stored data or an error text. */
export function buildTask(
  body: Record<string, unknown>,
  cur: Partial<TaskData> | undefined,
  actor: Who,
  now: number,
): { ok: true; value: TaskData } | { ok: false; error: string } {
  const title = clean(body.title ?? cur?.title).slice(0, 160);
  if (!title) return { ok: false, error: "A task needs a title." };
  const due = "dueAt" in body ? parseDue(body.dueAt) : (cur?.dueAt ?? null);
  if (due === "invalid") return { ok: false, error: "The due date is not a valid date." };
  const status = pick(body.status ?? cur?.status, STATUSES, "todo");
  const ownerId = "ownerId" in body ? (Number(body.ownerId) > 0 ? Number(body.ownerId) : null) : (cur?.ownerId ?? actor.id);
  const wasDone = cur?.status === "done";
  const value: TaskData = {
    title,
    notes: clean("notes" in body ? body.notes : cur?.notes).slice(0, 2000),
    ownerId,
    ownerName: clean("ownerName" in body ? body.ownerName : cur?.ownerName ?? actor.name).slice(0, 80),
    createdById: cur?.createdById ?? actor.id,
    createdByName: cur?.createdByName ?? actor.name,
    priority: pick(body.priority ?? cur?.priority, PRIORITIES, "medium"),
    status,
    dueAt: due,
    ticketRef: clean("ticketRef" in body ? body.ticketRef : cur?.ticketRef).slice(0, 40),
    meetingId: "meetingId" in body ? (Number(body.meetingId) > 0 ? Number(body.meetingId) : null) : (cur?.meetingId ?? null),
    tags: "tags" in body ? cleanTags(body.tags) : (cur?.tags ?? []),
    repeat: pick(body.repeat ?? cur?.repeat, REPEATS, "none"),
    checklist: "checklist" in body ? cleanChecklist(body.checklist) : (cur?.checklist ?? []),
    completedAt: cur?.completedAt ?? null,
    comments: cur?.comments ?? [],
  };
  if (status === "done" && !wasDone) value.completedAt = new Date(now).toISOString();
  if (status !== "done") value.completedAt = null;
  return { ok: true, value };
}

export function taskState(t: Pick<TaskData, "status" | "dueAt">, now: number): TaskState {
  if (t.status === "done") return "done";
  if (!t.dueAt) return "open";
  const due = Date.parse(t.dueAt);
  if (due < now) return "overdue";
  return due - now <= DAY ? "due_soon" : "open";
}

const PRIORITY_RANK: Record<TaskPriority, number> = { urgent: 0, high: 1, medium: 2, low: 3 };
const STATE_RANK: Record<TaskState, number> = { overdue: 0, due_soon: 1, open: 2, done: 3 };

/** Overdue first, then due soon, then by priority, then earliest deadline; finished tasks last. */
export function compareTasks(a: TaskData, b: TaskData, now: number): number {
  const s = STATE_RANK[taskState(a, now)] - STATE_RANK[taskState(b, now)];
  if (s) return s;
  const p = PRIORITY_RANK[a.priority] - PRIORITY_RANK[b.priority];
  if (p) return p;
  const da = a.dueAt ? Date.parse(a.dueAt) : Infinity;
  const db = b.dueAt ? Date.parse(b.dueAt) : Infinity;
  return da === db ? 0 : da < db ? -1 : 1;
}

export function summarize(tasks: TaskData[], now: number) {
  const out = { total: tasks.length, open: 0, overdue: 0, dueSoon: 0, done: 0, blocked: 0, urgent: 0 };
  for (const t of tasks) {
    const s = taskState(t, now);
    if (s === "done") out.done++;
    else {
      out.open++;
      if (s === "overdue") out.overdue++;
      if (s === "due_soon") out.dueSoon++;
      if (t.status === "blocked") out.blocked++;
      if (t.priority === "urgent") out.urgent++;
    }
  }
  return out;
}

/** Next deadline for a repeating task (month-end safe: 31 Jan + 1 month = 28/29 Feb). */
export function nextDue(dueAt: string | null, repeat: TaskRepeat, now: number): string | null {
  if (repeat === "none") return null;
  const base = new Date(dueAt ? Date.parse(dueAt) : now);
  const step = (d: Date) => {
    const n = new Date(d.getTime());
    if (repeat === "daily") n.setUTCDate(n.getUTCDate() + 1);
    else if (repeat === "weekly") n.setUTCDate(n.getUTCDate() + 7);
    else {
      const day = n.getUTCDate();
      n.setUTCDate(1);
      n.setUTCMonth(n.getUTCMonth() + 1);
      const last = new Date(Date.UTC(n.getUTCFullYear(), n.getUTCMonth() + 1, 0)).getUTCDate();
      n.setUTCDate(Math.min(day, last));
    }
    return n;
  };
  let next = step(base);
  let guard = 0;
  while (next.getTime() <= now && guard++ < 400) next = step(next); // skip missed occurrences
  return next.toISOString();
}

/** Who may change a task: its owner, its creator, or management. */
export function canEditTask(t: Pick<TaskData, "ownerId" | "createdById">, memberId: number, mgmt: boolean): boolean {
  return mgmt || t.ownerId === memberId || t.createdById === memberId;
}

/** Tasks a member should see: their own, ones they created, or everything for management with scope=all. */
export function visibleTo(t: Pick<TaskData, "ownerId" | "createdById">, memberId: number, mgmt: boolean, scope: string): boolean {
  if (scope === "all") return mgmt;
  if (scope === "created") return t.createdById === memberId;
  return t.ownerId === memberId;
}

export function matchesQuery(t: TaskData, q: string): boolean {
  const needle = q.trim().toLowerCase();
  if (!needle) return true;
  return [t.title, t.notes, t.ownerName, t.ticketRef, t.tags.join(" ")].some((x) => x.toLowerCase().includes(needle));
}

export const MAX_COMMENTS = 100;

/** Adds one comment (trimmed, max 1000 chars, newest last, keeps the latest 100). Returns an error text for empty input. */
export function addComment(existing: TaskComment[] | undefined, body: unknown, by: { id: number | null; name: string }, now: number): { ok: true; comments: TaskComment[]; comment: TaskComment } | { ok: false; error: string } {
  const text = clean(body).slice(0, 1000);
  if (!text) return { ok: false, error: "Write a comment first." };
  const comment: TaskComment = { id: `${now.toString(36)}${Math.random().toString(36).slice(2, 6)}`, byId: by.id, byName: clean(by.name).slice(0, 80) || "User", body: text, at: new Date(now).toISOString() };
  return { ok: true, comment, comments: [...(existing ?? []), comment].slice(-MAX_COMMENTS) };
}
