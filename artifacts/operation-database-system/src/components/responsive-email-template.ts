export type EmailTableCell = string;
export type EmailTable = {
  headers: EmailTableCell[];
  rows: EmailTableCell[][];
};

export type SenderProfile = {
  name: string;
  designation?: string;
  department?: string;
  email: string;
  phone?: string;
  address?: string;
  logoUrl?: string;
  websiteUrl?: string;
  linkedinUrl?: string;
};

export type OutgoingComplaintEmail = {
  dtReference: string;
  vendor?: string;
  issueType?: string;
  country?: string;
  subject?: string;
  intro?: string;
  bodyHtml?: string;
  tables?: EmailTable[];
  closing?: string;
  sender: SenderProfile;
};

function esc(value: unknown): string {
  return String(value ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

function tableHtml(table: EmailTable): string {
  const headers = table.headers
    .map((h) => `<th style="padding:10px 12px;border:2px solid #d9e1ea;background:#f3f6fa;color:#263445;font:700 12px Arial,sans-serif;text-align:left;">${esc(h)}</th>`)
    .join("");
  const rows = table.rows
    .map(
      (row) =>
        `<tr>${row
          .map((cell) => `<td style="padding:10px 12px;border:2px solid #d9e1ea;color:#334155;font:400 12px Arial,sans-serif;vertical-align:top;">${esc(cell)}</td>`)
          .join("")}</tr>`,
    )
    .join("");
  return `<div style="overflow-x:auto;margin:18px 0;"><table role="table" cellpadding="0" cellspacing="0" style="border-collapse:collapse;width:100%;"><thead><tr>${headers}</tr></thead><tbody>${rows}</tbody></table></div>`;
}

function footer(sender: SenderProfile): string {
  const logo = sender.logoUrl
    ? `<img src="${esc(sender.logoUrl)}" width="76" alt="Digi-Touch" style="display:block;width:76px;height:auto;border:0;outline:none;text-decoration:none;">`
    : `<div style="width:76px;height:76px;border-radius:50%;background:#183c60;color:#fff;font:800 22px Arial,sans-serif;line-height:76px;text-align:center;">DT</div>`;
  const links = [
    sender.linkedinUrl ? `<a href="${esc(sender.linkedinUrl)}" style="color:#2563eb;text-decoration:none;">LinkedIn</a>` : "",
    sender.websiteUrl ? `<a href="${esc(sender.websiteUrl)}" style="color:#2563eb;text-decoration:none;">Website</a>` : "",
  ].filter(Boolean).join(" &nbsp;·&nbsp; ");
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse;margin-top:28px;"><tr><td width="92" valign="top">${logo}</td><td valign="top" style="padding-left:14px;color:#233246;font-family:Arial,sans-serif;"><div style="font-size:18px;font-weight:800;line-height:24px;">${esc(sender.name)}</div><div style="font-size:13px;line-height:20px;color:#475569;">${esc(sender.designation || "NOC Engineer")}</div><div style="font-size:13px;line-height:20px;color:#475569;">${esc(sender.department || "Digi-Touch NOC Department")}</div><div style="font-size:12px;line-height:20px;color:#64748b;">${sender.phone ? `☎ ${esc(sender.phone)} &nbsp;` : ""}${sender.email ? `✉ <a href="mailto:${esc(sender.email)}" style="color:#2563eb;text-decoration:none;">${esc(sender.email)}</a>` : ""}</div>${sender.address ? `<div style="font-size:12px;line-height:18px;color:#64748b;">⌖ ${esc(sender.address)}</div>` : ""}${links ? `<div style="font-size:12px;line-height:20px;margin-top:3px;">${links}</div>` : ""}</td></tr></table>`;
}

function htmlToPlainText(html: string): string {
  const withLineBreaks = html
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/(?:p|div|li|tr|h[1-6]|blockquote)>/gi, "$&\n")
    .replace(/<\/t[dh]>/gi, " | ");
  const parsedBody =
    typeof DOMParser === "undefined"
      ? null
      : new DOMParser().parseFromString(withLineBreaks, "text/html");
  const rawText =
    parsedBody?.body.innerText ||
    parsedBody?.body.textContent ||
    withLineBreaks.replace(/<[^>]*>/g, "");

  return rawText
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/\u00a0/g, " ")
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

export function buildResponsiveOutgoingEmail(input: OutgoingComplaintEmail): { subject: string; html: string; text: string } {
  const subjectParts = [input.vendor, input.issueType, input.country].filter(Boolean).join(" | ");
  const generatedSubject = `${subjectParts || "Support Update"} | ${input.dtReference}`;
  const subject = input.subject?.trim() || generatedSubject;
  const tables = (input.tables || []).map(tableHtml).join("");
  const body = input.bodyHtml || `<p style="margin:0 0 14px;">${esc(input.intro || "Please find the latest update below.")}</p>`;
  const closing = esc(input.closing || "Best regards");

  const html = `<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1"><meta http-equiv="x-ua-compatible" content="ie=edge"><title>${esc(subject)}</title></head><body style="margin:0;padding:0;background:#ffffff;-webkit-text-size-adjust:100%;text-align:left;"><div style="display:none;max-height:0;overflow:hidden;opacity:0;color:transparent;">${esc(input.issueType || "Digi-Touch Support Update")} · ${esc(input.dtReference)}</div><table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse;background:#ffffff;"><tr><td align="center" style="padding:12px 0;"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse;max-width:640px;background:#ffffff;border:0;text-align:left;"><tr><td style="padding:16px 16px 12px;border-bottom:2px solid #e8edf3;font-family:Arial,sans-serif;"><div style="font-size:20px;font-weight:500;color:#202124;line-height:28px;text-align:left;">${esc(subject)}</div><div style="margin-top:6px;font-size:11px;font-weight:700;letter-spacing:.12em;color:#64748b;text-transform:uppercase;">Digi-Touch · ${esc(input.dtReference)}</div></td></tr><tr><td style="padding:16px 16px 24px;font-family:Arial,sans-serif;color:#202124;font-size:14px;line-height:22px;text-align:left;word-break:break-word;"><p style="margin:0 0 16px;">Dear Partner,</p>${body}${tables}<p style="margin:22px 0 0;">${closing}</p>${footer(input.sender)}</td></tr></table><div style="padding:14px 10px;font:11px Arial,sans-serif;color:#94a3b8;text-align:center;">Digi-Touch · This email was generated from the Support Operations Panel.</div></td></tr></table></body></html>`;

  const plainTables = (input.tables || []).map((table) => [table.headers.join(" | "), ...table.rows.map((r) => r.join(" | "))].join("\n")).join("\n\n");
  const plainBody =
    htmlToPlainText(body) ||
    input.intro ||
    "Please find the latest update below.";
  const text = [
    subject,
    "",
    "Dear Partner,",
    "",
    plainBody,
    plainTables,
    "",
    input.closing || "Best regards",
    input.sender.name,
    input.sender.designation || "NOC Engineer",
    input.sender.email,
  ].join("\n");
  return { subject, html, text };
}
