// artifacts/api-server/src/lib/organizations.ts
/**
 * Organizations (the Zendesk idea): one record per company that groups its customers and tickets.
 * Pure helpers only (no database, no network) so every rule can be unit-tested.
 *
 * Membership is worked out when you read the page, never stored per customer, so nothing in the
 * existing customers / tickets data has to be migrated:
 *   - a customer or e-mail sender belongs to an organization when the e-mail domain matches, or
 *   - when the company name matches (ignoring upper/lower case).
 */

/** Personal mail providers: never an organization domain on their own. */
export const FREE_MAIL_DOMAINS = new Set([
  "gmail.com", "googlemail.com", "yahoo.com", "ymail.com", "outlook.com", "hotmail.com", "live.com", "msn.com",
  "icloud.com", "me.com", "aol.com", "proton.me", "protonmail.com", "gmx.com", "mail.com", "zoho.com", "yandex.com",
]);

const clean = (v: unknown) => String(v ?? "").trim();

export function domainOfEmail(email: unknown): string {
  const v = clean(email).toLowerCase();
  const at = v.lastIndexOf("@");
  return at > 0 ? v.slice(at + 1) : "";
}

/** "https://www.Digi-Touch.com/about" -> "digi-touch.com". Returns "" when it does not look like a domain. */
export function normalizeDomain(input: unknown): string {
  let v = clean(input).toLowerCase();
  v = v.replace(/^[a-z][a-z0-9+.-]*:\/\//, "").replace(/^www\./, "");
  v = v.split(/[/?#]/)[0] ?? "";
  v = v.replace(/:\d+$/, "").replace(/\.$/, "");
  return /^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)*\.[a-z]{2,}$/.test(v) ? v : "";
}

export type OrgFacts = { id: number; name: string; domain: string };
export type WhoFacts = { email?: unknown; company?: unknown; domain?: unknown };

const sameName = (a: unknown, b: unknown) => clean(a).toLowerCase() !== "" && clean(a).toLowerCase() === clean(b).toLowerCase();

/** Does this person (customer or mail sender) belong to the organization? */
export function belongsTo(org: OrgFacts, who: WhoFacts): boolean {
  if (org.domain) {
    const d = domainOfEmail(who.email) || clean(who.domain).toLowerCase();
    if (d && (d === org.domain || d.endsWith(`.${org.domain}`))) return true;
  }
  return sameName(org.name, who.company);
}

export type Suggestion = { name: string; domain: string; customerCount: number };

/** Companies found among the customers that have no organization yet, biggest first. */
export function suggestOrganizations(people: WhoFacts[], orgs: OrgFacts[], limit = 30): Suggestion[] {
  const groups = new Map<string, Suggestion>();
  for (const p of people) {
    if (orgs.some((o) => belongsTo(o, p))) continue;
    const d = domainOfEmail(p.email);
    const domain = d && !FREE_MAIL_DOMAINS.has(d) ? d : "";
    const company = clean(p.company);
    if (!domain && !company) continue;
    const key = domain || `name:${company.toLowerCase()}`;
    const found = groups.get(key);
    if (found) {
      found.customerCount += 1;
      if (!found.name && company) found.name = company;
    } else {
      groups.set(key, { name: company || domain, domain, customerCount: 1 });
    }
  }
  return [...groups.values()].sort((a, b) => b.customerCount - a.customerCount || a.name.localeCompare(b.name)).slice(0, limit);
}

export type OrgInput = {
  name: string;
  domain: string;
  notes: string;
  customDomain?: string;
  loginIdentity?: string;
  customEmailDomain?: string;
  numberingPrefix?: string;
  enabledModules?: Record<string, boolean>;
};

/** Validates a create / edit form. `partial` = only the fields that were sent. */
export function parseOrgInput(body: unknown, partial = false): { ok: true; value: Partial<OrgInput> } | { ok: false; error: string } {
  const b = (body ?? {}) as Record<string, unknown>;
  const value: Partial<OrgInput> = {};
  if (!partial || b.name !== undefined) {
    const name = clean(b.name);
    if (name.length < 2 || name.length > 120) return { ok: false, error: "Enter the organization name (2–120 characters)." };
    value.name = name;
  }
  if (!partial || b.domain !== undefined) {
    const raw = clean(b.domain);
    if (raw) {
      const domain = normalizeDomain(raw);
      if (!domain) return { ok: false, error: "Enter a valid domain such as digi-touch.com." };
      if (FREE_MAIL_DOMAINS.has(domain)) return { ok: false, error: "A personal mail domain (gmail.com, yahoo.com…) cannot be an organization domain." };
      value.domain = domain;
    } else value.domain = "";
  }
  if (!partial || b.notes !== undefined) {
    const notes = clean(b.notes);
    if (notes.length > 4000) return { ok: false, error: "Notes are too long (4000 characters at most)." };
    value.notes = notes;
  }

  // Multi-Tenant White-Label Extensions
  if (b.customDomain !== undefined) value.customDomain = clean(b.customDomain).slice(0, 120);
  if (b.loginIdentity !== undefined) value.loginIdentity = clean(b.loginIdentity).slice(0, 80);
  if (b.customEmailDomain !== undefined) value.customEmailDomain = clean(b.customEmailDomain).slice(0, 120);
  if (b.numberingPrefix !== undefined) value.numberingPrefix = clean(b.numberingPrefix).toUpperCase().slice(0, 10);
  if (b.enabledModules !== undefined && typeof b.enabledModules === "object" && b.enabledModules !== null) {
    value.enabledModules = b.enabledModules as Record<string, boolean>;
  }

  return { ok: true, value };
}
