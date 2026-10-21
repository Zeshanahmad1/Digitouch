/**
 * What a connected account can DO: read recent mail, search customer mail, send mail, list and create calendar events,
 * post to Slack. Every call acts with the signed-in person's own token and only on a fixed provider host,
 * so no request can be aimed at another server. Network access is injected for tests.
 */
import type { ProviderId } from "./oauth";

type Fetch = (url: string, init: RequestInit) => Promise<Response>;
export type MailItem = { id: string; from: string; subject: string; date: string; snippet: string; provider: ProviderId };
export type CalEvent = { id: string; title: string; start: string; end: string; allDay: boolean; link: string | null; provider: ProviderId };
export type SlackChannel = { id: string; name: string; private: boolean };

const HOSTS: Record<ProviderId, string> = { google: "https://www.googleapis.com", microsoft: "https://graph.microsoft.com/v1.0", slack: "https://slack.com/api" };
const GMAIL = "https://gmail.googleapis.com/gmail/v1/users/me";

export class ProviderError extends Error {
  status: number;
  constructor(message: string, status = 0) { super(message); this.name = "ProviderError"; this.status = status; }
}

async function call(f: Fetch, provider: ProviderId, token: string, url: string, init: { method?: string; body?: unknown } = {}): Promise<any> {
  const res = await f(url, {
    method: init.method ?? "GET", redirect: "manual", signal: AbortSignal.timeout(12_000),
    headers: { Authorization: `Bearer ${token}`, Accept: "application/json", ...(init.body !== undefined ? { "Content-Type": "application/json; charset=utf-8" } : {}), "User-Agent": "Digi-Touch-NOC/1" },
    ...(init.body !== undefined ? { body: JSON.stringify(init.body) } : {}),
  });
  const text = await res.text();
  let json: any = null;
  try { json = text ? JSON.parse(text) : null; } catch { /* not JSON */ }
  if (res.status === 401) throw new ProviderError("The account connection was rejected. Connect the account again.", 401);
  if (res.status === 403) throw new ProviderError("The provider refused this action. The account may not have granted that permission.", 403);
  if (res.status === 429) throw new ProviderError("The provider asked us to slow down. Try again in a minute.", 429);
  if (!res.ok) throw new ProviderError(`The provider answered HTTP ${res.status}.`, res.status);
  return json;
}

/* ------------------------------- validation ------------------------------- */
const EMAIL = /^[^\s@<>"',;]+@[^\s@<>"',;]+\.[^\s@<>"',;]{2,}$/;
export const isEmail = (v: unknown): v is string => typeof v === "string" && v.length <= 254 && EMAIL.test(v);
export const hasLineBreak = (v: string) => /[\r\n]/.test(v);

export type OutgoingMail = { to: string[]; subject: string; body: string };
export function validateOutgoing(m: { to?: unknown; subject?: unknown; body?: unknown }): { ok: true; value: OutgoingMail } | { ok: false; error: string } {
  const toRaw = Array.isArray(m.to) ? m.to : String(m.to ?? "").split(/[,;\s]+/).filter(Boolean);
  const to = [...new Set(toRaw.map((x) => String(x).trim().toLowerCase()))];
  if (!to.length || to.length > 5) return { ok: false, error: "Give one to five recipient addresses." };
  if (to.some((x) => !isEmail(x))) return { ok: false, error: "One of the recipient addresses is not valid." };
  const subject = String(m.subject ?? "").trim();
  if (!subject || subject.length > 200 || hasLineBreak(subject)) return { ok: false, error: "The subject must be 1 to 200 characters on one line." };
  const body = String(m.body ?? "");
  if (!body.trim() || body.length > 20_000) return { ok: false, error: "The message must be 1 to 20,000 characters." };
  return { ok: true, value: { to, subject, body } };
}

/** RFC 822 message for Gmail. Subject is RFC 2047 encoded and the body is base64, so no header can be injected. */
export function buildRawMessage(m: OutgoingMail, from: string): string {
  const enc = (s: string) => `=?UTF-8?B?${Buffer.from(s, "utf8").toString("base64")}?=`;
  const lines = [`From: ${from}`, `To: ${m.to.join(", ")}`, `Subject: ${enc(m.subject)}`, "MIME-Version: 1.0", "Content-Type: text/plain; charset=UTF-8", "Content-Transfer-Encoding: base64", "", Buffer.from(m.body, "utf8").toString("base64").replace(/(.{76})/g, "$1\r\n")];
  return lines.join("\r\n");
}

/* ------------------------------- account ------------------------------- */
export async function accountEmail(f: Fetch, provider: ProviderId, token: string): Promise<{ id: string | null; email: string | null }> {
  if (provider === "google") { const j = await call(f, provider, token, "https://openidconnect.googleapis.com/v1/userinfo"); return { id: j?.sub ?? null, email: j?.email ?? null }; }
  if (provider === "microsoft") { const j = await call(f, provider, token, `${HOSTS.microsoft}/me?$select=id,mail,userPrincipalName`); return { id: j?.id ?? null, email: j?.mail || j?.userPrincipalName || null }; }
  return { id: null, email: null };
}

/* ------------------------------- mail ------------------------------- */
const header = (h: any[] | undefined, name: string) => String(h?.find((x) => String(x.name).toLowerCase() === name)?.value ?? "");

export async function listMail(f: Fetch, provider: ProviderId, token: string, o: { query?: string; max?: number } = {}): Promise<MailItem[]> {
  const max = Math.min(Math.max(o.max ?? 10, 1), 25);
  if (provider === "google") {
    const list = await call(f, provider, token, `${GMAIL}/messages?maxResults=${max}${o.query ? `&q=${encodeURIComponent(o.query)}` : ""}`);
    const ids: string[] = (list?.messages ?? []).map((m: any) => String(m.id)).slice(0, max);
    const items = await Promise.all(ids.map((id) => call(f, provider, token, `${GMAIL}/messages/${encodeURIComponent(id)}?format=metadata&metadataHeaders=From&metadataHeaders=Subject&metadataHeaders=Date`).catch(() => null)));
    return items.filter(Boolean).map((m: any) => ({ id: String(m.id), from: header(m.payload?.headers, "from"), subject: header(m.payload?.headers, "subject") || "(no subject)", date: header(m.payload?.headers, "date") || (m.internalDate ? new Date(Number(m.internalDate)).toISOString() : ""), snippet: String(m.snippet ?? ""), provider }));
  }
  if (provider === "microsoft") {
    const search = o.query ? `&$search=${encodeURIComponent(`"${o.query.replace(/"/g, "")}"`)}` : "&$orderby=receivedDateTime desc";
    const j = await call(f, provider, token, `${HOSTS.microsoft}/me/messages?$top=${max}&$select=id,subject,from,receivedDateTime,bodyPreview${search}`);
    return (j?.value ?? []).map((m: any) => ({ id: String(m.id), from: String(m.from?.emailAddress?.address ?? ""), subject: String(m.subject || "(no subject)"), date: String(m.receivedDateTime ?? ""), snippet: String(m.bodyPreview ?? ""), provider }));
  }
  throw new ProviderError("This provider has no mailbox.");
}

/** Mail to or from one customer address. The address is validated, so it cannot add search operators. */
export async function customerMail(f: Fetch, provider: ProviderId, token: string, email: string, max = 15): Promise<MailItem[]> {
  if (!isEmail(email)) throw new ProviderError("That is not a valid email address.");
  return listMail(f, provider, token, { query: provider === "google" ? `from:${email} OR to:${email}` : email, max });
}

export async function sendMail(f: Fetch, provider: ProviderId, token: string, from: string, m: OutgoingMail): Promise<void> {
  if (provider === "google") {
    await call(f, provider, token, `${GMAIL}/messages/send`, { method: "POST", body: { raw: Buffer.from(buildRawMessage(m, from), "utf8").toString("base64url") } });
    return;
  }
  if (provider === "microsoft") {
    await call(f, provider, token, `${HOSTS.microsoft}/me/sendMail`, { method: "POST", body: { message: { subject: m.subject, body: { contentType: "Text", content: m.body }, toRecipients: m.to.map((a) => ({ emailAddress: { address: a } })) }, saveToSentItems: true } });
    return;
  }
  throw new ProviderError("This provider cannot send email.");
}

/* ------------------------------- calendar ------------------------------- */
export async function listEvents(f: Fetch, provider: ProviderId, token: string, fromIso: string, toIso: string, max = 25): Promise<CalEvent[]> {
  if (provider === "google") {
    const j = await call(f, provider, token, `${HOSTS.google}/calendar/v3/calendars/primary/events?singleEvents=true&orderBy=startTime&maxResults=${max}&timeMin=${encodeURIComponent(fromIso)}&timeMax=${encodeURIComponent(toIso)}`);
    return (j?.items ?? []).map((e: any) => ({ id: String(e.id), title: String(e.summary || "(no title)"), start: String(e.start?.dateTime ?? e.start?.date ?? ""), end: String(e.end?.dateTime ?? e.end?.date ?? ""), allDay: Boolean(e.start?.date && !e.start?.dateTime), link: e.htmlLink ? String(e.htmlLink) : null, provider }));
  }
  if (provider === "microsoft") {
    const j = await call(f, provider, token, `${HOSTS.microsoft}/me/calendarView?startDateTime=${encodeURIComponent(fromIso)}&endDateTime=${encodeURIComponent(toIso)}&$top=${max}&$orderby=start/dateTime`);
    return (j?.value ?? []).map((e: any) => ({ id: String(e.id), title: String(e.subject || "(no title)"), start: e.start?.dateTime ? `${String(e.start.dateTime).replace(/\.\d+$/, "")}Z` : "", end: e.end?.dateTime ? `${String(e.end.dateTime).replace(/\.\d+$/, "")}Z` : "", allDay: e.isAllDay === true, link: e.webLink ? String(e.webLink) : null, provider }));
  }
  throw new ProviderError("This provider has no calendar.");
}

export type NewEvent = { title: string; description: string; startIso: string; endIso: string };
export function validateEvent(e: { title?: unknown; description?: unknown; start?: unknown; end?: unknown }): { ok: true; value: NewEvent } | { ok: false; error: string } {
  const title = String(e.title ?? "").trim();
  if (!title || title.length > 200) return { ok: false, error: "The title must be 1 to 200 characters." };
  const s = Date.parse(String(e.start ?? "")), t = Date.parse(String(e.end ?? ""));
  if (!Number.isFinite(s) || !Number.isFinite(t)) return { ok: false, error: "Give a valid start and end time." };
  if (t <= s) return { ok: false, error: "The end must be after the start." };
  if (t - s > 14 * 24 * 3600_000) return { ok: false, error: "An event cannot be longer than 14 days." };
  const description = String(e.description ?? "").slice(0, 4000);
  return { ok: true, value: { title, description, startIso: new Date(s).toISOString(), endIso: new Date(t).toISOString() } };
}

export async function createEvent(f: Fetch, provider: ProviderId, token: string, e: NewEvent): Promise<{ id: string; link: string | null }> {
  if (provider === "google") {
    const j = await call(f, provider, token, `${HOSTS.google}/calendar/v3/calendars/primary/events`, { method: "POST", body: { summary: e.title, description: e.description, start: { dateTime: e.startIso }, end: { dateTime: e.endIso } } });
    return { id: String(j?.id ?? ""), link: j?.htmlLink ? String(j.htmlLink) : null };
  }
  if (provider === "microsoft") {
    const j = await call(f, provider, token, `${HOSTS.microsoft}/me/events`, { method: "POST", body: { subject: e.title, body: { contentType: "Text", content: e.description }, start: { dateTime: e.startIso.replace(/Z$/, ""), timeZone: "UTC" }, end: { dateTime: e.endIso.replace(/Z$/, ""), timeZone: "UTC" } } });
    return { id: String(j?.id ?? ""), link: j?.webLink ? String(j.webLink) : null };
  }
  throw new ProviderError("This provider has no calendar.");
}

/* ------------------------------- Slack ------------------------------- */
export const SLACK_CHANNEL = /^([CGD][A-Z0-9]{8,20}|#[a-z0-9._-]{1,80})$/;

export async function slackChannels(f: Fetch, token: string): Promise<SlackChannel[]> {
  const j = await call(f, "slack", token, `${HOSTS.slack}/conversations.list?types=public_channel,private_channel&exclude_archived=true&limit=200`);
  if (j?.ok !== true) throw new ProviderError(`Slack refused the request${j?.error ? ` (${String(j.error).slice(0, 40)})` : ""}.`);
  return (j.channels ?? []).filter((c: any) => c.is_member !== false).map((c: any) => ({ id: String(c.id), name: String(c.name), private: c.is_private === true }));
}

export async function slackPost(f: Fetch, token: string, channel: string, text: string): Promise<void> {
  if (!SLACK_CHANNEL.test(channel)) throw new ProviderError("Choose a Slack channel from the list.");
  const clean = text.trim();
  if (!clean || clean.length > 3000) throw new ProviderError("The message must be 1 to 3,000 characters.");
  const j = await call(f, "slack", token, `${HOSTS.slack}/chat.postMessage`, { method: "POST", body: { channel, text: clean, unfurl_links: false, unfurl_media: false } });
  if (j?.ok !== true) throw new ProviderError(`Slack did not accept the message${j?.error ? ` (${String(j.error).slice(0, 40)})` : ""}.`);
}

/* ------------------------------- Microsoft Teams ------------------------------- */
export type TeamsChat = { id: string; title: string; kind: string; lastAt: string | null; lastPreview: string };
export type TeamsMessage = { id: string; from: string; text: string; at: string; mine: boolean };
export type TeamsPerson = { id: string; name: string; email: string };
const GRAPH = HOSTS.microsoft;
const GRAPH_ID = /^[A-Za-z0-9:._@=-]{3,200}$/;
const stripHtml = (v: unknown) => String(v ?? "").replace(/<[^>]*>/g, " ").replace(/&nbsp;/g, " ").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&").replace(/\s+/g, " ").trim().slice(0, 1000);

export async function teamsChats(f: Fetch, token: string): Promise<TeamsChat[]> {
  const j = await call(f, "microsoft", token, `${GRAPH}/me/chats?$expand=members&$top=30`);
  return (j?.value ?? []).map((c: any) => ({
    id: String(c.id), kind: String(c.chatType ?? "chat"),
    title: String(c.topic || (c.members ?? []).map((m: any) => m.displayName).filter(Boolean).join(", ") || "Chat").slice(0, 120),
    lastAt: c.lastUpdatedDateTime ?? null, lastPreview: "",
  })).sort((a: TeamsChat, b: TeamsChat) => Date.parse(b.lastAt ?? "0") - Date.parse(a.lastAt ?? "0"));
}

export async function teamsMessages(f: Fetch, token: string, chatId: string, myId: string | null): Promise<TeamsMessage[]> {
  if (!GRAPH_ID.test(chatId)) throw new ProviderError("Choose a chat from the list.");
  const j = await call(f, "microsoft", token, `${GRAPH}/me/chats/${encodeURIComponent(chatId)}/messages?$top=30`);
  return (j?.value ?? []).filter((m: any) => m.messageType === "message" && !m.deletedDateTime).map((m: any) => ({
    id: String(m.id), from: String(m.from?.user?.displayName ?? "Someone"), text: stripHtml(m.body?.content), at: String(m.createdDateTime ?? ""), mine: Boolean(myId && m.from?.user?.id === myId),
  })).reverse();
}

export async function teamsSend(f: Fetch, token: string, chatId: string, text: string): Promise<void> {
  if (!GRAPH_ID.test(chatId)) throw new ProviderError("Choose a chat from the list.");
  const t = text.trim();
  if (!t || t.length > 3000) throw new ProviderError("The message must be 1 to 3,000 characters.");
  await call(f, "microsoft", token, `${GRAPH}/me/chats/${encodeURIComponent(chatId)}/messages`, { method: "POST", body: { body: { contentType: "text", content: t } } });
}

export async function teamsPeople(f: Fetch, token: string, query: string): Promise<TeamsPerson[]> {
  const q = query.trim();
  if (q.length < 2 || q.length > 60 || /["\\]/.test(q)) throw new ProviderError("Type at least 2 letters of a name or email.");
  const esc = q.replace(/'/g, "''");
  const j = await call(f, "microsoft", token, `${GRAPH}/users?$filter=${encodeURIComponent(`startswith(displayName,'${esc}') or startswith(mail,'${esc}')`)}&$select=id,displayName,mail&$top=10`);
  return (j?.value ?? []).filter((u: any) => u.mail).map((u: any) => ({ id: String(u.id), name: String(u.displayName ?? u.mail), email: String(u.mail) }));
}

/** Opens (or reuses) a one-to-one chat with a colleague and returns its id. */
export async function teamsStartChat(f: Fetch, token: string, myId: string, otherId: string): Promise<string> {
  if (!GRAPH_ID.test(otherId) || !GRAPH_ID.test(myId)) throw new ProviderError("Choose a person from the list.");
  const bind = (id: string) => ({ "@odata.type": "#microsoft.graph.aadUserConversationMember", roles: ["owner"], "user@odata.bind": `${GRAPH}/users('${id}')` });
  const j = await call(f, "microsoft", token, `${GRAPH}/chats`, { method: "POST", body: { chatType: "oneOnOne", members: [bind(myId), bind(otherId)] } });
  if (!j?.id) throw new ProviderError("Teams did not open the chat.");
  return String(j.id);
}
