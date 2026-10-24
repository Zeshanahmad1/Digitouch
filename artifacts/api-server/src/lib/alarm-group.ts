/**
 * Alarm grouping: one fiber cut or site problem raises many alarms at once. The first alarm becomes the parent
 * (it gets the ticket); the others that arrive within 10 minutes for the same site are attached to it instead of
 * opening their own tickets. A MORE SEVERE alarm is never hidden under a milder parent: it opens its own ticket.
 * Pure code so the rules can be tested.
 */
export const GROUP_WINDOW_MS = 10 * 60_000;
const SITE_LABELS = ["site", "city", "location", "datacenter", "dc", "pop"];
const rank = (s: unknown) => ({ P1: 1, P2: 2, P3: 3, P4: 4 } as Record<string, number>)[String(s)] ?? 4;

/** The site an alarm belongs to: a site-like label if present, else the leading code of the host name ("LON-gw1" -> "lon"). */
export function groupKeyOf(a: { host?: unknown; labels?: unknown }): string {
  const labels = (a.labels && typeof a.labels === "object" ? a.labels : {}) as Record<string, unknown>;
  for (const k of SITE_LABELS) {
    const v = String(labels[k] ?? "").trim().toLowerCase();
    if (v) return v.slice(0, 60);
  }
  const m = /^([A-Za-z]{2,6})[-_.]/.exec(String(a.host ?? "").trim());
  return m ? m[1]!.toLowerCase() : "";
}

export type GroupCandidate = { id: number; status: unknown; suppressed?: unknown; groupId?: unknown; severity: unknown; host?: unknown; labels?: unknown; createdAtMs: number };

/** The oldest firing, un-grouped alarm of the same site, created in the last 10 minutes and at least as severe as the new one. */
export function findParent(candidates: GroupCandidate[], child: { host?: unknown; labels?: unknown; severity: unknown }, now: number): GroupCandidate | null {
  const key = groupKeyOf(child);
  if (!key) return null;
  const found = candidates
    .filter((c) => c.status === "firing" && !c.suppressed && !c.groupId && now - c.createdAtMs <= GROUP_WINDOW_MS && groupKeyOf(c) === key && rank(c.severity) <= rank(child.severity))
    .sort((a, b) => a.createdAtMs - b.createdAtMs);
  return found[0] ?? null;
}
