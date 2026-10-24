/**
 * Database-backed lookups for planned work windows and runbooks, cached for a few seconds so the alarm pipeline
 * and the alarm list do not read the table for every alarm. Writers call invalidatePlaybook().
 */
import { insertRow, rows } from "./noc-engine";
import { activeWindowFor, type PlannedWindow } from "./planned-work";
import { matchRunbooks, type Runbook } from "./runbooks";
import { groupKeyOf } from "./alarm-group";

export const WINDOW = "planned-work", RUNBOOK = "runbook", CHANGE = "network-change";
const TTL_MS = 10_000;
let winCache: { at: number; list: Array<PlannedWindow & { id: number }> } | null = null;
let rbCache: { at: number; list: Array<Runbook & { id: number }> } | null = null;

export const invalidatePlaybook = () => { winCache = null; rbCache = null; };

export async function loadWindows() {
  if (!winCache || Date.now() - winCache.at > TTL_MS) {
    winCache = { at: Date.now(), list: (await rows(WINDOW)).map((r) => ({ ...(r.payload as unknown as PlannedWindow), id: r.id })) };
  }
  return winCache.list;
}

export async function loadRunbooks() {
  if (!rbCache || Date.now() - rbCache.at > TTL_MS) {
    rbCache = { at: Date.now(), list: (await rows(RUNBOOK)).map((r) => ({ ...(r.payload as unknown as Runbook), id: r.id })) };
  }
  return rbCache.list;
}

/** The active planned-work window that covers this host, route or site (null when none). A lookup failure never hides an alarm. */
export async function plannedWorkFor(host: unknown, labels?: unknown): Promise<(PlannedWindow & { id: number }) | null> {
  try {
    const names = [String(host ?? ""), groupKeyOf({ host, labels })];
    const l = (labels && typeof labels === "object" ? labels : {}) as Record<string, unknown>;
    for (const k of ["site", "city", "location"]) if (l[k]) names.push(String(l[k]));
    return activeWindowFor(await loadWindows(), names, Date.now());
  } catch {
    return null;
  }
}

export async function runbookFor(a: { source?: unknown; host?: unknown; summary?: unknown }): Promise<{ id: number; title: string; steps: string[] } | null> {
  try {
    const best = matchRunbooks(await loadRunbooks(), a)[0];
    return best ? { id: best.id, title: best.title, steps: best.steps } : null;
  } catch {
    return null;
  }
}

/** Adds an entry to the change log (best effort: it never fails the action that caused it). */
export async function logChange(c: { title: string; kind: string; target?: string; description?: string; by: string; auto?: boolean }): Promise<void> {
  await insertRow(CHANGE, {
    title: c.title.slice(0, 160), kind: c.kind, target: String(c.target ?? "").slice(0, 120), description: String(c.description ?? "").slice(0, 1000),
    by: c.by.slice(0, 80), auto: c.auto === true, at: new Date().toISOString(),
  }).catch(() => undefined);
}
