/** "Share with CEO": validation and rules, pure. A person flags their biggest issue (optionally tied to a ticket) for the CEO. */
export const SHARE_PRIORITIES = ["normal", "high", "critical"] as const;
export type SharePriority = (typeof SHARE_PRIORITIES)[number];
export const SHARE_STATUSES = ["new", "seen", "done"] as const;
export type ShareStatus = (typeof SHARE_STATUSES)[number];
export const LIMITS = { title: 140, note: 2000, comment: 1000 } as const;

const clean = (v: unknown) => String(v ?? "").trim();

export type ShareInput = { title: string; note: string; priority: SharePriority };
export function validateShare(b: { title?: unknown; note?: unknown; priority?: unknown }): { ok: true; value: ShareInput } | { ok: false; error: string } {
  const title = clean(b.title), note = clean(b.note);
  if (title.length < 3) return { ok: false, error: "Give the issue a short title (at least 3 characters)." };
  if (title.length > LIMITS.title) return { ok: false, error: `The title can be at most ${LIMITS.title} characters.` };
  if (note.length > LIMITS.note) return { ok: false, error: `The note can be at most ${LIMITS.note} characters.` };
  const priority = (SHARE_PRIORITIES as readonly string[]).includes(clean(b.priority)) ? (clean(b.priority) as SharePriority) : "normal";
  return { ok: true, value: { title, note, priority } };
}

export function validateComment(v: unknown): { ok: true; text: string } | { ok: false; error: string } {
  const text = clean(v);
  if (!text) return { ok: false, error: "Write a message first." };
  if (text.length > LIMITS.comment) return { ok: false, error: `A message can be at most ${LIMITS.comment} characters.` };
  return { ok: true, text };
}

/** Who may read a share: the person who shared it, the CEO, Director Operations (read-only) and the Cloud Administrator. Nobody else. */
export function mayReadShare(p: { sharedById?: unknown }, me: { id: number; role: string }): boolean {
  return me.role === "ceo" || me.role === "director" || me.role === "superadmin" || Number(p.sharedById) === me.id;
}
/** Only the CEO (or the Cloud Administrator, who owns the platform) sets the status. */
export const mayDecideShare = (role: string) => role === "ceo" || role === "superadmin";
/** Who gets told about a new share: every active CEO; when there is no CEO yet, the Cloud Administrators. */
export function shareRecipients<T extends { role: string; active?: boolean }>(members: T[]): T[] {
  const ok = members.filter((m) => m.active !== false);
  const ceos = ok.filter((m) => m.role === "ceo");
  return ceos.length ? ceos : ok.filter((m) => m.role === "superadmin");
}
