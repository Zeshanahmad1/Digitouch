/**
 * Beyond-Enterprise Ticketing Workspace Store
 *
 * Bridges normalized, composite-indexed Drizzle tables (`tickets`, `ticket_messages`,
 * `ticket_sla_policies`, `ticket_links`, `ticket_macros`, `ticket_saved_views`,
 * `ticket_csat_surveys`) with legacy `operation_records` ("ticket", "ticket-reply",
 * "ticket-thread-log", "support-chat-message") so every existing route, email sync,
 * live chat, NOC engine, and new Command Center feature share one source of truth.
 */
import { eq } from "drizzle-orm";
import {
  db,
  ensureTicketSchema,
  operationRecordsTable,
  ticketCsatTable,
  ticketLinksTable,
  ticketMacrosTable,
  ticketMessagesTable,
  ticketSavedViewsTable,
  ticketSlaPoliciesTable,
  ticketsTable,
  type TicketCsatRecord,
  type TicketLinkRecord,
  type TicketMacroRecord,
  type TicketMessageRecord,
  type TicketRecord,
  type TicketSavedViewRecord,
  type TicketSlaPolicyRecord,
} from "@workspace/db";
import { bumpRecords } from "./records-cache";
import { getTicketPresence, publish, publishPublic } from "./realtime";
import {
  canAccessTicket,
  canMutateTicket,
  capabilitiesForRole,
  normalizeRole,
  type ActorContext,
} from "./ticket-rbac";
import {
  addBusinessMinutes,
  evaluateTicketSla,
  legacyFieldsFromCanonical,
  matchSlaPolicy,
  normalizeCanonicalStatus,
  transitionSlaPause,
  type CanonicalTicketStatus,
  type SlaClockMetrics,
  type SlaPolicyRule,
} from "./ticket-sla-engine";
import { analyzeTicketWithCopilot, type CopilotInsight } from "./ticket-copilot";
import { byAgent, canRate, summarize, validateRating } from "./csat";
import { findMentions, mentionsOnCall } from "./mentions";
import { notifyMember, afterTicketCreated } from "./noc-engine";
import {
  buildThreadHeaders,
  generateTicketReference,
  logThread,
  normalizeRecipientAddress,
  sendSupportEmailReply,
} from "./support-inbox";
import { ensureTicketNumbers, issueTimestampRef, recordRegisterRow } from "./dt-register";
import { cleanSubject, outboundFooter, outboundHtmlFooter, outboundSubject } from "./ticket-tags";
import { buildChatLink, CHAT_MESSAGE_ENTITY, chatButtonHtml, chatButtonText } from "./support-chat";
import { newPortalTrackToken, portalTrackUrl } from "./portal-links";
import { logger } from "./logger";
import type { Article } from "./kb";
import type { Doc as BrainDoc } from "./support-brain";

const clean = (v: unknown) => String(v ?? "").trim();

const PRIORITY_WEIGHT: Record<string, number> = {
  urgent: 4,
  high: 3,
  medium: 2,
  low: 1,
};

export type StoredLike = {
  id: number;
  entity: string;
  payload: Record<string, unknown>;
  createdAt: Date;
  updatedAt: Date;
};

export type EnrichedTicketItem = TicketRecord & {
  canonicalStatus: CanonicalTicketStatus;
  sla: SlaClockMetrics;
  childCount: number;
  messageCount: number;
  viewerCount: number;
};

async function insertOpRecord(entity: string, payload: Record<string, unknown>): Promise<StoredLike> {
  const [row] = await db
    .insert(operationRecordsTable)
    .values({ entity, payload })
    .returning();
  bumpRecords(entity);
  return row as StoredLike;
}

async function updateOpRecord(entity: string, id: number, payload: Record<string, unknown>): Promise<StoredLike | undefined> {
  const [row] = await db
    .update(operationRecordsTable)
    .set({ payload, updatedAt: new Date() })
    .where(eq(operationRecordsTable.id, id))
    .returning();
  bumpRecords(entity);
  return row as StoredLike | undefined;
}

async function deleteOpRecord(entity: string, id: number): Promise<void> {
  await db.delete(operationRecordsTable).where(eq(operationRecordsTable.id, id));
  bumpRecords(entity);
}

async function getOpRecords(entity: string): Promise<StoredLike[]> {
  const rows = await db
    .select()
    .from(operationRecordsTable)
    .where(eq(operationRecordsTable.entity, entity));
  return rows as StoredLike[];
}

export async function buildActorFromMember(member?: StoredLike): Promise<ActorContext> {
  if (!member) return { id: 0, role: "read_only_member", teamIds: [] };
  const teams = await getOpRecords("team");
  const teamIds = teams
    .filter((t) => Array.isArray(t.payload.memberIds) && (t.payload.memberIds as unknown[]).map(Number).includes(member.id))
    .map((t) => t.id);
  return {
    id: member.id,
    role: normalizeRole(member.payload.role),
    teamIds,
  };
}

function toPolicyRule(row: TicketSlaPolicyRecord): SlaPolicyRule {
  return {
    id: row.id,
    name: row.name,
    priority: row.priority,
    companyDomain: row.companyDomain,
    frtMinutes: row.frtMinutes,
    resolutionMinutes: row.resolutionMinutes,
    timezone: row.timezone,
    workDays: Array.isArray(row.workDays) ? row.workDays.map(Number) : [1, 2, 3, 4, 5],
    workStartHour: row.workStartHour,
    workEndHour: row.workEndHour,
    holidays: Array.isArray(row.holidays) ? row.holidays.map(String) : [],
    active: row.active,
  };
}

async function seedDefaultsIfEmpty(): Promise<void> {
  const existingPolicies = await db.select().from(ticketSlaPoliciesTable);
  if (!existingPolicies.length) {
    await db.insert(ticketSlaPoliciesTable).values([
      {
        name: "NOC Critical 24/7 (Urgent)",
        priority: "urgent",
        companyDomain: null,
        frtMinutes: 15,
        resolutionMinutes: 60,
        timezone: "UTC",
        workDays: [0, 1, 2, 3, 4, 5, 6],
        workStartHour: 0,
        workEndHour: 24,
        holidays: [],
        active: true,
      },
      {
        name: "NOC High Priority 24/7",
        priority: "high",
        companyDomain: null,
        frtMinutes: 30,
        resolutionMinutes: 240,
        timezone: "UTC",
        workDays: [0, 1, 2, 3, 4, 5, 6],
        workStartHour: 0,
        workEndHour: 24,
        holidays: [],
        active: true,
      },
      {
        name: "Standard Business Hours (Medium)",
        priority: "medium",
        companyDomain: null,
        frtMinutes: 120,
        resolutionMinutes: 960,
        timezone: "UTC",
        workDays: [1, 2, 3, 4, 5],
        workStartHour: 9,
        workEndHour: 18,
        holidays: [],
        active: true,
      },
      {
        name: "Low Priority Business Queue",
        priority: "low",
        companyDomain: null,
        frtMinutes: 240,
        resolutionMinutes: 2160,
        timezone: "UTC",
        workDays: [1, 2, 3, 4, 5],
        workStartHour: 9,
        workEndHour: 18,
        holidays: [],
        active: true,
      },
    ]);
  }

  const existingMacros = await db.select().from(ticketMacrosTable);
  if (!existingMacros.length) {
    await db.insert(ticketMacrosTable).values([
      {
        name: "Request SIP PCAP & Call Samples",
        shortcut: "/pcap",
        description: "Asks partner for 3 failed CDRs/PCAP traces and moves ticket to Waiting on Customer.",
        scope: "global",
        actions: { status: "pending_customer", addTag: "awaiting-pcap" },
        replyBody:
          "Hello {{name}},\n\nThank you for reporting this under {{ref}}. To isolate the signaling/media hop quickly, could you please share 3 recent failing call samples (CLI, B-party, exact UTC timestamp, SIP cause code or PCAP)?\n\nWe have placed the ticket on hold while awaiting your trace.\n\nBest regards,\nNOC Support Team",
        createdById: null,
      },
      {
        name: "Escalate to Carrier Upstream",
        shortcut: "/carrier",
        description: "Marks ticket escalated & urgent with carrier-escalation tag.",
        scope: "global",
        actions: { status: "escalated", priority: "urgent", addTag: "carrier-escalated" },
        replyBody:
          "Hello {{name}},\n\nWe have escalated {{ref}} directly to our upstream interconnect engineering team with Urgent priority. You will receive telemetry updates as soon as the carrier responds.\n\nBest regards,\nNOC Operations",
        createdById: null,
      },
      {
        name: "Confirm Restored & Resolve",
        shortcut: "/resolve",
        description: "Confirms service restoration, sets Resolved, and requests CSAT rating.",
        scope: "global",
        actions: { status: "resolved", addTag: "restored" },
        replyBody:
          "Hello {{name}},\n\nTraffic and ASR/ACD metrics on {{ref}} are now nominal following our route adjustment. We are marking this ticket as resolved—please let us know anytime if you observe any further anomaly or rate your experience using the tracking link below.\n\nBest regards,\nNOC Support Team",
        createdById: null,
      },
      {
        name: "Acknowledge & Start Investigation",
        shortcut: "/ack",
        description: "Moves ticket to In Progress and acknowledges within SLA.",
        scope: "global",
        actions: { status: "in_progress" },
        replyBody:
          "Hello {{name}},\n\nWe have received {{ref}} and our on-shift engineer is actively inspecting logs and routing tables. We will follow up with findings shortly.\n\nBest regards,\nNOC Support Team",
        createdById: null,
      },
    ]);
  }
}

function legacyPayloadToTicketInsert(
  legacy: StoredLike,
  policies: SlaPolicyRule[],
): typeof ticketsTable.$inferInsert {
  const p = legacy.payload;
  const canonical = normalizeCanonicalStatus(p.status, p.holdState, p.managementStatus);
  const priority = clean(p.priority).toLowerCase() || "medium";
  const requesterEmail = clean(p.requesterEmail || p.customerEmail || p.sender).toLowerCase();
  const policy = matchSlaPolicy(policies, priority, requesterEmail);
  const createdAt = legacy.createdAt instanceof Date ? legacy.createdAt : new Date(String(p.receivedAt || Date.now()));
  const frtDueAt = p.frtDueAt
    ? new Date(String(p.frtDueAt))
    : addBusinessMinutes(createdAt.getTime(), policy.frtMinutes, policy);
  const slaDueAt = p.slaDueAt
    ? new Date(String(p.slaDueAt))
    : addBusinessMinutes(createdAt.getTime(), policy.resolutionMinutes, policy);

  const channelRaw = clean(p.channel || p.receivedVia || p.source).toLowerCase();
  const channel =
    channelRaw.includes("chat")
      ? "live_chat"
      : channelRaw === "sms"
        ? "sms"
        : channelRaw === "manual"
          ? "manual"
          : channelRaw === "portal"
            ? "portal"
            : "email";

  const tags = Array.isArray(p.tags)
    ? (p.tags as unknown[]).map((t) => clean(t)).filter(Boolean)
    : [];
  const linkedDtos = Array.isArray(p.linkedDtos)
    ? (p.linkedDtos as unknown[]).map((d) => clean(d)).filter(Boolean)
    : p.linkedDto
      ? [clean(p.linkedDto)]
      : [];
  const aiSkills = Array.isArray(p.aiSkills)
    ? (p.aiSkills as unknown[]).map((s) => clean(s)).filter(Boolean)
    : [];

  return {
    legacyRecordId: legacy.id,
    dtReference: clean(p.dtReference || p.dttNumber) || `DTT-${String(legacy.id).padStart(6, "0")}`,
    dtiNumber: clean(p.dtiNumber) || null,
    subject: clean(p.subject || p.cleanSubject) || "Support ticket",
    body: clean(p.body || p.description),
    channel,
    status: canonical,
    priority: ["low", "medium", "high", "urgent"].includes(priority) ? priority : "medium",
    category: clean(p.category || p.aiCategory || p.requesterType) || "General",
    ticketType: clean(p.ticketType),
    sender: clean(p.sender),
    requesterName: clean(p.requesterName || p.senderName),
    requesterEmail,
    requesterCompany: clean(p.requesterCompany),
    requesterPhone: clean(p.requesterPhone),
    assignedTo: Number(p.assignedTo) > 0 ? Number(p.assignedTo) : null,
    assignedName: clean(p.assignedName || p.agent) || null,
    teamId: Number(p.teamId) > 0 ? Number(p.teamId) : null,
    teamName: clean(p.teamName) || null,
    nocLevel: clean(p.nocLevel) || null,
    parentTicketId: Number(p.parentTicketId) > 0 ? Number(p.parentTicketId) : null,
    mergedIntoTicketId: Number(p.mergedIntoTicketId) > 0 ? Number(p.mergedIntoTicketId) : null,
    tags,
    linkedDtos,
    trackToken: clean(p.trackToken) || null,
    frtDueAt,
    firstRespondedAt: p.firstRespondedAt ? new Date(String(p.firstRespondedAt)) : null,
    slaDueAt,
    slaPausedAt:
      p.slaPausedAt
        ? new Date(String(p.slaPausedAt))
        : canonical === "pending_customer"
          ? new Date()
          : null,
    slaPausedTotalMs: Math.max(0, Number(p.slaPausedTotalMs) || 0),
    slaPolicyId: policy.id ?? null,
    aiSummary: clean(p.aiSummary) || null,
    aiSentiment: clean(p.aiSentiment) || null,
    aiConfidence: p.aiConfidence != null ? Number(p.aiConfidence) : null,
    aiDraft: clean(p.aiDraft) || null,
    aiCategory: clean(p.aiCategory) || null,
    aiPriority: clean(p.aiPriority) || null,
    aiSkills,
    csatScore: Number.isInteger(Number(p.csatScore)) && Number(p.csatScore) >= 1 ? Number(p.csatScore) : null,
    csatComment: clean(p.csatComment) || null,
    csatAt: p.csatAt ? new Date(String(p.csatAt)) : null,
    resolvedAt: p.resolvedAt ? new Date(String(p.resolvedAt)) : null,
    createdAt,
    updatedAt: legacy.updatedAt instanceof Date ? legacy.updatedAt : new Date(),
  };
}

let syncInitPromise: Promise<void> | null = null;

export async function ensureTicketWorkspaceSynced(): Promise<void> {
  if (syncInitPromise) return syncInitPromise;
  syncInitPromise = (async () => {
    await ensureTicketSchema();
    await seedDefaultsIfEmpty();

    const [legacyTickets, existingTickets, policies, legacyReplies, legacyChats, existingMsgs] = await Promise.all([
      getOpRecords("ticket"),
      db.select().from(ticketsTable),
      db.select().from(ticketSlaPoliciesTable),
      getOpRecords("ticket-reply"),
      getOpRecords(CHAT_MESSAGE_ENTITY),
      db.select().from(ticketMessagesTable),
    ]);

    const policyRules = policies.map(toPolicyRule);
    const byLegacyId = new Map<number, TicketRecord>();
    for (const row of existingTickets) {
      if (row.legacyRecordId) byLegacyId.set(row.legacyRecordId, row);
    }

    const legacyToWorkspaceId = new Map<number, number>();
    for (const [legId, r] of byLegacyId) legacyToWorkspaceId.set(legId, r.id);

    for (const leg of legacyTickets) {
      if (!byLegacyId.has(leg.id)) {
        const vals = legacyPayloadToTicketInsert(leg, policyRules);
        const [inserted] = await db.insert(ticketsTable).values(vals).returning();
        if (inserted) {
          legacyToWorkspaceId.set(leg.id, inserted.id);
          byLegacyId.set(leg.id, inserted);
        }
      }
    }

    const msgTickets = new Set(existingMsgs.map((m) => m.ticketId));

    // Seed initial ticket body + replies + live-chat messages for tickets without messages yet
    for (const leg of legacyTickets) {
      const wsId = legacyToWorkspaceId.get(leg.id);
      if (!wsId || msgTickets.has(wsId)) continue;

      const p = leg.payload;
      const toInsert: Array<typeof ticketMessagesTable.$inferInsert> = [];
      const bodyText = clean(p.body || p.description);
      if (bodyText) {
        toInsert.push({
          ticketId: wsId,
          channel: clean(p.receivedVia).includes("chat") ? "live_chat" : clean(p.source) === "manual" ? "manual" : "email",
          visibility: "public",
          direction: "inbound",
          senderName: clean(p.requesterName || p.senderName || p.sender) || "Requester",
          senderEmail: clean(p.requesterEmail || p.customerEmail || p.sender) || null,
          senderRole: "customer",
          dtoReference: clean(p.dtiNumber) || null,
          subject: clean(p.subject),
          bodyText,
          bodyHtml: clean(p.bodyHtml) || null,
          attachments: [],
          mentions: [],
          deliveryStatus: "received",
          createdAt: leg.createdAt instanceof Date ? leg.createdAt : new Date(),
        });
      }

      for (const rep of legacyReplies) {
        if (Number(rep.payload.ticketId) !== leg.id) continue;
        toInsert.push({
          ticketId: wsId,
          channel: "email",
          visibility: "public",
          direction: "outbound",
          senderName: clean(rep.payload.senderName) || "Operator",
          senderEmail: clean(rep.payload.senderEmail) || null,
          senderRole: clean(rep.payload.senderRole) || "member",
          dtoReference: clean(rep.payload.dtoReference || rep.payload.dtoNumber) || null,
          subject: clean(rep.payload.subject),
          bodyText: clean(rep.payload.body),
          bodyHtml: null,
          attachments: [],
          mentions: [],
          deliveryStatus: clean(rep.payload.deliveryStatus) || "sent",
          deliveryMessage: clean(rep.payload.deliveryMessage) || null,
          createdAt: rep.createdAt instanceof Date ? rep.createdAt : new Date(),
        });
      }

      for (const chat of legacyChats) {
        if (Number(chat.payload.ticketId) !== leg.id) continue;
        const fromGuest = clean(chat.payload.from) === "guest";
        toInsert.push({
          ticketId: wsId,
          channel: "live_chat",
          visibility: "public",
          direction: fromGuest ? "inbound" : "outbound",
          senderName: clean(chat.payload.name) || (fromGuest ? "Guest" : "Support"),
          senderEmail: null,
          senderRole: fromGuest ? "customer" : "member",
          dtoReference: null,
          subject: clean(p.subject),
          bodyText: clean(chat.payload.body),
          bodyHtml: null,
          attachments: [],
          mentions: [],
          deliveryStatus: "delivered",
          createdAt: chat.createdAt instanceof Date ? chat.createdAt : new Date(),
        });
      }

      if (toInsert.length) {
        toInsert.sort((a, b) => (a.createdAt?.getTime() ?? 0) - (b.createdAt?.getTime() ?? 0));
        await db.insert(ticketMessagesTable).values(toInsert);
      }
      msgTickets.add(wsId);
    }
  })().finally(() => {
    syncInitPromise = null;
  });
  return syncInitPromise;
}

/** Called from legacy routes right after creating or updating an operation_records "ticket". */
export async function syncLegacyTicket(legacyId: number): Promise<TicketRecord | null> {
  try {
    await ensureTicketWorkspaceSynced();
    const rows = await db
      .select()
      .from(operationRecordsTable)
      .where(eq(operationRecordsTable.id, legacyId));
    const leg = rows[0] as StoredLike | undefined;
    if (!leg || leg.entity !== "ticket") return null;

    const policies = (await db.select().from(ticketSlaPoliciesTable)).map(toPolicyRule);
    const vals = legacyPayloadToTicketInsert(leg, policies);

    const existing = await db
      .select()
      .from(ticketsTable)
      .where(eq(ticketsTable.legacyRecordId, legacyId));

    if (existing[0]) {
      const [updated] = await db
        .update(ticketsTable)
        .set({ ...vals, updatedAt: new Date() })
        .where(eq(ticketsTable.id, existing[0].id))
        .returning();
      publish({ type: "ticket:updated", ticketId: existing[0].id });
      return updated ?? existing[0];
    }

    const [created] = await db.insert(ticketsTable).values(vals).returning();
    if (created) {
      if (vals.body) {
        await db.insert(ticketMessagesTable).values({
          ticketId: created.id,
          channel: vals.channel ?? "email",
          visibility: "public",
          direction: "inbound",
          senderName: vals.requesterName || vals.sender || "Requester",
          senderEmail: vals.requesterEmail || null,
          senderRole: "customer",
          dtoReference: vals.dtiNumber ?? null,
          subject: vals.subject,
          bodyText: vals.body,
          attachments: [],
          mentions: [],
          deliveryStatus: "received",
        });
      }
      publish({ type: "ticket:created", ticketId: created.id, dtReference: created.dtReference });
    }
    return created ?? null;
  } catch (err) {
    logger.warn({ err: err instanceof Error ? err.message : String(err), legacyId }, "syncLegacyTicket skipped");
    return null;
  }
}

export async function syncLegacyMessage(
  legacyTicketId: number,
  msg: {
    channel: "email" | "live_chat" | "sms" | "portal";
    direction: "inbound" | "outbound";
    senderName: string;
    senderEmail?: string | null;
    senderRole?: string | null;
    dtoReference?: string | null;
    subject?: string;
    bodyText: string;
    deliveryStatus?: string;
  },
): Promise<void> {
  try {
    const ws = await syncLegacyTicket(legacyTicketId);
    if (!ws) return;
    const [inserted] = await db
      .insert(ticketMessagesTable)
      .values({
        ticketId: ws.id,
        channel: msg.channel,
        visibility: "public",
        direction: msg.direction,
        senderName: msg.senderName || "Operator",
        senderEmail: msg.senderEmail ?? null,
        senderRole: msg.senderRole ?? null,
        dtoReference: msg.dtoReference ?? null,
        subject: msg.subject ?? ws.subject,
        bodyText: msg.bodyText,
        attachments: [],
        mentions: [],
        deliveryStatus: msg.deliveryStatus ?? "sent",
      })
      .returning();

    if (msg.direction === "outbound" && !ws.firstRespondedAt) {
      await db
        .update(ticketsTable)
        .set({ firstRespondedAt: new Date(), updatedAt: new Date() })
        .where(eq(ticketsTable.id, ws.id));
    }
    if (inserted) {
      const evt = {
        type: "ticket:message",
        ticketId: ws.id,
        messageId: inserted.id,
        channel: msg.channel,
        visibility: "public",
      } as const;
      publish(evt);
      publishPublic(`ticket:${ws.id}`, evt);
      if (ws.legacyRecordId) publishPublic(`ticket:${ws.legacyRecordId}`, evt);
    }
  } catch (err) {
    logger.warn({ err: err instanceof Error ? err.message : String(err), legacyTicketId }, "syncLegacyMessage skipped");
  }
}

export async function removeLegacyTicketMirror(legacyId: number): Promise<void> {
  try {
    const found = await db
      .select()
      .from(ticketsTable)
      .where(eq(ticketsTable.legacyRecordId, legacyId));
    const ws = found[0];
    if (!ws) return;
    await db.delete(ticketMessagesTable).where(eq(ticketMessagesTable.ticketId, ws.id));
    await db.delete(ticketLinksTable).where(eq(ticketLinksTable.sourceTicketId, ws.id));
    await db.delete(ticketLinksTable).where(eq(ticketLinksTable.targetTicketId, ws.id));
    await db.delete(ticketsTable).where(eq(ticketsTable.id, ws.id));
    publish({ type: "ticket:deleted", ticketId: ws.id });
  } catch (err) {
    logger.warn({ err: err instanceof Error ? err.message : String(err), legacyId }, "removeLegacyTicketMirror skipped");
  }
}

async function resolveTicketById(id: number): Promise<TicketRecord | undefined> {
  await ensureTicketWorkspaceSynced();
  const byId = await db.select().from(ticketsTable).where(eq(ticketsTable.id, id));
  if (byId[0]) return byId[0];
  const byLegacy = await db.select().from(ticketsTable).where(eq(ticketsTable.legacyRecordId, id));
  return byLegacy[0];
}

function enrichTicket(
  row: TicketRecord,
  policies: SlaPolicyRule[],
  childCountMap: Map<number, number>,
  msgCountMap: Map<number, number>,
): EnrichedTicketItem {
  const canonical = normalizeCanonicalStatus(row.status);
  const sla = evaluateTicketSla(
    {
      status: canonical,
      priority: row.priority,
      requesterEmail: row.requesterEmail,
      createdAt: row.createdAt,
      firstRespondedAt: row.firstRespondedAt,
      slaPausedAt: row.slaPausedAt,
      slaPausedTotalMs: row.slaPausedTotalMs,
      resolvedAt: row.resolvedAt,
    },
    policies,
  );
  return {
    ...row,
    canonicalStatus: canonical,
    sla,
    childCount: childCountMap.get(row.id) ?? 0,
    messageCount: msgCountMap.get(row.id) ?? 0,
    viewerCount: getTicketPresence(row.id).length,
  };
}

export async function getTicketWorkspacePage(
  actor: ActorContext,
  query: {
    q?: string;
    queue?: string;
    status?: string;
    priority?: string;
    channel?: string;
    assignedTo?: number | null;
    teamId?: number | null;
    tag?: string;
    sort?: string;
    page?: number;
    limit?: number;
  },
) {
  await ensureTicketWorkspaceSynced();
  const [allTickets, policyRows, allMessages] = await Promise.all([
    db.select().from(ticketsTable),
    db.select().from(ticketSlaPoliciesTable),
    db.select().from(ticketMessagesTable),
  ]);
  const policies = policyRows.map(toPolicyRule);

  const childCountMap = new Map<number, number>();
  for (const t of allTickets) {
    if (t.parentTicketId) {
      childCountMap.set(t.parentTicketId, (childCountMap.get(t.parentTicketId) ?? 0) + 1);
    }
  }
  const msgCountMap = new Map<number, number>();
  for (const m of allMessages) {
    msgCountMap.set(m.ticketId, (msgCountMap.get(m.ticketId) ?? 0) + 1);
  }

  // Strictly enforce 9-role scoping first across non-merged active tickets
  const visible = allTickets
    .filter((t) => !t.mergedIntoTicketId)
    .filter((t) =>
      canAccessTicket(actor, {
        category: t.category,
        subject: t.subject,
        channel: t.channel,
        assignedTo: t.assignedTo,
        teamId: t.teamId,
        tags: t.tags,
      }),
    )
    .map((t) => enrichTicket(t, policies, childCountMap, msgCountMap));

  const facets = {
    all: visible.length,
    my_assigned: visible.filter((t) => t.assignedTo === actor.id && t.canonicalStatus !== "closed").length,
    unassigned: visible.filter((t) => !t.assignedTo && t.canonicalStatus !== "resolved" && t.canonicalStatus !== "closed").length,
    sla_risk: visible.filter(
      (t) =>
        t.canonicalStatus !== "resolved" &&
        t.canonicalStatus !== "closed" &&
        (t.sla.frtState === "at_risk" ||
          t.sla.frtState === "breached" ||
          t.sla.resolutionState === "at_risk" ||
          t.sla.resolutionState === "breached"),
    ).length,
    pending_customer: visible.filter((t) => t.canonicalStatus === "pending_customer" || t.canonicalStatus === "on_hold").length,
    escalated: visible.filter((t) => t.canonicalStatus === "escalated" || t.priority === "urgent").length,
    major_incidents: visible.filter((t) => t.childCount > 0 || t.ticketType === "incident" || t.ticketType === "problem").length,
    resolved: visible.filter((t) => t.canonicalStatus === "resolved" || t.canonicalStatus === "closed").length,
  };

  let filtered = visible;
  const queue = clean(query.queue || "all").toLowerCase();
  if (queue === "my_assigned") filtered = filtered.filter((t) => t.assignedTo === actor.id && t.canonicalStatus !== "closed");
  else if (queue === "unassigned") filtered = filtered.filter((t) => !t.assignedTo && t.canonicalStatus !== "resolved" && t.canonicalStatus !== "closed");
  else if (queue === "sla_risk") {
    filtered = filtered.filter(
      (t) =>
        t.canonicalStatus !== "resolved" &&
        t.canonicalStatus !== "closed" &&
        (t.sla.frtState === "at_risk" ||
          t.sla.frtState === "breached" ||
          t.sla.resolutionState === "at_risk" ||
          t.sla.resolutionState === "breached"),
    );
  } else if (queue === "pending_customer") filtered = filtered.filter((t) => t.canonicalStatus === "pending_customer" || t.canonicalStatus === "on_hold");
  else if (queue === "escalated") filtered = filtered.filter((t) => t.canonicalStatus === "escalated" || t.priority === "urgent");
  else if (queue === "major_incidents") filtered = filtered.filter((t) => t.childCount > 0 || t.ticketType === "incident" || t.ticketType === "problem");
  else if (queue === "resolved") filtered = filtered.filter((t) => t.canonicalStatus === "resolved" || t.canonicalStatus === "closed");

  if (query.status && query.status !== "all") {
    const wantedStatus = clean(query.status).toLowerCase();
    filtered = filtered.filter((t) => t.canonicalStatus === wantedStatus);
  }
  if (query.priority && query.priority !== "all") {
    const wantedPrio = clean(query.priority).toLowerCase();
    filtered = filtered.filter((t) => t.priority.toLowerCase() === wantedPrio);
  }
  if (query.channel && query.channel !== "all") {
    const wantedCh = clean(query.channel).toLowerCase();
    filtered = filtered.filter((t) => t.channel.toLowerCase() === wantedCh);
  }
  if (query.assignedTo && query.assignedTo > 0) {
    filtered = filtered.filter((t) => t.assignedTo === query.assignedTo);
  }
  if (query.teamId && query.teamId > 0) {
    filtered = filtered.filter((t) => t.teamId === query.teamId);
  }
  if (query.tag) {
    const wantedTag = clean(query.tag).toLowerCase();
    filtered = filtered.filter((t) => (t.tags ?? []).some((x) => x.toLowerCase() === wantedTag));
  }
  if (query.q) {
    const needle = clean(query.q).toLowerCase();
    filtered = filtered.filter((t) => {
      const hay = [
        t.dtReference,
        t.dtiNumber,
        t.subject,
        t.body,
        t.requesterName,
        t.requesterEmail,
        t.requesterCompany,
        t.assignedName,
        t.category,
        ...(t.tags ?? []),
        ...(t.linkedDtos ?? []),
      ]
        .join(" ")
        .toLowerCase();
      return hay.includes(needle);
    });
  }

  const sort = clean(query.sort || "newest").toLowerCase();
  filtered.sort((a, b) => {
    if (sort === "oldest") return new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime();
    if (sort === "priority") {
      const diff = (PRIORITY_WEIGHT[b.priority] ?? 0) - (PRIORITY_WEIGHT[a.priority] ?? 0);
      return diff || new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
    }
    if (sort === "sla") {
      return a.sla.resolutionRemainingMinutes - b.sla.resolutionRemainingMinutes;
    }
    if (sort === "updated") return new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime();
    return new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
  });

  const limit = Math.min(100, Math.max(10, Number(query.limit) || 25));
  const total = filtered.length;
  const totalPages = Math.max(1, Math.ceil(total / limit));
  const page = Math.min(totalPages, Math.max(1, Number(query.page) || 1));
  const offset = (page - 1) * limit;
  const items = filtered.slice(offset, offset + limit);

  return {
    items,
    total,
    page,
    limit,
    totalPages,
    facets,
    capabilities: capabilitiesForRole(actor.role),
  };
}

export async function getTicketWorkspaceDetail(actor: ActorContext, rawId: number, reqOriginBase = "") {
  const row = await resolveTicketById(rawId);
  if (!row) return { status: 404 as const, error: "Ticket not found" };

  if (
    !canAccessTicket(actor, {
      category: row.category,
      subject: row.subject,
      channel: row.channel,
      assignedTo: row.assignedTo,
      teamId: row.teamId,
      tags: row.tags,
    })
  ) {
    return { status: 403 as const, error: "Your role does not have access to this ticket queue" };
  }

  const caps = capabilitiesForRole(actor.role);
  const [policyRows, rawMessages, allTickets, allLinks, activityRows, attachmentRows, csatRows] = await Promise.all([
    db.select().from(ticketSlaPoliciesTable),
    db.select().from(ticketMessagesTable).where(eq(ticketMessagesTable.ticketId, row.id)),
    db.select().from(ticketsTable),
    db.select().from(ticketLinksTable),
    getOpRecords("ticket-activity"),
    getOpRecords("ticket-attachment"),
    db.select().from(ticketCsatTable),
  ]);

  const policies = policyRows.map(toPolicyRule);
  const childCountMap = new Map<number, number>();
  for (const t of allTickets) {
    if (t.parentTicketId) childCountMap.set(t.parentTicketId, (childCountMap.get(t.parentTicketId) ?? 0) + 1);
  }
  const msgCountMap = new Map<number, number>([[row.id, rawMessages.length]]);
  const enriched = enrichTicket(row, policies, childCountMap, msgCountMap);

  const messages = rawMessages
    .filter((m) => (caps.canViewInternalNotes ? true : m.visibility !== "internal"))
    .sort((a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime());

  const ticketMap = new Map(allTickets.map((t) => [t.id, t]));
  const relatedLinks = allLinks
    .filter((l) => l.sourceTicketId === row.id || l.targetTicketId === row.id)
    .map((l) => {
      const otherId = l.sourceTicketId === row.id ? l.targetTicketId : l.sourceTicketId;
      const other = ticketMap.get(otherId);
      return {
        id: l.id,
        linkType: l.linkType,
        direction: l.sourceTicketId === row.id ? "outgoing" : "incoming",
        createdByName: l.createdByName,
        createdAt: l.createdAt,
        target: other
          ? {
              id: other.id,
              dtReference: other.dtReference,
              subject: other.subject,
              status: other.status,
              priority: other.priority,
            }
          : null,
      };
    });

  const children = allTickets
    .filter((t) => t.parentTicketId === row.id)
    .map((c) => ({
      id: c.id,
      dtReference: c.dtReference,
      subject: c.subject,
      status: c.status,
      priority: c.priority,
      assignedName: c.assignedName,
    }));

  const parent = row.parentTicketId && ticketMap.get(row.parentTicketId)
    ? {
        id: ticketMap.get(row.parentTicketId)!.id,
        dtReference: ticketMap.get(row.parentTicketId)!.dtReference,
        subject: ticketMap.get(row.parentTicketId)!.subject,
        status: ticketMap.get(row.parentTicketId)!.status,
      }
    : null;

  const mergedDuplicates = allTickets
    .filter((t) => t.mergedIntoTicketId === row.id)
    .map((m) => ({
      id: m.id,
      dtReference: m.dtReference,
      subject: m.subject,
      createdAt: m.createdAt,
    }));

  // Customer 360 profile
  const emailLower = clean(row.requesterEmail).toLowerCase();
  const companyLower = clean(row.requesterCompany).toLowerCase();
  const priorTickets = allTickets
    .filter((t) => {
      if (t.id === row.id) return false;
      if (emailLower && clean(t.requesterEmail).toLowerCase() === emailLower) return true;
      if (companyLower && clean(t.requesterCompany).toLowerCase() === companyLower) return true;
      return false;
    })
    .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())
    .slice(0, 12)
    .map((t) => ({
      id: t.id,
      dtReference: t.dtReference,
      subject: t.subject,
      status: t.status,
      priority: t.priority,
      csatScore: t.csatScore,
      createdAt: t.createdAt,
    }));

  const priorTicketIds = new Set(priorTickets.map((p) => p.id).concat(row.id));
  const customerCsats = csatRows.filter((c) => priorTicketIds.has(c.ticketId));
  const avgCsat = customerCsats.length
    ? Math.round((customerCsats.reduce((s, c) => s + c.score, 0) / customerCsats.length) * 100) / 100
    : row.csatScore;

  // Similar open tickets by token overlap (for fast merge / incident linking)
  const words = new Set(
    clean(row.subject)
      .toLowerCase()
      .split(/\W+/)
      .filter((w) => w.length >= 4),
  );
  const similarTickets = allTickets
    .filter((t) => t.id !== row.id && !t.mergedIntoTicketId && t.status !== "closed")
    .map((t) => {
      let overlap = 0;
      const subjWords = clean(t.subject).toLowerCase().split(/\W+/);
      for (const w of subjWords) if (words.has(w)) overlap += 1;
      if (emailLower && clean(t.requesterEmail).toLowerCase() === emailLower) overlap += 2;
      return { t, overlap };
    })
    .filter((x) => x.overlap >= 2)
    .sort((a, b) => b.overlap - a.overlap)
    .slice(0, 5)
    .map((x) => ({
      id: x.t.id,
      dtReference: x.t.dtReference,
      subject: x.t.subject,
      status: x.t.status,
      priority: x.t.priority,
      overlap: x.overlap,
    }));

  const legId = row.legacyRecordId ?? row.id;
  const timeline = activityRows
    .filter((a) => Number(a.payload.ticketId) === legId || Number(a.payload.ticketId) === row.id)
    .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())
    .slice(0, 50)
    .map((a) => ({
      id: a.id,
      timestamp: clean(a.payload.timestamp) || a.createdAt.toISOString(),
      actorName: clean(a.payload.actorName) || "System",
      actorRole: clean(a.payload.actorRole) || "system",
      action: clean(a.payload.action),
      newValue: clean(a.payload.newValue) || null,
    }));

  const attachments = attachmentRows
    .filter((a) => Number(a.payload.ticketId) === legId || Number(a.payload.ticketId) === row.id)
    .map((a) => ({
      id: a.id,
      name: clean(a.payload.name),
      type: clean(a.payload.type),
      size: Number(a.payload.size) || 0,
      dataUrl: clean(a.payload.dataUrl) || null,
    }));

  const trackUrl =
    row.trackToken && reqOriginBase
      ? `${reqOriginBase.replace(/\/$/, "")}/ticket-track/${row.trackToken}`
      : row.trackToken
        ? `/ticket-track/${row.trackToken}`
        : null;

  return {
    status: 200 as const,
    data: {
      ticket: enriched,
      messages,
      customer360: {
        name: row.requesterName || row.sender || "Customer",
        email: row.requesterEmail || null,
        company: row.requesterCompany || null,
        phone: row.requesterPhone || null,
        totalTickets: priorTickets.length + 1,
        openTickets: priorTickets.filter((p) => p.status !== "resolved" && p.status !== "closed").length + (enriched.canonicalStatus !== "resolved" && enriched.canonicalStatus !== "closed" ? 1 : 0),
        avgCsat: avgCsat ?? null,
        priorTickets,
      },
      links: relatedLinks,
      children,
      parent,
      mergedDuplicates,
      similarTickets,
      timeline,
      attachments,
      presence: getTicketPresence(row.id),
      trackUrl,
      capabilities: caps,
    },
  };
}

export async function createWorkspaceTicket(
  actor: ActorContext,
  member: StoredLike | undefined,
  input: {
    subject: string;
    body?: string;
    channel?: "email" | "live_chat" | "sms" | "portal" | "manual";
    priority?: "low" | "medium" | "high" | "urgent";
    category?: string;
    ticketType?: string;
    requesterName?: string;
    requesterEmail?: string;
    requesterCompany?: string;
    requesterPhone?: string;
    assignedTo?: number | null;
    teamId?: number | null;
    tags?: string[];
  },
) {
  const caps = capabilitiesForRole(actor.role);
  if (!caps.canCreateTicket) {
    return { status: 403 as const, error: "Your role cannot create tickets" };
  }
  await ensureTicketWorkspaceSynced();
  const subject = clean(input.subject);
  if (!subject || subject.length > 300) {
    return { status: 400 as const, error: "Subject must be 1 to 300 characters" };
  }
  const priority = ["low", "medium", "high", "urgent"].includes(clean(input.priority).toLowerCase())
    ? clean(input.priority).toLowerCase()
    : "medium";
  const dtReference = await generateTicketReference("incoming");
  const dtiNumber = await issueTimestampRef("DTI");
  const trackToken = newPortalTrackToken();
  const now = new Date();
  const nowIso = now.toISOString();

  // Resolve optional assignee
  let assignedTo: number | null = null;
  let assignedName: string | null = null;
  if (input.assignedTo && caps.canReassign) {
    const members = await getOpRecords("team-member");
    const target = members.find((m) => m.id === Number(input.assignedTo));
    if (target) {
      assignedTo = target.id;
      assignedName = clean(target.payload.name || target.payload.email) || "Operator";
    }
  }

  const requesterEmail = clean(input.requesterEmail).toLowerCase();
  const channel = input.channel ?? "manual";
  const category = clean(input.category) || "General";

  const legacy = await insertOpRecord("ticket", {
    sender: requesterEmail || clean(member?.payload.email) || "manual@entry",
    senderName: clean(input.requesterName) || clean(member?.payload.name) || null,
    subject,
    cleanSubject: subject,
    body: clean(input.body),
    status: "open",
    managementStatus: "New",
    priority,
    category,
    ticketType: clean(input.ticketType),
    requesterName: clean(input.requesterName),
    requesterEmail,
    requesterCompany: clean(input.requesterCompany),
    requesterPhone: clean(input.requesterPhone),
    assignedTo,
    assignedName,
    agent: assignedName,
    teamId: input.teamId ?? null,
    tags: Array.isArray(input.tags) ? input.tags.map(clean).filter(Boolean) : [],
    source: channel,
    receivedVia: channel,
    direction: "incoming",
    dtType: "DTI",
    dtReference,
    dttNumber: dtReference,
    dtiNumber,
    trackToken,
    receivedAt: nowIso,
    progressPercent: 0,
    progressStage: "New",
  });

  const policies = (await db.select().from(ticketSlaPoliciesTable)).map(toPolicyRule);
  const policy = matchSlaPolicy(policies, priority, requesterEmail);
  const frtDueAt = addBusinessMinutes(now.getTime(), policy.frtMinutes, policy);
  const slaDueAt = addBusinessMinutes(now.getTime(), policy.resolutionMinutes, policy);

  const [created] = await db
    .insert(ticketsTable)
    .values({
      legacyRecordId: legacy.id,
      dtReference,
      dtiNumber,
      subject,
      body: clean(input.body),
      channel,
      status: "new",
      priority,
      category,
      ticketType: clean(input.ticketType),
      sender: requesterEmail || clean(member?.payload.email) || "manual@entry",
      requesterName: clean(input.requesterName),
      requesterEmail,
      requesterCompany: clean(input.requesterCompany),
      requesterPhone: clean(input.requesterPhone),
      assignedTo,
      assignedName,
      teamId: input.teamId ?? null,
      tags: Array.isArray(input.tags) ? input.tags.map(clean).filter(Boolean) : [],
      linkedDtos: [],
      trackToken,
      frtDueAt,
      slaDueAt,
      slaPolicyId: policy.id ?? null,
      createdAt: now,
      updatedAt: now,
    })
    .returning();

  if (clean(input.body) && created) {
    await db.insert(ticketMessagesTable).values({
      ticketId: created.id,
      channel,
      visibility: "public",
      direction: "inbound",
      senderName: clean(input.requesterName) || requesterEmail || clean(member?.payload.name) || "Requester",
      senderEmail: requesterEmail || null,
      senderRole: "customer",
      dtoReference: dtiNumber,
      subject,
      bodyText: clean(input.body),
      attachments: [],
      mentions: [],
      deliveryStatus: "received",
    });
  }

  await insertOpRecord("ticket-activity", {
    ticketId: legacy.id,
    timestamp: nowIso,
    actorId: member?.id ?? null,
    actorName: clean(member?.payload.name) || "Operator",
    actorRole: clean(member?.payload.role) || "member",
    action: "Ticket created in Command Center",
    newValue: dtReference,
  });

  void afterTicketCreated("ticket", legacy.id, channel).catch(() => undefined);
  if (created) {
    void runCopilotForTicketInternal(created.id, clean(member?.payload.name) || "Operator").catch(() => undefined);
    publish({ type: "ticket:created", ticketId: created.id, dtReference });
  }
  publish({ type: "tickets-changed", reason: "created" });

  return { status: 201 as const, data: created };
}

export async function updateWorkspaceTicket(
  actor: ActorContext,
  member: StoredLike | undefined,
  rawId: number,
  patch: {
    subject?: string;
    status?: string;
    priority?: string;
    category?: string;
    ticketType?: string;
    assignedTo?: number | null;
    teamId?: number | null;
    tags?: string[];
    resolutionSummary?: string;
    resolveChildren?: boolean;
  },
) {
  const row = await resolveTicketById(rawId);
  if (!row) return { status: 404 as const, error: "Ticket not found" };

  const scopeCtx = {
    category: row.category,
    subject: row.subject,
    channel: row.channel,
    assignedTo: row.assignedTo,
    teamId: row.teamId,
    tags: row.tags,
  };

  if (!canAccessTicket(actor, scopeCtx)) {
    return { status: 403 as const, error: "Forbidden for this ticket queue" };
  }

  const isReassigning = patch.assignedTo !== undefined || patch.teamId !== undefined;
  const isSelfClaim =
    patch.assignedTo === actor.id &&
    row.assignedTo == null &&
    patch.teamId === undefined;

  if (isReassigning) {
    if (isSelfClaim) {
      if (!canMutateTicket(actor, scopeCtx, "claim")) {
        return { status: 403 as const, error: "Your role cannot claim tickets" };
      }
    } else if (!canMutateTicket(actor, scopeCtx, "reassign")) {
      return { status: 403 as const, error: "Only Admins may reassign tickets to other agents" };
    }
  }

  const editingFields =
    patch.subject !== undefined ||
    patch.status !== undefined ||
    patch.priority !== undefined ||
    patch.category !== undefined ||
    patch.ticketType !== undefined ||
    patch.tags !== undefined ||
    patch.resolutionSummary !== undefined;

  if (editingFields && !canMutateTicket(actor, scopeCtx, "edit")) {
    return { status: 403 as const, error: "Read-only role cannot modify tickets" };
  }

  const now = new Date();
  const prevStatus = normalizeCanonicalStatus(row.status);
  const nextStatus = patch.status !== undefined ? normalizeCanonicalStatus(patch.status) : prevStatus;
  const pauseUpdate = transitionSlaPause(prevStatus, nextStatus, row.slaPausedAt, row.slaPausedTotalMs, now);

  let assignedTo = row.assignedTo;
  let assignedName = row.assignedName;
  if (patch.assignedTo !== undefined) {
    if (patch.assignedTo === null) {
      assignedTo = null;
      assignedName = null;
    } else {
      const members = await getOpRecords("team-member");
      const target = members.find((m) => m.id === Number(patch.assignedTo));
      if (!target) return { status: 400 as const, error: "Assignee not found" };
      assignedTo = target.id;
      assignedName = clean(target.payload.name || target.payload.email) || "Operator";
    }
  }

  let teamId = row.teamId;
  let teamName = row.teamName;
  if (patch.teamId !== undefined) {
    if (patch.teamId === null) {
      teamId = null;
      teamName = null;
    } else {
      const teams = await getOpRecords("team");
      const team = teams.find((t) => t.id === Number(patch.teamId));
      if (!team) return { status: 400 as const, error: "Team not found" };
      teamId = team.id;
      teamName = clean(team.payload.name) || "Team";
    }
  }

  const nextPriority =
    patch.priority && ["low", "medium", "high", "urgent"].includes(clean(patch.priority).toLowerCase())
      ? clean(patch.priority).toLowerCase()
      : row.priority;

  const isResolvedNow = nextStatus === "resolved" || nextStatus === "closed";
  const resolvedAt = isResolvedNow ? row.resolvedAt ?? now : null;
  const trackToken = row.trackToken || newPortalTrackToken();

  const [updated] = await db
    .update(ticketsTable)
    .set({
      subject: patch.subject !== undefined ? clean(patch.subject).slice(0, 300) || row.subject : row.subject,
      status: nextStatus,
      priority: nextPriority,
      category: patch.category !== undefined ? clean(patch.category) || "General" : row.category,
      ticketType: patch.ticketType !== undefined ? clean(patch.ticketType) : row.ticketType,
      assignedTo,
      assignedName,
      teamId,
      teamName,
      tags: patch.tags !== undefined ? patch.tags.map(clean).filter(Boolean) : row.tags,
      slaPausedAt: pauseUpdate.slaPausedAt,
      slaPausedTotalMs: pauseUpdate.slaPausedTotalMs,
      resolvedAt,
      trackToken,
      updatedAt: now,
    })
    .where(eq(ticketsTable.id, row.id))
    .returning();

  // Mirror back to legacy operation_records ticket
  const legId = row.legacyRecordId ?? row.id;
  const legRows = await db.select().from(operationRecordsTable).where(eq(operationRecordsTable.id, legId));
  if (legRows[0]) {
    const legPayload = (legRows[0] as StoredLike).payload;
    const legacyMirrors = legacyFieldsFromCanonical(nextStatus);
    await updateOpRecord("ticket", legId, {
      ...legPayload,
      subject: updated?.subject ?? row.subject,
      status: legacyMirrors.status,
      managementStatus: legacyMirrors.managementStatus,
      holdState: legacyMirrors.holdState,
      progressStage: legacyMirrors.progressStage,
      ...(legacyMirrors.progressPercent != null ? { progressPercent: legacyMirrors.progressPercent } : {}),
      priority: nextPriority,
      category: updated?.category ?? row.category,
      ticketType: updated?.ticketType ?? row.ticketType,
      assignedTo,
      assignedName,
      agent: assignedName,
      teamId,
      teamName,
      tags: updated?.tags ?? row.tags,
      slaPausedAt: pauseUpdate.slaPausedAt?.toISOString() ?? null,
      slaPausedTotalMs: pauseUpdate.slaPausedTotalMs,
      resolvedAt: resolvedAt?.toISOString() ?? null,
      trackToken,
      ...(patch.resolutionSummary ? { resolutionSummary: clean(patch.resolutionSummary) } : {}),
      lastAction: `Updated to ${nextStatus}`,
      lastActionAt: now.toISOString(),
    });
  }

  // Cascade resolution to child tickets if Major Incident rollup requested
  if (isResolvedNow && patch.resolveChildren) {
    const children = (await db.select().from(ticketsTable)).filter(
      (t) => t.parentTicketId === row.id && t.status !== "resolved" && t.status !== "closed",
    );
    for (const child of children) {
      await db
        .update(ticketsTable)
        .set({ status: "resolved", resolvedAt: now, updatedAt: now })
        .where(eq(ticketsTable.id, child.id));
      await db.insert(ticketMessagesTable).values({
        ticketId: child.id,
        channel: "internal",
        visibility: "internal",
        direction: "outbound",
        senderName: clean(member?.payload.name) || "System",
        senderRole: clean(member?.payload.role) || "member",
        subject: child.subject,
        bodyText: `Auto-resolved via parent incident ${row.dtReference}.`,
        attachments: [],
        mentions: [],
        deliveryStatus: "logged",
      });
      publish({ type: "ticket:updated", ticketId: child.id });
    }
  }

  await insertOpRecord("ticket-activity", {
    ticketId: legId,
    timestamp: now.toISOString(),
    actorId: member?.id ?? null,
    actorName: clean(member?.payload.name) || "Operator",
    actorRole: clean(member?.payload.role) || "member",
    action: "Command Center update",
    newValue: `${prevStatus}->${nextStatus} · ${nextPriority} · ${assignedName ?? "Unassigned"}`,
  });

  if (assignedTo && assignedTo !== row.assignedTo && assignedTo !== actor.id) {
    void notifyMember(
      assignedTo,
      `Assigned ${row.dtReference}`,
      `${row.subject} was assigned to you by ${clean(member?.payload.name) || "Admin"}`,
      `/support`,
    ).catch(() => undefined);
  }

  publish({ type: "ticket:updated", ticketId: row.id });
  publish({ type: "tickets-changed", reason: "updated", ticketId: row.id });
  publishPublic(`ticket:${row.id}`, { type: "ticket:updated", ticketId: row.id });
  if (row.legacyRecordId) publishPublic(`ticket:${row.legacyRecordId}`, { type: "ticket:updated", ticketId: row.id });

  return { status: 200 as const, data: updated };
}

export async function postOmnichannelMessage(
  actor: ActorContext,
  member: StoredLike | undefined,
  rawId: number,
  input: {
    channel: "email" | "live_chat" | "sms" | "portal" | "internal";
    visibility: "public" | "internal";
    body: string;
    html?: string;
    subject?: string;
    attachments?: Array<{ name: string; type: string; size: number; dataUrl?: string }>;
  },
  reqForOrigin?: { headers?: Record<string, unknown>; protocol?: string; get?: (h: string) => string | undefined },
) {
  const row = await resolveTicketById(rawId);
  if (!row) return { status: 404 as const, error: "Ticket not found" };

  const scopeCtx = {
    category: row.category,
    subject: row.subject,
    channel: row.channel,
    assignedTo: row.assignedTo,
    teamId: row.teamId,
    tags: row.tags,
  };
  const isInternal = input.visibility === "internal" || input.channel === "internal";
  if (!canMutateTicket(actor, scopeCtx, isInternal ? "note" : "reply")) {
    return {
      status: 403 as const,
      error: isInternal ? "Your role cannot write internal notes" : "Your role cannot send public replies",
    };
  }

  const bodyText = clean(input.body);
  if (!bodyText || bodyText.length > 12000) {
    return { status: 400 as const, error: "Message text must be 1 to 12,000 characters" };
  }

  const senderName = clean(member?.payload.name || member?.payload.email) || "Operator";
  const senderEmail = clean(member?.payload.email) || null;
  const senderRole = clean(member?.payload.role) || "member";
  const now = new Date();
  const legId = row.legacyRecordId ?? row.id;

  // Internal Note with @mentions notification
  if (isInternal) {
    const allMembers = await getOpRecords("team-member");
    const mentionList = allMembers.map((m) => ({
      id: m.id,
      name: clean(m.payload.name || m.payload.email),
    }));
    const mentionedIds = findMentions(bodyText, mentionList, actor.id);
    if (mentionsOnCall(bodyText)) {
      const onCallIds = allMembers
        .filter((m) => m.payload.nocRoster === true && m.id !== actor.id)
        .map((m) => m.id);
      for (const id of onCallIds) if (!mentionedIds.includes(id)) mentionedIds.push(id);
    }

    const [created] = await db
      .insert(ticketMessagesTable)
      .values({
        ticketId: row.id,
        channel: "internal",
        visibility: "internal",
        direction: "outbound",
        senderName,
        senderEmail,
        senderRole,
        dtoReference: null,
        subject: row.subject,
        bodyText,
        bodyHtml: null,
        attachments: (input.attachments ?? []).slice(0, 6),
        mentions: mentionedIds,
        deliveryStatus: "logged",
        createdAt: now,
      })
      .returning();

    for (const targetId of mentionedIds) {
      void notifyMember(
        targetId,
        `Mentioned on ${row.dtReference}`,
        `${senderName} mentioned you: ${bodyText.slice(0, 140)}`,
        `/support`,
      ).catch(() => undefined);
    }

    await insertOpRecord("ticket-activity", {
      ticketId: legId,
      timestamp: now.toISOString(),
      actorId: member?.id ?? null,
      actorName: senderName,
      actorRole: senderRole,
      action: "Internal note added",
      newValue: bodyText.slice(0, 200),
    });

    if (created) {
      publish({
        type: "ticket:message",
        ticketId: row.id,
        messageId: created.id,
        channel: "internal",
        visibility: "internal",
      });
    }
    return { status: 201 as const, data: created };
  }

  // Public reply channels
  let dtoReference: string | null = null;
  let deliveryStatus = "sent";
  let deliveryMessage = "Delivered";

  if (input.channel === "email") {
    const legRows = await db.select().from(operationRecordsTable).where(eq(operationRecordsTable.id, legId));
    const legTicket = legRows[0] as StoredLike | undefined;
    const legPayload = legTicket?.payload ?? {};
    const recipient = [
      legPayload.replyTo,
      legPayload.customerEmail,
      legPayload.email,
      legPayload.from,
      row.requesterEmail,
      row.sender,
    ]
      .map((v) => normalizeRecipientAddress(v))
      .find(Boolean) ?? "";

    if (!recipient) {
      return { status: 400 as const, error: "No valid customer email address is stored on this ticket" };
    }

    const nums = legTicket
      ? await ensureTicketNumbers(legTicket as never)
      : { dti: row.dtiNumber ?? "", dtt: row.dtReference };
    const dtoEnabled = legPayload.dtoTagEnabled !== false;
    dtoReference = dtoEnabled ? await issueTimestampRef("DTO") : null;
    const wireSubj = cleanSubject(clean(input.subject) || clean(legPayload.originalSubject) || row.subject);
    const taggedSubject = outboundSubject(row.dtReference || dtoReference || "", wireSubj, dtoEnabled);

    const reqMock = reqForOrigin as never;
    const chatLink = buildChatLink(legId, reqMock);
    const trackToken = row.trackToken || newPortalTrackToken();
    const trackLink = portalTrackUrl(trackToken, reqMock);

    const outgoingText = `${dtoEnabled
      ? `${bodyText}${outboundFooter({ dtt: nums.dtt || row.dtReference, dti: nums.dti, dto: dtoReference ?? "" })}`
      : bodyText}${chatButtonText(chatLink)}\n\nTrack & Rate ticket: ${trackLink}`;

    const rawHtml0 = clean(input.html);
    const htmlExtras = `${chatButtonHtml(chatLink)}${dtoEnabled ? outboundHtmlFooter({ dtt: nums.dtt || row.dtReference, dti: nums.dti, dto: dtoReference ?? "" }) : ""}`;
    const rawHtml = rawHtml0 ? `${rawHtml0}${htmlExtras}` : "";

    const threadReplies = (await getOpRecords("ticket-reply"))
      .filter((r) => Number(r.payload.ticketId) === legId)
      .map((r) => r.payload);
    const thread = buildThreadHeaders(legPayload, threadReplies);

    const sendRes = await sendSupportEmailReply({
      to: recipient,
      replyTo: recipient,
      subject: wireSubj,
      body: outgoingText,
      html: rawHtml || null,
      messageId: legPayload.messageId as string | null | undefined,
      inReplyTo: thread.inReplyTo,
      references: thread.references,
      portalUrl: trackLink,
    });

    deliveryStatus = sendRes.ok ? "sent" : "failed";
    deliveryMessage = sendRes.message;

    const replyRow = await insertOpRecord("ticket-reply", {
      ticketId: legId,
      body: bodyText,
      subject: taggedSubject,
      dtoReference,
      dtoNumber: dtoReference,
      dtiReference: nums.dti || null,
      dttReference: row.dtReference,
      replyKind: "reply",
      senderName,
      senderEmail,
      senderRole,
      sentAt: now.toISOString(),
      deliveryStatus,
      deliveryMessage,
      messageId: sendRes.messageId ?? null,
    });

    await recordRegisterRow({
      key: `DTO:${replyRow.id}`,
      kind: "DTO",
      ticketId: legId,
      dtiNumber: nums.dti || null,
      dttNumber: row.dtReference,
      dtoNumber: dtoReference,
      occurredAt: now.toISOString(),
      actorName: senderName,
      actorEmail: senderEmail,
      subject: taggedSubject,
      replyId: replyRow.id,
      deliveryStatus,
    });

    await logThread({
      ticketId: legId,
      dtReference: nums.dti || row.dtReference,
      kind: "reply",
      direction: "outgoing",
      subject: taggedSubject,
      from: senderEmail,
      to: recipient,
      body: outgoingText,
      messageId: sendRes.messageId ?? null,
      deliveryStatus,
      actorName: senderName,
    });

    if (legTicket && dtoReference) {
      const nextLinked = Array.from(new Set([...(row.linkedDtos ?? []), dtoReference]));
      await db
        .update(ticketsTable)
        .set({ linkedDtos: nextLinked })
        .where(eq(ticketsTable.id, row.id));
      await updateOpRecord("ticket", legId, {
        ...legPayload,
        linkedDto: dtoReference,
        linkedDtos: nextLinked,
        lastAction: `Reply sent as ${dtoReference}`,
        lastActionAt: now.toISOString(),
      });
    }
  } else if (input.channel === "live_chat") {
    await insertOpRecord(CHAT_MESSAGE_ENTITY, {
      ticketId: legId,
      from: "agent",
      name: senderName,
      body: bodyText.slice(0, 4000),
    });
    publish({
      type: "support-chat",
      kind: "message",
      ticketId: legId,
      ticketReference: row.dtReference,
      from: senderName,
      subject: row.subject,
    });
    deliveryStatus = "delivered";
    deliveryMessage = "Delivered to live chat session";
  } else if (input.channel === "sms") {
    const targetPhone = clean(row.requesterPhone);
    if (targetPhone && process.env.ASSURANCE_SMS_URL?.trim() && process.env.ASSURANCE_SMS_TOKEN?.trim()) {
      try {
        const resp = await fetch(process.env.ASSURANCE_SMS_URL.trim(), {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${process.env.ASSURANCE_SMS_TOKEN.trim()}`,
          },
          body: JSON.stringify({
            to: targetPhone,
            text: `[${row.dtReference}] ${bodyText.slice(0, 480)}`,
          }),
        });
        deliveryStatus = resp.ok ? "sent" : "failed";
        deliveryMessage = resp.ok ? `Dispatched SMS to ${targetPhone}` : `SMS HTTP ${resp.status}`;
      } catch (err) {
        deliveryStatus = "failed";
        deliveryMessage = err instanceof Error ? err.message : "SMS gateway unreachable";
      }
    } else {
      deliveryStatus = targetPhone ? "queued_local" : "logged";
      deliveryMessage = targetPhone
        ? `Logged SMS update for ${targetPhone}`
        : "Logged SMS channel note (no requester phone on file)";
    }
  } else {
    deliveryStatus = "published";
    deliveryMessage = "Published to customer portal tracking timeline";
  }

  const [created] = await db
    .insert(ticketMessagesTable)
    .values({
      ticketId: row.id,
      channel: input.channel,
      visibility: "public",
      direction: "outbound",
      senderName,
      senderEmail,
      senderRole,
      dtoReference,
      subject: clean(input.subject) || row.subject,
      bodyText,
      bodyHtml: clean(input.html) || null,
      attachments: (input.attachments ?? []).slice(0, 6),
      mentions: [],
      deliveryStatus,
      deliveryMessage,
      createdAt: now,
    })
    .returning();

  // Stamp FRT if this is the first public agent reply, and move New -> In Progress
  const nextStatus = row.status === "new" ? "in_progress" : row.status;
  await db
    .update(ticketsTable)
    .set({
      firstRespondedAt: row.firstRespondedAt ?? now,
      status: nextStatus,
      updatedAt: now,
    })
    .where(eq(ticketsTable.id, row.id));

  await insertOpRecord("ticket-activity", {
    ticketId: legId,
    timestamp: now.toISOString(),
    actorId: member?.id ?? null,
    actorName: senderName,
    actorRole: senderRole,
    action: `Reply sent via ${input.channel}`,
    newValue: dtoReference ?? deliveryMessage,
  });

  if (created) {
    const evt = {
      type: "ticket:message",
      ticketId: row.id,
      messageId: created.id,
      channel: input.channel,
      visibility: "public",
    } as const;
    publish(evt);
    publishPublic(`ticket:${row.id}`, evt);
    if (row.legacyRecordId) publishPublic(`ticket:${row.legacyRecordId}`, evt);
  }
  publish({ type: "ticket:updated", ticketId: row.id });
  publish({ type: "tickets-changed", reason: "reply", ticketId: row.id });
  publishPublic(`ticket:${row.id}`, { type: "ticket:updated", ticketId: row.id });
  if (row.legacyRecordId) publishPublic(`ticket:${row.legacyRecordId}`, { type: "ticket:updated", ticketId: row.id });

  return { status: 201 as const, data: created };
}

export async function mergeWorkspaceTickets(
  actor: ActorContext,
  member: StoredLike | undefined,
  primaryRawId: number,
  duplicateRawIds: number[],
) {
  const caps = capabilitiesForRole(actor.role);
  if (!caps.canMerge) {
    return { status: 403 as const, error: "Admin role required to merge tickets" };
  }
  const primary = await resolveTicketById(primaryRawId);
  if (!primary) return { status: 404 as const, error: "Primary ticket not found" };

  const uniqueDupIds = [...new Set(duplicateRawIds.map(Number).filter((id) => id > 0 && id !== primary.id))];
  if (!uniqueDupIds.length) {
    return { status: 400 as const, error: "Select at least one duplicate ticket to merge" };
  }

  const mergedRefs: string[] = [];
  const mergedDtos = new Set<string>(primary.linkedDtos ?? []);
  const actorName = clean(member?.payload.name) || "Admin";
  const now = new Date();

  for (const dupId of uniqueDupIds) {
    const dup = await resolveTicketById(dupId);
    if (!dup || dup.id === primary.id || dup.mergedIntoTicketId) continue;

    // Move messages onto primary
    await db
      .update(ticketMessagesTable)
      .set({ ticketId: primary.id })
      .where(eq(ticketMessagesTable.ticketId, dup.id));

    mergedRefs.push(dup.dtReference);
    mergedDtos.add(dup.dtReference);
    for (const d of dup.linkedDtos ?? []) mergedDtos.add(d);

    await db
      .update(ticketsTable)
      .set({
        status: "closed",
        mergedIntoTicketId: primary.id,
        resolvedAt: dup.resolvedAt ?? now,
        updatedAt: now,
      })
      .where(eq(ticketsTable.id, dup.id));

    // Mirror duplicate closure to legacy row
    const dupLegId = dup.legacyRecordId ?? dup.id;
    const dupLegRows = await db.select().from(operationRecordsTable).where(eq(operationRecordsTable.id, dupLegId));
    if (dupLegRows[0]) {
      const dp = (dupLegRows[0] as StoredLike).payload;
      await updateOpRecord("ticket", dupLegId, {
        ...dp,
        status: "resolved",
        managementStatus: "Closed",
        mergedIntoTicketId: primary.id,
        resolvedAt: now.toISOString(),
        lastAction: `Merged into ${primary.dtReference}`,
        lastActionAt: now.toISOString(),
      });
    }

    await db.insert(ticketLinksTable).values({
      sourceTicketId: dup.id,
      targetTicketId: primary.id,
      linkType: "merged_into",
      createdByName: actorName,
    });
  }

  if (!mergedRefs.length) {
    return { status: 400 as const, error: "No valid duplicate tickets were eligible to merge" };
  }

  await db
    .update(ticketsTable)
    .set({
      linkedDtos: [...mergedDtos],
      updatedAt: now,
    })
    .where(eq(ticketsTable.id, primary.id));

  await db.insert(ticketMessagesTable).values({
    ticketId: primary.id,
    channel: "internal",
    visibility: "internal",
    direction: "outbound",
    senderName: actorName,
    senderRole: clean(member?.payload.role) || "admin",
    subject: primary.subject,
    bodyText: `Merged duplicate tickets [${mergedRefs.join(", ")}] into ${primary.dtReference}. Full thread history preserved.`,
    attachments: [],
    mentions: [],
    deliveryStatus: "logged",
  });

  publish({ type: "ticket:merged", primaryId: primary.id, mergedIds: uniqueDupIds });
  publish({ type: "tickets-changed", reason: "merged", ticketId: primary.id });

  return { status: 200 as const, data: { primaryId: primary.id, mergedRefs } };
}

export async function linkWorkspaceTickets(
  actor: ActorContext,
  member: StoredLike | undefined,
  sourceRawId: number,
  targetRawId: number,
  linkType: "parent_child" | "blocks" | "blocked_by" | "related" | "duplicate",
) {
  const source = await resolveTicketById(sourceRawId);
  const target = await resolveTicketById(targetRawId);
  if (!source || !target) return { status: 404 as const, error: "Ticket not found" };
  if (source.id === target.id) return { status: 400 as const, error: "Cannot link a ticket to itself" };

  if (
    !canMutateTicket(
      actor,
      {
        category: source.category,
        subject: source.subject,
        channel: source.channel,
        assignedTo: source.assignedTo,
        teamId: source.teamId,
        tags: source.tags,
      },
      "link",
    )
  ) {
    return { status: 403 as const, error: "Your role cannot link tickets" };
  }

  const actorName = clean(member?.payload.name) || "Operator";
  if (linkType === "parent_child") {
    // source is parent, target is child
    await db
      .update(ticketsTable)
      .set({ parentTicketId: source.id, updatedAt: new Date() })
      .where(eq(ticketsTable.id, target.id));
  }

  const [created] = await db
    .insert(ticketLinksTable)
    .values({
      sourceTicketId: source.id,
      targetTicketId: target.id,
      linkType,
      createdByName: actorName,
    })
    .returning();

  publish({ type: "ticket:linked", ticketId: source.id, targetId: target.id, linkType });
  publish({ type: "ticket:updated", ticketId: source.id });
  publish({ type: "ticket:updated", ticketId: target.id });

  return { status: 201 as const, data: created };
}

export async function unlinkWorkspaceTickets(actor: ActorContext, linkId: number) {
  const caps = capabilitiesForRole(actor.role);
  if (!caps.canLinkIncident) return { status: 403 as const, error: "Forbidden" };
  const found = await db.select().from(ticketLinksTable).where(eq(ticketLinksTable.id, linkId));
  const link = found[0];
  if (!link) return { status: 404 as const, error: "Link not found" };
  if (link.linkType === "parent_child") {
    await db
      .update(ticketsTable)
      .set({ parentTicketId: null, updatedAt: new Date() })
      .where(eq(ticketsTable.id, link.targetTicketId));
  }
  await db.delete(ticketLinksTable).where(eq(ticketLinksTable.id, linkId));
  publish({ type: "ticket:updated", ticketId: link.sourceTicketId });
  publish({ type: "ticket:updated", ticketId: link.targetTicketId });
  return { status: 200 as const, ok: true };
}

export async function bulkOperateTickets(
  actor: ActorContext,
  member: StoredLike | undefined,
  input: {
    ids: number[];
    action: "assign" | "status" | "priority" | "add_tag" | "apply_macro" | "delete";
    value?: unknown;
  },
) {
  const caps = capabilitiesForRole(actor.role);
  if (!caps.canBulkEdit && input.action !== "delete") {
    return { status: 403 as const, error: "Your role cannot run bulk ticket actions" };
  }
  if (input.action === "delete" && !caps.canDelete) {
    return { status: 403 as const, error: "Admin role required to delete tickets" };
  }

  const ids = [...new Set((input.ids ?? []).map(Number).filter((n) => Number.isInteger(n) && n > 0))].slice(0, 100);
  if (!ids.length) return { status: 400 as const, error: "Select at least one ticket" };

  let processed = 0;
  let skipped = 0;
  for (const id of ids) {
    if (input.action === "delete") {
      const row = await resolveTicketById(id);
      if (!row) {
        skipped++;
        continue;
      }
      const legId = row.legacyRecordId ?? row.id;
      await deleteOpRecord("ticket", legId);
      await removeLegacyTicketMirror(legId);
      processed++;
    } else if (input.action === "assign") {
      const res = await updateWorkspaceTicket(actor, member, id, {
        assignedTo: input.value === null || input.value === "" ? null : Number(input.value),
      });
      if (res.status === 200) processed++;
      else skipped++;
    } else if (input.action === "status") {
      const res = await updateWorkspaceTicket(actor, member, id, { status: String(input.value ?? "in_progress") });
      if (res.status === 200) processed++;
      else skipped++;
    } else if (input.action === "priority") {
      const res = await updateWorkspaceTicket(actor, member, id, { priority: String(input.value ?? "medium") });
      if (res.status === 200) processed++;
      else skipped++;
    } else if (input.action === "add_tag") {
      const row = await resolveTicketById(id);
      const tag = clean(input.value);
      if (!row || !tag) {
        skipped++;
        continue;
      }
      const nextTags = Array.from(new Set([...(row.tags ?? []), tag]));
      const res = await updateWorkspaceTicket(actor, member, id, { tags: nextTags });
      if (res.status === 200) processed++;
      else skipped++;
    } else if (input.action === "apply_macro") {
      const macroId = Number(input.value);
      const res = await applyMacroToTicket(actor, member, id, macroId);
      if (res.status === 200) processed++;
      else skipped++;
    }
  }
  publish({ type: "tickets-changed", reason: "bulk" });
  return { status: 200 as const, data: { processed, skipped } };
}

async function runCopilotForTicketInternal(ticketId: number, agentName: string): Promise<CopilotInsight | null> {
  const row = await resolveTicketById(ticketId);
  if (!row) return null;

  const [rawMsgs, kbRows, skillRows, learnedRows] = await Promise.all([
    db.select().from(ticketMessagesTable).where(eq(ticketMessagesTable.ticketId, row.id)),
    getOpRecords("kb-article"),
    getOpRecords("noc-skill"),
    getOpRecords("support-brain-learned"),
  ]);

  const kbArticles: Article[] = kbRows
    .filter((k) => k.payload.published === true)
    .map((k) => ({
      title: clean(k.payload.title),
      category: clean(k.payload.category) || "General",
      body: clean(k.payload.body),
      keywords: Array.isArray(k.payload.keywords) ? (k.payload.keywords as unknown[]).map(clean) : [],
      published: true,
    }));

  const knownSkills = skillRows.map((s) => clean(s.payload.name)).filter(Boolean);
  const learnedDocs: BrainDoc[] = learnedRows.map((l) => ({
    id: `L${l.id}`,
    source: "learned",
    title: clean(l.payload.question),
    body: clean(l.payload.text),
  }));

  const threadLines = rawMsgs
    .filter((m) => m.visibility === "public")
    .sort((a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime())
    .map((m) => `[${m.direction} ${m.channel} by ${m.senderName}]: ${m.bodyText}`);

  const insight = await analyzeTicketWithCopilot({
    subject: row.subject,
    body: row.body,
    requesterName: row.requesterName,
    company: row.requesterCompany,
    threadLines,
    knownSkills,
    kbArticles,
    learnedDocs,
    agentName,
  });

  await db
    .update(ticketsTable)
    .set({
      aiSummary: insight.summary,
      aiSentiment: insight.sentiment,
      aiConfidence: insight.confidence,
      aiDraft: insight.suggestedReply,
      aiCategory: insight.category,
      aiPriority: insight.priority,
      aiSkills: insight.skills,
      updatedAt: new Date(),
    })
    .where(eq(ticketsTable.id, row.id));

  publish({ type: "ticket:updated", ticketId: row.id });
  return insight;
}

export async function runCopilotForTicket(actor: ActorContext, member: StoredLike | undefined, rawId: number) {
  const caps = capabilitiesForRole(actor.role);
  if (!caps.canUseCopilot) return { status: 403 as const, error: "AI Copilot is disabled for read-only roles" };
  const row = await resolveTicketById(rawId);
  if (!row) return { status: 404 as const, error: "Ticket not found" };
  if (
    !canAccessTicket(actor, {
      category: row.category,
      subject: row.subject,
      channel: row.channel,
      assignedTo: row.assignedTo,
      teamId: row.teamId,
      tags: row.tags,
    })
  ) {
    return { status: 403 as const, error: "Forbidden" };
  }
  const insight = await runCopilotForTicketInternal(row.id, clean(member?.payload.name) || "Support Team");
  return { status: 200 as const, data: insight };
}

export async function listSlaPolicies() {
  await ensureTicketWorkspaceSynced();
  return db.select().from(ticketSlaPoliciesTable);
}

export async function saveSlaPolicy(
  actor: ActorContext,
  input: Partial<SlaPolicyRule> & { id?: number },
) {
  if (!capabilitiesForRole(actor.role).canManageSlaPolicies) {
    return { status: 403 as const, error: "Admin access required to manage SLA policies" };
  }
  const name = clean(input.name);
  if (!name) return { status: 400 as const, error: "Policy name is required" };
  const values = {
    name,
    priority: ["low", "medium", "high", "urgent"].includes(clean(input.priority).toLowerCase())
      ? clean(input.priority).toLowerCase()
      : "medium",
    companyDomain: clean(input.companyDomain).toLowerCase() || null,
    frtMinutes: Math.max(5, Math.min(10080, Number(input.frtMinutes) || 60)),
    resolutionMinutes: Math.max(15, Math.min(43200, Number(input.resolutionMinutes) || 1440)),
    timezone: clean(input.timezone) || "UTC",
    workDays: Array.isArray(input.workDays) ? input.workDays.map(Number).filter((d) => d >= 0 && d <= 6) : [1, 2, 3, 4, 5],
    workStartHour: Math.max(0, Math.min(23, Number(input.workStartHour ?? 9))),
    workEndHour: Math.max(1, Math.min(24, Number(input.workEndHour ?? 18))),
    holidays: Array.isArray(input.holidays) ? input.holidays.map(clean).filter(Boolean) : [],
    active: input.active !== false,
    updatedAt: new Date(),
  };

  if (input.id) {
    const [updated] = await db
      .update(ticketSlaPoliciesTable)
      .set(values)
      .where(eq(ticketSlaPoliciesTable.id, input.id))
      .returning();
    return { status: 200 as const, data: updated };
  }
  const [created] = await db.insert(ticketSlaPoliciesTable).values(values).returning();
  return { status: 201 as const, data: created };
}

export async function deleteSlaPolicy(actor: ActorContext, id: number) {
  if (!capabilitiesForRole(actor.role).canManageSlaPolicies) {
    return { status: 403 as const, error: "Admin access required" };
  }
  await db.delete(ticketSlaPoliciesTable).where(eq(ticketSlaPoliciesTable.id, id));
  return { status: 200 as const, ok: true };
}

export async function listMacros(): Promise<TicketMacroRecord[]> {
  await ensureTicketWorkspaceSynced();
  return db.select().from(ticketMacrosTable);
}

export async function saveMacro(
  actor: ActorContext,
  member: StoredLike | undefined,
  input: {
    id?: number;
    name: string;
    shortcut?: string;
    description?: string;
    scope?: string;
    actions?: Record<string, unknown>;
    replyBody?: string;
  },
) {
  if (!capabilitiesForRole(actor.role).canManageMacros) {
    return { status: 403 as const, error: "Admin access required to manage macros" };
  }
  const name = clean(input.name);
  if (!name) return { status: 400 as const, error: "Macro name is required" };
  const vals = {
    name,
    shortcut: clean(input.shortcut),
    description: clean(input.description),
    scope: clean(input.scope) || "global",
    actions: input.actions ?? {},
    replyBody: String(input.replyBody ?? "").trim(),
    createdById: member?.id ?? null,
    updatedAt: new Date(),
  };
  if (input.id) {
    const [updated] = await db
      .update(ticketMacrosTable)
      .set(vals)
      .where(eq(ticketMacrosTable.id, input.id))
      .returning();
    return { status: 200 as const, data: updated };
  }
  const [created] = await db.insert(ticketMacrosTable).values(vals).returning();
  return { status: 201 as const, data: created };
}

export async function deleteMacro(actor: ActorContext, id: number) {
  if (!capabilitiesForRole(actor.role).canManageMacros) {
    return { status: 403 as const, error: "Admin access required" };
  }
  await db.delete(ticketMacrosTable).where(eq(ticketMacrosTable.id, id));
  return { status: 200 as const, ok: true };
}

export async function applyMacroToTicket(
  actor: ActorContext,
  member: StoredLike | undefined,
  rawTicketId: number,
  macroId: number,
) {
  const row = await resolveTicketById(rawTicketId);
  if (!row) return { status: 404 as const, error: "Ticket not found" };
  const foundMacros = await db.select().from(ticketMacrosTable).where(eq(ticketMacrosTable.id, macroId));
  const macro = foundMacros[0];
  if (!macro) return { status: 404 as const, error: "Macro not found" };

  const actions = (macro.actions ?? {}) as Record<string, unknown>;
  const addTag = clean(actions.addTag);
  const nextTags = addTag ? Array.from(new Set([...(row.tags ?? []), addTag])) : undefined;

  const upd = await updateWorkspaceTicket(actor, member, row.id, {
    status: actions.status ? String(actions.status) : undefined,
    priority: actions.priority ? String(actions.priority) : undefined,
    tags: nextTags,
  });
  if (upd.status !== 200) return upd;

  const firstName = clean(row.requesterName).split(/\s+/)[0] || "Customer";
  const renderedReply = (macro.replyBody ?? "")
    .replace(/\{\{name\}\}/gi, firstName)
    .replace(/\{\{ref\}\}/gi, row.dtReference)
    .replace(/\{\{subject\}\}/gi, row.subject);

  return {
    status: 200 as const,
    data: {
      ticket: upd.data,
      renderedReply,
      macro,
    },
  };
}

export async function listSavedViews(actor: ActorContext): Promise<TicketSavedViewRecord[]> {
  await ensureTicketWorkspaceSynced();
  const rows = await db.select().from(ticketSavedViewsTable);
  return rows.filter((v) => v.scope === "shared" || v.ownerId === actor.id);
}

export async function createSavedView(
  actor: ActorContext,
  input: { name: string; scope?: "personal" | "shared"; filters: Record<string, unknown> },
) {
  const caps = capabilitiesForRole(actor.role);
  const scope = input.scope === "shared" && caps.canManageMacros ? "shared" : "personal";
  const name = clean(input.name);
  if (!name) return { status: 400 as const, error: "View name required" };
  const [created] = await db
    .insert(ticketSavedViewsTable)
    .values({
      name,
      ownerId: actor.id,
      scope,
      filters: input.filters ?? {},
    })
    .returning();
  return { status: 201 as const, data: created };
}

export async function deleteSavedView(actor: ActorContext, id: number) {
  const rows = await db.select().from(ticketSavedViewsTable).where(eq(ticketSavedViewsTable.id, id));
  const v = rows[0];
  if (!v) return { status: 404 as const, error: "Saved view not found" };
  if (v.ownerId !== actor.id && !capabilitiesForRole(actor.role).canManageMacros) {
    return { status: 403 as const, error: "Only the view owner or an Admin can delete this view" };
  }
  await db.delete(ticketSavedViewsTable).where(eq(ticketSavedViewsTable.id, id));
  return { status: 200 as const, ok: true };
}

export async function getPublicTicketByToken(token: string) {
  await ensureTicketWorkspaceSynced();
  const cleanTok = clean(token);
  if (!cleanTok) return null;
  const rows = await db.select().from(ticketsTable).where(eq(ticketsTable.trackToken, cleanTok));
  const row = rows[0];
  if (!row) return null;

  const msgs = (await db.select().from(ticketMessagesTable).where(eq(ticketMessagesTable.ticketId, row.id)))
    .filter((m) => m.visibility === "public")
    .sort((a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime())
    .map((m) => ({
      id: m.id,
      channel: m.channel,
      direction: m.direction,
      senderName: m.senderName,
      bodyText: m.bodyText,
      createdAt: m.createdAt,
    }));

  return {
    dtReference: row.dtReference,
    subject: row.subject,
    status: row.status,
    priority: row.priority,
    requesterName: row.requesterName,
    assignedName: row.assignedName,
    createdAt: row.createdAt,
    resolvedAt: row.resolvedAt,
    canRate: canRate(row.status),
    csat: row.csatScore
      ? { score: row.csatScore, comment: row.csatComment ?? "", at: row.csatAt?.toISOString() ?? null }
      : null,
    messages: msgs,
  };
}

export async function submitPublicTicketCsat(token: string, body: Record<string, unknown>) {
  await ensureTicketWorkspaceSynced();
  const cleanTok = clean(token);
  const rows = await db.select().from(ticketsTable).where(eq(ticketsTable.trackToken, cleanTok));
  const row = rows[0];
  if (!row) return { status: 404 as const, error: "Ticket tracking link not found" };
  if (!canRate(row.status)) {
    return { status: 400 as const, error: "You can submit satisfaction feedback once the ticket is resolved." };
  }
  const parsed = validateRating(body, Date.now());
  if (!parsed.ok) return { status: 400 as const, error: parsed.error };

  const submittedAt = new Date(parsed.value.at);
  await db
    .update(ticketsTable)
    .set({
      csatScore: parsed.value.score,
      csatComment: parsed.value.comment,
      csatAt: submittedAt,
      updatedAt: submittedAt,
    })
    .where(eq(ticketsTable.id, row.id));

  const existingCsat = await db.select().from(ticketCsatTable).where(eq(ticketCsatTable.ticketId, row.id));
  if (existingCsat[0]) {
    await db
      .update(ticketCsatTable)
      .set({
        score: parsed.value.score,
        comment: parsed.value.comment,
        submittedAt,
      })
      .where(eq(ticketCsatTable.id, existingCsat[0].id));
  } else {
    await db.insert(ticketCsatTable).values({
      ticketId: row.id,
      dtReference: row.dtReference,
      token: cleanTok,
      score: parsed.value.score,
      comment: parsed.value.comment,
      agentId: row.assignedTo ?? null,
      agentName: row.assignedName || "Unassigned",
      requesterEmail: row.requesterEmail || "",
      submittedAt,
    });
  }

  publish({ type: "ticket:updated", ticketId: row.id });
  publishPublic(`ticket:${row.id}`, { type: "ticket:updated", ticketId: row.id });
  if (row.legacyRecordId) publishPublic(`ticket:${row.legacyRecordId}`, { type: "ticket:updated", ticketId: row.id });
  return { status: 200 as const, data: parsed.value };
}

export async function computeTicketAnalytics(actor: ActorContext, days = 30) {
  await ensureTicketWorkspaceSynced();
  const caps = capabilitiesForRole(actor.role);
  if (!caps.canViewAnalytics) {
    return { status: 403 as const, error: "Analytics view is not permitted for this role" };
  }
  const [allTickets, policyRows, csatRows] = await Promise.all([
    db.select().from(ticketsTable),
    db.select().from(ticketSlaPoliciesTable),
    db.select().from(ticketCsatTable),
  ]);
  const policies = policyRows.map(toPolicyRule);
  const cutoffMs = Date.now() - Math.max(1, Math.min(365, days)) * 86_400_000;

  const scoped = allTickets
    .filter((t) => !t.mergedIntoTicketId && new Date(t.createdAt).getTime() >= cutoffMs)
    .filter((t) =>
      canAccessTicket(actor, {
        category: t.category,
        subject: t.subject,
        channel: t.channel,
        assignedTo: t.assignedTo,
        teamId: t.teamId,
        tags: t.tags,
      }),
    );

  let frtSum = 0;
  let frtCount = 0;
  let mttrSum = 0;
  let mttrCount = 0;
  let slaMet = 0;
  let slaEvaluated = 0;

  const channelCounts = new Map<string, number>();
  const statusCounts = new Map<string, number>();
  const dailyMap = new Map<string, { day: string; created: number; resolved: number; breached: number }>();

  for (const t of scoped) {
    const canonical = normalizeCanonicalStatus(t.status);
    const sla = evaluateTicketSla(
      {
        status: canonical,
        priority: t.priority,
        requesterEmail: t.requesterEmail,
        createdAt: t.createdAt,
        firstRespondedAt: t.firstRespondedAt,
        slaPausedAt: t.slaPausedAt,
        slaPausedTotalMs: t.slaPausedTotalMs,
        resolvedAt: t.resolvedAt,
      },
      policies,
    );

    if (t.firstRespondedAt) {
      frtSum += Math.max(0, Math.round((new Date(t.firstRespondedAt).getTime() - new Date(t.createdAt).getTime()) / 60_000));
      frtCount++;
    }
    if (t.resolvedAt) {
      mttrSum += sla.businessElapsedMinutes;
      mttrCount++;
    }
    if (canonical === "resolved" || canonical === "closed") {
      slaEvaluated++;
      if (sla.resolutionState === "met") slaMet++;
    } else {
      slaEvaluated++;
      if (sla.resolutionState !== "breached") slaMet++;
    }

    channelCounts.set(t.channel, (channelCounts.get(t.channel) ?? 0) + 1);
    statusCounts.set(canonical, (statusCounts.get(canonical) ?? 0) + 1);

    const dayKey = new Date(t.createdAt).toISOString().slice(0, 10);
    const cur = dailyMap.get(dayKey) ?? { day: dayKey, created: 0, resolved: 0, breached: 0 };
    cur.created++;
    if (canonical === "resolved" || canonical === "closed") cur.resolved++;
    if (sla.resolutionState === "breached" || sla.frtState === "breached") cur.breached++;
    dailyMap.set(dayKey, cur);
  }

  const scopedIds = new Set(scoped.map((t) => t.id));
  const rated = csatRows
    .filter((c) => scopedIds.has(c.ticketId))
    .map((c) => ({
      score: c.score,
      agentId: c.agentId,
      agentName: c.agentName,
      at: new Date(c.submittedAt).toISOString(),
    }));

  const csatSummary = summarize(rated);
  const agentLeaderboard = byAgent(rated);

  // Open backlog aging buckets
  const nowMs = Date.now();
  const aging = { under4h: 0, under24h: 0, under72h: 0, over72h: 0 };
  for (const t of scoped) {
    const st = normalizeCanonicalStatus(t.status);
    if (st === "resolved" || st === "closed") continue;
    const hrs = (nowMs - new Date(t.createdAt).getTime()) / 3_600_000;
    if (hrs < 4) aging.under4h++;
    else if (hrs < 24) aging.under24h++;
    else if (hrs < 72) aging.under72h++;
    else aging.over72h++;
  }

  return {
    status: 200 as const,
    data: {
      days,
      totalTickets: scoped.length,
      avgFrtMinutes: frtCount ? Math.round(frtSum / frtCount) : null,
      avgMttrMinutes: mttrCount ? Math.round(mttrSum / mttrCount) : null,
      slaCompliancePct: slaEvaluated ? Math.round((slaMet / slaEvaluated) * 100) : 100,
      csat: csatSummary,
      agentLeaderboard,
      byChannel: [...channelCounts.entries()].map(([channel, count]) => ({ channel, count })),
      byStatus: [...statusCounts.entries()].map(([status, count]) => ({ status, count })),
      dailyTrend: [...dailyMap.values()].sort((a, b) => a.day.localeCompare(b.day)),
      aging,
    },
  };
}
