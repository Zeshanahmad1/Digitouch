/**
 * What happens AFTER the alarm pipeline has stored or updated an alarm (see ingest() in nms.ts):
 *
 *  1. Slack: one message per connected Slack integration, only on a real transition
 *     (new firing alarm, re-fire after resolve, resolve). Repeated "still firing" webhooks send nothing.
 *  2. Ticket (ON by default; set ALARM_AUTO_TICKET=off to disable): P1/P2 alarms open ONE canonical ticket, remembered on the alarm,
 *     and go through the normal NOC router. A resolve is logged on the ticket but never closes it:
 *     closing is a human decision.
 *
 * Both are best-effort: a failure is logged and never fails or delays the webhook answer.
 */
import { afterTicketCreated, insertRow, logEvent, rows, saveRow, getRow } from "../lib/noc-engine";
import { integrationState } from "../lib/ops-center";
import { buildSlackText, makeLimiter, postSlackMessage, shouldNotify, type AlarmLike } from "../lib/connector-notify";
import { logger } from "../lib/logger";
import { generateTicketReference } from "../lib/support-inbox";
import { issueTimestampRef } from "../lib/dt-register";
import { create } from "./operation";

const INT = "ops-integration", INT_EV = "ops-integration-event", ALARM = "noc-alarm";
const clean = (v: unknown) => String(v ?? "").trim();
// At most 20 Slack messages per minute for the whole process, however many alarms arrive.
const allowSend = makeLimiter(20, 60_000);

export type Transition = "firing" | "resolved";

export async function notifySlack(alarm: AlarmLike, transition: Transition): Promise<void> {
  if (!shouldNotify(alarm.severity)) return;
  const integrations = (await rows(INT)).filter((r) => {
    const p = r.payload;
    return clean(p.category) === "slack" && p.enabled !== false && p.simulation !== true && clean(p.channel) && integrationState(p as never, Date.now()).status === "connected";
  });
  for (const r of integrations) {
    const p = r.payload;
    const token = process.env[clean(p.secretRef)] ?? "";
    const at = new Date().toISOString();
    let ok = false, summary: string;
    if (!token) summary = `The server secret ${clean(p.secretRef)} is not set.`;
    else if (!allowSend()) summary = "Skipped: Slack message limit reached (20 per minute).";
    else {
      const res = await postSlackMessage({ endpoint: clean(p.endpoint), token, channel: clean(p.channel), text: buildSlackText({ ...alarm, status: transition }) });
      ok = res.ok;
      summary = res.ok ? `Posted ${transition} notice for [${alarm.severity}] ${clean(alarm.host)}`.slice(0, 200) : res.error ?? "Slack did not accept the message.";
    }
    await insertRow(INT_EV, { integrationId: r.id, at, type: "notify", ok, summary, by: "Alarm pipeline" });
  }
}

export async function openTicketForAlarm(alarmId: number, alarm: AlarmLike): Promise<number | null> {
  if (process.env.ALARM_AUTO_TICKET === "off" || !shouldNotify(alarm.severity)) return null;
  const row = await getRow(ALARM, alarmId);
  if (!row || row.payload.ticketId) return Number(row?.payload.ticketId) || null; // already has one: never a second ticket
  const subject = `[${alarm.severity}] ${clean(alarm.host) || "unknown host"}: ${clean(alarm.summary)}`.slice(0, 200);
  const dtReference = await generateTicketReference("incoming");
  const ticket = await create("ticket", {
    // Deliberately not an e-mail address: the router must not create a customer or send an auto-reply for a machine alarm.
    sender: `NMS alarm (${clean(alarm.source)})`,
    subject, cleanSubject: subject,
    body: `${clean(alarm.summary)}\n\nHost: ${clean(alarm.host) || "unknown"}\nSource: ${clean(alarm.source)}\nAlarm #${alarmId}`,
    status: "open", managementStatus: "New", priority: alarm.severity === "P1" ? "urgent" : "high",
    assignedTo: null, assignedName: null, source: "alarm", direction: "incoming", dtType: "DTI",
    dtReference, dttNumber: dtReference, dtiNumber: await issueTimestampRef("DTI"),
    requesterCompany: null, receivedAt: new Date().toISOString(), progressPercent: 0, progressStage: "New", alarmId,
  });
  const latest = await getRow(ALARM, alarmId);
  if (latest) await saveRow(ALARM, alarmId, { ...latest.payload, ticketId: ticket.id, ticketReference: dtReference });
  await create("ticket-activity", { ticketId: ticket.id, timestamp: new Date().toISOString(), actorId: null, actorName: "Alarm pipeline", actorRole: "system", action: "Ticket opened from alarm", newValue: dtReference });
  await afterTicketCreated("ticket", ticket.id, "alarm");
  return ticket.id;
}

export async function noteAlarmResolvedOnTicket(ticketId: number, alarm: AlarmLike): Promise<void> {
  await logEvent("ticket", ticketId, "Source alarm resolved", "Alarm pipeline", `${clean(alarm.host)}: ${clean(alarm.summary)}`.slice(0, 200));
}

/** Fire-and-forget wrapper used by ingest(): never throws, never blocks the webhook response. */
export function afterAlarmChange(job: () => Promise<unknown>, what: string): void {
  void job().catch((err) => logger.error({ err, what }, "Alarm follow-up failed"));
}
