/**
 * "Seen" memory for the sidebar badges. A badge counts only what is NEW since the person last opened that page:
 * opening the page marks the current number as seen (badge disappears at once); anything that arrives later shows again.
 * Pure helpers (unit-tested) + a tiny localStorage-backed store.
 */
export type Seen = Record<string, number>;

/** What is still unseen: raw count minus what was seen, never below 0. */
export const unseen = (raw: number, seen: number | undefined): number => Math.max(0, Math.floor(raw) - Math.floor(seen ?? 0));

/** Seen can never be above the raw count (items resolved/removed), otherwise the next new item would stay hidden. */
export function clampSeen(seen: Seen, raw: Record<string, number>): Seen {
  let changed = false;
  const out: Seen = { ...seen };
  for (const [k, v] of Object.entries(seen)) {
    const r = raw[k];
    if (r !== undefined && v > r) { out[k] = r; changed = true; }
  }
  return changed ? out : seen;
}

/** True when `location` is the page `href` or one of its sub-pages. */
export const onPage = (location: string, href: string): boolean =>
  href === "/" ? location === "/" : location === href || location.startsWith(`${href}/`);

/** Marks every page the person is currently on as fully seen. */
export function markCurrentSeen(seen: Seen, raw: Record<string, number>, location: string): Seen {
  let out = seen;
  for (const [href, n] of Object.entries(raw)) {
    if (onPage(location, href) && (out[href] ?? -1) !== n) out = { ...out, [href]: n };
  }
  return out;
}

const KEY = "dt-badge-seen-v1";
let state: Seen = (() => { try { return JSON.parse(localStorage.getItem(KEY) ?? "{}") as Seen; } catch { return {}; } })();
const subs = new Set<() => void>();
export const getSeen = (): Seen => state;
export function setSeen(next: Seen) {
  if (next === state) return;
  state = next;
  try { localStorage.setItem(KEY, JSON.stringify(state)); } catch { /* private mode */ }
  subs.forEach((f) => f());
}
export function subscribeSeen(f: () => void) { subs.add(f); return () => { subs.delete(f); }; }
