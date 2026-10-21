/**
 * Sign-in / sign-out audit rows are written once per Clerk session, but one person
 * opening several tabs or signing in again a moment later creates several sessions and
 * therefore several identical-looking rows. These helpers treat the same action for the
 * same person within a short window as ONE event. Nothing is ever deleted from storage.
 */
export type AuditRow = { createdAt: Date; payload: { action?: unknown; category?: unknown; detail?: unknown } };

export const AUTH_DEDUPE_WINDOW_MS = 2 * 60_000;

const keyOf = (row: AuditRow) => `${String(row.payload.action ?? "")}|${String(row.payload.detail ?? "")}`;
const isAuthEvent = (row: AuditRow) => String(row.payload.category ?? "") === "auth" && /^User signed (in|out)$/.test(String(row.payload.action ?? ""));

/** True when an equal sign-in/out event for the same person already exists inside the window. */
export function hasRecentEquivalentAuthEvent(existing: AuditRow[], candidate: { action: string; detail: string }, now = Date.now()): boolean {
  return existing.some(
    (row) =>
      isAuthEvent(row) &&
      String(row.payload.action ?? "") === candidate.action &&
      String(row.payload.detail ?? "") === candidate.detail &&
      Math.abs(now - row.createdAt.getTime()) < AUTH_DEDUPE_WINDOW_MS,
  );
}

/** Newest-first input in, newest-first out, with repeated sign-in/out rows within the window collapsed. */
export function collapseAuthDuplicates<T extends AuditRow>(rows: T[], windowMs = AUTH_DEDUPE_WINDOW_MS): T[] {
  const lastKept = new Map<string, number>();
  const out: T[] = [];
  for (const row of rows) {
    if (!isAuthEvent(row)) { out.push(row); continue; }
    const key = keyOf(row);
    const at = row.createdAt.getTime();
    const previous = lastKept.get(key);
    if (previous !== undefined && Math.abs(previous - at) < windowMs) continue;
    lastKept.set(key, at);
    out.push(row);
  }
  return out;
}
