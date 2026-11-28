/**
 * Per-user page controls (set by the Cloud Administrator).
 *
 * Pure logic only (no database), so it can be unit-tested on its own.
 *   hidden   -> the page disappears from that person's menu and its API answers 404.
 *   disabled -> the page stays visible but locked for that person; its API answers 403.
 * The Cloud Administrator can never be restricted, and a few pages can never be switched off for anyone.
 */
export const USER_PAGE_ENTITY = "access-user";

/** Always reachable, so nobody can be locked out of the app shell, their profile, or the admin recovery route. */
export const USER_PAGE_NEVER = new Set(["/", "/profile", "/notifications", "/cloud-administrator"]);

const clean = (v: unknown) => String(v ?? "").trim();

/** Page ids are routes ("/chat"). Reject anything else so junk can't be stored. */
export function sanitizePageId(value: unknown): string | null {
  const id = clean(value);
  if (!/^\/[a-z0-9\-/]{0,60}$/i.test(id) || id.includes("//")) return null;
  return id;
}

export function isUserControllablePageId(value: unknown): value is string {
  const id = sanitizePageId(value);
  return Boolean(id && !USER_PAGE_NEVER.has(id));
}

export type UserPageControl = { memberId: number; pageId: string; hidden: boolean; disabled: boolean };

export const userControlKey = (memberId: number, pageId: string) => `${memberId}|${pageId}`;

export function toUserControl(payload: Record<string, unknown>): UserPageControl | null {
  const memberId = Number(payload.memberId);
  const pageId = sanitizePageId(payload.pageId);
  if (!Number.isInteger(memberId) || memberId <= 0 || !pageId || !isUserControllablePageId(pageId)) return null;
  const hidden = payload.hidden === true, disabled = payload.disabled === true;
  if (!hidden && !disabled) return null;
  return { memberId, pageId, hidden, disabled };
}

export type UserPageDecision = { status: number; body: Record<string, unknown> } | null;

/** The API answer for a page that has a per-user rule. null = no per-user rule blocks it. */
export function userPageDecision(control: UserPageControl | undefined): UserPageDecision {
  if (!control) return null;
  if (control.hidden) return { status: 404, body: { error: "Not found", pageHidden: true } };
  if (control.disabled) return { status: 403, body: { error: "This page is disabled for your account by the Cloud Administrator.", pageDisabledForUser: true } };
  return null;
}

/** What one person's browser needs: only the pages that deviate from normal. */
export function userFlags(controls: Iterable<UserPageControl>, memberId: number | null | undefined): Record<string, { hidden?: true; disabled?: true }> {
  const out: Record<string, { hidden?: true; disabled?: true }> = {};
  if (!memberId) return out;
  for (const c of controls) {
    if (c.memberId !== memberId) continue;
    const entry: { hidden?: true; disabled?: true } = {};
    if (c.hidden) entry.hidden = true;
    if (c.disabled) entry.disabled = true;
    out[c.pageId] = entry;
  }
  return out;
}

/** Merge a patch into the current rule; null means "no rule left" (the stored row can be removed). */
export function mergeUserControl(
  current: UserPageControl | undefined,
  memberId: number,
  pageId: string,
  patch: { hidden?: boolean; disabled?: boolean },
): UserPageControl | null {
  const hidden = patch.hidden ?? current?.hidden ?? false;
  const disabled = patch.disabled ?? current?.disabled ?? false;
  return hidden || disabled ? { memberId, pageId, hidden, disabled } : null;
}
