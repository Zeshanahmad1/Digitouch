/**
 * Data and API toolkit helpers. Everything is local text processing: nothing is sent anywhere, no user code is evaluated and
 * no HTTP request is made. (The HTTP status helper only EXPLAINS codes from a built-in table.)
 */
export type JsonResult = { text: string } | { error: string; line?: number; column?: number };
export function formatJson(text: string, indent = 2): JsonResult {
  try { return { text: JSON.stringify(JSON.parse(text), null, indent) }; }
  catch (e) {
    const msg = e instanceof Error ? e.message : "Invalid JSON";
    const m = /position (\d+)/.exec(msg);
    if (m) { const pos = Number(m[1]); const before = text.slice(0, pos); return { error: msg, line: before.split("\n").length, column: pos - before.lastIndexOf("\n") }; }
    return { error: msg };
  }
}
export const minifyJson = (text: string): { text: string } | { error: string } => { try { return { text: JSON.stringify(JSON.parse(text)) }; } catch (e) { return { error: e instanceof Error ? e.message : "Invalid JSON" }; } };

/** Pretty-prints XML and checks it is well formed (tags balanced and properly nested). Not a schema validator. */
export function formatXml(text: string, indent = 2): { text: string } | { error: string } {
  const src = String(text ?? "").trim();
  if (!src) return { error: "Paste some XML." };
  const tokens = src.match(/<!--[\s\S]*?-->|<!\[CDATA\[[\s\S]*?\]\]>|<\?[\s\S]*?\?>|<!DOCTYPE[^>]*>|<\/?[A-Za-z_][^>]*>|[^<]+/g) ?? [];
  const stack: string[] = []; const out: string[] = []; let depth = 0;
  const pad = (n: number) => " ".repeat(Math.max(n, 0) * indent);
  for (let i = 0; i < tokens.length; i++) {
    const t = tokens[i];
    if (!t.startsWith("<")) { const v = t.trim(); if (v) out.push(pad(depth) + v); continue; }
    if (/^<(!--|!\[CDATA|\?|!DOCTYPE)/i.test(t)) { out.push(pad(depth) + t); continue; }
    const close = /^<\/([^\s>]+)\s*>$/.exec(t);
    if (close) {
      if (stack.pop() !== close[1]) return { error: `Unexpected closing tag </${close[1]}>.` };
      depth--; out.push(pad(depth) + t); continue;
    }
    const name = /^<([^\s/>]+)/.exec(t)?.[1] ?? "";
    if (/\/>$/.test(t)) { out.push(pad(depth) + t); continue; }
    // Keep <a>text</a> on one line.
    const next = tokens[i + 1], after = tokens[i + 2];
    if (next && !next.startsWith("<") && after === `</${name}>`) { out.push(pad(depth) + t + next.trim() + after); i += 2; continue; }
    stack.push(name); out.push(pad(depth) + t); depth++;
  }
  if (stack.length) return { error: `The tag <${stack[stack.length - 1]}> is never closed.` };
  return { text: out.join("\n") };
}

/** RFC 4180 CSV parser (quotes, doubled quotes, newlines inside quotes). Delimiter is detected when not given. */
export function detectDelimiter(text: string): string {
  const first = text.split(/\r?\n/).slice(0, 5).join("\n");
  const score = (d: string) => (first.match(new RegExp(d === "|" || d === "\t" ? `\\${d === "\t" ? "t" : d}` : d, "g")) ?? []).length;
  return [",", ";", "\t", "|"].map((d) => [d, score(d)] as const).sort((a, b) => b[1] - a[1])[0][0];
}
export function parseCsv(text: string, delimiter?: string, maxRows = 5000): { rows: string[][]; delimiter: string; truncated: boolean } {
  const d = delimiter || detectDelimiter(text);
  const rows: string[][] = []; let row: string[] = [], cell = "", q = false, truncated = false;
  const push = () => { row.push(cell); cell = ""; };
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) { if (c === '"') { if (text[i + 1] === '"') { cell += '"'; i++; } else q = false; } else cell += c; continue; }
    if (c === '"' && cell === "") q = true;
    else if (c === d) push();
    else if (c === "\n" || c === "\r") { if (c === "\r" && text[i + 1] === "\n") i++; push(); rows.push(row); row = []; if (rows.length >= maxRows) { truncated = true; break; } }
    else cell += c;
  }
  if (!truncated && (cell !== "" || row.length)) { push(); rows.push(row); }
  return { rows, delimiter: d, truncated };
}

/** Built-in explanations only. Never contacts a server. */
export const HTTP_STATUS: Record<number, { name: string; meaning: string; next: string }> = {
  200: { name: "OK", meaning: "The request worked.", next: "Nothing to fix." },
  201: { name: "Created", meaning: "A new record was created.", next: "Use the Location header or response body to find it." },
  202: { name: "Accepted", meaning: "Received and queued; not finished yet.", next: "Check status later." },
  204: { name: "No Content", meaning: "Worked, and there is no body to return.", next: "Nothing to fix." },
  301: { name: "Moved Permanently", meaning: "The address changed for good.", next: "Use the new address in the Location header." },
  302: { name: "Found", meaning: "Temporary redirect.", next: "Follow the Location header." },
  304: { name: "Not Modified", meaning: "Your cached copy is still current.", next: "Use the cache." },
  400: { name: "Bad Request", meaning: "The server could not understand the request (malformed or missing data).", next: "Check the body, parameters and JSON syntax." },
  401: { name: "Unauthorized", meaning: "No valid sign-in or API key.", next: "Check the credentials / token; it may have expired." },
  403: { name: "Forbidden", meaning: "Signed in, but not allowed to do this.", next: "Check the account's permissions or IP allow-list." },
  404: { name: "Not Found", meaning: "That address or record does not exist.", next: "Check the URL, ID and API version." },
  405: { name: "Method Not Allowed", meaning: "Wrong HTTP method (GET/POST/PUT...).", next: "Check the API documentation for the allowed method." },
  408: { name: "Request Timeout", meaning: "The server waited too long for the request.", next: "Retry; check the network path." },
  409: { name: "Conflict", meaning: "Clashes with the current state (duplicate or edited by someone else).", next: "Reload and retry." },
  413: { name: "Payload Too Large", meaning: "The request body is over the limit.", next: "Send less data or split it." },
  415: { name: "Unsupported Media Type", meaning: "The Content-Type is not accepted.", next: "Set the Content-Type the API expects." },
  422: { name: "Unprocessable Content", meaning: "Well-formed, but a field value is not acceptable.", next: "Read the error details for the field." },
  429: { name: "Too Many Requests", meaning: "Rate limit reached.", next: "Slow down; honour the Retry-After header." },
  500: { name: "Internal Server Error", meaning: "The server failed unexpectedly.", next: "Retry later; report to the API owner with the time and request ID." },
  502: { name: "Bad Gateway", meaning: "A gateway got an invalid answer from the upstream server.", next: "Check the upstream service; retry." },
  503: { name: "Service Unavailable", meaning: "Overloaded or down for maintenance.", next: "Retry later; check the status page." },
  504: { name: "Gateway Timeout", meaning: "The upstream server did not answer in time.", next: "Check the upstream service and network path." },
};
export function httpStatus(code: string) {
  const n = Number(String(code).trim());
  if (!Number.isInteger(n) || n < 100 || n > 599) return { error: "Enter a status code from 100 to 599." } as const;
  const known = HTTP_STATUS[n];
  const cls = n < 200 ? "Informational" : n < 300 ? "Success" : n < 400 ? "Redirection" : n < 500 ? "Client error (the request needs changing)" : "Server error (the other side failed)";
  return { code: n, class: cls, ...(known ?? { name: "Not in the built-in list", meaning: `A ${cls.toLowerCase()} code.`, next: "See the API's own documentation." }) } as const;
}

/** Parses a pasted raw HTTP response ("HTTP/1.1 200 OK", headers, blank line, body) and pretty-prints a JSON body. */
export function formatApiResponse(raw: string) {
  const t = String(raw ?? "").replace(/\r\n/g, "\n").trim();
  if (!t) return { error: "Paste a response." } as const;
  const m = /^HTTP\/[\d.]+\s+(\d{3})[^\n]*\n([\s\S]*)$/.exec(t);
  let status: number | null = null, headers: Record<string, string> = {}, body = t;
  if (m) {
    status = Number(m[1]);
    const [head, ...rest] = m[2].split(/\n\n/);
    for (const line of head.split("\n")) { const i = line.indexOf(":"); if (i > 0) headers[line.slice(0, i).trim().toLowerCase()] = line.slice(i + 1).trim(); }
    body = rest.join("\n\n");
  }
  const j = formatJson(body);
  return { status, headers, bodyText: "text" in j ? j.text : body, isJson: "text" in j } as const;
}

/**
 * CSV for export. A cell that starts with = + - @ (or a tab / CR) could run as a formula when opened in Excel ("CSV injection"),
 * so it is prefixed with an apostrophe. Quotes, commas and line breaks are escaped per RFC 4180.
 */
export function toSafeCsv(rows: string[][]): string {
  const cell = (v: unknown): string => {
    let s = String(v ?? "");
    if (/^[=+\-@\t\r]/.test(s) && !/^-?\d+(\.\d+)?$/.test(s)) s = `'${s}`;
    return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  return rows.map((r) => r.map(cell).join(",")).join("\r\n") + "\r\n";
}

/** "1-3, 5, 8-" -> zero-based page indexes for a document with `total` pages. Returns an error text when a range is not valid. */
export function parsePageRanges(spec: string, total: number): { pages: number[] } | { error: string } {
  const out: number[] = [];
  for (const part of String(spec ?? "").split(",").map((p) => p.trim()).filter(Boolean)) {
    const m = /^(\d*)\s*(-)?\s*(\d*)$/.exec(part);
    if (!m || (!m[1] && !m[3])) return { error: `"${part}" is not a valid page or range.` };
    const a = m[1] ? Number(m[1]) : 1;
    const b = m[2] ? (m[3] ? Number(m[3]) : total) : a;
    if (a < 1 || b < a || b > total) return { error: `Pages must be between 1 and ${total} (problem: "${part}").` };
    for (let p = a; p <= b; p++) out.push(p - 1);
  }
  return out.length ? { pages: out } : { error: "Enter the pages to keep, for example 1-3, 5, 8-." };
}
