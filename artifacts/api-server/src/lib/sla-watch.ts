/**
 * SLA breach warning: decides, for one open ticket, whether to warn its assignee that the due time is near
 * (once, at ~25% of the allowed time left or 30 min, whichever is larger) or has passed (once). Pure and tested.
 */
export type SlaFacts = { open: boolean; dueAt: string | null; createdAt: string; assigneeId: number | null; warnedAt?: unknown; breachedAt?: unknown };
export type SlaAction = "none" | "warn" | "breach";

export const MIN_WARN_MS = 30 * 60_000;

export function slaAction(t: SlaFacts, now: number): SlaAction {
  if (!t.open || !t.assigneeId || !t.dueAt) return "none";
  const due = Date.parse(t.dueAt);
  const created = Date.parse(t.createdAt);
  if (!Number.isFinite(due)) return "none";
  if (now >= due) return t.breachedAt ? "none" : (now - due > 3 * 86_400_000 ? "none" : "breach");
  if (t.warnedAt) return "none";
  const total = Number.isFinite(created) && due > created ? due - created : 0;
  const warnAt = Math.max(MIN_WARN_MS, total * 0.25);
  return due - now <= warnAt ? "warn" : "none";
}

export function slaMessage(action: SlaAction, ref: string, subject: string, dueAt: string, now: number): { title: string; body: string } {
  const mins = Math.max(0, Math.round((Date.parse(dueAt) - now) / 60_000));
  if (action === "breach") return { title: `SLA breached: ${ref}`, body: `${subject.slice(0, 120)} passed its due time. Update or escalate it now.` };
  return { title: `SLA warning: ${ref}`, body: `${subject.slice(0, 120)} is due in ${mins >= 60 ? `${Math.round(mins / 60)} h` : `${mins} min`}.` };
}
