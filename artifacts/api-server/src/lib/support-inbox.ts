// artifacts/api-server/src/lib/support-inbox.ts
import { ImapFlow } from "imapflow";
import { simpleParser } from "mailparser";
import { publish as publishRealtime } from "./realtime";
import { afterTicketCreated, logEvent as nocLog, notifyCurrentAssignee, routeTicket } from "./noc-engine";
import nodemailer from "nodemailer";
import { logger } from "./logger";
import { DIGI_TOUCH_LOGO_B64 } from "./brand-logo";
import { generateTicketId } from "./ticket-id";
import { newPortalTrackToken, portalButtonHtml, portalButtonText } from "./portal-links";
import { issueTimestampRef, recordRegisterRow, ensureTicketNumbers } from "./dt-register";
import { isDuplicateFollowUp, recordFollowUp, type FollowUpMatch } from "./followups";
import {
  activity,
  create,
  records,
  update,
  type Payload,
  type Stored,
} from "../routes/operation";
// Dynamic import (not a static one) to avoid a circular import: routes/operation.ts (which
// routes/org-settings.ts depends on) imports this file.
async function orgSettings() {
  return (await import("../routes/org-settings")).orgSettings();
}
import {
  RETENTION_MS,
  cleanBody,
  cleanSubject,
  extractDtRefs,
  guessCompany,
  inboundSubject,
  isClosedTicket,
  normalizeMessageId,
  retentionDueAt,
  stripSdTags,
  extractContactDetails,
  emailDomain,
} from "./ticket-tags";

const CONFIG_ENTITY = "support-email-config";

export type SupportEmailConfig = {
  email: string;
  imapHost: string;
  imapPort: number;
  imapSecure: boolean;
  imapUsername: string;
  imapPassword: string;
  verified: boolean;
  lastTestedAt: string | null;
  lastTestMessage: string | null;
  autoSyncEnabled: boolean;
  lastSyncedAt: string | null;
  lastSyncCount: number;
  lastUid: number;
  smtpHost: string;
  smtpPort: number;
  smtpSecure: boolean;
  smtpUsername: string;
  smtpPassword: string;
};

const DEFAULT_CONFIG: SupportEmailConfig = {
  email: "",
  imapHost: "",
  imapPort: 993,
  imapSecure: true,
  imapUsername: "",
  imapPassword: "",
  verified: false,
  lastTestedAt: null,
  lastTestMessage: null,
  autoSyncEnabled: false,
  lastSyncedAt: null,
  lastSyncCount: 0,
  lastUid: 0,
  smtpHost: "",
  smtpPort: 465,
  smtpSecure: true,
  smtpUsername: "",
  smtpPassword: "",
};

/** The workspace has exactly one support inbox configuration. */
export async function getSupportEmailRecord(): Promise<Stored | undefined> {
  const all = await records(CONFIG_ENTITY);
  return all[0];
}

export function toConfig(record: Stored | undefined): SupportEmailConfig {
  return {
    ...DEFAULT_CONFIG,
    ...(record?.payload as Partial<SupportEmailConfig> | undefined),
  };
}

/** Strips the password before anything is sent to the browser. */
export function publicConfig(config: SupportEmailConfig) {
  const {
    imapPassword: _imapPassword,
    smtpPassword: _smtpPassword,
    ...rest
  } = config;
  return {
    ...rest,
    configured: Boolean(config.email && config.imapHost && config.imapUsername),
  };
}

async function saveConfig(patch: Partial<SupportEmailConfig>): Promise<Stored> {
  const existing = await getSupportEmailRecord();
  const merged = { ...toConfig(existing), ...patch } as unknown as Payload;
  if (existing) {
    const updated = await update(CONFIG_ENTITY, existing.id, merged);
    return updated ?? existing;
  }
  return create(CONFIG_ENTITY, merged);
}

export { saveConfig as saveSupportEmailConfig };

/**
 * Attempts a real IMAP login against the given credentials — this is the
 * "live connection test" verification step. No email is sent; a
 * successful login and mailbox open is proof the account and credentials
 * are correct and reachable.
 */
/** imapflow throws a bare "Command failed" for NO/BAD replies; the real reason is on the error object. */
export function describeImapError(err: unknown): string {
  if (!(err instanceof Error)) return "Unknown error";
  const e = err as any;
  const parts: string[] = [];
  const base = err.message || "Unknown error";
  const server = typeof e.responseText === "string" ? e.responseText.trim() : "";
  if (server) parts.push(server);
  else parts.push(base);
  if (e.serverResponseCode && !parts[0].includes(String(e.serverResponseCode)))
    parts.push(`[${e.serverResponseCode}]`);
  if (e.executedCommand) parts.push(`(command: ${String(e.executedCommand).split(" ")[0]})`);
  if (e.authenticationFailed || /AUTHENTICATIONFAILED|invalid credentials/i.test(parts.join(" ")))
    parts.push("— login rejected: re-enter the app password and click Verify again");
  return parts.join(" ");
}

/** Single source of truth for IMAP client options, used by both the verify test and the sync. */
function imapClientOptions(
  config: Pick<
    SupportEmailConfig,
    "imapHost" | "imapPort" | "imapSecure" | "imapUsername" | "imapPassword"
  >,
) {
  const host = (config.imapHost ?? "").trim();
  const user = (config.imapUsername ?? "").trim();
  const knownAppPasswordHost = /gmail|google|outlook|office365|hotmail|yahoo/i.test(host);
  const pass = knownAppPasswordHost
    ? (config.imapPassword ?? "").replace(/\s+/g, "")
    : (config.imapPassword ?? "");
  const port = config.imapPort || 993;
  const secure = port === 993 ? true : port === 143 ? false : config.imapSecure;
  return { host, port, secure, auth: { user, pass } };
}

export async function testImapConnection(
  config: Pick<
    SupportEmailConfig,
    "imapHost" | "imapPort" | "imapSecure" | "imapUsername" | "imapPassword"
  >,
): Promise<{ ok: boolean; message: string }> {
  const host = (config.imapHost ?? "").trim();
  const user = (config.imapUsername ?? "").trim();
  if (!host || !user || !config.imapPassword) {
    return {
      ok: false,
      message: "Host, username, and password are all required.",
    };
  }
  // Providers show app passwords in groups ("abcd efgh ijkl mnop") but expect
  // them without spaces; pasting the grouped form made valid mailboxes fail.
  const knownAppPasswordHost = /gmail|google|outlook|office365|hotmail|yahoo/i.test(host);
  const pass = knownAppPasswordHost
    ? config.imapPassword.replace(/\s+/g, "")
    : config.imapPassword;
  const port = config.imapPort || 993;
  // Port decides the transport: 993 is implicit TLS, 143 is plain/STARTTLS.
  const secure = port === 993 ? true : port === 143 ? false : config.imapSecure;

  const attempt = async (): Promise<{ ok: boolean; message: string }> => {
    const client = new ImapFlow({
      host,
      port,
      secure,
      auth: { user, pass },
      logger: false,
      connectionTimeout: 15000,
      greetingTimeout: 15000,
    });
    // Without a listener an emitted socket error can crash the process.
    client.on("error", () => undefined);
    try {
      await client.connect();
      const mailbox = await client.mailboxOpen("INBOX");
      const count = mailbox.exists;
      await client.logout();
      return {
        ok: true,
        message: `Connected — INBOX has ${count} message${count === 1 ? "" : "s"}.`,
      };
    } catch (err) {
      try {
        await client.logout();
      } catch {
        // already disconnected
      }
      const reason = describeImapError(err);
      return { ok: false, message: `Could not connect: ${reason}` };
    }
  };

  const first = await attempt();
  if (first.ok) return first;
  // One retry covers transient network / greeting timeouts. Genuine
  // credential errors fail the same way twice and are reported unchanged.
  if (/auth|credential|invalid|login/i.test(first.message)) return first;
  return attempt();
}

/**
 * Fetches messages that arrived since the last sync and turns each into a
 * support ticket. Uses the IMAP UID as a high-water mark so nothing is ever
 * processed twice, regardless of \Seen flags.
 */
export function smtpDefaults(email: string, imapHost: string) {
  const host = imapHost.toLowerCase().trim();
  if (host.includes("gmail") || host.includes("google"))
    return { smtpHost: "smtp.gmail.com", smtpPort: 465, smtpSecure: true };
  if (
    host.includes("outlook") ||
    host.includes("office365") ||
    host.includes("hotmail")
  )
    return { smtpHost: "smtp.office365.com", smtpPort: 587, smtpSecure: false };
  if (host.includes("yahoo"))
    return { smtpHost: "smtp.mail.yahoo.com", smtpPort: 465, smtpSecure: true };
  if (host.includes("zoho"))
    return {
      smtpHost: host.replace(/^imap/, "smtp"),
      smtpPort: 465,
      smtpSecure: true,
    };
  // The IMAP host is known to work, so derive SMTP from it: imap.x.com -> smtp.x.com,
  // mail.x.com stays mail.x.com. Only guess smtp.<email-domain> as a last resort.
  if (host.startsWith("imap.") || host.startsWith("imap-"))
    return {
      smtpHost: host.replace(/^imap/, "smtp"),
      smtpPort: 465,
      smtpSecure: true,
    };
  if (host.startsWith("mail.") || host.startsWith("secure."))
    return { smtpHost: host, smtpPort: 465, smtpSecure: true };
  const domain = email.split("@")[1] ?? "";
  return {
    smtpHost: domain ? `smtp.${domain}` : "",
    smtpPort: 465,
    smtpSecure: true,
  };
}

export type TicketIdDirection = "incoming" | "outgoing";

/**
 * Ticket reference mask: DTT-XXXXXX (six digits, e.g. DTT-123456).
 *
 * The direction argument is kept so existing call sites compile; direction is
 * recorded separately in the ticket payload (dtType "DTI" / "DTO"), not in the
 * ID. IDs are unique across tickets, outgoing replies and follow-ups.
 */
const ISSUED_REFERENCES = new Map<string, number>(); // reference -> issued at (ms)

export async function generateTicketReference(
  _direction: TicketIdDirection,
): Promise<string> {
  const [tickets, replies, followUps] = await Promise.all([
    records("ticket"),
    records("ticket-reply"),
    records("ticket-followup"),
  ]);
  const used = new Set<string>();
  for (const item of tickets) used.add(String(item.payload.dtReference ?? ""));
  for (const item of replies) used.add(String(item.payload.dtoReference ?? ""));
  for (const item of followUps) used.add(String(item.payload.ticketReference ?? ""));

  // IDs handed out in the last 10 minutes stay reserved even if their record
  // is not saved yet, so two simultaneous requests can never collide.
  const nowMs = Date.now();
  for (const [ref, at] of ISSUED_REFERENCES) {
    if (nowMs - at > 10 * 60 * 1000) ISSUED_REFERENCES.delete(ref);
    else used.add(ref);
  }
  const reference = generateTicketId(used);
  ISSUED_REFERENCES.set(reference, nowMs);
  return reference;
}

export function normalizeRecipientAddress(raw: unknown): string {
  const value = String(raw ?? "").trim();
  if (!value) return "";

  // Supports:
  //   user@example.com
  //   Customer Name <user@example.com>
  //   <user@example.com>
  const match = value.match(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i);

  return match?.[0]?.trim().toLowerCase() ?? "";
}

type SmtpPlan = {
  host: string;
  port: number;
  secure: boolean;
  user: string;
  pass: string;
};

/** 465 = implicit TLS, 587/25/2525 = STARTTLS. A wrong "secure" flag is a classic cause of refused/handshake errors. */
function smtpSecureFor(port: number, fallback: boolean): boolean {
  if (port === 465) return true;
  if (port === 587 || port === 25 || port === 2525) return false;
  return fallback;
}

function resolveSmtp(config: SupportEmailConfig): SmtpPlan | { error: string } {
  const defaults = smtpDefaults(config.email, config.imapHost);
  const host = (config.smtpHost || defaults.smtpHost || "").trim();
  const port = Number(config.smtpPort) || defaults.smtpPort;
  const user = config.smtpUsername || config.imapUsername || config.email;
  const pass = config.smtpPassword || config.imapPassword;
  if (!host || !user || !pass)
    return {
      error:
        "SMTP settings are incomplete. Open Email settings and fill the SMTP host, username and password.",
    };
  return {
    host,
    port,
    secure: smtpSecureFor(
      port,
      config.smtpHost ? config.smtpSecure : defaults.smtpSecure,
    ),
    user,
    pass,
  };
}

function alternatePlan(plan: SmtpPlan): SmtpPlan {
  return plan.port === 465
    ? { ...plan, port: 587, secure: false }
    : { ...plan, port: 465, secure: true };
}

function transportFor(plan: SmtpPlan) {
  return nodemailer.createTransport({
    host: plan.host,
    port: plan.port,
    secure: plan.secure,
    requireTLS: !plan.secure && plan.port !== 25,
    auth: { user: plan.user, pass: plan.pass },
    connectionTimeout: 15000,
    greetingTimeout: 15000,
    socketTimeout: 30000,
    tls: { servername: plan.host },
  });
}

const CONNECTION_LEVEL_CODES = [
  "ECONNREFUSED",
  "ETIMEDOUT",
  "ESOCKET",
  "ECONNECTION",
  "ECONNRESET",
  "EPROTO",
  "EHOSTUNREACH",
];

function isConnectionLevel(err: unknown): boolean {
  const e = err as { code?: string; message?: string };
  return (
    CONNECTION_LEVEL_CODES.includes(String(e.code)) ||
    /wrong version number|ssl|tls|greeting never received/i.test(
      String(e.message),
    )
  );
}

/** Turns raw SMTP errors into something an operator can act on. */
function explainSmtpError(
  err: unknown,
  plan: SmtpPlan,
  recipient = "",
): string {
  const e = err as {
    code?: string;
    responseCode?: number;
    response?: string;
    message?: string;
  };
  const raw = String(e.response || e.message || "Unknown SMTP error").slice(
    0,
    300,
  );
  const where = `${plan.host}:${plan.port}`;
  if (e.code === "ECONNREFUSED")
    return `SMTP server ${where} refused the connection. Check the SMTP host and port in Email settings (Gmail / Google Workspace: smtp.gmail.com, port 465 or 587).`;
  if (
    ["ETIMEDOUT", "ESOCKET", "ECONNECTION", "EHOSTUNREACH"].includes(
      String(e.code),
    )
  )
    return `Could not reach SMTP server ${where} (${e.code}). Check the host/port, or that outbound mail ports are not blocked.`;
  if (e.code === "ENOTFOUND" || e.code === "EDNS")
    return `SMTP host "${plan.host}" does not exist. Correct the SMTP host in Email settings.`;
  if (e.code === "EAUTH" || e.responseCode === 535 || e.responseCode === 534)
    return `SMTP login rejected for ${plan.user}. Use the mailbox password — for Gmail / Google Workspace create an App Password (2-Step Verification must be on). Server said: ${raw}`;
  if (
    e.code === "EENVELOPE" ||
    [550, 551, 552, 553, 554].includes(Number(e.responseCode))
  )
    return `The mail server refused this message (${e.responseCode ?? "rejected"}): ${raw}${recipient ? ` — if ${recipient} is a no-reply / notification address it cannot receive replies.` : ""}`;
  return `Email delivery failed: ${raw}`;
}

/** Real login test against the SMTP server (no mail is sent). Tries the alternate port too and saves the one that works. */
export async function testSmtpConnection(
  config: SupportEmailConfig,
  persistAlternate = true,
): Promise<{ ok: boolean; message: string }> {
  const primary = resolveSmtp(config);
  if ("error" in primary) return { ok: false, message: primary.error };
  let last = "";
  for (const [i, plan] of [primary, alternatePlan(primary)].entries()) {
    try {
      await transportFor(plan).verify();
      if (i > 0 && persistAlternate)
        await saveConfig({ smtpPort: plan.port, smtpSecure: plan.secure });
      return {
        ok: true,
        message: `SMTP ready — ${plan.host}:${plan.port}${i > 0 ? (persistAlternate ? " (switched automatically and saved)" : " (alternate port works; settings unchanged)") : ""}.`,
      };
    } catch (err) {
      if (i === 0) last = explainSmtpError(err, plan);
      else if (!isConnectionLevel(err)) last = explainSmtpError(err, plan);
      if (!isConnectionLevel(err)) break;
    }
  }
  return { ok: false, message: last || "SMTP test failed." };
}

const LOGO_SRC = /src=(["'])[^"']*digi-touch-logo[^"']*\1/i;

export async function sendSupportEmailReply(args: {
  to: string;
  subject: string;
  body: string;
  html?: string | null;
  messageId?: string | null;
  /** Full thread chain, oldest first. Overrides `messageId` for References. */
  references?: string[] | null;
  /** Message being answered (latest inbound). Defaults to `messageId`. */
  inReplyTo?: string | null;
  replyTo?: string | null;
  portalUrl?: string | null;
}): Promise<{ ok: boolean; message: string; messageId?: string }> {
  const config = toConfig(await getSupportEmailRecord());
  if (!config.email || (!config.smtpPassword && !config.imapPassword))
    return {
      ok: false,
      message: "Support email credentials are not configured.",
    };
  const primary = resolveSmtp(config);
  if ("error" in primary) return { ok: false, message: primary.error };
  const recipient =
    normalizeRecipientAddress(args.replyTo) ||
    normalizeRecipientAddress(args.to);

  if (!recipient) {
    return {
      ok: false,
      message:
        "No valid customer email address is available for this ticket. Open the ticket and confirm the customer's email address before replying.",
    };
  }

  // Signature logo: the editor shows it from the app; in the real email it is
  // embedded inline (cid) so Gmail/Outlook show it without "load images".
  let html = args.html ?? null;
  const portalText = portalButtonText(args.portalUrl ?? null);
  const portalHtml = portalButtonHtml(args.portalUrl ?? null);
  const textBody = `${args.body}${portalText}`;
  const finalHtml = portalHtml
    ? html
      ? /<\/body>/i.test(html)
        ? html.replace(/<\/body>/i, `${portalHtml}</body>`)
        : `${html}${portalHtml}`
      : portalHtml
    : html;
  const attachments: Array<Record<string, unknown>> = [];
  if (html && LOGO_SRC.test(html)) {
    html = html.replace(
      new RegExp(LOGO_SRC.source, "gi"),
      'src="cid:digitouch-logo"',
    );
    attachments.push({
      filename: "digi-touch-logo.jpg",
      content: Buffer.from(DIGI_TOUCH_LOGO_B64, "base64"),
      contentType: "image/jpeg",
      cid: "digitouch-logo",
      contentDisposition: "inline",
    });
  }

  let lastMessage = "";
  for (const [i, plan] of [primary, alternatePlan(primary)].entries()) {
    try {
      const info = await transportFor(plan).sendMail({
        from: { name: `${(await orgSettings()).companyName} NOC`, address: config.email },
        to: recipient,
        subject: args.subject.startsWith("Re:")
          ? args.subject
          : `Re: ${args.subject}`,
        text: textBody,
        ...(finalHtml ? { html: finalHtml } : {}),
        ...(attachments.length ? { attachments } : {}),
        inReplyTo: args.inReplyTo || args.messageId || undefined,
        references: args.references?.length
          ? args.references
          : args.messageId || undefined,
        replyTo: config.email,
      });
      if (i > 0)
        await saveConfig({ smtpPort: plan.port, smtpSecure: plan.secure });
      return {
        ok: true,
        message: "Reply sent successfully.",
        messageId: info.messageId,
      };
    } catch (err) {
      lastMessage = explainSmtpError(err, plan, recipient);
      logger.warn(
        { err, host: plan.host, port: plan.port },
        "SMTP send failed",
      );
      // Only a connection/handshake problem can be fixed by the other port.
      if (!isConnectionLevel(err)) break;
    }
  }
  return { ok: false, message: lastMessage || "Email delivery failed." };
}

/**
 * Internal alert mail (follow-up arrived, etc.) from the support mailbox to
 * NOC personnel. Reuses the same SMTP plan + port fallback as customer replies.
 * Mail from the support address to itself is ignored by the inbox sync, so an
 * alert can never be re-ingested as a customer message.
 */
export async function sendSupportAlertEmail(args: {
  to: string[];
  subject: string;
  text: string;
  html?: string;
  /** Display name for the From header (defaults to the NOC alert sender). */
  fromName?: string;
}): Promise<{ ok: boolean; message: string }> {
  const config = toConfig(await getSupportEmailRecord());
  if (!config.email || (!config.smtpPassword && !config.imapPassword))
    return { ok: false, message: "Support email credentials are not configured." };
  const primary = resolveSmtp(config);
  if ("error" in primary) return { ok: false, message: primary.error };
  const recipients = args.to.map(normalizeRecipientAddress).filter(Boolean);
  if (!recipients.length)
    return { ok: false, message: "No valid alert recipient address." };

  let lastMessage = "";
  for (const plan of [primary, alternatePlan(primary)]) {
    try {
      await transportFor(plan).sendMail({
        from: { name: args.fromName || `${(await orgSettings()).companyName} NOC Alerts`, address: config.email },
        to: recipients,
        subject: args.subject,
        text: args.text,
        ...(args.html ? { html: args.html } : {}),
      });
      return { ok: true, message: `Alert sent to ${recipients.length} recipient(s).` };
    } catch (err) {
      lastMessage = explainSmtpError(err, plan, recipients.join(", "));
      logger.warn({ err, host: plan.host, port: plan.port }, "Alert e-mail failed");
      if (!isConnectionLevel(err)) break;
    }
  }
  return { ok: false, message: lastMessage || "Alert delivery failed." };
}

export async function sendOperationsReportEmail(args: {
  to: string;
  subject: string;
  html: string;
  text: string;
}): Promise<{ ok: boolean; message: string }> {
  const config = toConfig(await getSupportEmailRecord());

  if (!config.email || (!config.smtpPassword && !config.imapPassword)) {
    return {
      ok: false,
      message: "Support email credentials are not configured.",
    };
  }

  const defaults = smtpDefaults(config.email, config.imapHost);
  const smtpHost = config.smtpHost || defaults.smtpHost;
  const smtpPort = config.smtpPort || defaults.smtpPort;
  const smtpSecure = config.smtpHost ? config.smtpSecure : defaults.smtpSecure;
  const smtpUsername =
    config.smtpUsername || config.imapUsername || config.email;
  const smtpPassword = config.smtpPassword || config.imapPassword;

  if (!smtpHost || !smtpUsername || !smtpPassword) {
    return {
      ok: false,
      message: "SMTP settings are incomplete.",
    };
  }

  const transporter = nodemailer.createTransport({
    host: smtpHost,
    port: smtpPort,
    secure: smtpSecure,
    auth: {
      user: smtpUsername,
      pass: smtpPassword,
    },
  });

  try {
    await transporter.sendMail({
      from: config.email,
      to: args.to,
      subject: args.subject,
      html: args.html,
      text: args.text,
      replyTo: config.email,
    });

    return {
      ok: true,
      message: "Operations report sent successfully.",
    };
  } catch (err) {
    const reason = err instanceof Error ? err.message : "Unknown SMTP error";

    return {
      ok: false,
      message: `Operations report delivery failed: ${reason}`,
    };
  }
}

/**
 * Follow-up threading. A customer mail belongs to an EXISTING ticket when it
 *  1. carries one of our numbers (DTT-XXXXXX of the ticket, or any number we
 *     sent on it; legacy DTI/DTO numbers still work) in the subject/body, or
 *  2. answers one of our mails (In-Reply-To / References header).
 * Tags win over headers because they are explicit.
 */
type TicketMatch = { ticket: Stored; match: FollowUpMatch };

async function findExistingTicket(args: {
  refs: string[];
  replyToId: string;
  headerIds: string[];
}): Promise<TicketMatch | undefined> {
  const refs = new Set(args.refs.map((r) => r.toUpperCase()));
  const ids = new Set(args.headerIds.map(normalizeMessageId).filter(Boolean));
  const replyTo = normalizeMessageId(args.replyToId);
  if (!refs.size && !ids.size) return undefined;
  const [tickets, replies] = await Promise.all([
    records("ticket"),
    records("ticket-reply"),
  ]);
  const byId = new Map<number, Stored>(tickets.map((t) => [t.id, t]));

  if (refs.size) {
    for (const t of tickets) {
      const own = String(t.payload.dtReference ?? "").toUpperCase();
      const ownNumbers = [t.payload.dtiNumber, t.payload.dttNumber].map((v) => String(v ?? "").toUpperCase());
      const ownHit = ownNumbers.find((v) => v && refs.has(v));
      if (ownHit) return { ticket: t, match: { matchedBy: "reference", matchedValue: ownHit } };
      const linked = [
        t.payload.linkedDto,
        ...(Array.isArray(t.payload.linkedDtos) ? t.payload.linkedDtos : []),
      ].map((v) => String(v ?? "").toUpperCase());
      const hit = own && refs.has(own) ? own : linked.find((v) => v && refs.has(v));
      if (hit) return { ticket: t, match: { matchedBy: "reference", matchedValue: hit } };
    }
    for (const r of replies) {
      const dto = [r.payload.dtoReference, r.payload.dtoNumber]
        .map((v) => String(v ?? "").toUpperCase())
        .find((v) => v && refs.has(v)) ?? "";
      if (dto) {
        const t = byId.get(Number(r.payload.ticketId));
        if (t) return { ticket: t, match: { matchedBy: "reference", matchedValue: dto } };
      }
    }
  }
  if (ids.size) {
    const kindOf = (id: string): FollowUpMatch["matchedBy"] =>
      id === replyTo ? "reply-header" : "thread-header";
    for (const r of replies) {
      const m = normalizeMessageId(r.payload.messageId);
      if (m && ids.has(m)) {
        const t = byId.get(Number(r.payload.ticketId));
        if (t) return { ticket: t, match: { matchedBy: kindOf(m), matchedValue: m } };
      }
    }
    for (const t of tickets) {
      const known = [
        t.payload.messageId,
        ...(Array.isArray(t.payload.followUpMessageIds) ? t.payload.followUpMessageIds : []),
      ].map(normalizeMessageId);
      const hit = known.find((m) => m && ids.has(m));
      if (hit) return { ticket: t, match: { matchedBy: kindOf(String(hit)), matchedValue: String(hit) } };
    }
  }
  return undefined;
}

export type SyncResult = { ok: boolean; message: string; created: number };

/** Only one sync may run at a time; overlapping runs were a source of duplicates. */
let syncInFlight: Promise<SyncResult> | null = null;

export function syncSupportInbox(): Promise<SyncResult> {
  if (syncInFlight) return syncInFlight;
  syncInFlight = runSupportInboxSync()
    .catch((err): SyncResult => {
      logger.error({ err }, "Support inbox sync crashed");
      return {
        ok: false,
        message: `Sync failed: ${err instanceof Error ? err.message : "Unknown error"}`,
        created: 0,
      };
    })
    .finally(() => {
      syncInFlight = null;
    });
  return syncInFlight;
}

/** Hard ceiling so a stalled IMAP socket can never hang the server or the UI. */
const SYNC_DEADLINE_MS = 90_000;
let lastProgressSavedAt = 0;
const MAX_MESSAGES_PER_SYNC = 200;

async function runSupportInboxSync(): Promise<SyncResult> {
  const record = await getSupportEmailRecord();
  const config = toConfig(record);
  if (
    !config.email ||
    !config.imapHost ||
    !config.imapUsername ||
    !config.imapPassword
  ) {
    return { ok: false, message: "No support inbox is configured yet.", created: 0 };
  }
  if (!config.verified) {
    return { ok: false, message: "Verify the connection before syncing.", created: 0 };
  }

  const client = new ImapFlow({
    ...imapClientOptions(config),
    logger: false,
    connectionTimeout: 20_000,
    greetingTimeout: 15_000,
    socketTimeout: 60_000,
  });
  // Without an 'error' listener an IMAP socket error is an uncaught exception
  // that kills the whole API process ("Could not reach server" in the browser).
  client.on("error", (err: Error) => {
    logger.warn({ err: err.message }, "IMAP client error");
  });
  const deadline = setTimeout(() => {
    logger.warn("IMAP sync exceeded its deadline; closing the connection");
    try {
      client.close();
    } catch {
      // already closed
    }
  }, SYNC_DEADLINE_MS);

  const seenMessageIds = new Set<string>();
  const loadSeenMessageIds = async () => {
    // Message-IDs we already stored, so a re-delivered mail can never duplicate.
    for (const t of await records("ticket")) {
      seenMessageIds.add(normalizeMessageId(t.payload.messageId));
      if (Array.isArray(t.payload.followUpMessageIds))
        for (const m of t.payload.followUpMessageIds)
          seenMessageIds.add(normalizeMessageId(m));
    }
    seenMessageIds.delete("");
  };

  let created = 0;
  let attached = 0; // follow-ups added to existing tickets
  let failed = 0;
  let highestUid = config.lastUid;
  let connectionError: string | null = null;

  const progress = async () => {
    await saveConfig({
      lastUid: highestUid,
      lastSyncedAt: new Date().toISOString(),
      lastSyncCount: created,
    });
  };

  try {
    await client.connect();
    const opened: any = await client.mailboxOpen("INBOX");
    // If the saved high-water mark is beyond the mailbox (mailbox re-created /
    // UIDVALIDITY changed) nothing would ever sync again. Message-ID dedupe
    // protects against duplicates, so restart from the beginning.
    const uidNext = Number(opened?.uidNext ?? 0);
    if (uidNext > 0 && config.lastUid >= uidNext) {
      logger.warn({ lastUid: config.lastUid, uidNext }, "Saved UID is ahead of mailbox; resetting");
      config.lastUid = 0;
      highestUid = 0;
    }

    // Pull the raw messages first and release the IMAP fetch cursor, so the
    // slow database work below never runs while the server connection idles.
    const batch: Array<{ uid: number; source?: Buffer; envelope?: any }> = [];
    // `N:*` always returns the newest message even when nothing is newer than
    // N, which would re-download a full mail every 5 s. Skip when idle.
    const nothingNew = uidNext > 0 && uidNext <= config.lastUid + 1;
    for await (const message of nothingNew ? [] : client.fetch(
      `${config.lastUid + 1}:*`,
      { envelope: true, source: true },
      { uid: true },
    )) {
      if (message.uid <= config.lastUid) continue;
      batch.push({ uid: message.uid, source: message.source, envelope: message.envelope });
      if (batch.length >= MAX_MESSAGES_PER_SYNC) break;
    }
    batch.sort((x, y) => x.uid - y.uid);
    // Only load the dedupe index when there is mail to process; at a 5 s poll
    // rate an idle inbox must stay cheap.
    if (batch.length) await loadSeenMessageIds();

    for (const message of batch) {
      try {
        const outcome = await processInboundMessage(message, config, seenMessageIds);
        if (outcome === "ticket") created += 1;
        if (outcome === "followup") attached += 1;
      } catch (err) {
        // One bad mail must never block the mails behind it. It is recorded,
        // visible to operators, and skipped instead of retried forever.
        failed += 1;
        const reason = err instanceof Error ? err.message : String(err);
        logger.error({ err, uid: message.uid }, "Inbound mail could not be processed");
        await create("inbox-sync-failure", {
          uid: message.uid,
          subject: message.envelope?.subject ?? null,
          from: message.envelope?.from?.[0]?.address ?? null,
          reason,
          failedAt: new Date().toISOString(),
        }).catch(() => undefined);
      }
      highestUid = Math.max(highestUid, message.uid);
    }
    await client.logout();
  } catch (err) {
    connectionError = describeImapError(err);
    logger.warn({ err: connectionError }, "IMAP sync failed");
    try {
      await client.logout();
    } catch {
      // already disconnected
    }
  } finally {
    clearTimeout(deadline);
  }

  // Progress is saved even after a mid-run connection error, so mails that
  // were already processed are never read (and counted) twice.
  const changed =
    created > 0 || attached > 0 || failed > 0 || highestUid !== config.lastUid || Boolean(connectionError);
  if (changed || Date.now() - lastProgressSavedAt > 60_000) {
    lastProgressSavedAt = Date.now();
    await progress().catch((err) => logger.error({ err }, "Could not save sync progress"));
  }

  if (created > 0) {
    await activity(
      "Inbox auto-sync",
      "support",
      `${created} new ticket${created === 1 ? "" : "s"}`,
    );
  }
  if (connectionError) {
    return {
      ok: false,
      message: `Sync failed: ${connectionError}`,
      created: created + attached,
    };
  }
  return {
    ok: true,
    message:
      `Synced — ${created} new ticket${created === 1 ? "" : "s"}` +
      (attached ? `, ${attached} follow-up${attached === 1 ? "" : "s"} recorded` : "") +
      (failed ? `, ${failed} mail${failed === 1 ? "" : "s"} could not be processed` : "") +
      ".",
    // follow-ups count too, so the UI refreshes when only follow-ups arrived
    created: created + attached,
  };
}

type RawMessage = { uid: number; source?: Buffer; envelope?: any };

async function processInboundMessage(
  message: RawMessage,
  config: SupportEmailConfig,
  seenMessageIds: Set<string>,
): Promise<"ticket" | "followup" | "skipped"> {
  const parsed = message.source ? await simpleParser(message.source) : undefined;
  const sender =
    parsed?.from?.value?.[0]?.address ??
    message.envelope?.from?.[0]?.address ??
    "unknown@sender";
  // Our own mail (including internal alerts) is never a customer message.
  if (sender.toLowerCase() === config.email.toLowerCase()) return "skipped";

  const ownMessageId = normalizeMessageId(parsed?.messageId);
  if (ownMessageId && seenMessageIds.has(ownMessageId)) return "skipped";
  if (await isDuplicateFollowUp(parsed?.messageId ?? null)) return "skipped";

  const originalSubject =
    parsed?.subject ?? message.envelope?.subject ?? "(no subject)";
  const originalBody = (parsed?.text ?? parsed?.html ?? "(empty message)")
    .toString()
    .slice(0, 20000);
  // Deprecated [SDxxxx] tags are removed from subject and body.
  const sdTagsRemoved =
    stripSdTags(originalSubject) !== originalSubject.trim() ||
    stripSdTags(originalBody) !== originalBody.trim();
  const body = cleanBody(originalBody) || "(empty message)";
  const senderName =
    parsed?.from?.value?.[0]?.name?.trim() ||
    message.envelope?.from?.[0]?.name?.trim() ||
    "";

  // Follow-up: same customer thread -> recorded against the SAME ticket, no new root ticket.
  const referenceHeaders = Array.isArray(parsed?.references)
    ? parsed.references
    : parsed?.references
      ? [parsed.references]
      : [];
  const headerIds = [parsed?.inReplyTo, ...referenceHeaders].filter(
    (v): v is string => typeof v === "string" && !!v,
  );
  const found = await findExistingTicket({
    refs: extractDtRefs(originalSubject, originalBody),
    replyToId: parsed?.inReplyTo ?? "",
    headerIds,
  });

  if (found) {
    const { ticket: existing, match } = found;
    const p = existing.payload;
    const dti = String(p.dtReference ?? "");
    const followUps = Number(p.followUpCount ?? 0) + 1;
    const reopened = isClosedTicket(p);
    const nowIso = new Date().toISOString();
    const seen = Array.isArray(p.followUpMessageIds) ? p.followUpMessageIds.map(String) : [];

    // Who followed up: the sender's own type (client / vendor / customer) when
    // that domain is already known, otherwise the ticket's requester type.
    const sameAsRequester =
      sender.toLowerCase() === String(p.customerEmail ?? p.sender ?? "").toLowerCase();
    const senderDomain = emailDomain(sender);
    const knownType = (await knownTypesByDomain()).get(senderDomain);
    const identity = {
      type: sameAsRequester
        ? String(p.requesterType ?? "other")
        : (knownType ?? "other"),
      company: sameAsRequester
        ? String(p.requesterCompany ?? "")
        : guessCompany({ senderEmail: sender, body, knownByDomain: await knownCompaniesByDomain() }).company,
      domain: senderDomain,
    };
    // 1) The follow-up record + alerts first: it must never be lost.
    const followUpRow = await recordFollowUp({
      ticket: existing,
      match,
      messageId: parsed?.messageId ?? null,
      inReplyTo: parsed?.inReplyTo ?? null,
      references: referenceHeaders.map(String),
      from: sender.toLowerCase(),
      fromName: senderName,
      subject: originalSubject,
      body,
      reopened,
      identity,
    });
    // 2) Then the counters on the root ticket.
    await update("ticket", existing.id, {
      ...p,
      // A customer answer on a resolved ticket reopens it (retention sweep clears itself).
      ...(reopened ? { status: "open", managementStatus: "New" } : {}),
      followUpCount: followUps,
      lastCustomerReplyAt: nowIso,
      followUpMessageIds: [...seen, parsed?.messageId].filter(Boolean),
      lastAction: `Customer follow-up #${followUps}${reopened ? " (ticket reopened)" : ""}`,
      lastActionAt: nowIso,
    });
    void nocLog("ticket", existing.id, reopened ? "Customer replied · ticket reopened" : "Customer replied (email)", "customer");
    void (async () => {
      const notified = await notifyCurrentAssignee("ticket", existing.id, reopened ? "Customer replied and reopened this ticket" : "Customer replied by email");
      if (!notified) await routeTicket("ticket", existing.id, { by: "Router" });
    })().catch(() => undefined);
    const nums = await ensureTicketNumbers(existing);
    await recordRegisterRow({
      key: `FU:${followUpRow.id}`,
      kind: "FOLLOW_UP",
      ticketId: existing.id,
      dtiNumber: nums.dti || null,
      dttNumber: nums.dtt || null,
      dtoNumber: null,
      occurredAt: nowIso,
      actorName: senderName || null,
      actorEmail: sender.toLowerCase(),
      subject: String(p.cleanSubject ?? p.subject ?? ""),
      followUpId: followUpRow.id,
      followUpSequence: followUps,
    });
    await logThread({
      ticketId: existing.id,
      dtReference: dti || null,
      kind: "inbound",
      direction: "incoming",
      subject: inboundSubject(dti, originalSubject, true),
      from: sender.toLowerCase(),
      to: config.email,
      body,
      messageId: parsed?.messageId ?? null,
    });
    await create("ticket-activity", {
      ticketId: existing.id,
      timestamp: nowIso,
      actorId: null,
      actorName: senderName || sender,
      actorEmail: sender.toLowerCase(),
      actorRole: "customer",
      action: reopened ? "Customer follow-up — ticket reopened" : "Customer follow-up received",
      newValue: dti,
    });
    if (ownMessageId) seenMessageIds.add(ownMessageId);
    void import("./ticket-workspace-store").then(async (m) => {
      await m.syncLegacyTicket(existing.id);
      await m.syncLegacyMessage(existing.id, {
        channel: "email",
        direction: "inbound",
        senderName: senderName || sender,
        senderEmail: sender.toLowerCase(),
        senderRole: "customer",
        dtoReference: dti || null,
        subject: inboundSubject(dti, originalSubject, true),
        bodyText: body,
        deliveryStatus: "received",
      });
    }).catch(() => undefined);
    publishRealtime({ type: "tickets-changed", reason: "follow-up" });
    return "followup";
  }

  const dtReference = await generateTicketReference("incoming");
  const receivedAtDate = new Date();
  // DTI = date+time of the mail (DTI20261002927); DTT = the ticket mask.
  const dtiNumber = await issueTimestampRef("DTI", receivedAtDate);
  const subject = inboundSubject(dtReference, originalSubject, true);
  const contact = extractContactDetails(body);
  const replyTo = parsed?.replyTo?.value?.[0]?.address ?? sender;
  const company = guessCompany({
    senderEmail: sender,
    body,
    knownByDomain: await knownCompaniesByDomain(),
  });
  const requesterType = (await knownTypesByDomain()).get(company.domain) ?? "other";
  const receivedAt = receivedAtDate.toISOString();
  const ticket = await create("ticket", {
    sender,
    senderName: senderName || null,
    subject,
    body,
    priority: "medium",
    status: "open",
    managementStatus: "New",
    acknowledgementStatus: "Not Acknowledged",
    progressPercent: 0,
    progressStage: "New",
    source: "auto-sync",
    direction: "incoming",
    dtType: "DTI",
    dtReference,
    dttNumber: dtReference,
    dtiNumber,
    messageId: parsed?.messageId ?? null,
    references: referenceHeaders.map(String),
    replyTo,
    customerEmail: sender.toLowerCase(),
    requesterType, // inherited from earlier tickets of the same domain (client / vendor / customer)
    inboundMailbox: config.email, // which support mailbox received it
    receivedVia: "email",
    requesterName: senderName || null,
    requesterEmail: sender.toLowerCase(),
    requesterCompany: company.company || null,
    requesterPhone: contact.phone || null,
    companyWebsite: contact.website || (company.domain && company.source === "domain" ? `www.${company.domain}` : null),
    companySource: company.source,
    senderDomain: company.domain || null,
    originalSubject: stripSdTags(originalSubject),
    cleanSubject: cleanSubject(originalSubject),
    sdTagsRemoved,
    dtiTagEnabled: true,
    dtoTagEnabled: true,
    receivedAt,
    retentionFlag: false,
    trackToken: newPortalTrackToken(),
  });
  // Mandatory router: [auto reply] -> route to team / level / agent (never throws).
  void afterTicketCreated("ticket", ticket.id, "email");
  await recordRegisterRow({
    key: `DTI:${ticket.id}`,
    kind: "DTI",
    ticketId: ticket.id,
    dtiNumber,
    dttNumber: dtReference,
    dtoNumber: null,
    occurredAt: receivedAt,
    actorName: senderName || null,
    actorEmail: sender.toLowerCase(),
    subject: cleanSubject(originalSubject),
  });
  await logThread({
    ticketId: ticket.id,
    dtReference,
    kind: "inbound",
    direction: "incoming",
    subject,
    from: sender.toLowerCase(),
    to: config.email,
    body,
    messageId: parsed?.messageId ?? null,
  });
  // Attachments live in their own table so ticket list responses stay small.
  for (const a of captureAttachments(parsed as never)) {
    await create("ticket-attachment", { ticketId: ticket.id, ...a }).catch(() => undefined);
  }
  if (ownMessageId) seenMessageIds.add(ownMessageId);
  void import("./ticket-workspace-store").then((m) => m.syncLegacyTicket(ticket.id)).catch(() => undefined);
  publishRealtime({ type: "tickets-changed", reason: "inbound" });
  return "ticket";
}

/** domain -> client/vendor/customer type an operator already set on an earlier ticket. */
async function knownTypesByDomain(): Promise<Map<string, string>> {
  const map = new Map<string, string>();
  for (const item of await records("ticket")) {
    const domain = String(item.payload.senderDomain ?? "").toLowerCase();
    const type = String(item.payload.requesterType ?? "").trim();
    if (domain && type && type !== "other" && !map.has(domain))
      map.set(domain, type);
  }
  return map;
}

/** domain -> company, taken from tickets that already have one. */
async function knownCompaniesByDomain(): Promise<Map<string, string>> {
  const map = new Map<string, string>();
  for (const item of await records("ticket")) {
    const domain = String(item.payload.senderDomain ?? "").toLowerCase();
    const company = String(item.payload.requesterCompany ?? "").trim();
    if (domain && company && company !== "Not available" && !map.has(domain)) {
      map.set(domain, company);
    }
  }
  return map;
}

export type ThreadLogInput = {
  ticketId: number;
  dtReference: string | null;
  kind: "inbound" | "reply" | "activity";
  direction: "incoming" | "outgoing";
  subject: string;
  from: string | null;
  to: string | null;
  body: string;
  messageId?: string | null;
  deliveryStatus?: string | null;
  actorName?: string | null;
};

/**
 * Persists every inbound mail, outgoing reply and notable activity for a
 * ticket in the "ticket-thread-log" register. Retention is tracked per row:
 * rows become "due" 5 days after their ticket is resolved/closed.
 */
export async function logThread(input: ThreadLogInput): Promise<Stored> {
  return create("ticket-thread-log", {
    ...input,
    body: input.body.slice(0, 20000),
    loggedAt: new Date().toISOString(),
    retentionStatus: "active",
    retentionDueAt: null,
  });
}

/**
 * 5-day post-processing flag. For every resolved/closed ticket:
 *  - stamps closedAt + retentionDueAt the first time it is seen closed
 *  - flags the ticket and its thread log rows once retentionDueAt passes
 *  - clears the flags again if the ticket is reopened
 * Nothing is deleted automatically; flagged rows are only marked "due".
 */
export async function runRetentionSweep(): Promise<{
  flaggedTickets: number;
  flaggedLogs: number;
}> {
  const now = Date.now();
  const [tickets, logs] = await Promise.all([
    records("ticket"),
    records("ticket-thread-log"),
  ]);
  const logsByTicket = new Map<number, Stored[]>();
  for (const row of logs) {
    const id = Number(row.payload.ticketId);
    if (!logsByTicket.has(id)) logsByTicket.set(id, []);
    logsByTicket.get(id)!.push(row);
  }

  let flaggedTickets = 0;
  let flaggedLogs = 0;

  for (const ticket of tickets) {
    const p = ticket.payload;
    const closed = isClosedTicket(p);
    const rows = logsByTicket.get(ticket.id) ?? [];

    if (!closed) {
      if (p.closedAt || p.retentionFlag) {
        await update("ticket", ticket.id, {
          ...p,
          closedAt: null,
          retentionDueAt: null,
          retentionFlag: false,
          retentionFlaggedAt: null,
        });
        for (const row of rows) {
          if (row.payload.retentionStatus !== "active") {
            await update("ticket-thread-log", row.id, {
              ...row.payload,
              retentionStatus: "active",
              retentionDueAt: null,
            });
          }
        }
      }
      continue;
    }

    let closedAt = typeof p.closedAt === "string" ? p.closedAt : "";
    let patch: Payload | null = null;
    if (!closedAt) {
      closedAt = ticket.updatedAt.toISOString();
      patch = { closedAt, retentionDueAt: retentionDueAt(closedAt) };
    }
    const dueAt = String(
      patch?.retentionDueAt ?? p.retentionDueAt ?? retentionDueAt(closedAt),
    );
    const isDue = now >= new Date(dueAt).getTime();

    if (isDue && !p.retentionFlag) {
      patch = {
        ...(patch ?? {}),
        retentionDueAt: dueAt,
        retentionFlag: true,
        retentionFlaggedAt: new Date(now).toISOString(),
      };
      flaggedTickets += 1;
    }
    if (patch) await update("ticket", ticket.id, { ...p, ...patch });

    for (const row of rows) {
      const wanted = isDue ? "due" : "closed";
      if (
        row.payload.retentionStatus !== wanted ||
        row.payload.retentionDueAt !== dueAt
      ) {
        await update("ticket-thread-log", row.id, {
          ...row.payload,
          retentionStatus: wanted,
          retentionDueAt: dueAt,
        });
        if (isDue) flaggedLogs += 1;
      }
    }
  }
  return { flaggedTickets, flaggedLogs };
}

let retentionTimer: ReturnType<typeof setInterval> | null = null;
const RETENTION_SWEEP_INTERVAL_MS = 60 * 60 * 1000;

export function startRetentionSweeper() {
  if (retentionTimer) return;
  const tick = async () => {
    try {
      const result = await runRetentionSweep();
      if (result.flaggedTickets > 0) {
        await activity(
          "Retention flag",
          "support",
          `${result.flaggedTickets} ticket${result.flaggedTickets === 1 ? "" : "s"} past ${RETENTION_MS / 86_400_000}-day retention`,
        );
      }
    } catch (err) {
      logger.error({ err }, "Retention sweep failed");
    }
  };
  void tick();
  retentionTimer = setInterval(tick, RETENTION_SWEEP_INTERVAL_MS);
}

let autoSyncTimer: ReturnType<typeof setInterval> | null = null;
export function isInboxAutoSyncRunning() { return autoSyncTimer !== null; }
const AUTO_SYNC_INTERVAL_MS = 5 * 1000;
let autoSyncBackoffUntil = 0;

/**
 * Starts the background auto-sync loop for the process lifetime. Safe to
 * call once at server startup — it's a no-op poll when auto-sync is off or
 * nothing is configured yet, so it never needs to be restarted by hand.
 */
export function startInboxAutoSync() {
  startRetentionSweeper();
  if (autoSyncTimer) return;
  autoSyncTimer = setInterval(async () => {
    // Never stack runs, and back off after a failure so a bad password or a
    // provider rate limit is not hammered every 5 seconds.
    if (syncInFlight || Date.now() < autoSyncBackoffUntil) return;
    try {
      const config = toConfig(await getSupportEmailRecord());
      if (!config.autoSyncEnabled || !config.verified) return;
      const result = await syncSupportInbox();
      if (!result.ok) {
        autoSyncBackoffUntil = Date.now() + 30_000;
        logger.warn(
          { message: result.message },
          "Support inbox auto-sync skipped",
        );
      }
    } catch (err) {
      logger.error({ err }, "Support inbox auto-sync crashed");
    }
  }, AUTO_SYNC_INTERVAL_MS);
}

export function inboxStatusPayload(config: SupportEmailConfig) {
  const configured = Boolean(
    config.email && config.imapHost && config.imapUsername,
  );
  return {
    connected: configured && config.verified,
    provider: configured ? "imap" : "none",
    lastCheckedAt:
      config.lastTestedAt ?? config.lastSyncedAt ?? new Date().toISOString(),
    message: !configured
      ? "Connect a support inbox to enable automatic tickets and inbox sync."
      : !config.verified
        ? "Support inbox saved but not verified yet — run a connection test."
        : `Support inbox connected (${config.email}).`,
  };
}


/** Inline images become small data-URL thumbnails; everything else keeps name/size only. */
const MAX_THUMB_BYTES = 800 * 1024;
function captureAttachments(parsed: { attachments?: Array<{ filename?: string; contentType?: string; size?: number; content?: Buffer; contentDisposition?: string }> } | null | undefined) {
  const out: Array<{ name: string; type: string; size: number; dataUrl: string | null }> = [];
  for (const a of parsed?.attachments ?? []) {
    if (out.length >= 8) break;
    const type = String(a.contentType ?? "application/octet-stream").toLowerCase();
    const size = Number(a.size ?? a.content?.length ?? 0);
    const isImage = type.startsWith("image/") && !type.includes("svg");
    out.push({
      name: String(a.filename ?? "attachment").slice(0, 160),
      type,
      size,
      dataUrl:
        isImage && a.content && size > 0 && size <= MAX_THUMB_BYTES
          ? `data:${type};base64,${a.content.toString("base64")}`
          : null,
    });
  }
  return out;
}

const angle = (id: unknown): string => {
  const v = String(id ?? "").trim().replace(/^<|>$/g, "");
  return v ? `<${v}>` : "";
};

/**
 * RFC 5322 thread headers so a reply stays inside the customer's conversation
 * in Gmail/Outlook: References = whole chain (oldest first), In-Reply-To = the
 * newest message from the customer.
 */
export function buildThreadHeaders(
  ticket: { messageId?: unknown; references?: unknown; followUpMessageIds?: unknown },
  replies: Array<{ messageId?: unknown; sentAt?: unknown }>,
): { inReplyTo: string | null; references: string[] } {
  const original = angle(ticket.messageId);
  const earlier = (Array.isArray(ticket.references) ? ticket.references : []).map(angle);
  const followUps = (Array.isArray(ticket.followUpMessageIds) ? ticket.followUpMessageIds : []).map(angle);
  const ours = [...replies]
    .sort((a, b) => String(a.sentAt ?? "").localeCompare(String(b.sentAt ?? "")))
    .map((r) => angle(r.messageId));
  const chain = Array.from(new Set([...earlier, original, ...ours, ...followUps].filter(Boolean)));
  const inReplyTo = followUps.filter(Boolean).pop() || original || null;
  return { inReplyTo, references: chain };
}
