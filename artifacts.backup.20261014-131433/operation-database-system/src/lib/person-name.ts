/** First / last name handling shared by the profile route. Stored names are never lost or garbled. */
const clean = (v: unknown) => String(v ?? "").replace(/[\u0000-\u001f]/g, " ").replace(/\s+/g, " ").trim();

/** "Muhammad Zeshan Ali" -> first "Muhammad", last "Zeshan Ali". A single word is only a first name. */
export function splitName(full: unknown): { firstName: string; lastName: string } {
  const text = clean(full);
  if (!text) return { firstName: "", lastName: "" };
  const i = text.indexOf(" ");
  return i < 0 ? { firstName: text, lastName: "" } : { firstName: text.slice(0, i), lastName: text.slice(i + 1) };
}

export const joinName = (first: unknown, last: unknown) => [clean(first), clean(last)].filter(Boolean).join(" ");

/**
 * Applies a profile update. Accepts firstName / lastName (preferred) or a legacy single `name`.
 * Returns the new stored fields, or an error message for the caller to send back.
 */
export function applyNameUpdate(
  stored: { name?: unknown; firstName?: unknown; lastName?: unknown },
  body: { name?: unknown; firstName?: unknown; lastName?: unknown },
  max = 60,
): { ok: true; firstName: string; lastName: string; name: string } | { ok: false; error: string } | { ok: true; unchanged: true } {
  const touched = body.firstName !== undefined || body.lastName !== undefined || body.name !== undefined;
  if (!touched) return { ok: true, unchanged: true };
  let first: string;
  let last: string;
  if (body.firstName !== undefined || body.lastName !== undefined) {
    const current = viewName(stored);
    first = body.firstName !== undefined ? clean(body.firstName) : current.firstName;
    last = body.lastName !== undefined ? clean(body.lastName) : current.lastName;
  } else {
    ({ firstName: first, lastName: last } = splitName(body.name));
  }
  if (!first) return { ok: false, error: "First name cannot be empty." };
  if (first.length > max) return { ok: false, error: `First name must be ${max} characters or fewer.` };
  if (last.length > max) return { ok: false, error: `Last name must be ${max} characters or fewer.` };
  return { ok: true, firstName: first, lastName: last, name: joinName(first, last) };
}

/** First/last as shown to the person: stored values, or derived from the old single `name`. */
export function viewName(stored: { name?: unknown; firstName?: unknown; lastName?: unknown }) {
  const first = clean(stored.firstName);
  const last = clean(stored.lastName);
  if (first || last) return { firstName: first, lastName: last };
  return splitName(stored.name);
}
