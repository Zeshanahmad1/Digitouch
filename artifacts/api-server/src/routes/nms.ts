/**
 * NMS / OSS alarm ingestion, incident channels, per-agent email preferences, handover draft.
 *
 *   POST /api/v1/alarms/webhook/:source   (public, token-protected; sources: zabbix, grafana,
 *                                          alertmanager, prtg, solarwinds, generic)
 *   GET  /api/v1/alarms                   team members
 *   POST /api/v1/alarms/:id/ack           team members
 *   POST /api/v1/cli/validate             team members (validates only; never executes)
 *   GET  /api/v1/email-access             what the caller may do with email settings
 *   GET|PUT /api/support/email-prefs      the caller's own email preferences
 *   GET  /api/v1/handover/draft           end-of-shift handover text built from live data
 *   GET  /api/v1/integrations/status      Cloud Administrator only: which integrations/secrets are configured (never the values)
 *
 * Data is stored with the existing record store (entities noc-alarm, agent-email-prefs), so
 * no database migration is needed. A P1 alarm opens an incident channel (a group conversation)
 * with the on-shift agents and posts the alarm into it.
 */
import { Router, type IRouter, type Request } from "express";
import { cliValidate } from "../lib/nms-http";
import { normalizeAlarm, type NormalizedAlarm } from "../lib/nms-normalize";
import { verifyWebhook } from "../lib/webhook-auth";
import { keyLock } from "../lib/key-lock";
import { DEFAULT_PREFS, emailAccess, sanitizePrefs } from "../lib/email-prefs";
import { buildHandoverDraft } from "../lib/handover-summary";
import { getAgents, logEvent } from "../lib/noc-engine";
import { ownerEmailFrom } from "../lib/roles";
import { strike } from "../lib/ip-guard";
import { plannedWorkFor, runbookFor } from "../lib/playbook-store";
import { findParent } from "../lib/alarm-group";
import { logger } from "../lib/logger";
import { publish } from "../lib/realtime";
import { activity, create, records, update, withDates, type Stored } from "./operation";
import { afterAlarmChange, noteAlarmResolvedOnTicket, notifySlack, openTicketForAlarm } from "./nms-actions";
import { mailboxFlagOn } from "../lib/mailbox-flag";

export const publicNmsRouter: IRouter = Router();
const router: IRouter = Router();

const ALARM = "noc-alarm";
const PREFS = "agent-email-prefs";
const member = (req: Request) => (req as Request & { member?: Stored }).member;
const isTeam = (req: Request) => {
  const role = String(member(req)?.payload.role ?? "");
  return Boolean(role) && role !== "read_only_member";
};

// ---- tiny in-memory rate limit for the public webhook (per IP, 120 requests / minute) ----
const hits = new Map<string, { n: number; reset: number }>();
function rateLimited(ip: string): boolean {
  const now = Date.now();
  const h = hits.get(ip);
  if (!h || now > h.reset) { hits.set(ip, { n: 1, reset: now + 60_000 }); return false; }
  h.n += 1;
  return h.n > 120;
}

async function postBotMessage(conversationId: number, body: string) {
  const msg = await create("chat-message", {
    conversationId, senderId: 0, senderName: "NMS Bot", senderEmail: null, senderRole: "system",
    body, quotedMessageId: null, quotedBody: null, attachmentName: null, attachmentUrl: null,
  });
  publish({ type: "chat", conversationId, messageId: msg.id, senderId: 0, senderName: "NMS Bot" });
}

const alarmText = (a: NormalizedAlarm) =>
  `${a.status === "resolved" ? "RESOLVED" : "ALARM"} [${a.severity}] ${a.host || "unknown host"}\n${a.summary}\nSource: ${a.source} · started ${a.startedAt}`;

/** On-shift, active team members (lightest load first); an empty list makes the group team-wide. */
async function incidentMemberIds(): Promise<number[]> {
  try {
    const agents = await getAgents();
    return agents
      .filter((x) => x.active && x.onDuty !== false && x.role !== "read_only_member")
      .sort((x, y) => x.load - y.load)
      .slice(0, 8)
      .map((x) => x.id);
  } catch {
    return [];
  }
}

// Two webhooks for the same alarm are handled one after the other, so they cannot both create a record.
const lockAlarm = keyLock();
export function ingest(a: NormalizedAlarm): Promise<{ key: string; action: string; alarmId?: number }> {
  return lockAlarm(a.dedupeKey, () => ingestUnlocked(a));
}

/** What happens when a NEW alarm is announced: incident channel (P1), activity entry, Slack, ticket. Also used when planned work ends. */
async function announceNewAlarm(alarmId: number, a: NormalizedAlarm): Promise<number | null> {
  let channelId: number | null = null;
  if (a.severity === "P1") {
    const channel = await create("conversation", {
      name: `INC-${alarmId} ${a.host || a.summary}`.slice(0, 80),
      kind: "group",
      memberIds: await incidentMemberIds(),
      description: `Incident channel opened automatically for a P1 alarm from ${a.source}.`,
      avatarUrl: null,
      incident: true,
      alarmId,
    });
    channelId = channel.id;
    const row = (await records(ALARM)).find((r) => r.id === alarmId);
    if (row) await update(ALARM, alarmId, { ...row.payload, channelId });
    await postBotMessage(channelId, alarmText(a));
  }
  await activity("Alarm received", "noc", `[${a.severity}] ${a.host}: ${a.summary}`.slice(0, 200));
  afterAlarmChange(() => notifySlack(a, "firing"), "slack-new");
  afterAlarmChange(() => openTicketForAlarm(alarmId, a), "ticket-new");
  publish({ type: "tickets-changed", reason: "alarm", severity: a.severity });
  return channelId;
}

async function ingestUnlocked(a: NormalizedAlarm): Promise<{ key: string; action: string; alarmId?: number }> {
  const all = await records(ALARM);
  const existing = all.find((r) => r.payload.dedupeKey === a.dedupeKey);
  const now = new Date().toISOString();
  // Planned work: the alarm is recorded, but nobody is paged, no ticket is opened, nothing goes to Slack.
  const win = a.status === "firing" ? await plannedWorkFor(a.host, a.labels) : null;

  if (existing) {
    const wasFiring = existing.payload.status === "firing";
    const wasSuppressed = existing.payload.suppressed === true;
    const suppressNow = a.status === "firing" && !!win && (!wasFiring || wasSuppressed);
    const next = {
      ...existing.payload,
      status: a.status,
      severity: a.status === "firing" ? a.severity : existing.payload.severity,
      lastSeenAt: now,
      count: Number(existing.payload.count ?? 1) + 1,
      resolvedAt: a.status === "resolved" ? now : null,
      ...(suppressNow ? { suppressed: true, windowId: win!.id, windowTitle: win!.title } : {}),
    };
    await update(ALARM, existing.id, next);
    if (suppressNow || (wasSuppressed && a.status === "resolved")) return { key: a.dedupeKey, action: "suppressed", alarmId: existing.id };
    const channelId = Number(existing.payload.channelId ?? 0);
    if (channelId && wasFiring && a.status === "resolved") await postBotMessage(channelId, alarmText(a));
    // Follow-ups run only on a real transition, so repeated "still firing" webhooks stay silent (idempotent).
    if (wasFiring && a.status === "resolved") {
      const shown = { ...a, severity: String(existing.payload.severity ?? a.severity) };
      afterAlarmChange(() => notifySlack(shown, "resolved"), "slack-resolved");
      const ticketId = Number(existing.payload.ticketId ?? 0);
      if (ticketId) afterAlarmChange(() => noteAlarmResolvedOnTicket(ticketId, shown), "ticket-note-resolved");
    } else if (!wasFiring && a.status === "firing") {
      afterAlarmChange(() => notifySlack(a, "firing"), "slack-refire");
      if (!existing.payload.ticketId) afterAlarmChange(() => openTicketForAlarm(existing.id, a), "ticket-refire");
    }
    return { key: a.dedupeKey, action: a.status === "resolved" ? "resolved" : "updated", alarmId: existing.id };
  }
  if (a.status === "resolved") return { key: a.dedupeKey, action: "ignored" };

  const base = { ...a, count: 1, lastSeenAt: now, channelId: null, ackBy: null, ackAt: null, resolvedAt: null };
  if (win) {
    const alarm = await create(ALARM, { ...base, suppressed: true, windowId: win.id, windowTitle: win.title });
    await activity("Alarm during planned work", "noc", `[${a.severity}] ${a.host}: ${a.summary} (${win.title})`.slice(0, 200));
    return { key: a.dedupeKey, action: "suppressed", alarmId: alarm.id };
  }
  // Grouping: a milder-or-equal alarm from the same site within 10 minutes joins the first alarm instead of opening its own ticket.
  const parent = findParent(
    all.map((r) => ({ id: r.id, status: r.payload.status, suppressed: r.payload.suppressed, groupId: r.payload.groupId, severity: r.payload.severity, host: r.payload.host, labels: r.payload.labels, createdAtMs: r.createdAt.getTime() })),
    a, Date.now(),
  );
  if (parent) {
    const alarm = await create(ALARM, { ...base, groupId: parent.id });
    const pRow = all.find((r) => r.id === parent.id)!;
    await update(ALARM, parent.id, { ...pRow.payload, relatedCount: Number(pRow.payload.relatedCount ?? 0) + 1 });
    const ticketId = Number(pRow.payload.ticketId ?? 0);
    if (ticketId) afterAlarmChange(() => logEvent("ticket", ticketId, "Related alarm", "Alarm pipeline", `[${a.severity}] ${a.host}: ${a.summary}`), "group-note");
    await activity("Alarm grouped", "noc", `[${a.severity}] ${a.host}: ${a.summary}`.slice(0, 200));
    publish({ type: "tickets-changed", reason: "alarm" });
    return { key: a.dedupeKey, action: "grouped", alarmId: alarm.id };
  }
  const alarm = await create(ALARM, base);
  const channelId = await announceNewAlarm(alarm.id, a);
  return { key: a.dedupeKey, action: channelId ? "incident-opened" : "created", alarmId: alarm.id };
}

/** Alarms hidden by planned work that are STILL firing once the window has ended or was cancelled are announced now. */
export async function releaseSuppressed(): Promise<number> {
  const held = (await records(ALARM)).filter((r) => r.payload.suppressed === true && r.payload.status === "firing");
  let released = 0;
  for (const r of held) {
    if (await plannedWorkFor(r.payload.host, r.payload.labels)) continue;
    await lockAlarm(String(r.payload.dedupeKey), async () => {
      const fresh = (await records(ALARM)).find((x) => x.id === r.id);
      if (!fresh || fresh.payload.suppressed !== true || fresh.payload.status !== "firing") return;
      await update(ALARM, r.id, { ...fresh.payload, suppressed: false, releasedAt: new Date().toISOString() });
      await announceNewAlarm(r.id, { ...(fresh.payload as unknown as NormalizedAlarm) });
      released += 1;
    });
  }
  return released;
}

export function startPlannedWorkSweep(): void {
  const timer = setInterval(() => { void releaseSuppressed().catch((err) => logger.error({ err }, "Planned work sweep failed")); }, 60_000);
  timer.unref?.();
}

publicNmsRouter.post("/v1/alarms/webhook/:source", async (req, res): Promise<void> => {
  if (rateLimited(String(req.ip ?? "unknown"))) { res.status(429).json({ error: "Too many requests" }); return; }
  const auth = String(req.headers.authorization ?? "");
  const check = verifyWebhook({
    secret: process.env.NMS_WEBHOOK_SECRET,
    // The secret in the URL (?token=) is refused unless ALARM_ALLOW_URL_TOKEN=on: URLs end up in proxy and browser logs.
    token: String(req.headers["x-webhook-token"] ?? (process.env.ALARM_ALLOW_URL_TOKEN === "on" ? req.query.token : "") ?? ""),
    bearer: auth.toLowerCase().startsWith("bearer ") ? auth.slice(7).trim() : "",
    // HMAC of the raw body (captured in app.ts). Lets a sender prove the body was not altered, without sending the secret.
    signature: String(req.headers["x-signature"] ?? ""),
    rawBody: (req as Request & { rawBody?: string }).rawBody ?? null,
  });
  if (!check.ok) {
    if (check.reason !== "disabled") strike(req, "bad-token");
    res.status(check.reason === "disabled" ? 503 : 401).json({ error: check.reason === "disabled" ? "Alarm webhook is not configured." : "Unauthorized" });
    return;
  }
  const alarms = normalizeAlarm(String(req.params.source), req.body).slice(0, 50);
  if (!alarms.length) { res.status(400).json({ error: "No alarms recognised in this payload." }); return; }
  const results = [];
  for (const a of alarms) results.push(await ingest(a));
  res.status(202).json({ accepted: results.length, results });
});

router.get("/v1/alarms", async (req, res): Promise<void> => {
  if (!isTeam(req)) { res.status(403).json({ error: "Forbidden" }); return; }
  const all = await records(ALARM);
  // Alarms hidden by planned work, and alarms grouped under another alarm, are not counted as separate problems.
  const visible = all.filter((r) => r.payload.suppressed !== true);
  const firing = visible.filter((r) => r.payload.status === "firing");
  const alarms = await Promise.all(all.slice(0, 200).map(async (r) => {
    const v = withDates(r) as Record<string, unknown>;
    const p = r.payload;
    if (p.status === "firing" && p.suppressed !== true && !p.groupId) v.runbook = await runbookFor({ source: p.source, host: p.host, summary: p.summary });
    return v;
  }));
  res.json({
    counts: { firing: firing.filter((r) => !r.payload.groupId).length, p1: firing.filter((r) => r.payload.severity === "P1" && !r.payload.groupId).length, total: all.length, plannedWork: all.filter((r) => r.payload.suppressed === true && r.payload.status === "firing").length },
    alarms,
  });
});

router.post("/v1/alarms/:id/ack", async (req, res): Promise<void> => {
  if (!isTeam(req)) { res.status(403).json({ error: "Forbidden" }); return; }
  const id = Number(req.params.id);
  const row = (await records(ALARM)).find((r) => r.id === id);
  if (!row) { res.status(404).json({ error: "Alarm not found" }); return; }
  const who = String(member(req)?.payload.name ?? "Operator");
  const next = await update(ALARM, id, { ...row.payload, ackBy: who, ackAt: new Date().toISOString() });
  await activity("Alarm acknowledged", "noc", `${who} · ${String(row.payload.host ?? "")}`);
  res.json(next ? withDates(next) : null);
});

router.post("/v1/cli/validate", (req, res): void => {
  if (!isTeam(req)) { res.status(403).json({ error: "Forbidden" }); return; }
  res.json(cliValidate(req.body?.vendor, req.body?.command));
});

router.get("/v1/email-access", (req, res): void => {
  { const role = String(member(req)?.payload.role || "member"); res.json({ ...emailAccess(role), role }); }
});

router.get("/support/email-prefs", async (req, res): Promise<void> => {
  if (!emailAccess(String(member(req)?.payload.role || "member")).personalPrefs) { res.status(403).json({ error: "Forbidden" }); return; }
  const mine = (await records(PREFS)).find((r) => Number(r.payload.memberId) === member(req)?.id);
  res.json(mine ? sanitizePrefs(mine.payload.prefs) : DEFAULT_PREFS);
});

router.put("/support/email-prefs", async (req, res): Promise<void> => {
  const me = member(req);
  if (!me || !emailAccess(String(me.payload.role || "member")).personalPrefs) { res.status(403).json({ error: "Forbidden" }); return; }
  const prefs = sanitizePrefs(req.body);
  const mine = (await records(PREFS)).find((r) => Number(r.payload.memberId) === me.id);
  if (mine) await update(PREFS, mine.id, { memberId: me.id, prefs });
  else await create(PREFS, { memberId: me.id, prefs });
  res.json(prefs);
});

router.get("/v1/integrations/status", (req, res): void => {
  if (String(member(req)?.payload.role ?? "") !== "superadmin") { res.status(404).json({ error: "Not found" }); return; }
  res.json({
    webhookConfigured: String(process.env.NMS_WEBHOOK_SECRET ?? "").length >= 16,
    ownerEmail: ownerEmailFrom(process.env.SUPERADMIN_EMAIL),
    ownerEmailFromSecret: Boolean(String(process.env.SUPERADMIN_EMAIL ?? "").trim()),
    agentsCanEditMailbox: mailboxFlagOn(),
    bootstrapKeyPresent: Boolean(String(process.env.SUPERADMIN_BOOTSTRAP_KEY ?? "").trim()),
  });
});

router.get("/v1/handover/draft", async (req, res): Promise<void> => {
  if (!isTeam(req)) { res.status(403).json({ error: "Forbidden" }); return; }
  const [tickets, alarms, conversations] = await Promise.all([records("ticket"), records(ALARM), records("conversation")]);
  const draft = buildHandoverDraft({
    shiftLabel: new Date().toISOString().slice(0, 16).replace("T", " "),
    tickets: tickets.map((t) => ({ id: t.id, subject: String(t.payload.subject ?? ""), status: String(t.payload.status ?? "open"), priority: String(t.payload.priority ?? "medium") })),
    alarms: alarms.map((a) => ({ status: String(a.payload.status ?? ""), severity: String(a.payload.severity ?? ""), host: String(a.payload.host ?? ""), summary: String(a.payload.summary ?? "") })),
    channels: conversations.filter((c) => c.payload.incident).map((c) => ({ name: String(c.payload.name ?? ""), open: true })),
  });
  res.json(draft);
});

export default router;
