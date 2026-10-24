/**
 * Planned work windows: while a window is active, alarms for the listed hosts / routes / sites are recorded but do NOT open
 * tickets, incident channels or Slack messages, and the route guard does not isolate those routes.
 * Pure code (no database) so the rules can be tested.
 *
 * A target is a name ("LON-gw1"), or a prefix ending in "*" ("LON-*"). There is no "everything" target on purpose:
 * a window can never silence the whole NOC by mistake. When a window ends or is cancelled, alarms that are still
 * firing are announced normally (see releaseSuppressed in routes/nms.ts).
 */
export type PlannedWindow = { title: string; startsAt: string; endsAt: string; targets: string[]; note: string; cancelledAt?: string | null };
export const MAX_WINDOW_MS = 7 * 86_400_000;
const clean = (v: unknown) => String(v ?? "").trim();

export function validateWindow(body: Record<string, unknown>, now: number, existing?: Partial<PlannedWindow>): { ok: true; value: PlannedWindow } | { ok: false; error: string } {
  const pick = (k: keyof PlannedWindow, fb: unknown) => (body[k] === undefined ? (existing?.[k] ?? fb) : body[k]);
  const title = clean(pick("title", ""));
  if (title.length < 3 || title.length > 120) return { ok: false, error: "Title must be 3 to 120 characters." };
  const s = Date.parse(clean(pick("startsAt", ""))), e = Date.parse(clean(pick("endsAt", "")));
  if (!Number.isFinite(s) || !Number.isFinite(e)) return { ok: false, error: "Enter a valid start and end time." };
  if (e <= s) return { ok: false, error: "The end must be after the start." };
  if (e - s > MAX_WINDOW_MS) return { ok: false, error: "A window can last 7 days at most." };
  if (e <= now) return { ok: false, error: "The end time is already in the past." };
  const raw = pick("targets", []);
  const targets = [...new Set((Array.isArray(raw) ? raw : clean(raw).split(/[,\n]/)).map((t) => clean(t)).filter(Boolean))];
  if (!targets.length) return { ok: false, error: "Add at least one host, route or site (for example LON-gw1 or LON-*)." };
  if (targets.length > 30 || targets.some((t) => t.length > 80 || /^\*+$/.test(t) || /[\s]/.test(t))) return { ok: false, error: "Targets must be names without spaces (up to 30). A lone * is not allowed." };
  const note = clean(pick("note", ""));
  if (note.length > 500) return { ok: false, error: "Note must be 500 characters or fewer." };
  return { ok: true, value: { title, startsAt: new Date(s).toISOString(), endsAt: new Date(e).toISOString(), targets, note, cancelledAt: existing?.cancelledAt ?? null } };
}

export function targetMatches(target: string, name: string): boolean {
  const t = clean(target).toLowerCase(), n = clean(name).toLowerCase();
  if (!t || !n) return false;
  return t.endsWith("*") ? n.startsWith(t.slice(0, -1)) : t === n;
}

export const isActive = (w: PlannedWindow, now: number) => !w.cancelledAt && Date.parse(w.startsAt) <= now && now < Date.parse(w.endsAt);

/** The first active window that covers this host (or any of the extra names, e.g. the site label). */
export function activeWindowFor<T extends PlannedWindow>(windows: T[], names: string[], now: number): T | null {
  const list = names.map(clean).filter(Boolean);
  return windows.find((w) => isActive(w, now) && w.targets.some((t) => list.some((n) => targetMatches(t, n)))) ?? null;
}

export const windowState = (w: PlannedWindow, now: number): "cancelled" | "upcoming" | "active" | "ended" =>
  w.cancelledAt ? "cancelled" : now < Date.parse(w.startsAt) ? "upcoming" : now < Date.parse(w.endsAt) ? "active" : "ended";
