/**
 * Organization identity (Phase 1 of making this app resellable to other companies): one
 * editable record per deployment — company name, support email, email signature, ticket
 * reference prefix (the "DTT" in "DTT-123456"), and primary brand color. Anyone signed in may
 * read it (it's just branding, used on screens and in e-mails); only the Cloud Administrator
 * may change it (enforced in routes/org-settings.ts).
 *
 * Unset fields fall back to this deployment's own current defaults (Digi-Touch, "DTT"), so
 * installing this never changes a running deployment's look or ticket numbering until someone
 * opens Settings and actually saves a value. Pure helpers only (no database), fully unit-tested.
 */

export type OrgSettings = {
  companyName: string;
  supportEmail: string;
  ticketPrefix: string;
  emailSignature: string;
  primaryColor: string; // an HSL triplet, same format as index.css's --primary, e.g. "174 70% 32%"
  logoUrl: string;
};

export const DEFAULT_ORG_SETTINGS: OrgSettings = {
  companyName: "Digi-Touch",
  supportEmail: "",
  ticketPrefix: "DTT",
  emailSignature: "",
  primaryColor: "174 70% 32%",
  logoUrl: "",
};

const clean = (v: unknown) => String(v ?? "").trim();

/** Keeps only letters/digits, upper-cased, 2-8 characters — the same shape a ticket prefix needs to be usable in a reference like "ACME-123456". */
export function normalizeTicketPrefix(v: unknown): string {
  return clean(v).toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 8);
}

export function isHslTriplet(v: unknown): boolean {
  return typeof v === "string" && /^\d{1,3}\s+\d{1,3}%\s+\d{1,3}%$/.test(v.trim());
}

/** Merge a (possibly partial, possibly entirely missing) stored record over the built-in defaults. Never throws. */
export function withDefaults(stored: Partial<OrgSettings> | null | undefined): OrgSettings {
  const s = stored ?? {};
  const prefix = normalizeTicketPrefix(s.ticketPrefix);
  return {
    companyName: clean(s.companyName) || DEFAULT_ORG_SETTINGS.companyName,
    supportEmail: clean(s.supportEmail),
    ticketPrefix: prefix.length >= 2 ? prefix : DEFAULT_ORG_SETTINGS.ticketPrefix,
    emailSignature: typeof s.emailSignature === "string" ? s.emailSignature : "",
    primaryColor: isHslTriplet(s.primaryColor) ? String(s.primaryColor).trim() : DEFAULT_ORG_SETTINGS.primaryColor,
    logoUrl: clean(s.logoUrl),
  };
}

export type Res<T> = { ok: true; value: T } | { ok: false; error: string };

/** Validates a Settings-page save (always the full form today; `partial` is for a future PATCH). */
export function parseOrgSettings(body: unknown, partial = false): Res<Partial<OrgSettings>> {
  const b = (body && typeof body === "object" ? body : {}) as Record<string, unknown>;
  const value: Partial<OrgSettings> = {};

  if (!partial || b.companyName !== undefined) {
    const name = clean(b.companyName);
    if (name.length < 2 || name.length > 80) return { ok: false, error: "Company name must be 2-80 characters." };
    value.companyName = name;
  }
  if (!partial || b.supportEmail !== undefined) {
    const email = clean(b.supportEmail);
    if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return { ok: false, error: "Enter a valid support email, or leave it blank." };
    value.supportEmail = email;
  }
  if (!partial || b.ticketPrefix !== undefined) {
    const prefix = normalizeTicketPrefix(b.ticketPrefix);
    if (prefix.length < 2 || prefix.length > 8) return { ok: false, error: "Ticket prefix must be 2-8 letters/numbers (e.g. DTT, ACME)." };
    value.ticketPrefix = prefix;
  }
  if (!partial || b.emailSignature !== undefined) {
    const sig = typeof b.emailSignature === "string" ? b.emailSignature : "";
    if (sig.length > 2000) return { ok: false, error: "Email signature is too long (max 2000 characters)." };
    value.emailSignature = sig;
  }
  if (!partial || b.primaryColor !== undefined) {
    if (b.primaryColor !== undefined && clean(b.primaryColor) !== "" && !isHslTriplet(b.primaryColor)) {
      return { ok: false, error: 'Primary color must look like "174 70% 32%" (hue saturation% lightness%).' };
    }
    value.primaryColor = isHslTriplet(b.primaryColor) ? String(b.primaryColor).trim() : "";
  }
  if (!partial || b.logoUrl !== undefined) {
    const url = clean(b.logoUrl);
    if (url && !/^https:\/\/\S+$/.test(url)) return { ok: false, error: "Logo must be a full https:// URL, or left blank." };
    value.logoUrl = url;
  }
  return { ok: true, value };
}
