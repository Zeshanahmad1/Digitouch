/**
 * Task completion alert (pure). When a task is finished the owner (and the creator, if someone else) gets an alert whose colour tells the story:
 * green = finished on or before its due time (or it had no due time), yellow = finished after the due time. Real timestamps only.
 */
export type CompletionAlert = { level: "success" | "warning"; late: boolean; hoursLate: number; title: string; body: string };

export function completionAlert(task: { title: string; dueAt: string | null }, now: number): CompletionAlert {
  const due = task.dueAt ? Date.parse(task.dueAt) : NaN;
  const late = Number.isFinite(due) && now > due;
  const hoursLate = late ? Math.max(1, Math.round((now - due) / 3_600_000)) : 0;
  const name = String(task.title ?? "").slice(0, 80);
  return late
    ? { level: "warning", late, hoursLate, title: "Task completed late", body: `“${name}” was finished about ${hoursLate} hour${hoursLate === 1 ? "" : "s"} after its due time.` }
    : { level: "success", late, hoursLate, title: "Task completed on time", body: `“${name}” is done${task.dueAt ? " before its due time" : ""}.` };
}
