// artifacts/api-server/src/lib/ticket-tags.ts
/**
 * Pure helpers for the DTI / DTO ticket-tag engine.
 * No database or network access here, so everything is unit-testable.
 *
 *   DTT = current ticket mask   -> tag [DTT-123456]   (see ticket-id.ts)
 *   DTI = legacy Incoming       -> tag [DTIyyyymmddHmm]  (still recognised)
 *   DTO = legacy Outgoing       -> tag [DTOyyyymmddHmm]  (still recognised)
 *   SD  = deprecated legacy tag -> always stripped ([SD1234567890], SD1234567890)
 */

/* ------------------------------------------------------------------ */
/* DTI / DTO date-time numbers                                         */
/* ------------------------------------------------------------------ */

/** Zone used to stamp DTI / DTO numbers. Override with APP_TIMEZONE. */
export const DT_TIMEZONE = process.env.APP_TIMEZONE || "Asia/Karachi";

export type TimestampPrefix = "DTI" | "DTO";

/**
 * yyyymmdd + hour (no zero padding) + minute, e.g. 2026-10-02 09:27 ->
 * "20261002927". This is the original DTI / DTO numbering.
 */
export function timestampDigits(date: Date, timeZone: string = DT_TIMEZONE): string {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(date);
  const get = (type: string) => parts.find((x) => x.type === type)?.value ?? "00";
  return `${get("year")}${get("month")}${get("day")}${Number(get("hour"))}${get("minute")}`;
}

export function formatTimestampRef(prefix: TimestampPrefix, date: Date): string {
  return `${prefix}${timestampDigits(date)}`;
}

/** First free number at or after `date`; moves forward a minute per clash. */
export function uniqueTimestampRef(
  prefix: TimestampPrefix,
  date: Date,
  used: ReadonlySet<string>,
): string {
  let at = Number.isNaN(date.getTime()) ? new Date() : date;
  for (let i = 0; i < 24 * 60; i += 1) {
    const candidate = formatTimestampRef(prefix, at);
    if (!used.has(candidate)) return candidate;
    at = new Date(at.getTime() + 60_000);
  }
  throw new Error(`No free ${prefix} number available`);
}

export function isTimestampRef(value: unknown, prefix?: TimestampPrefix): boolean {
  return new RegExp(`^${prefix ?? "DT[IO]"}\\d{9,14}$`, "i").test(String(value ?? "").trim());
}

export const RETENTION_DAYS = 5;
export const RETENTION_MS = RETENTION_DAYS * 24 * 60 * 60 * 1000;

/** Matches [SD123], [ SD-123 ], (SD123) and bare SD0123456789 (4+ digits). */
const SD_TAG_PATTERN =
  /(?:[\[(]\s*SD[\s#:_-]*\d{3,}\s*[\])]|\bSD[\s#:_-]?\d{4,}\b)/gi;

/** [DTT-123456] (current) or [DTI2026...] / [DTO2026...] (legacy). */
const DT_TAG_PATTERN =
  /\[\s*(?:(DT[IO])\s*(\d{9,20})|(DTT)\s*-\s*(\d{6}))\s*\]/gi;

/** Normalises either alternative of the pattern above to its canonical ref. */
function refFromMatch(m: RegExpMatchArray): string {
  return m[3] ? `DTT-${m[4]}` : `${m[1].toUpperCase()}${m[2]}`;
}

export function stripSdTags(input: string | null | undefined): string {
  if (!input) return "";
  return String(input)
    .replace(SD_TAG_PATTERN, "")
    .replace(/[ \t]{2,}/g, " ")
    .replace(/^[ \t]+$/gm, "")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

/** Removes every [DTT-…] / [DTI…] / [DTO…] tag, any number of times. */
export function stripDtTags(input: string | null | undefined): string {
  if (!input) return "";
  return String(input)
    .replace(DT_TAG_PATTERN, "")
    .replace(/\s{2,}/g, " ")
    .trim();
}

/** Strips leading "Re:", "RE:", "Fwd:", "FW:" prefixes (repeated). */
export function stripReplyPrefixes(subject: string): string {
  return subject.replace(/^(?:\s*(?:re|fwd?|aw|sv)\s*:\s*)+/i, "").trim();
}

/** Subject as stored on a ticket: SD and DT tags removed, prefixes removed. */
export function cleanSubject(raw: string | null | undefined): string {
  const stripped = stripSdTags(raw);
  const withoutDt = stripDtTags(stripped);
  return stripReplyPrefixes(withoutDt) || "(no subject)";
}

export function extractDtTags(input: string | null | undefined): string[] {
  if (!input) return [];
  const found = new Set<string>();
  for (const match of String(input).matchAll(DT_TAG_PATTERN)) {
    found.add(refFromMatch(match));
  }
  return [...found];
}

/** Finds ticket numbers anywhere in text — bracketed "[DTT-123456]" or bare "Ticket Number: DTT-123456" (legacy DTI/DTO too). */
const DT_ANY_PATTERN = /\b(?:(DT[IO])\s*(\d{9,20})|(DTT)-(\d{6}))\b/gi;
export function extractDtRefs(
  ...inputs: Array<string | null | undefined>
): string[] {
  const found = new Set<string>();
  for (const input of inputs) {
    if (!input) continue;
    for (const m of String(input).matchAll(DT_ANY_PATTERN)) {
      found.add(refFromMatch(m));
    }
  }
  return [...found];
}

/** "<abc@mail.x>" -> "abc@mail.x" (for In-Reply-To / References matching). */
export function normalizeMessageId(value: unknown): string {
  return String(value ?? "")
    .trim()
    .replace(/^<|>$/g, "")
    .toLowerCase();
}

/** "[DTT-123456] Subject". Idempotent — never double-tags. */
export function tagSubject(reference: string, rawSubject: string): string {
  const base = cleanSubject(rawSubject);
  return reference ? `[${reference}] ${base}` : base;
}

export function inboundSubject(
  dtiReference: string,
  rawSubject: string,
  enabled = true,
): string {
  return enabled
    ? tagSubject(dtiReference, rawSubject)
    : cleanSubject(rawSubject);
}

export function outboundSubject(
  dtoReference: string,
  rawSubject: string,
  enabled = true,
): string {
  return enabled
    ? tagSubject(dtoReference, rawSubject)
    : cleanSubject(rawSubject);
}

export type OutboundRefs = {
  dto?: string | null;
  dti?: string | null;
  dtt?: string | null;
};

function refLines(refs: OutboundRefs): Array<[string, string]> {
  const lines: Array<[string, string]> = [];
  if (refs.dtt) lines.push(["Ticket Number", refs.dtt]);
  if (refs.dti) lines.push(["Incoming Reference (DTI)", refs.dti]);
  if (refs.dto) lines.push(["Outgoing Reference (DTO)", refs.dto]);
  return lines;
}

/** Plain-text footer that carries the DTT, DTI and DTO numbers on outgoing mail. */
export function outboundFooter(refs: OutboundRefs | string, legacyDti?: string | null) {
  const r: OutboundRefs = typeof refs === "string" ? { dto: refs, dti: legacyDti } : refs;
  const lines = refLines(r).map(([label, value]) => `${label}: ${value}`);
  return lines.length ? `\n\n--\n${lines.join("\n")}` : "";
}

export function outboundHtmlFooter(refs: OutboundRefs | string, legacyDti?: string | null) {
  const r: OutboundRefs = typeof refs === "string" ? { dto: refs, dti: legacyDti } : refs;
  const lines = refLines(r)
    .map(([label, value]) => `${escapeHtml(label)}: <strong>${escapeHtml(value)}</strong>`)
    .join("<br/>");
  if (!lines) return "";
  return `<hr style="border:none;border-top:1px solid #e2e8f0;margin:18px 0 10px"/><p style="margin:0;font-size:12px;color:#64748b">${lines}</p>`;
}

function escapeHtml(value: string) {
  return value.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
}

/** Cleans a message body: removes deprecated [SDxxxx] tags only. */
export function cleanBody(raw: string | null | undefined): string {
  return stripSdTags(raw);
}

/* ------------------------------------------------------------------ */
/* Company enrichment (no external lookups — derived from mail data)   */
/* ------------------------------------------------------------------ */

const FREE_MAIL_DOMAINS = new Set([
  "gmail.com",
  "googlemail.com",
  "yahoo.com",
  "yahoo.co.uk",
  "outlook.com",
  "hotmail.com",
  "live.com",
  "msn.com",
  "icloud.com",
  "me.com",
  "aol.com",
  "proton.me",
  "protonmail.com",
  "gmx.com",
  "mail.com",
  "yandex.com",
  "zoho.com",
]);

export function emailDomain(email: string | null | undefined): string {
  const at = String(email ?? "")
    .toLowerCase()
    .split("@")[1];
  return at ? at.trim() : "";
}

export function isFreeMailDomain(domain: string): boolean {
  return FREE_MAIL_DOMAINS.has(domain.toLowerCase());
}

/** "acme-telecom.co.uk" -> "Acme Telecom" */
export function companyFromDomain(domain: string): string {
  if (!domain || isFreeMailDomain(domain)) return "";
  const parts = domain.toLowerCase().split(".");
  const secondLevel = new Set(["co", "com", "org", "net", "gov", "edu", "ac"]);
  let core =
    parts.length >= 3 && secondLevel.has(parts[parts.length - 2])
      ? parts[parts.length - 3]
      : (parts[parts.length - 2] ?? parts[0]);
  core = core.replace(/[-_]+/g, " ").trim();
  return core.replace(/\b\w/g, (c) => c.toUpperCase());
}

const COMPANY_LABEL =
  /^\s*(?:company|organi[sz]ation|firm|employer|business)\s*[:\-–]\s*(.{2,80}?)\s*$/im;
const COMPANY_SUFFIX =
  /^\s*([A-Z][\w&.,' -]{1,60}\s(?:Ltd\.?|Limited|LLC|L\.L\.C\.|Inc\.?|Corp\.?|Corporation|GmbH|Pvt\.?(?:\s?Ltd\.?)?|Co\.?|PLC|LLP|FZE|FZ-LLC))\s*$/m;

/** Phone and website taken from the signature block of a mail body. */
export function extractContactDetails(body: string): { phone: string; website: string } {
  const tail = body.split(/\r?\n/).slice(-40).join("\n");
  const labelled = tail.match(
    /(?:tel|telephone|phone|mobile|mob|cell|direct)\s*(?:no\.?)?\s*[.:#-]?\s*(\+?\d[\d\s().-]{6,18}\d)/i,
  );
  const international = tail.match(/(?:^|[^\w@.])(\+\d[\d\s().-]{7,16}\d)/);
  const phone = (labelled?.[1] ?? international?.[1] ?? "").replace(/\s+/g, " ").trim();
  const site = tail.match(/\b(?:https?:\/\/)?((?:www\.)[a-z0-9-]+(?:\.[a-z0-9-]+)+)\b/i);
  return { phone, website: site ? site[1].toLowerCase() : "" };
}

export type CompanyGuess = {
  company: string;
  source: "signature" | "domain" | "history" | "none";
  domain: string;
};

/**
 * Best-effort company detection. Priority:
 *  1. explicit "Company: X" line / legal-suffix line in the body signature
 *  2. a company already recorded for another ticket from the same domain
 *  3. a name derived from a non-free-mail domain
 */
export function guessCompany(args: {
  senderEmail: string;
  body: string;
  knownByDomain?: Map<string, string>;
}): CompanyGuess {
  const domain = emailDomain(args.senderEmail);
  const tail = args.body.split(/\r?\n/).slice(-40).join("\n");
  const labelled = tail.match(COMPANY_LABEL) ?? args.body.match(COMPANY_LABEL);
  if (labelled?.[1])
    return { company: labelled[1].trim(), source: "signature", domain };
  const suffixed = tail.match(COMPANY_SUFFIX);
  if (suffixed?.[1])
    return { company: suffixed[1].trim(), source: "signature", domain };
  const known = domain ? args.knownByDomain?.get(domain) : undefined;
  if (known) return { company: known, source: "history", domain };
  const derived = companyFromDomain(domain);
  if (derived) return { company: derived, source: "domain", domain };
  return { company: "", source: "none", domain };
}

/* ------------------------------------------------------------------ */
/* Retention                                                           */
/* ------------------------------------------------------------------ */

export function isClosedTicket(payload: Record<string, unknown>): boolean {
  const status = String(payload.status ?? "").toLowerCase();
  const managed = String(payload.managementStatus ?? "").toLowerCase();
  return (
    status === "resolved" ||
    status === "closed" ||
    managed === "resolved" ||
    managed === "closed"
  );
}

export function retentionDueAt(closedAtIso: string): string {
  return new Date(new Date(closedAtIso).getTime() + RETENTION_MS).toISOString();
}
