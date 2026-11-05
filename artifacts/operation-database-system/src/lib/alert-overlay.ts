/**
 * "What just happened?" overlay. Every alert sound is paired with a card on screen for 5 seconds that says WHAT came in
 * (e.g. "New ticket", "Critical alarm (P1)" + a short detail), so nobody has to guess from the sound alone.
 * Pure helpers + a tiny event bus; the card itself is components/alert-overlay.tsx.
 */
export type AlertTone = "critical" | "warn" | "info" | "ok";
export type OverlayAlert = { key: string; title: string; detail?: string; tone: AlertTone; href?: string; at: number; count: number };

export const OVERLAY_MS = 5000;
export const MAX_VISIBLE = 3;

/** Adds an alert to the visible list: the same alert again just bumps its counter ("x2") and restarts its 5 seconds. Oldest drops off past the limit. */
export function mergeAlert(list: OverlayAlert[], incoming: Omit<OverlayAlert, "key" | "count"> & { key?: string }, max = MAX_VISIBLE): OverlayAlert[] {
  const key = incoming.key ?? `${incoming.title}|${incoming.detail ?? ""}`;
  const existing = list.find((a) => a.key === key);
  const rest = list.filter((a) => a.key !== key);
  const next: OverlayAlert = { ...incoming, key, count: (existing?.count ?? 0) + 1 };
  return [...rest, next].slice(-max);
}

/** Drops alerts older than 5 seconds. */
export const pruneAlerts = (list: OverlayAlert[], now: number, ms = OVERLAY_MS): OverlayAlert[] => list.filter((a) => now - a.at < ms);

type Listener = (a: Omit<OverlayAlert, "key" | "count">) => void;
const listeners = new Set<Listener>();
export function announce(a: { title: string; detail?: string; tone?: AlertTone; href?: string; at?: number }) {
  const full = { title: a.title, detail: a.detail?.slice(0, 140), tone: a.tone ?? "info", href: a.href, at: a.at ?? Date.now() };
  listeners.forEach((f) => { try { f(full); } catch { /* one broken listener must not stop the others */ } });
}
export function onAnnounce(f: Listener) { listeners.add(f); return () => { listeners.delete(f); }; }
