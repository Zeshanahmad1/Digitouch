/**
 * Everyday actions that use the signed-in person's OWN connected accounts.
 *
 *   GET  /my/calendar?days=7        events from every connected calendar (Google, Outlook), merged
 *   POST /my/calendar/events        create an event in one connected calendar
 *   GET  /my/inbox                  recent mail from every connected mailbox
 *   GET  /my/customer-mail?email=   mail to/from one customer address (desk users)
 *   POST /my/email/send             send an email from my Gmail/Outlook; optionally note it on a ticket (desk users)
 *   GET  /my/slack/channels         channels I can post to
 *   POST /my/slack/post             post to a Slack channel as myself
 *
 * Nothing here reads or writes another person's account. Sends and posts are rate limited per person and audited
 * (who, which tool, how many recipients; never the message text).
 */
import { Router, type IRouter, type Request, type Response } from "express";
import { ENTITY, getRow, logEvent, rows } from "../lib/noc-engine";
import { PROVIDERS, isProvider, type ProviderId } from "../lib/oauth";
import { ProviderError, createEvent, customerMail, isEmail, listEvents, listMail, sendMail, slackChannels, slackPost, teamsChats, teamsMessages, teamsPeople, teamsSend, teamsStartChat, validateEvent, validateOutgoing, type CalEvent, type MailItem } from "../lib/provider-api";
import { makeLimiter } from "../lib/connector-notify";
import { requireDesk } from "./ops-center";
import { withToken, CONN } from "./connections";
import { activity, type Stored } from "./operation";

const router: IRouter = Router();
const clean = (v: unknown) => String(v ?? "").trim();
const memberOf = (req: Request) => (req as Request & { member?: Stored }).member;
const me = (req: Request, res: Response): Stored | null => { const m = memberOf(req); if (!m || clean(m.payload.role) === "read_only_member") { res.status(m ? 404 : 401).json({ error: m ? "Not found" : "Unauthorized" }); return null; } return m; };

// 20 outgoing sends/posts per person per minute.
const limiters = new Map<number, () => boolean>();
const allowSend = (id: number) => { let l = limiters.get(id); if (!l) { l = makeLimiter(20, 60_000); limiters.set(id, l); } return l(); };

function fail(res: Response, e: unknown) {
  if (e instanceof ProviderError) return void res.status(e.status === 409 || e.status === 503 || e.status === 429 ? e.status : e.status === 401 ? 409 : 502).json({ error: e.message, reconnect: e.status === 401 || e.status === 409 });
  res.status(500).json({ error: "That did not work. Try again." });
}

async function connectedProviders(memberId: number, wanted: ProviderId[]): Promise<ProviderId[]> {
  const mine = (await rows(CONN)).filter((r) => Number(r.payload.memberId) === memberId && r.payload.status !== "needs_reconnect");
  return wanted.filter((p) => mine.some((r) => r.payload.provider === p));
}
const tokenFetch = (url: string, init: RequestInit) => fetch(url, init);

/** Runs one job per connected provider; a failing provider is reported but never hides the others. */
async function eachProvider<T>(memberId: number, wanted: ProviderId[], job: (p: ProviderId, token: string) => Promise<T[]>) {
  const providers = await connectedProviders(memberId, wanted);
  const settled = await Promise.all(providers.map(async (p) => {
    try { return { provider: p, items: await withToken(memberId, p, (token) => job(p, token)), error: null as string | null }; }
    catch (e) { return { provider: p, items: [] as T[], error: e instanceof Error ? e.message : "Failed" }; }
  }));
  return { connected: providers, errors: settled.filter((s) => s.error).map((s) => ({ provider: s.provider, label: PROVIDERS[s.provider].label, error: s.error })), items: settled.flatMap((s) => s.items) };
}

router.get("/my/calendar", async (req, res) => {
  const m = me(req, res); if (!m) return;
  const days = Math.min(Math.max(Number(req.query.days) || 7, 1), 31);
  const from = new Date(), to = new Date(Date.now() + days * 24 * 3600_000);
  const r = await eachProvider<CalEvent>(m.id, ["google", "microsoft"], (p, t) => listEvents(tokenFetch, p, t, from.toISOString(), to.toISOString()));
  res.set("Cache-Control", "no-store");
  res.json({ ...r, items: r.items.sort((a, b) => Date.parse(a.start) - Date.parse(b.start)) });
});

router.post("/my/calendar/events", async (req, res) => {
  const m = me(req, res); if (!m) return;
  const provider = clean(req.body?.provider);
  if (!isProvider(provider) || provider === "slack") return void res.status(400).json({ error: "Choose Google or Microsoft." });
  const v = validateEvent(req.body ?? {});
  if (!v.ok) return void res.status(400).json({ error: v.error });
  try {
    const out = await withToken(m.id, provider, (t) => createEvent(tokenFetch, provider, t, v.value));
    await activity("Calendar event created", "workspace", `${clean(m.payload.name)} created an event in ${PROVIDERS[provider].label}`).catch(() => undefined);
    res.status(201).json(out);
  } catch (e) { fail(res, e); }
});

router.get("/my/inbox", async (req, res) => {
  const m = me(req, res); if (!m) return;
  const r = await eachProvider<MailItem>(m.id, ["google", "microsoft"], (p, t) => listMail(tokenFetch, p, t, { max: 10 }));
  res.set("Cache-Control", "no-store");
  res.json({ ...r, items: r.items.sort((a, b) => Date.parse(b.date) - Date.parse(a.date)) });
});

router.get("/my/customer-mail", async (req, res) => {
  if (!(await requireDesk(req, res))) return;
  const m = me(req, res); if (!m) return;
  const email = clean(req.query.email).toLowerCase();
  if (!isEmail(email)) return void res.status(400).json({ error: "Enter a valid customer email address." });
  await activity("Customer mail looked up", "tickets", `${clean(m.payload.name)} searched mail history for ${email}`).catch(() => undefined);
  const r = await eachProvider<MailItem>(m.id, ["google", "microsoft"], (p, t) => customerMail(tokenFetch, p, t, email));
  res.set("Cache-Control", "no-store");
  res.json({ ...r, items: r.items.sort((a, b) => Date.parse(b.date) - Date.parse(a.date)) });
});

router.post("/my/email/send", async (req, res) => {
  if (!(await requireDesk(req, res))) return;
  const m = me(req, res); if (!m) return;
  const provider = clean(req.body?.provider);
  if (provider !== "google" && provider !== "microsoft") return void res.status(400).json({ error: "Choose Google or Microsoft." });
  const v = validateOutgoing(req.body ?? {});
  if (!v.ok) return void res.status(400).json({ error: v.error });
  const ticketId = Number(req.body?.ticketId) || 0;
  const ticket = ticketId ? await getRow(ENTITY.ticket, ticketId) : undefined;
  if (ticketId && !ticket) return void res.status(404).json({ error: "That ticket does not exist." });
  if (!allowSend(m.id)) return void res.status(429).json({ error: "Too many messages. Wait a minute and try again." });
  try {
    await withToken(m.id, provider, (t, row) => sendMail(tokenFetch, provider, t, clean(row.payload.accountEmail), v.value));
    await activity("Email sent from connected account", "tickets", `${clean(m.payload.name)} sent mail via ${PROVIDERS[provider].label} to ${v.value.to.length} recipient(s)`).catch(() => undefined);
    if (ticket) await logEvent("ticket", ticket.id, "Email sent from agent's own mailbox", clean(m.payload.name), `${PROVIDERS[provider].label} to ${v.value.to.join(", ")}`);
    res.status(202).json({ sent: true });
  } catch (e) { fail(res, e); }
});

router.get("/my/slack/channels", async (req, res) => {
  const m = me(req, res); if (!m) return;
  try { res.json(await withToken(m.id, "slack", (t) => slackChannels(tokenFetch, t))); } catch (e) { fail(res, e); }
});

router.post("/my/slack/post", async (req, res) => {
  const m = me(req, res); if (!m) return;
  if (!allowSend(m.id)) return void res.status(429).json({ error: "Too many messages. Wait a minute and try again." });
  try {
    await withToken(m.id, "slack", (t) => slackPost(tokenFetch, t, clean(req.body?.channel), clean(req.body?.text)));
    await activity("Slack message posted", "workspace", `${clean(m.payload.name)} posted to Slack`).catch(() => undefined);
    res.status(202).json({ posted: true });
  } catch (e) { fail(res, e); }
});

/* --------------------------------- Microsoft Teams --------------------------------- */
router.get("/my/teams/chats", async (req, res) => {
  const m = me(req, res); if (!m) return;
  try { res.json(await withToken(m.id, "microsoft", (t) => teamsChats(tokenFetch, t))); } catch (e) { fail(res, e); }
});
router.get("/my/teams/messages", async (req, res) => {
  const m = me(req, res); if (!m) return;
  try { res.json(await withToken(m.id, "microsoft", (t, row) => teamsMessages(tokenFetch, t, clean(req.query.chatId), clean(row.payload.accountId) || null))); } catch (e) { fail(res, e); }
});
router.get("/my/teams/people", async (req, res) => {
  const m = me(req, res); if (!m) return;
  try { res.json(await withToken(m.id, "microsoft", (t) => teamsPeople(tokenFetch, t, clean(req.query.q)))); } catch (e) { fail(res, e); }
});
router.post("/my/teams/start", async (req, res) => {
  const m = me(req, res); if (!m) return;
  try {
    const chatId = await withToken(m.id, "microsoft", (t, row) => teamsStartChat(tokenFetch, t, clean(row.payload.accountId), clean(req.body?.userId)));
    res.status(201).json({ chatId });
  } catch (e) { fail(res, e); }
});
router.post("/my/teams/send", async (req, res) => {
  const m = me(req, res); if (!m) return;
  if (!allowSend(m.id)) return void res.status(429).json({ error: "Too many messages. Wait a minute and try again." });
  try {
    await withToken(m.id, "microsoft", (t) => teamsSend(tokenFetch, t, clean(req.body?.chatId), clean(req.body?.text)));
    await activity("Teams message sent", "workspace", `${clean(m.payload.name)} sent a Teams message`).catch(() => undefined);
    res.status(202).json({ sent: true });
  } catch (e) { fail(res, e); }
});

export default router;
