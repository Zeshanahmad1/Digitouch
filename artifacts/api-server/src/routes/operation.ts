import { and, desc, eq } from "drizzle-orm";
import { randomUUID } from "node:crypto";
import { Router, type IRouter, type Request } from "express";
import { getAuth, clerkClient } from "@clerk/express";
import { db, operationRecordsTable } from "@workspace/db";
import {
  CreateConversationBody,
  CreateDatabaseBody,
  CreateDatabaseRowBody,
  CreateDuplicateAnalysisBody,
  CreateMessageBody,
  CreateMeetingBody,
  CreateNoticeBody,
  CreateReplyTemplateBody,
  CreateTicketBody,
  DeleteDatabaseParams,
  DeleteMessageParams,
  DeleteNoticeParams,
  GetDatabaseParams,
  GetDuplicateAnalysisParams,
  ListDatabaseRowsParams,
  ListMessagesParams,
  ListTicketRepliesParams,
  SendTicketReplyBody,
  SendTicketReplyParams,
  TranslateTextBody,
  UpdateDatabaseBody,
  UpdateDatabaseParams,
  UpdateMemberRoleBody,
  UpdateMemberRoleParams,
  UpdateNoticeBody,
  UpdateNoticeParams,
  UpdateTicketBody,
  UpdateTicketParams,
} from "@workspace/api-zod";
import {
  inboxStatusPayload,
  generateTicketReference,
  logThread,
  getSupportEmailRecord,
  normalizeRecipientAddress,
  publicConfig,
  saveSupportEmailConfig,
  buildThreadHeaders,
  sendSupportEmailReply,
  smtpDefaults,
  syncSupportInbox,
  sendOperationsReportEmail,
  testImapConnection,
  testSmtpConnection,
  toConfig,
} from "../lib/support-inbox";
import { publish } from "../lib/realtime";
import {
  ensureTicketNumbers,
  issueTimestampRef,
  recordRegisterRow,
} from "../lib/dt-register";
import {
  cleanSubject,
  outboundFooter,
  outboundHtmlFooter,
  outboundSubject,
} from "../lib/ticket-tags";
import { buildChatLink, chatButtonHtml, chatButtonText } from "../lib/support-chat";

const router: IRouter = Router();
const startedAt = Date.now();

// Base64 data-URL payloads (chat attachments, voice notes, group icons) are
// stored inline in the JSON payload column, so cap them well below the
// express.json() body limit to keep individual rows reasonable.
const MAX_DATA_URL_LENGTH = 15 * 1024 * 1024;

function isReasonableDataUrl(value: unknown): value is string {
  return (
    typeof value === "string" &&
    value.length > 0 &&
    value.length <= MAX_DATA_URL_LENGTH
  );
}

router.use(async (req, res, next) => {
  const auth = getAuth(req);
  if (!auth.userId) {
    res.status(401).json({ error: "Unauthorized" });
    return;
  }
  try {
    (req as Request & { member?: unknown }).member = await currentMember(
      auth.userId,
    );
  } catch (err) {
    res.status(500).json({ error: "Failed to resolve account" });
    return;
  }
  next();
});

export type Payload = Record<string, unknown>;
export type Stored = {
  id: number;
  payload: Payload;
  createdAt: Date;
  updatedAt: Date;
};

function stored(record: typeof operationRecordsTable.$inferSelect): Stored {
  return {
    id: record.id,
    payload: record.payload,
    createdAt: record.createdAt,
    updatedAt: record.updatedAt,
  };
}

export function withDates(record: Stored): Payload {
  return {
    id: record.id,
    ...record.payload,
    createdAt: record.createdAt.toISOString(),
    updatedAt: record.updatedAt.toISOString(),
  };
}

function memberView(record: Stored): Payload {
  return {
    id: record.id,
    name: record.payload.name ?? "New operator",
    email: record.payload.email ?? "",
    role: (record.payload.role as Role | undefined) ?? "member",
    status: record.payload.status ?? "active",
    lastSeenAt: record.payload.lastSeenAt ?? null,
    createdAt: record.createdAt.toISOString(),
    updatedAt: record.updatedAt.toISOString(),
  };
}

export async function records(entity: string): Promise<Stored[]> {
  const result = await db
    .select()
    .from(operationRecordsTable)
    .where(eq(operationRecordsTable.entity, entity))
    .orderBy(desc(operationRecordsTable.createdAt));
  return result.map(stored);
}

export async function one(
  entity: string,
  id: number,
): Promise<Stored | undefined> {
  const [result] = await db
    .select()
    .from(operationRecordsTable)
    .where(
      and(
        eq(operationRecordsTable.entity, entity),
        eq(operationRecordsTable.id, id),
      ),
    )
    .limit(1);
  return result ? stored(result) : undefined;
}

export async function create(
  entity: string,
  payload: Payload,
): Promise<Stored> {
  const [result] = await db
    .insert(operationRecordsTable)
    .values({ entity, payload })
    .returning();
  return stored(result);
}

export async function update(
  entity: string,
  id: number,
  payload: Payload,
): Promise<Stored | undefined> {
  const [result] = await db
    .update(operationRecordsTable)
    .set({ payload, updatedAt: new Date() })
    .where(
      and(
        eq(operationRecordsTable.entity, entity),
        eq(operationRecordsTable.id, id),
      ),
    )
    .returning();
  return result ? stored(result) : undefined;
}

export async function remove(entity: string, id: number): Promise<boolean> {
  const deleted = await db
    .delete(operationRecordsTable)
    .where(
      and(
        eq(operationRecordsTable.entity, entity),
        eq(operationRecordsTable.id, id),
      ),
    )
    .returning({ id: operationRecordsTable.id });
  return deleted.length > 0;
}

export async function activity(
  action: string,
  category: string,
  detail?: string,
) {
  await create("activity", { action, category, detail: detail ?? null });
}

async function getChatReceipt(messageId: number, memberId: number) {
  const rows = await records("chat-message-receipt");
  return rows.find(
    (row) =>
      Number(row.payload.messageId) === messageId &&
      Number(row.payload.memberId) === memberId,
  );
}

async function upsertChatReceipt(
  messageId: number,
  memberId: number,
  patch: { deliveredAt?: string | null; readAt?: string | null },
) {
  const existing = await getChatReceipt(messageId, memberId);
  if (existing) {
    return update("chat-message-receipt", existing.id, {
      ...existing.payload,
      ...patch,
    });
  }
  return create("chat-message-receipt", {
    messageId,
    memberId,
    deliveredAt: patch.deliveredAt ?? null,
    readAt: patch.readAt ?? null,
  });
}

async function chatRecipients(conversation: Stored, senderId: number) {
  const memberIds = Array.isArray(conversation.payload.memberIds)
    ? conversation.payload.memberIds.map(Number).filter(Number.isFinite)
    : [];
  return memberIds.filter((id) => id > 0 && id !== senderId);
}

async function decorateChatMessage(
  message: Stored,
  conversation: Stored | undefined,
) {
  const senderId = Number(message.payload.senderId ?? 0);
  const recipients = conversation
    ? await chatRecipients(conversation, senderId)
    : [];

  if (recipients.length === 0) {
    return { ...withDates(message), deliveryStatus: "sent" };
  }

  const receipts = await records("chat-message-receipt");
  const own = receipts.filter(
    (receipt) =>
      Number(receipt.payload.messageId) === message.id &&
      recipients.includes(Number(receipt.payload.memberId)),
  );

  const allDelivered = recipients.every((memberId) =>
    own.some(
      (receipt) =>
        Number(receipt.payload.memberId) === memberId &&
        Boolean(receipt.payload.deliveredAt),
    ),
  );

  const allRead = recipients.every((memberId) =>
    own.some(
      (receipt) =>
        Number(receipt.payload.memberId) === memberId &&
        Boolean(receipt.payload.readAt),
    ),
  );

  return {
    ...withDates(message),
    deliveryStatus: allRead ? "read" : allDelivered ? "delivered" : "sent",
  };
}

async function markConversationDelivered(
  conversationId: number,
  memberId: number,
) {
  const messages = await records("chat-message");
  const now = new Date().toISOString();
  const conversationMessages = messages.filter(
    (message) =>
      Number(message.payload.conversationId) === conversationId &&
      Number(message.payload.senderId ?? 0) !== memberId,
  );

  for (const message of conversationMessages) {
    await upsertChatReceipt(message.id, memberId, { deliveredAt: now });
  }
}

async function markConversationRead(conversationId: number, memberId: number) {
  const messages = await records("chat-message");
  const now = new Date().toISOString();
  const conversationMessages = messages.filter(
    (message) =>
      Number(message.payload.conversationId) === conversationId &&
      Number(message.payload.senderId ?? 0) !== memberId,
  );

  for (const message of conversationMessages) {
    await upsertChatReceipt(message.id, memberId, {
      deliveredAt: now,
      readAt: now,
    });
  }
}

function asId(value: string | string[]): number {
  return Number(Array.isArray(value) ? value[0] : value);
}

type Role = "member" | "admin" | "superadmin";

/**
 * Secure superadmin bootstrap.
 *
 * If `SUPERADMIN_EMAIL` is set, only the account signing in with that exact
 * email (case-insensitive) is ever granted superadmin automatically — and
 * it is re-asserted on every sign-in, so the seat can never be taken by
 * whoever happens to sign up first. Everyone else always starts as a plain
 * "member" and must be promoted by an existing superadmin.
 *
 * If `SUPERADMIN_EMAIL` is not set (e.g. first-time local setup), the very
 * first person to ever sign in becomes superadmin as a one-time bootstrap
 * convenience. Set `SUPERADMIN_EMAIL` before your first real deployment to
 * remove this fallback entirely.
 */
function resolveBootstrapRole(email: string, isFirstMemberEver: boolean): Role {
  const ownerEmail = process.env.SUPERADMIN_EMAIL?.trim().toLowerCase();
  if (ownerEmail) {
    return email.trim().toLowerCase() === ownerEmail ? "superadmin" : "member";
  }
  return isFirstMemberEver ? "superadmin" : "member";
}

/**
 * Resolves (and lazily provisions) the real team-member record for the
 * signed-in Clerk user. Role is decided by `resolveBootstrapRole` above and
 * never by anything the client sends — this replaces the old
 * client-controlled "x-role" header, which anyone could spoof.
 */
async function currentMember(userId: string): Promise<Stored> {
  const all = await records("team-member");
  const existing = all.find((item) => item.payload.clerkUserId === userId);

  let name = "New operator";
  let email = "";
  try {
    const user = await clerkClient.users.getUser(userId);
    const primaryEmail = user.emailAddresses.find(
      (address) => address.id === user.primaryEmailAddressId,
    )?.emailAddress;
    email = primaryEmail ?? user.emailAddresses[0]?.emailAddress ?? "";
    name =
      [user.firstName, user.lastName].filter(Boolean).join(" ").trim() ||
      email ||
      "New operator";
  } catch {
    // Clerk lookup failed (e.g. offline dev environment) — fall back to placeholders.
  }

  const ownerEmail = process.env.SUPERADMIN_EMAIL?.trim().toLowerCase();
  const isOwnerEmail =
    Boolean(ownerEmail) && email.trim().toLowerCase() === ownerEmail;

  if (existing) {
    // Self-heal: if SUPERADMIN_EMAIL identifies this account, make sure it
    // is (and stays) superadmin even if it was created before the env var
    // was set, or if its role was ever accidentally changed.
    const nextRole = isOwnerEmail
      ? "superadmin"
      : ((existing.payload.role as Role | undefined) ?? "member");
    const refreshed = await update("team-member", existing.id, {
      ...existing.payload,
      name: existing.payload.name || name,
      email: existing.payload.email || email,
      role: nextRole,
      status: "active",
      lastSeenAt: new Date().toISOString(),
    });
    return refreshed ?? existing;
  }

  const isFirstMemberEver = all.length === 0;
  return create("team-member", {
    clerkUserId: userId,
    name,
    email,
    role: resolveBootstrapRole(email, isFirstMemberEver),
    status: "active",
    lastSeenAt: new Date().toISOString(),
  });
}

function memberRole(req: Request): Role {
  const member = (req as Request & { member?: Stored }).member;
  return (member?.payload.role as Role | undefined) ?? "member";
}

function requireAdmin(
  req: Request,
  res: Parameters<IRouter["get"]>[1] extends never ? never : any,
): boolean {
  if (memberRole(req) === "member") {
    res.status(403).json({ error: "Admin access required" });
    return false;
  }
  return true;
}

/** Gate for the Superadmin Panel: user-role management and system logs. */
function requireSuperadmin(
  req: Request,
  res: Parameters<IRouter["get"]>[1] extends never ? never : any,
): boolean {
  if (memberRole(req) !== "superadmin") {
    res.status(403).json({ error: "Superadmin access required" });
    return false;
  }
  return true;
}

router.get("/dashboard/summary", async (_req, res): Promise<void> => {
  const entities = await Promise.all([
    records("database"),
    records("database-row"),
    records("duplicate-analysis"),
    records("translation"),
    records("ticket"),
    records("chat-message"),
    records("notice"),
    records("activity"),
  ]);
  const [
    databases,
    rows,
    duplicates,
    translations,
    tickets,
    messages,
    notices,
    activities,
  ] = entities;
  const openTickets = tickets.filter(
    (item) => item.payload.status !== "resolved",
  ).length;
  res.json({
    databaseRows: rows.length,
    databases: databases.length,
    duplicateAnalyses: duplicates.length,
    translations: translations.length,
    openTickets,
    chatMessages: messages.length,
    notices: notices.length,
    activeUsers: (await records("team-member")).length,
    uptimeSeconds: Math.floor((Date.now() - startedAt) / 1000),
    errors: activities.filter((item) => item.payload.category === "error")
      .length,
  });
});

router.get("/activity", async (_req, res): Promise<void> => {
  const items = await records("activity");
  res.json(
    items.slice(0, 18).map((item) => ({
      id: item.id,
      action: String(item.payload.action ?? ""),
      category: String(item.payload.category ?? ""),
      detail: item.payload.detail ?? null,
      createdAt: item.createdAt.toISOString(),
    })),
  );
});

router.get("/databases", async (_req, res): Promise<void> => {
  const [items, rows] = await Promise.all([
    records("database"),
    records("database-row"),
  ]);
  res.json(
    items.map((item) => ({
      ...withDates(item),
      columns: Array.isArray(item.payload.columns) ? item.payload.columns : [],
      rowCount: rows.filter((row) => row.payload.databaseId === item.id).length,
    })),
  );
});

router.post("/databases", async (req, res): Promise<void> => {
  if (!requireAdmin(req, res)) return;
  const parsed = CreateDatabaseBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }
  const item = await create("database", {
    name: parsed.data.name,
    columns: parsed.data.columns ?? ["id"],
  });
  await activity("Database created", "database", parsed.data.name);
  res.status(201).json({
    ...withDates(item),
    columns: parsed.data.columns ?? ["id"],
    rowCount: 0,
  });
});

router.get("/databases/:databaseId", async (req, res): Promise<void> => {
  const parsed = GetDatabaseParams.safeParse({
    databaseId: asId(req.params.databaseId),
  });
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }
  const item = await one("database", parsed.data.databaseId);
  if (!item) {
    res.status(404).json({ error: "Database not found" });
    return;
  }
  const rows = await records("database-row");
  res.json({
    ...withDates(item),
    columns: Array.isArray(item.payload.columns) ? item.payload.columns : [],
    rowCount: rows.filter((row) => row.payload.databaseId === item.id).length,
  });
});

router.patch("/databases/:databaseId", async (req, res): Promise<void> => {
  if (!requireAdmin(req, res)) return;
  const params = UpdateDatabaseParams.safeParse({
    databaseId: asId(req.params.databaseId),
  });
  const body = UpdateDatabaseBody.safeParse(req.body);
  if (!params.success || !body.success) {
    res.status(400).json({ error: "Invalid database update" });
    return;
  }
  const current = await one("database", params.data.databaseId);
  if (!current) {
    res.status(404).json({ error: "Database not found" });
    return;
  }
  const item = await update("database", current.id, {
    ...current.payload,
    ...body.data,
  });
  if (!item) {
    res.status(404).json({ error: "Database not found" });
    return;
  }
  const rows = await records("database-row");
  res.json({
    ...withDates(item),
    columns: Array.isArray(item.payload.columns) ? item.payload.columns : [],
    rowCount: rows.filter((row) => row.payload.databaseId === item.id).length,
  });
});

router.delete("/databases/:databaseId", async (req, res): Promise<void> => {
  if (!requireAdmin(req, res)) return;
  const parsed = DeleteDatabaseParams.safeParse({
    databaseId: asId(req.params.databaseId),
  });
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }
  await remove("database", parsed.data.databaseId);
  const rows = await records("database-row");
  await Promise.all(
    rows
      .filter((row) => row.payload.databaseId === parsed.data.databaseId)
      .map((row) => remove("database-row", row.id)),
  );
  await activity("Database deleted", "database");
  res.sendStatus(204);
});

router.get("/databases/:databaseId/rows", async (req, res): Promise<void> => {
  const parsed = ListDatabaseRowsParams.safeParse({
    databaseId: asId(req.params.databaseId),
  });
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }
  const rows = await records("database-row");
  res.json(
    rows
      .filter((row) => row.payload.databaseId === parsed.data.databaseId)
      .map((row) => ({
        ...withDates(row),
        databaseId: parsed.data.databaseId,
        values: row.payload.values ?? {},
      })),
  );
});

router.post("/databases/:databaseId/rows", async (req, res): Promise<void> => {
  if (!requireAdmin(req, res)) return;
  const params = { databaseId: asId(req.params.databaseId) };
  const parsedParams = ListDatabaseRowsParams.safeParse(params);
  const body = CreateDatabaseRowBody.safeParse(req.body);
  if (!parsedParams.success || !body.success) {
    res.status(400).json({ error: "Invalid row" });
    return;
  }
  const item = await create("database-row", {
    databaseId: parsedParams.data.databaseId,
    values: body.data.values,
  });
  await activity("Row added", "database");
  res.status(201).json({
    ...withDates(item),
    databaseId: parsedParams.data.databaseId,
    values: body.data.values,
  });
});

router.patch(
  "/databases/:databaseId/rows/:rowId",
  async (req, res): Promise<void> => {
    if (!requireAdmin(req, res)) return;
    const params = CreateDatabaseRowBody.safeParse(req.body);
    const rowId = Number(req.params.rowId);
    if (!params.success || Number.isNaN(rowId)) {
      res.status(400).json({ error: "Invalid row" });
      return;
    }
    const current = await one("database-row", rowId);
    if (!current) {
      res.status(404).json({ error: "Row not found" });
      return;
    }
    const item = await update("database-row", rowId, {
      ...current.payload,
      values: params.data.values,
    });
    if (!item) {
      res.status(404).json({ error: "Row not found" });
      return;
    }
    await activity("Row updated", "database");
    res.json({
      ...withDates(item),
      databaseId: item.payload.databaseId,
      values: item.payload.values ?? {},
    });
  },
);

router.delete(
  "/databases/:databaseId/rows/:rowId",
  async (req, res): Promise<void> => {
    if (!requireAdmin(req, res)) return;
    const databaseId = Number(req.params.databaseId);
    const rowId = Number(req.params.rowId);
    if (Number.isNaN(databaseId) || Number.isNaN(rowId)) {
      res.status(400).json({ error: "Invalid row" });
      return;
    }
    await remove("database-row", rowId);
    await activity("Row deleted", "database");
    res.sendStatus(204);
  },
);

router.get("/duplicate-analyses", async (_req, res): Promise<void> => {
  const items = await records("duplicate-analysis");
  res.json(items.map((item) => withDates(item)));
});

router.post("/duplicate-analyses", async (req, res): Promise<void> => {
  if (!requireAdmin(req, res)) return;
  const parsed = CreateDuplicateAnalysisBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }
  const counts = new Map<string, { count: number; ids: string[] }>();
  for (const row of parsed.data.rows) {
    const value = String(row[parsed.data.idColumn] ?? "").trim();
    if (!value) continue;
    const entry = counts.get(value) ?? { count: 0, ids: [] };
    entry.count += 1;
    if (entry.ids.length < 5) entry.ids.push(value);
    counts.set(value, entry);
  }
  const patterns = Array.from(counts.entries())
    .filter(([, value]) => value.count > 1)
    .sort((a, b) => b[1].count - a[1].count)
    .slice(0, 100)
    .map(([pattern, value]) => ({
      pattern,
      count: value.count,
      duplicateCount: value.count - 1,
      sampleIds: value.ids,
    }));
  const duplicateRows = patterns.reduce(
    (sum, pattern) => sum + pattern.duplicateCount,
    0,
  );
  const item = await create("duplicate-analysis", {
    filename: parsed.data.filename,
    idColumn: parsed.data.idColumn,
    totalRows: parsed.data.rows.length,
    duplicateRows,
    uniqueRows: parsed.data.rows.length - duplicateRows,
    patterns,
  });
  await activity(
    "Duplicate analysis completed",
    "duplicates",
    parsed.data.filename,
  );
  res.status(201).json(withDates(item));
});

router.get(
  "/duplicate-analyses/:analysisId",
  async (req, res): Promise<void> => {
    const parsed = GetDuplicateAnalysisParams.safeParse({
      analysisId: asId(req.params.analysisId),
    });
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.message });
      return;
    }
    const item = await one("duplicate-analysis", parsed.data.analysisId);
    if (!item) {
      res.status(404).json({ error: "Analysis not found" });
      return;
    }
    res.json(withDates(item));
  },
);

router.post("/translations", async (req, res): Promise<void> => {
  const parsed = TranslateTextBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }
  const from = parsed.data.autoDetect
    ? "autodetect"
    : (parsed.data.fromLanguage ?? "en");
  const url = new URL("https://api.mymemory.translated.net/get");
  url.searchParams.set("q", parsed.data.text);
  url.searchParams.set("langpair", `${from}|${parsed.data.toLanguage}`);
  const response = await fetch(url);
  if (!response.ok) {
    res.status(502).json({ error: "Translation provider unavailable" });
    return;
  }
  const data = (await response.json()) as {
    responseData?: { translatedText?: string };
  };
  const translatedText = data.responseData?.translatedText;
  if (!translatedText) {
    res
      .status(502)
      .json({ error: "Translation provider returned no translation" });
    return;
  }
  const item = await create("translation", {
    sourceText: parsed.data.text,
    translatedText,
    fromLanguage: parsed.data.autoDetect
      ? "auto"
      : (parsed.data.fromLanguage ?? "en"),
    toLanguage: parsed.data.toLanguage,
    provider: "MyMemory",
  });
  await activity(
    "Text translated",
    "translator",
    `${from} to ${parsed.data.toLanguage}`,
  );
  res.json(withDates(item));
});

const OPS_SLA_TARGETS = {
  critical: { responseMinutes: 15, resolutionMinutes: 240 },
  high: { responseMinutes: 30, resolutionMinutes: 480 },
  medium: { responseMinutes: 120, resolutionMinutes: 1440 },
  low: { responseMinutes: 240, resolutionMinutes: 4320 },
} as const;

const OPS_PRIORITIES = ["critical", "high", "medium", "low"] as const;
type OpsPriority = (typeof OPS_PRIORITIES)[number];

function opsPriority(value: unknown): OpsPriority {
  const normalized = String(value ?? "medium").toLowerCase();
  return (OPS_PRIORITIES as readonly string[]).includes(normalized)
    ? (normalized as OpsPriority)
    : "medium";
}

function opsStatus(value: unknown, fallback = "open") {
  const normalized = String(value ?? fallback)
    .toLowerCase()
    .replaceAll(" ", "-");
  return normalized || fallback;
}

function minutesBetween(a: Date, b: Date) {
  return Math.max(0, (b.getTime() - a.getTime()) / 60000);
}

function opsSlaState(
  elapsedMinutes: number | null,
  targetMinutes: number,
  complete: boolean,
) {
  if (complete)
    return elapsedMinutes != null && elapsedMinutes <= targetMinutes
      ? "met"
      : "breached";
  if (elapsedMinutes == null) return "pending";
  if (elapsedMinutes >= targetMinutes) return "breached";
  if (elapsedMinutes >= targetMinutes * 0.75) return "at-risk";
  return "on-track";
}

async function evaluateOpsAutomation() {
  const now = new Date();
  const incidents = await records("ops-incident");
  const alerts = await records("ops-alert");

  for (const incident of incidents) {
    const status = opsStatus(incident.payload.status, "open");
    if (["resolved", "closed", "cancelled"].includes(status)) continue;
    const priority = opsPriority(incident.payload.priority);
    const target = OPS_SLA_TARGETS[priority];
    const startedAt = new Date(
      String(incident.payload.startedAt ?? incident.createdAt.toISOString()),
    );
    if (Number.isNaN(startedAt.getTime())) continue;
    const elapsed = minutesBetween(startedAt, now);
    const state = opsSlaState(elapsed, target.resolutionMinutes, false);
    if (state !== "breached") continue;

    const existing = alerts.find(
      (a) =>
        Number(a.payload.incidentId ?? 0) === incident.id &&
        String(a.payload.kind ?? "") === "sla-breach" &&
        !["resolved", "dismissed"].includes(opsStatus(a.payload.status)),
    );
    if (!existing) {
      await create("ops-alert", {
        incidentId: incident.id,
        kind: "sla-breach",
        severity: "critical",
        title: `SLA breached: ${String(incident.payload.title ?? `Incident #${incident.id}`)}`,
        status: "new",
        createdAt: now.toISOString(),
      });
      await activity(
        "Operations SLA breached",
        "operations",
        `Incident #${incident.id} · ${String(incident.payload.ownerName ?? "Unassigned")}`,
      );
    }
  }
}

router.get("/reports/operations", async (req, res): Promise<void> => {
  if (!requireAdmin(req, res)) return;
  await evaluateOpsAutomation();

  const period = String(req.query.period ?? "daily");
  const days = period === "monthly" ? 30 : period === "weekly" ? 7 : 1;
  const now = Date.now();
  const fromDate = new Date(now - days * 24 * 60 * 60 * 1000);
  const [tickets, replies, incidents, alerts, handovers] = await Promise.all([
    records("ticket"),
    records("ticket-reply"),
    records("ops-incident"),
    records("ops-alert"),
    records("ops-handover"),
  ]);

  const replyMap = new Map<number, Stored[]>();
  for (const reply of replies) {
    const ticketId = Number(reply.payload.ticketId ?? 0);
    if (!ticketId) continue;
    const list = replyMap.get(ticketId) ?? [];
    list.push(reply);
    replyMap.set(ticketId, list);
  }

  const detail = tickets
    .filter(
      (item) =>
        item.createdAt.getTime() >= fromDate.getTime() ||
        opsStatus(item.payload.status) !== "resolved",
    )
    .map((item) => {
      const priority = opsPriority(item.payload.priority);
      const status = opsStatus(item.payload.status);
      const target = OPS_SLA_TARGETS[priority];
      const itemReplies = (replyMap.get(item.id) ?? []).sort(
        (a, b) => a.createdAt.getTime() - b.createdAt.getTime(),
      );
      const firstReply = itemReplies[0];
      const firstReplyAt = firstReply
        ? String(
            firstReply.payload.sentAt ?? firstReply.createdAt.toISOString(),
          )
        : null;
      const responseMinutes = firstReplyAt
        ? minutesBetween(item.createdAt, new Date(firstReplyAt))
        : null;
      const resolved = status === "resolved";
      const resolutionMinutes = resolved
        ? minutesBetween(item.createdAt, item.updatedAt)
        : minutesBetween(item.createdAt, new Date(now));
      return {
        id: item.id,
        subject: String(item.payload.subject ?? "Untitled ticket"),
        sender: String(item.payload.sender ?? ""),
        status,
        priority,
        assignedTo:
          item.payload.assignedTo == null
            ? null
            : Number(item.payload.assignedTo),
        assignedName:
          item.payload.assignedName == null
            ? null
            : String(item.payload.assignedName),
        createdAt: item.createdAt.toISOString(),
        updatedAt: item.updatedAt.toISOString(),
        firstReplyAt,
        responseMinutes,
        resolutionMinutes,
        responseTargetMinutes: target.responseMinutes,
        resolutionTargetMinutes: target.resolutionMinutes,
        responseRemainingMinutes: Math.max(
          0,
          target.responseMinutes -
            (responseMinutes ?? minutesBetween(item.createdAt, new Date(now))),
        ),
        resolutionRemainingMinutes: Math.max(
          0,
          target.resolutionMinutes - resolutionMinutes,
        ),
        responseSla: opsSlaState(
          responseMinutes,
          target.responseMinutes,
          Boolean(firstReplyAt),
        ),
        resolutionSla: opsSlaState(
          resolutionMinutes,
          target.resolutionMinutes,
          resolved,
        ),
      };
    });

  const incidentRows = incidents.map((item) => {
    const priority = opsPriority(item.payload.priority);
    const status = opsStatus(item.payload.status);
    const target = OPS_SLA_TARGETS[priority];
    const startedAt = new Date(
      String(item.payload.startedAt ?? item.createdAt.toISOString()),
    );
    const completed = ["resolved", "closed", "cancelled"].includes(status);
    const elapsed = minutesBetween(
      startedAt,
      completed ? item.updatedAt : new Date(now),
    );
    return {
      id: item.id,
      title: String(item.payload.title ?? `Incident #${item.id}`),
      severity: String(item.payload.severity ?? priority),
      priority,
      status,
      ownerName: String(item.payload.ownerName ?? "Unassigned"),
      startedAt: startedAt.toISOString(),
      elapsedMinutes: elapsed,
      slaState: opsSlaState(elapsed, target.resolutionMinutes, completed),
      remainingMinutes: Math.max(0, target.resolutionMinutes - elapsed),
      source: String(item.payload.source ?? "manual"),
    };
  });

  const workloadMap = new Map<
    string,
    {
      owner: string;
      open: number;
      inProgress: number;
      resolved: number;
      incidents: number;
      total: number;
    }
  >();
  for (const t of detail) {
    const owner = t.assignedName || "Unassigned";
    const row = workloadMap.get(owner) ?? {
      owner,
      open: 0,
      inProgress: 0,
      resolved: 0,
      incidents: 0,
      total: 0,
    };
    row.total += 1;
    if (t.status === "open") row.open += 1;
    if (t.status === "in-progress") row.inProgress += 1;
    if (t.status === "resolved") row.resolved += 1;
    workloadMap.set(owner, row);
  }
  for (const i of incidentRows) {
    const row = workloadMap.get(i.ownerName) ?? {
      owner: i.ownerName,
      open: 0,
      inProgress: 0,
      resolved: 0,
      incidents: 0,
      total: 0,
    };
    row.incidents += 1;
    workloadMap.set(i.ownerName, row);
  }

  const open = detail.filter((t) => t.status === "open").length;
  const inProgress = detail.filter((t) => t.status === "in-progress").length;
  const resolved = detail.filter((t) => t.status === "resolved").length;
  const unassigned = detail.filter((t) => !t.assignedName).length;
  const slaBreaches =
    detail.filter(
      (t) => t.responseSla === "breached" || t.resolutionSla === "breached",
    ).length + incidentRows.filter((i) => i.slaState === "breached").length;
  const slaAtRisk =
    detail.filter(
      (t) => t.responseSla === "at-risk" || t.resolutionSla === "at-risk",
    ).length + incidentRows.filter((i) => i.slaState === "at-risk").length;
  const responseComplete = detail.filter((t) => t.responseMinutes != null);
  const responseCompliancePct = responseComplete.length
    ? Math.round(
        (responseComplete.filter((t) => t.responseSla === "met").length /
          responseComplete.length) *
          100,
      )
    : 100;
  const resolvedTickets = detail.filter((t) => t.status === "resolved");
  const resolutionCompliancePct = resolvedTickets.length
    ? Math.round(
        (resolvedTickets.filter((t) => t.resolutionSla === "met").length /
          resolvedTickets.length) *
          100,
      )
    : 100;
  const criticalIncidents = incidentRows.filter(
    (i) =>
      i.severity === "critical" &&
      !["resolved", "closed", "cancelled"].includes(i.status),
  ).length;
  const overdue = detail.filter(
    (t) => t.status !== "resolved" && t.resolutionSla === "breached",
  ).length;
  const activeAlerts = alerts
    .filter(
      (a) => !["resolved", "dismissed"].includes(opsStatus(a.payload.status)),
    )
    .map(withDates);

  res.json({
    generatedAt: new Date().toISOString(),
    period: { from: fromDate.toISOString(), to: new Date(now).toISOString() },
    targets: OPS_SLA_TARGETS,
    summary: {
      total: detail.length,
      open,
      inProgress,
      resolved,
      unassigned,
      slaBreaches,
      slaAtRisk,
      criticalIncidents,
      overdue,
      activeAlerts: activeAlerts.length,
      activeIncidents: incidentRows.filter(
        (i) => !["resolved", "closed", "cancelled"].includes(i.status),
      ).length,
      responseCompliancePct,
      resolutionCompliancePct,
    },
    workload: Array.from(workloadMap.values()).sort(
      (a, b) => b.total - a.total,
    ),
    tickets: detail.sort(
      (a, b) => Date.parse(a.createdAt) - Date.parse(b.createdAt),
    ),
    incidents: incidentRows,
    alerts: activeAlerts,
    handovers: handovers.slice(0, 10).map(withDates),
  });
});

router.post("/reports/operations/email", async (req, res): Promise<void> => {
  if (!requireAdmin(req, res)) return;
  const to = String(req.body?.to ?? "").trim();
  const subject = String(req.body?.subject ?? "Operations & SLA Report").trim();
  const html = String(req.body?.html ?? "");
  const text = String(req.body?.text ?? "");
  if (!to || !html || !text) {
    res
      .status(400)
      .json({ error: "Recipient and report content are required." });
    return;
  }
  const result = await sendOperationsReportEmail({ to, subject, html, text });
  if (!result.ok) {
    res
      .status(200)
      .json({ ok: false, emailSent: false, emailError: result.message });
    return;
  }
  res.json({ message: result.message });
});

router.get("/operations/incidents", async (req, res): Promise<void> => {
  if (!requireAdmin(req, res)) return;
  await evaluateOpsAutomation();
  const items = await records("ops-incident");
  res.json(items.map(withDates));
});

router.post("/operations/incidents", async (req, res): Promise<void> => {
  if (!requireAdmin(req, res)) return;
  const title = String(req.body?.title ?? "").trim();
  if (!title) {
    res.status(400).json({ error: "Incident title is required." });
    return;
  }
  const priority = opsPriority(req.body?.priority);
  const severity = String(req.body?.severity ?? priority);
  const member = (req as Request & { member?: Stored }).member;
  const ownerId = req.body?.ownerId == null ? null : Number(req.body.ownerId);
  const ownerName = String(req.body?.ownerName ?? "Unassigned");
  const item = await create("ops-incident", {
    title,
    description: String(req.body?.description ?? ""),
    priority,
    severity,
    status: "open",
    ownerId,
    ownerName,
    source: String(req.body?.source ?? "manual"),
    startedAt: new Date().toISOString(),
    acknowledgedAt: null,
    mitigatedAt: null,
    resolvedAt: null,
    createdBy: Number(member?.id ?? 0),
    createdByName: String(member?.payload.name ?? "Operator"),
  });
  if (["critical", "high"].includes(severity.toLowerCase())) {
    await create("ops-alert", {
      incidentId: item.id,
      kind: "incident-created",
      severity,
      title: `New ${severity} incident: ${title}`,
      status: "new",
      createdAt: new Date().toISOString(),
    });
  }
  await activity(
    "Operations incident created",
    "operations",
    `#${item.id} · ${title}`,
  );
  res.status(201).json(withDates(item));
});

router.patch(
  "/operations/incidents/:incidentId",
  async (req, res): Promise<void> => {
    if (!requireAdmin(req, res)) return;
    const id = asId(req.params.incidentId);
    const current = await one("ops-incident", id);
    if (!current) {
      res.status(404).json({ error: "Incident not found." });
      return;
    }
    const member = (req as Request & { member?: Stored }).member;
    const nextStatus =
      req.body?.status == null
        ? opsStatus(current.payload.status)
        : opsStatus(req.body.status);
    const now = new Date().toISOString();
    const patch: Payload = { ...current.payload };
    for (const key of [
      "title",
      "description",
      "source",
      "ownerName",
      "severity",
    ]) {
      if (req.body?.[key] !== undefined) patch[key] = String(req.body[key]);
    }
    if (req.body?.ownerId !== undefined)
      patch.ownerId =
        req.body.ownerId == null ? null : Number(req.body.ownerId);
    if (req.body?.priority !== undefined)
      patch.priority = opsPriority(req.body.priority);
    if (req.body?.status !== undefined) patch.status = nextStatus;
    if (nextStatus === "acknowledged" && !patch.acknowledgedAt)
      patch.acknowledgedAt = now;
    if (nextStatus === "investigating" && !patch.acknowledgedAt)
      patch.acknowledgedAt = now;
    if (nextStatus === "mitigated" && !patch.mitigatedAt)
      patch.mitigatedAt = now;
    if (["resolved", "closed"].includes(nextStatus) && !patch.resolvedAt)
      patch.resolvedAt = now;
    patch.lastChangedBy = Number(member?.id ?? 0);
    patch.lastChangedByName = String(member?.payload.name ?? "Operator");
    const item = await update("ops-incident", id, patch);
    await activity(
      "Operations incident updated",
      "operations",
      `#${id} → ${nextStatus}`,
    );
    res.json(withDates(item!));
  },
);

router.get("/operations/alerts", async (req, res): Promise<void> => {
  if (!requireAdmin(req, res)) return;
  await evaluateOpsAutomation();
  const items = await records("ops-alert");
  res.json(items.map(withDates));
});

router.patch("/operations/alerts/:alertId", async (req, res): Promise<void> => {
  if (!requireAdmin(req, res)) return;
  const id = asId(req.params.alertId);
  const current = await one("ops-alert", id);
  if (!current) {
    res.status(404).json({ error: "Alert not found." });
    return;
  }
  const member = (req as Request & { member?: Stored }).member;
  const status = opsStatus(
    req.body?.status,
    String(current.payload.status ?? "new"),
  );
  const patch: Payload = { ...current.payload, status };
  if (status === "acknowledged" && !patch.acknowledgedAt) {
    patch.acknowledgedAt = new Date().toISOString();
    patch.acknowledgedBy = Number(member?.id ?? 0);
    patch.acknowledgedByName = String(member?.payload.name ?? "Operator");
  }
  if (["resolved", "dismissed"].includes(status))
    patch.resolvedAt = new Date().toISOString();
  const item = await update("ops-alert", id, patch);
  await activity(
    "Operations alert updated",
    "operations",
    `#${id} → ${status}`,
  );
  res.json(withDates(item!));
});

router.get("/operations/handovers", async (req, res): Promise<void> => {
  if (!requireAdmin(req, res)) return;
  const items = await records("ops-handover");
  res.json(items.map(withDates));
});

router.post("/operations/handovers", async (req, res): Promise<void> => {
  if (!requireAdmin(req, res)) return;
  const member = (req as Request & { member?: Stored }).member;
  const item = await create("ops-handover", {
    shift: String(req.body?.shift ?? "Current shift"),
    summary: String(req.body?.summary ?? ""),
    openIncidents: Number(req.body?.openIncidents ?? 0),
    slaRisks: Number(req.body?.slaRisks ?? 0),
    breaches: Number(req.body?.breaches ?? 0),
    createdBy: Number(member?.id ?? 0),
    createdByName: String(member?.payload.name ?? "Operator"),
    createdAt: new Date().toISOString(),
  });
  await activity(
    "NOC shift handover created",
    "operations",
    String(req.body?.shift ?? "Current shift"),
  );
  res.status(201).json(withDates(item));
});

router.get("/support/tickets", async (_req, res): Promise<void> => {
  const items = await records("ticket");
  // Historical tickets must keep their existing references. Do not generate
  // a new DTI just because a legacy record has no recent reference.
  res.json(items.map((item) => withDates(item)));
});

router.post("/support/tickets", async (req, res): Promise<void> => {
  if (!requireAdmin(req, res)) return;
  const parsed = CreateTicketBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }
  const dtReference = await generateTicketReference("incoming");
  const item = await create("ticket", {
    sender: parsed.data.sender,
    subject: parsed.data.subject,
    body: parsed.data.body,
    status: "open",
    priority: parsed.data.priority ?? "medium",
    assignedTo: null,
    assignedName: null,
    source: "manual",
    direction: "incoming",
    dtType: "DTI",
    dtReference,
    dttNumber: dtReference,
    dtiNumber: await issueTimestampRef("DTI"),
  });
  await activity("Support ticket created", "tickets", parsed.data.subject);
  await create("ticket-activity", {
    ticketId: item.id,
    timestamp: new Date().toISOString(),
    actorId: (req as Request & { member?: Stored }).member?.id ?? null,
    actorName: String(
      (req as Request & { member?: Stored }).member?.payload.name ?? "Operator",
    ),
    actorRole: String(
      (req as Request & { member?: Stored }).member?.payload.role ?? "member",
    ),
    action: "Ticket created",
  });
  res.status(201).json(withDates(item));
});

router.patch("/support/tickets/:ticketId", async (req, res): Promise<void> => {
  if (!requireAdmin(req, res)) return;
  const params = UpdateTicketParams.safeParse({
    ticketId: asId(req.params.ticketId),
  });
  const body = UpdateTicketBody.safeParse(req.body);
  if (!params.success || !body.success) {
    res.status(400).json({ error: "Invalid ticket update" });
    return;
  }
  const current = await one("ticket", params.data.ticketId);
  if (!current) {
    res.status(404).json({ error: "Ticket not found" });
    return;
  }
  const item = await update("ticket", current.id, {
    ...current.payload,
    ...body.data,
  });
  if (!item) {
    res.status(404).json({ error: "Ticket not found" });
    return;
  }
  await activity("Support ticket updated", "tickets");
  res.json(withDates(item));
});

router.delete("/support/tickets/:ticketId", async (req, res): Promise<void> => {
  if (!requireAdmin(req, res)) {
    return;
  }
  const ticketId = asId(req.params.ticketId);
  if (!ticketId) {
    res.status(400).json({ error: "Invalid ticket ID" });
    return;
  }
  const current = await one("ticket", ticketId);
  if (!current) {
    res.status(404).json({ error: "Ticket not found" });
    return;
  }
  await remove("ticket", ticketId);
  const replies = await records("ticket-reply");
  for (const reply of replies) {
    if (reply.payload.ticketId === ticketId) {
      await remove("ticket-reply", reply.id);
    }
  }
  for (const att of await records("ticket-attachment")) {
    if (Number(att.payload.ticketId) === ticketId) await remove("ticket-attachment", att.id);
  }
  publish({ type: "tickets-changed", reason: "ticket-deleted" });
  await activity(
    "Support ticket deleted",
    "tickets",
    String(current.payload.subject ?? ""),
  );
  res.status(204).end();
});

router.get(
  "/support/tickets/:ticketId/replies",
  async (req, res): Promise<void> => {
    const parsed = ListTicketRepliesParams.safeParse({
      ticketId: asId(req.params.ticketId),
    });
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.message });
      return;
    }
    const items = await records("ticket-reply");
    res.json(
      items
        .filter((item) => item.payload.ticketId === parsed.data.ticketId)
        .map((item) => withDates(item)),
    );
  },
);

router.post(
  "/support/tickets/:ticketId/replies",
  async (req, res): Promise<void> => {
    if (!requireAdmin(req, res)) return;
    const params = SendTicketReplyParams.safeParse({
      ticketId: asId(req.params.ticketId),
    });
    const body = SendTicketReplyBody.safeParse(req.body);
    if (!params.success || !body.success) {
      res.status(400).json({ error: "Invalid reply" });
      return;
    }
    const ticket = await one("ticket", params.data.ticketId);
    if (!ticket) {
      res.status(404).json({ error: "Ticket not found" });
      return;
    }
    const member = (req as Request & { member?: Stored }).member;
    // Every reply gets its own DTO (date+time) number and repeats the ticket's
    // SAME DTI (date+time of the incoming mail) and DTT.
    const nums = await ensureTicketNumbers(ticket);
    const dtiReference = nums.dti;
    const dttReference = nums.dtt || String(ticket.payload.dtReference ?? "").trim();
    const dtoEnabled = ticket.payload.dtoTagEnabled !== false;
    const dtoReference = dtoEnabled ? await issueTimestampRef("DTO") : "";
    // A reply sent while a customer follow-up is still unanswered is a
    // follow-up reply and is kept in its own section of the register.
    const pendingFollowUps = (await records("ticket-followup")).filter(
      (f) => Number(f.payload.ticketId) === ticket.id && !f.payload.answeredAt,
    );
    const replyKind = pendingFollowUps.length ? "followup-reply" : "reply";
    const rawHtml0 = body.data.html ?? "";
    const requestedSubject = body.data.subject?.trim();
    const taggedSubject = outboundSubject(
      dttReference || dtoReference,
      requestedSubject ||
        String(
          ticket.payload.originalSubject ??
            ticket.payload.subject ??
            "Support request",
        ),
      dtoEnabled,
    );
    const chatLink = buildChatLink(ticket.id, req);
    const outgoingText = `${dtoEnabled
      ? `${body.data.body}${outboundFooter({ dtt: dttReference, dti: dtiReference, dto: dtoReference })}`
      : body.data.body}${chatButtonText(chatLink)}`;
    const htmlExtras = `${chatButtonHtml(chatLink)}${dtoEnabled ? outboundHtmlFooter({ dtt: dttReference, dti: dtiReference, dto: dtoReference }) : ""}`;
    const htmlParts = !rawHtml0
      ? rawHtml0
      : /<\/body>/i.test(rawHtml0)
        ? rawHtml0.replace(/<\/body>/i, `${htmlExtras}</body>`)
        : `${rawHtml0}${htmlExtras}`;
    // Gmail-mobile look: one centred, left-aligned 640px column on every screen.
    const rawHtml =
      htmlParts && !/^\s*<(!doctype|html)/i.test(htmlParts)
        ? `<div style="max-width:640px;margin:0 auto;text-align:left;font-family:Arial,sans-serif;font-size:14px;line-height:22px;color:#202124;word-break:break-word">${htmlParts}</div>`
        : htmlParts;
    const recipientCandidates = [
      ticket.payload.replyTo,
      ticket.payload.customerEmail,
      ticket.payload.email,
      ticket.payload.from,
      ticket.payload.sender,
    ];

    const recipient =
      recipientCandidates
        .map((value) => normalizeRecipientAddress(value))
        .find(Boolean) ?? "";

    if (!recipient) {
      res.status(400).json({
        error:
          "No valid customer email address is stored on this ticket. " +
          "The incoming email sender/reply-to address could not be detected.",
      });
      return;
    }

    // Gmail/Outlook thread by headers AND a matching base subject, so the wire
    // subject is the customer's own subject ("Re: …"); the DTT/DTI/DTO live in
    // the message footer and are still matched on the way back in.
    const threadReplies = (await records("ticket-reply"))
      .filter((r) => Number(r.payload.ticketId) === ticket.id)
      .map((r) => r.payload);
    const thread = buildThreadHeaders(ticket.payload, threadReplies);
    const wireSubject = requestedSubject
      ? cleanSubject(requestedSubject)
      : cleanSubject(
          String(ticket.payload.originalSubject ?? ticket.payload.subject ?? ""),
        );
    const result = await sendSupportEmailReply({
      to: recipient,
      replyTo: recipient,
      subject: wireSubject,
      body: outgoingText,
      html: rawHtml || null,
      messageId: ticket.payload.messageId as string | null | undefined,
      inReplyTo: thread.inReplyTo,
      references: thread.references,
    });
    const item = await create("ticket-reply", {
      ticketId: params.data.ticketId,
      body: body.data.body,
      subject: taggedSubject,
      dtoReference: dtoReference || null,
      dtoNumber: dtoReference || null,
      dtiReference: dtiReference || null,
      dttReference: dttReference || null,
      replyKind,
      senderName: String(member?.payload.name ?? "Operator"),
      senderEmail: member?.payload.email ?? null,
      senderRole: String(member?.payload.role ?? "member"),
      sentAt: new Date().toISOString(),
      deliveryStatus: result.ok ? "sent" : "failed",
      deliveryMessage: result.message,
      messageId: result.messageId ?? null,
    });
    await recordRegisterRow({
      key: `DTO:${item.id}`,
      kind: replyKind === "followup-reply" ? "FOLLOW_UP_REPLY" : "DTO",
      ticketId: ticket.id,
      dtiNumber: dtiReference || null,
      dttNumber: dttReference || null,
      dtoNumber: dtoReference || null,
      occurredAt: new Date().toISOString(),
      actorName: String(member?.payload.name ?? "Operator"),
      actorEmail: member?.payload.email ? String(member.payload.email) : null,
      subject: taggedSubject,
      replyId: item.id,
      deliveryStatus: result.ok ? "sent" : "failed",
    });
    if (result.ok) {
      const answeredAt = new Date().toISOString();
      for (const f of pendingFollowUps) {
        await update("ticket-followup", f.id, {
          ...f.payload,
          answeredAt,
          answeredBy: String(member?.payload.name ?? "Operator"),
          answeredByReplyId: item.id,
          answeredDto: dtoReference || null,
        });
      }
    }
    await logThread({
      ticketId: ticket.id,
      dtReference: dtiReference || null,
      kind: "reply",
      direction: "outgoing",
      subject: taggedSubject,
      from: member?.payload.email ? String(member.payload.email) : null,
      to: recipient,
      body: outgoingText,
      messageId: result.messageId ?? null,
      deliveryStatus: result.ok ? "sent" : "failed",
      actorName: String(member?.payload.name ?? "Operator"),
    });
    if (result.ok && dtoReference) {
      const existing = Array.isArray(ticket.payload.linkedDtos)
        ? ticket.payload.linkedDtos.map(String)
        : ticket.payload.linkedDto
          ? [String(ticket.payload.linkedDto)]
          : [];
      await update("ticket", ticket.id, {
        ...ticket.payload,
        linkedDto: dtoReference,
        linkedDtos: Array.from(new Set([...existing, dtoReference])),
        lastAction: `Reply sent as ${dtoReference}`,
        lastActionAt: new Date().toISOString(),
      });
    }
    if (result.ok) {
      await activity(
        "Ticket reply sent",
        "tickets",
        String(ticket.payload.subject ?? ""),
      );
      await create("ticket-activity", {
        ticketId: ticket.id,
        timestamp: new Date().toISOString(),
        actorId: member?.id ?? null,
        actorName: String(member?.payload.name ?? "Operator"),
        actorEmail: member?.payload.email ?? null,
        actorRole: String(member?.payload.role ?? "member"),
        action: "Customer/vendor reply sent",
        newValue: result.message,
      });
      publish({ type: "tickets-changed", reason: "reply" });
      res.status(201).json(withDates(item));
    } else {
      await activity("Ticket reply failed", "tickets", result.message);
      await create("ticket-activity", {
        ticketId: ticket.id,
        timestamp: new Date().toISOString(),
        actorId: member?.id ?? null,
        actorName: String(member?.payload.name ?? "Operator"),
        actorEmail: member?.payload.email ?? null,
        actorRole: String(member?.payload.role ?? "member"),
        action: "Customer/vendor reply failed",
        newValue: result.message,
      });
      res
        .status(200)
        .json({
          ...withDates(item),
          emailSent: false,
          emailError: result.message,
        });
    }
  },
);

router.post("/support/ticket-ids/dti", async (req, res): Promise<void> => {
  if (!requireAdmin(req, res)) return;
  const dtReference = await generateTicketReference("incoming");
  const item = await create("ticket", {
    sender: String(req.body?.sender ?? ""),
    subject: String(req.body?.subject ?? "Incoming NOC ticket"),
    body: String(req.body?.body ?? ""),
    status: "open",
    priority: String(req.body?.priority ?? "medium"),
    source: "noc-generator",
    direction: "incoming",
    dtType: "DTI",
    dtReference,
    dttNumber: dtReference,
    dtiNumber: await issueTimestampRef("DTI"),
    agent: String(req.body?.agent ?? ""),
  });
  await activity("DTI generated", "tickets", dtReference);
  await create("ticket-activity", {
    ticketId: item.id,
    timestamp: new Date().toISOString(),
    actorId: (req as Request & { member?: Stored }).member?.id ?? null,
    actorName: String(
      (req as Request & { member?: Stored }).member?.payload.name ?? "Operator",
    ),
    actorRole: String(
      (req as Request & { member?: Stored }).member?.payload.role ?? "member",
    ),
    action: "DTI generated",
    newValue: dtReference,
  });
  res.status(201).json(withDates(item));
});

router.post("/support/ticket-ids/dto", async (req, res): Promise<void> => {
  if (!requireAdmin(req, res)) return;

  const reason = String(req.body?.reason ?? "Other");
  const linkedDti = String(req.body?.linkedDti ?? "").trim();
  const subject = String(req.body?.subject ?? "Outgoing NOC ticket").trim();
  const body = String(req.body?.body ?? "").trim();
  const agent = String(req.body?.agent ?? "").trim();

  if (
    reason === "Incoming Customer Ticket" &&
    !(/^DTT-\d{6}$/.test(linkedDti) || /^DTI\d{10,14}$/.test(linkedDti))
  ) {
    res.status(400).json({ error: "A valid linked incoming DTI is required." });
    return;
  }

  let linkedTicket: Stored | undefined;

  if (linkedDti) {
    linkedTicket = (await records("ticket")).find(
      (item) =>
        String(item.payload.dtReference ?? "") === linkedDti &&
        item.payload.dtType === "DTI",
    );

    if (!linkedTicket) {
      res.status(400).json({
        error: "Linked DTI was not found in the Ticket Register.",
      });
      return;
    }
  }

  const dtReference = await generateTicketReference("outgoing");

  const recipientCandidates = [
    linkedTicket?.payload.replyTo,
    linkedTicket?.payload.customerEmail,
    linkedTicket?.payload.email,
    linkedTicket?.payload.from,
    linkedTicket?.payload.sender,
  ]
    .map((value) => String(value ?? "").trim())
    .filter(Boolean);

  const recipient =
    recipientCandidates
      .map((value) => {
        const match = value.match(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i);
        return match?.[0]?.trim().toLowerCase() ?? "";
      })
      .find(Boolean) ?? "";

  if (reason === "Incoming Customer Ticket" && !recipient) {
    res.status(400).json({
      error:
        `Linked DTI ${linkedDti} does not contain a valid customer email address. ` +
        "Only incoming DTI records with a customer email can be used for DTO sending.",
    });
    return;
  }

  const emailSubject = `[${dtReference}] ${subject}`;

  const emailResult = linkedTicket
    ? await sendSupportEmailReply({
        to: recipient,
        replyTo: recipient,
        subject: emailSubject,
        body:
          body ||
          `Dear Customer,

Your support request has been processed under outgoing ticket reference ${dtReference}.

Regards,
${agent || "Support Team"}`,
        messageId: linkedTicket.payload.messageId as string | null | undefined,
      })
    : {
        ok: false,
        message:
          "DTO was created without a linked DTI, so no customer recipient is available.",
      };

  const item = await create("ticket", {
    sender: recipient,
    subject,
    body:
      body ||
      `Outgoing ticket ${dtReference}${linkedDti ? ` linked to ${linkedDti}` : ""}.`,
    status: "open",
    priority: String(req.body?.priority ?? "medium"),
    source: "noc-generator",
    direction: "outgoing",
    dtType: "DTO",
    dtReference,
    dtoNumber: await issueTimestampRef("DTO"),
    reason,
    linkedDti: linkedDti || null,
    agent,
    customerEmail: recipient || null,
    replyTo: recipient || null,
    deliveryStatus: emailResult.ok ? "sent" : "failed",
    deliveryMessage: emailResult.message,
    messageId: emailResult.ok ? (emailResult.messageId ?? null) : null,
  });

  if (linkedDti && linkedTicket) {
    const existingDtos = Array.isArray(linkedTicket.payload.linkedDtos)
      ? linkedTicket.payload.linkedDtos.map(String).filter(Boolean)
      : linkedTicket.payload.linkedDto
        ? [String(linkedTicket.payload.linkedDto)]
        : [];
    const linkedDtos = Array.from(new Set([...existingDtos, dtReference]));
    await update("ticket", linkedTicket.id, {
      ...linkedTicket.payload,
      linkedDto: dtReference,
      linkedDtos,
    });
  }

  await activity(
    emailResult.ok
      ? "DTO generated and sent"
      : "DTO generated but email failed",
    "tickets",
    `${dtReference}${linkedDti ? ` ← ${linkedDti}` : ""}${emailResult.ok ? "" : ` · ${emailResult.message}`}`,
  );
  await create("ticket-activity", {
    ticketId: item.id,
    timestamp: new Date().toISOString(),
    actorId: (req as Request & { member?: Stored }).member?.id ?? null,
    actorName: String(
      (req as Request & { member?: Stored }).member?.payload.name ?? "Operator",
    ),
    actorRole: String(
      (req as Request & { member?: Stored }).member?.payload.role ?? "member",
    ),
    action: emailResult.ok
      ? "DTO generated and sent"
      : "DTO generated but email failed",
    newValue: dtReference,
    note: emailResult.message,
  });

  if (!emailResult.ok) {
    res.status(502).json({
      ...withDates(item),
      error: emailResult.message,
    });
    return;
  }

  res.status(201).json(withDates(item));
});

router.get("/support/ticket-register", async (_req, res): Promise<void> => {
  const items = await records("ticket");
  res.json(
    items
      .filter((item) => item.payload.dtReference)
      .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())
      .map(withDates),
  );
});

router.get("/support/templates", async (_req, res): Promise<void> => {
  const items = await records("reply-template");
  res.json(items.map((item) => withDates(item)));
});

router.post("/support/templates", async (req, res): Promise<void> => {
  if (!requireAdmin(req, res)) return;
  const parsed = CreateReplyTemplateBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }
  const item = await create("reply-template", {
    ...parsed.data,
    isDefault: false,
  });
  await activity("Reply template created", "tickets");
  res.status(201).json(withDates(item));
});

router.get("/support/inbox/status", async (_req, res): Promise<void> => {
  const config = toConfig(await getSupportEmailRecord());
  res.json(inboxStatusPayload(config));
});

router.get("/support/email-config", async (req, res): Promise<void> => {
  if (!requireAdmin(req, res)) return;
  let config = toConfig(await getSupportEmailRecord());
  // Self-heal: a saved mailbox that is marked unverified (for example after a
  // transient failure at save time) is re-tested here, at most once a minute,
  // so working credentials do not stay stuck on "Unverified".
  const lastTested = config.lastTestedAt ? Date.parse(config.lastTestedAt) : 0;
  if (
    !config.verified &&
    config.imapHost &&
    config.imapUsername &&
    config.imapPassword &&
    Date.now() - lastTested > 60_000
  ) {
    const test = await testImapConnection(config);
    config = toConfig(
      await saveSupportEmailConfig({
        verified: test.ok,
        lastTestedAt: new Date().toISOString(),
        lastTestMessage: test.message,
      }),
    );
  }
  res.json(publicConfig(config));
});

router.put("/support/email-config", async (req, res): Promise<void> => {
  if (!requireAdmin(req, res)) return;
  const body = req.body as Record<string, unknown>;
  const email = typeof body.email === "string" ? body.email.trim() : "";
  const imapHost =
    typeof body.imapHost === "string" ? body.imapHost.trim() : "";
  const imapPort = Number(body.imapPort) || 993;
  const imapSecure = body.imapSecure !== false;
  const imapUsername =
    typeof body.imapUsername === "string" ? body.imapUsername.trim() : email;
  const imapPassword =
    typeof body.imapPassword === "string" ? body.imapPassword : "";
  const smtpDefaultsForMailbox = smtpDefaults(email, imapHost);
  const smtpHost =
    typeof body.smtpHost === "string" && body.smtpHost.trim()
      ? body.smtpHost.trim()
      : smtpDefaultsForMailbox.smtpHost;
  const smtpPort = Number(body.smtpPort) || smtpDefaultsForMailbox.smtpPort;
  const smtpSecure =
    body.smtpSecure !== undefined
      ? body.smtpSecure !== false
      : smtpDefaultsForMailbox.smtpSecure;
  const smtpUsername =
    typeof body.smtpUsername === "string" && body.smtpUsername.trim()
      ? body.smtpUsername.trim()
      : imapUsername;
  const smtpPassword =
    typeof body.smtpPassword === "string" && body.smtpPassword
      ? body.smtpPassword
      : imapPassword;
  if (!email || !imapHost || !imapUsername || !imapPassword) {
    res
      .status(400)
      .json({ error: "Email, host, username, and password are required." });
    return;
  }
  // Step 1 of the multi-step verification: save the details, then
  // immediately attempt a live connection test (step 2) before marking it
  // verified — nothing is trusted until the real IMAP handshake succeeds.
  const test = await testImapConnection({
    imapHost,
    imapPort,
    imapSecure,
    imapUsername,
    imapPassword,
  });
  const record = await saveSupportEmailConfig({
    email,
    imapHost,
    imapPort,
    imapSecure,
    imapUsername,
    imapPassword,
    smtpHost,
    smtpPort,
    smtpSecure,
    smtpUsername,
    smtpPassword,
    verified: test.ok,
    lastTestedAt: new Date().toISOString(),
    lastTestMessage: test.message,
  });
  await activity(
    test.ok ? "Support inbox connected" : "Support inbox verification failed",
    "support",
    email,
  );
  // Sending is verified too — previously only receiving (IMAP) was tested,
  // so a wrong SMTP host/port only showed up later as a "refused" reply error.
  let smtpTest: { ok: boolean; message: string } = {
    ok: false,
    message: "SMTP not tested.",
  };
  try {
    smtpTest = await testSmtpConnection(toConfig(record));
  } catch (err) {
    smtpTest = {
      ok: false,
      message: err instanceof Error ? err.message : "SMTP test failed.",
    };
  }
  res.status(test.ok ? 200 : 422).json({
    ...publicConfig(toConfig(await getSupportEmailRecord())),
    testResult: test,
    smtpTest,
    error: test.ok ? undefined : test.message,
  });
});

router.post("/support/email-config/test", async (req, res): Promise<void> => {
  if (!requireAdmin(req, res)) return;
  const config = toConfig(await getSupportEmailRecord());
  if (!config.imapHost || !config.imapUsername || !config.imapPassword) {
    res.status(400).json({ error: "No support inbox is configured yet." });
    return;
  }
  const test = await testImapConnection(config);
  const record = await saveSupportEmailConfig({
    verified: test.ok,
    lastTestedAt: new Date().toISOString(),
    lastTestMessage: test.message,
  });
  await activity(
    test.ok ? "Support inbox re-verified" : "Support inbox test failed",
    "support",
    config.email,
  );
  res.json({ ...publicConfig(toConfig(record)), testResult: test });
});

router.post(
  "/support/email-config/test-smtp",
  async (req, res): Promise<void> => {
    if (!requireAdmin(req, res)) return;
    const config = toConfig(await getSupportEmailRecord());
    if (!config.email) {
      res.status(400).json({ error: "No support inbox is configured yet." });
      return;
    }
    const smtpTest = await testSmtpConnection(config);
    await activity(
      smtpTest.ok ? "SMTP sending verified" : "SMTP sending test failed",
      "support",
      smtpTest.message,
    );
    res.status(smtpTest.ok ? 200 : 422).json({
      ...publicConfig(toConfig(await getSupportEmailRecord())),
      testResult: smtpTest,
    });
  },
);

router.patch("/support/email-config/mode", async (req, res): Promise<void> => {
  if (!requireAdmin(req, res)) return;
  const autoSyncEnabled = Boolean(
    (req.body as Record<string, unknown>)?.autoSyncEnabled,
  );
  const existing = await getSupportEmailRecord();
  if (!existing) {
    res.status(400).json({ error: "No support inbox is configured yet." });
    return;
  }
  const record = await saveSupportEmailConfig({ autoSyncEnabled });
  await activity(
    "Support inbox mode changed",
    "support",
    autoSyncEnabled ? "Auto sync" : "Manual",
  );
  res.json(publicConfig(toConfig(record)));
});

router.post(
  "/support/email-config/sync-now",
  async (req, res): Promise<void> => {
    if (!requireAdmin(req, res)) return;
    const result = await syncSupportInbox();
    res.status(result.ok ? 200 : 422).json(result);
  },
);

router.delete("/support/email-config", async (req, res): Promise<void> => {
  if (!requireAdmin(req, res)) return;
  const existing = await getSupportEmailRecord();
  if (existing) {
    await remove("support-email-config", existing.id);
    await activity(
      "Support inbox disconnected",
      "support",
      String(existing.payload.email ?? ""),
    );
  }
  res.status(204).end();
});

router.get("/chat/conversations", async (req, res): Promise<void> => {
  const member = (req as Request & { member?: Stored }).member;
  const memberId = Number(member?.id ?? 0);
  const items = await records("conversation");
  const messages = await records("chat-message");
  const receipts = await records("chat-message-receipt");

  res.json(
    items.map((item) => {
      const unreadCount =
        memberId > 0
          ? messages.filter(
              (message) =>
                Number(message.payload.conversationId) === item.id &&
                Number(message.payload.senderId ?? 0) !== memberId &&
                !receipts.some(
                  (receipt) =>
                    Number(receipt.payload.messageId) === message.id &&
                    Number(receipt.payload.memberId) === memberId &&
                    Boolean(receipt.payload.readAt),
                ),
            ).length
          : 0;

      return { ...withDates(item), unreadCount };
    }),
  );
});

router.post("/chat/conversations", async (req, res): Promise<void> => {
  if (!requireAdmin(req, res)) return;
  const parsed = CreateConversationBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }
  // `description` and `avatarUrl` are optional additions to the base
  // conversation contract (group/channel creation UI); read them straight
  // off the body so older API contracts that don't declare them still work.
  const rawDescription = (req.body as Record<string, unknown>)?.description;
  const rawAvatarUrl = (req.body as Record<string, unknown>)?.avatarUrl;
  if (
    rawAvatarUrl !== undefined &&
    rawAvatarUrl !== null &&
    !isReasonableDataUrl(rawAvatarUrl)
  ) {
    res
      .status(400)
      .json({ error: "Group icon is missing or too large (max 15MB)." });
    return;
  }
  const item = await create("conversation", {
    name: parsed.data.name,
    kind: parsed.data.kind,
    memberIds: parsed.data.memberIds,
    description:
      typeof rawDescription === "string" && rawDescription.trim()
        ? rawDescription.trim()
        : null,
    avatarUrl: typeof rawAvatarUrl === "string" ? rawAvatarUrl : null,
  });
  await activity("Conversation created", "chat", parsed.data.name);
  res.status(201).json(withDates(item));
});

router.delete(
  "/chat/conversations/:conversationId",
  async (req, res): Promise<void> => {
    if (!requireAdmin(req, res)) return;

    const conversationId = asId(req.params.conversationId);

    if (!Number.isInteger(conversationId) || conversationId <= 0) {
      res.status(400).json({ error: "Invalid conversation" });
      return;
    }

    const conversation = await one("conversation", conversationId);

    if (!conversation) {
      res.status(404).json({ error: "Conversation not found" });
      return;
    }

    const kind = String(conversation.payload.kind ?? "");

    // Conversation deletion is intentionally limited to groups.
    if (kind !== "group") {
      res.status(400).json({
        error: "Only group conversations can be deleted.",
      });
      return;
    }

    const messages = await records("chat-message");

    for (const message of messages) {
      if (Number(message.payload.conversationId) === conversationId) {
        await remove("chat-message", message.id);
      }
    }

    await remove("conversation", conversationId);

    await activity(
      "Conversation deleted",
      "chat",
      String(conversation.payload.name ?? conversationId),
    );

    res.sendStatus(204);
  },
);

router.get(
  "/chat/conversations/:conversationId/messages",
  async (req, res): Promise<void> => {
    const parsed = ListMessagesParams.safeParse({
      conversationId: asId(req.params.conversationId),
    });
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.message });
      return;
    }

    const member = (req as Request & { member?: Stored }).member;
    const memberId = Number(member?.id ?? 0);
    const conversation = await one("conversation", parsed.data.conversationId);

    if (memberId > 0) {
      await markConversationDelivered(parsed.data.conversationId, memberId);
    }

    const items = await records("chat-message");
    const filtered = items.filter(
      (item) => item.payload.conversationId === parsed.data.conversationId,
    );

    const result = [];
    for (const item of filtered) {
      result.push(await decorateChatMessage(item, conversation));
    }

    res.json(result);
  },
);

router.post(
  "/chat/conversations/:conversationId/messages",
  async (req, res): Promise<void> => {
    const params = CreateMessageBody.safeParse(req.body);
    const conversationId = Number(req.params.conversationId);
    if (!params.success || Number.isNaN(conversationId)) {
      res.status(400).json({ error: "Invalid message" });
      return;
    }
    if (
      params.data.attachmentUrl &&
      !isReasonableDataUrl(params.data.attachmentUrl)
    ) {
      res
        .status(400)
        .json({ error: "Attachment is missing or too large (max 15MB)." });
      return;
    }
    const member = (req as Request & { member?: Stored }).member;
    let quotedBody: string | null = null;
    if (params.data.quotedMessageId) {
      const quoted = await one("chat-message", params.data.quotedMessageId);
      quotedBody = quoted ? String(quoted.payload.body ?? "") : null;
    }
    const item = await create("chat-message", {
      conversationId,
      senderId: member?.id ?? 0,
      senderName: String(member?.payload.name ?? "Operator"),
      senderEmail: member?.payload.email ?? null,
      senderRole: member?.payload.role ?? "member",
      body: params.data.body,
      quotedMessageId: params.data.quotedMessageId ?? null,
      quotedBody,
      attachmentName: params.data.attachmentName ?? null,
      attachmentUrl: params.data.attachmentUrl ?? null,
    });
    await activity("Chat message sent", "chat");
    publish({
      type: "chat",
      conversationId,
      messageId: item.id,
      senderId: Number(member?.id ?? 0),
      senderName: String(member?.payload.name ?? "Operator"),
    });
    res.status(201).json(withDates(item));
  },
);

router.post(
  "/chat/conversations/:conversationId/read",
  async (req, res): Promise<void> => {
    const conversationId = asId(req.params.conversationId);
    const member = (req as Request & { member?: Stored }).member;
    const memberId = Number(member?.id ?? 0);

    if (
      !Number.isInteger(conversationId) ||
      conversationId <= 0 ||
      memberId <= 0
    ) {
      res.status(400).json({ error: "Invalid conversation" });
      return;
    }

    const conversation = await one("conversation", conversationId);
    if (!conversation) {
      res.status(404).json({ error: "Conversation not found" });
      return;
    }

    await markConversationRead(conversationId, memberId);
    publish({ type: "chat-read", conversationId });
    res.sendStatus(204);
  },
);

router.delete("/chat/messages/:messageId", async (req, res): Promise<void> => {
  if (!requireAdmin(req, res)) return;
  const parsed = DeleteMessageParams.safeParse({
    messageId: asId(req.params.messageId),
  });
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }
  await remove("chat-message", parsed.data.messageId);
  await activity("Chat message deleted", "chat");
  res.sendStatus(204);
});

router.get("/notifications", async (req, res): Promise<void> => {
  const member = (req as Request & { member?: Stored }).member;
  const memberId = Number(member?.id ?? 0);
  if (!memberId) {
    res.status(401).json({ error: "Unauthorized" });
    return;
  }

  const [messages, notices, meetings, tickets, followUps, receipts] =
    await Promise.all([
      records("chat-message"),
      records("notice"),
      records("meeting"),
      records("ticket"),
      records("ticket-followup"),
      records("notification-receipt"),
    ]);

  // Receipts are indexed once. The previous receipts.some() inside every loop
  // made each poll O(items x receipts), which stalled the API under load.
  const readKeys = new Set<string>();
  for (const receipt of receipts) {
    if (
      Number(receipt.payload.memberId) === memberId &&
      Boolean(receipt.payload.readAt)
    ) {
      readKeys.add(`${receipt.payload.kind}:${Number(receipt.payload.targetId)}`);
    }
  }
  const isRead = (kind: string, targetId: number) =>
    readKeys.has(`${kind}:${targetId}`);

  const result: Array<Record<string, unknown>> = [];

  for (const message of messages.slice(-80)) {
    if (Number(message.payload.senderId ?? 0) === memberId) continue;
    result.push({
      id: `chat-${message.id}`,
      kind: "chat",
      targetId: message.id,
      title: String(message.payload.senderName ?? "New message"),
      body: String(message.payload.body ?? "New team message"),
      createdAt: message.createdAt.toISOString(),
      read: isRead("chat", message.id),
    });
  }

  for (const notice of notices.slice(-80)) {
    result.push({
      id: `notice-${notice.id}`,
      kind: "notice",
      targetId: notice.id,
      title: String(notice.payload.title ?? "Notice"),
      body: String(notice.payload.body ?? ""),
      createdAt: notice.createdAt.toISOString(),
      read: isRead("notice", notice.id),
    });
  }

  for (const meeting of meetings.slice(-50)) {
    result.push({
      id: `meeting-${meeting.id}`,
      kind: "meeting",
      targetId: meeting.id,
      title: String(meeting.payload.title ?? "Meeting"),
      body: `Scheduled for ${String(meeting.payload.scheduledAt ?? "")}`,
      createdAt: meeting.createdAt.toISOString(),
      read: isRead("meeting", meeting.id),
    });
  }

  for (const ticket of tickets.slice(-80)) {
    const assignedTo = String(ticket.payload.assignedTo ?? "");
    const sender = String(ticket.payload.sender ?? "");
    const email = String(member?.payload.email ?? "");
    if (assignedTo && assignedTo !== email) continue;
    if (!assignedTo && sender && sender === email) continue;
    result.push({
      id: `ticket-${ticket.id}`,
      kind: "ticket",
      targetId: ticket.id,
      title: String(
        ticket.payload.dtReference ??
          ticket.payload.subject ??
          "Support ticket",
      ),
      body: String(ticket.payload.subject ?? ticket.payload.body ?? ""),
      createdAt: ticket.createdAt.toISOString(),
      read: isRead("ticket", ticket.id),
    });
  }

  // Customer follow-ups are their own notification kind, so an answer on an
  // existing ticket alerts the assignee even though no new ticket was created.
  const ticketById = new Map(tickets.map((t) => [t.id, t]));
  const myEmail = String(member?.payload.email ?? "").toLowerCase();
  const isAdminMember = ["admin", "superadmin", "manager"].includes(
    String(member?.payload.role ?? ""),
  );
  for (const followUp of followUps.slice(0, 80)) {
    const ticket = ticketById.get(Number(followUp.payload.ticketId));
    const assignedTo = ticket?.payload.assignedTo;
    const assignedToMe =
      assignedTo != null &&
      (Number(assignedTo) === memberId ||
        String(assignedTo).toLowerCase() === myEmail);
    if (assignedTo && !assignedToMe && !isAdminMember) continue;
    result.push({
      id: `followup-${followUp.id}`,
      kind: "followup",
      targetId: followUp.id,
      title: `Follow-up on ${String(followUp.payload.ticketReference ?? "ticket")}`,
      body: String(followUp.payload.subject ?? followUp.payload.body ?? ""),
      createdAt: followUp.createdAt.toISOString(),
      read: followUp.payload.status !== "new" || isRead("followup", followUp.id),
    });
  }

  result.sort(
    (left, right) =>
      new Date(String(right.createdAt)).getTime() -
      new Date(String(left.createdAt)).getTime(),
  );

  const finalItems = result.slice(0, 100);
  const unreadCount = finalItems.filter((item) => item.read !== true).length;

  res.json({
    items: finalItems,
    unreadCount,
  });
});

router.post(
  "/notifications/:kind/:targetId/read",
  async (req, res): Promise<void> => {
    const member = (req as Request & { member?: Stored }).member;
    const memberId = Number(member?.id ?? 0);
    const targetId = asId(req.params.targetId);
    const kind = String(req.params.kind ?? "");
    if (
      !memberId ||
      !targetId ||
      !["chat", "notice", "meeting", "ticket", "followup"].includes(kind)
    ) {
      res.status(400).json({ error: "Invalid notification" });
      return;
    }

    const existing = (await records("notification-receipt")).find(
      (row) =>
        row.payload.kind === kind &&
        Number(row.payload.targetId) === targetId &&
        Number(row.payload.memberId) === memberId,
    );
    const payload = {
      kind,
      targetId,
      memberId,
      readAt: new Date().toISOString(),
    };
    if (existing) {
      await update("notification-receipt", existing.id, {
        ...existing.payload,
        ...payload,
      });
    } else {
      await create("notification-receipt", payload);
    }
    res.status(204).end();
  },
);

router.post("/notifications/read-all", async (req, res): Promise<void> => {
  const member = (req as Request & { member?: Stored }).member;
  const memberId = Number(member?.id ?? 0);
  if (!memberId) {
    res.status(401).json({ error: "Unauthorized" });
    return;
  }

  const [messages, notices, meetings, tickets, receipts] = await Promise.all([
    records("chat-message"),
    records("notice"),
    records("meeting"),
    records("ticket"),
    records("notification-receipt"),
  ]);
  const existing = (kind: string, targetId: number) =>
    receipts.find(
      (row) =>
        row.payload.kind === kind &&
        Number(row.payload.targetId) === targetId &&
        Number(row.payload.memberId) === memberId,
    );

  const mark = async (kind: string, targetId: number) => {
    const row = existing(kind, targetId);
    const payload = {
      kind,
      targetId,
      memberId,
      readAt: new Date().toISOString(),
    };
    if (row) {
      await update("notification-receipt", row.id, {
        ...row.payload,
        ...payload,
      });
    } else {
      await create("notification-receipt", payload);
    }
  };

  for (const message of messages) {
    if (Number(message.payload.senderId ?? 0) !== memberId) {
      await mark("chat", message.id);
    }
  }
  for (const notice of notices) await mark("notice", notice.id);
  for (const meeting of meetings) await mark("meeting", meeting.id);
  for (const ticket of tickets) await mark("ticket", ticket.id);

  res.status(204).end();
});

router.get("/notices", async (_req, res): Promise<void> => {
  const items = await records("notice");
  res.json(items.map((item) => withDates(item)));
});

router.get("/notices/acknowledgements", async (req, res): Promise<void> => {
  const member = (req as Request & { member?: Stored }).member;
  const memberId = Number(member?.id ?? 0);
  const items = await records("notice-ack");
  res.json(
    items
      .filter((item) => Number(item.payload.memberId ?? 0) === memberId)
      .map(withDates),
  );
});

router.post(
  "/notices/:noticeId/acknowledge",
  async (req, res): Promise<void> => {
    const noticeId = asId(req.params.noticeId);
    if (!noticeId) {
      res.status(400).json({ error: "Invalid notice ID" });
      return;
    }
    const notice = await one("notice", noticeId);
    if (!notice) {
      res.status(404).json({ error: "Notice not found" });
      return;
    }
    const member = (req as Request & { member?: Stored }).member;
    const memberId = Number(member?.id ?? 0);
    if (!memberId) {
      res.status(401).json({ error: "Unauthorized" });
      return;
    }
    const existing = (await records("notice-ack")).find(
      (item) =>
        Number(item.payload.noticeId) === noticeId &&
        Number(item.payload.memberId) === memberId,
    );
    if (existing) {
      await update("notice-ack", existing.id, {
        ...existing.payload,
        acknowledgedAt: new Date().toISOString(),
      });
    } else {
      await create("notice-ack", {
        noticeId,
        memberId,
        acknowledgedAt: new Date().toISOString(),
      });
    }
    await activity(
      "Notice acknowledged",
      "notices",
      String(notice.payload.title ?? ""),
    );
    res.status(204).end();
  },
);

router.post("/notices", async (req, res): Promise<void> => {
  if (!requireAdmin(req, res)) return;
  const parsed = CreateNoticeBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }
  const member = (req as Request & { member?: Stored }).member;
  const item = await create("notice", {
    ...parsed.data,
    authorName: String(member?.payload.name ?? "Operator"),
    authorEmail: member?.payload.email ?? null,
    authorRole: member?.payload.role ?? "member",
  });
  await activity("Notice published", "notices", parsed.data.title);
  publish({
    type: "notice",
    id: item.id,
    title: String(item.payload.title ?? ""),
    body: String(item.payload.body ?? ""),
    authorName: String(item.payload.authorName ?? "Operator"),
    createdAt: item.createdAt.toISOString(),
  });
  res.status(201).json(withDates(item));
});

router.patch("/notices/:noticeId", async (req, res): Promise<void> => {
  if (!requireAdmin(req, res)) return;
  const params = UpdateNoticeParams.safeParse({
    noticeId: asId(req.params.noticeId),
  });
  const body = UpdateNoticeBody.safeParse(req.body);
  if (!params.success || !body.success) {
    res.status(400).json({ error: "Invalid notice update" });
    return;
  }
  const current = await one("notice", params.data.noticeId);
  if (!current) {
    res.status(404).json({ error: "Notice not found" });
    return;
  }
  const item = await update("notice", current.id, {
    ...current.payload,
    ...body.data,
  });
  if (!item) {
    res.status(404).json({ error: "Notice not found" });
    return;
  }
  res.json(withDates(item));
});

router.delete("/notices/:noticeId", async (req, res): Promise<void> => {
  if (!requireAdmin(req, res)) return;
  const parsed = DeleteNoticeParams.safeParse({
    noticeId: asId(req.params.noticeId),
  });
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }
  await remove("notice", parsed.data.noticeId);
  await activity("Notice deleted", "notices");
  res.sendStatus(204);
});

router.get("/monitoring", async (req, res): Promise<void> => {
  if (!requireAdmin(req, res)) return;
  const items = await records("activity");
  const moduleUsage: Record<string, number> = {};
  for (const item of items) {
    const category = String(item.payload.category ?? "system");
    moduleUsage[category] = (moduleUsage[category] ?? 0) + 1;
  }
  res.json({
    activeUsers: 1,
    moduleUsage,
    errors: items.filter((item) => item.payload.category === "error").length,
    uptimeSeconds: Math.floor((Date.now() - startedAt) / 1000),
    checkedAt: new Date().toISOString(),
  });
});

router.get("/team/me", async (req, res): Promise<void> => {
  const member = (req as Request & { member?: Stored }).member;
  if (!member) {
    res.status(401).json({ error: "Unauthorized" });
    return;
  }
  res.json(memberView(member));
});

router.get("/team/members", async (req, res): Promise<void> => {
  if (!requireAdmin(req, res)) return;
  const items = await records("team-member");
  res.json(items.map((item) => memberView(item)));
});

router.patch(
  "/team/members/:memberId/role",
  async (req, res): Promise<void> => {
    // Only the Superadmin Panel can assign or change roles — admins have
    // full CRUD everywhere else, but never over other people's roles.
    if (!requireSuperadmin(req, res)) return;
    const params = UpdateMemberRoleParams.safeParse({
      memberId: asId(req.params.memberId),
    });
    const body = UpdateMemberRoleBody.safeParse(req.body);
    if (!params.success || !body.success) {
      res.status(400).json({ error: "Invalid role update" });
      return;
    }
    const current = await one("team-member", params.data.memberId);
    if (!current) {
      res.status(404).json({ error: "Team member not found" });
      return;
    }
    const item = await update("team-member", current.id, {
      ...current.payload,
      role: body.data.role,
    });
    if (!item) {
      res.status(404).json({ error: "Team member not found" });
      return;
    }
    await activity(
      "Team role updated",
      "team",
      `${current.payload.name ?? "Member"} → ${body.data.role}`,
    );
    res.json(withDates(item));
  },
);

/**
 * Superadmin-only: removes a team-member row entirely (e.g. a stale or
 * duplicate account). This does not touch that person's Clerk sign-in — if
 * they log in again, a fresh row is provisioned for them as normal.
 */
router.delete("/team/members/:memberId", async (req, res): Promise<void> => {
  if (!requireSuperadmin(req, res)) return;
  const memberId = asId(req.params.memberId);
  if (Number.isNaN(memberId)) {
    res.status(400).json({ error: "Invalid team member" });
    return;
  }
  const target = await one("team-member", memberId);
  if (!target) {
    res.status(404).json({ error: "Team member not found" });
    return;
  }
  const caller = (req as Request & { member?: Stored }).member;
  if (caller && caller.id === memberId) {
    res.status(400).json({ error: "You cannot remove your own account." });
    return;
  }
  await remove("team-member", memberId);
  await activity(
    "Team member removed",
    "team",
    String(target.payload.name ?? "Member"),
  );
  res.status(204).end();
});

/**
 * Emergency / initial-setup recovery route. Disabled unless
 * `SUPERADMIN_BOOTSTRAP_KEY` is set in the environment — with no key
 * configured this always 404s, so it can be left in production safely.
 * When enabled, it promotes the *calling, already-authenticated* account to
 * superadmin, provided the caller supplies the matching secret key. Useful
 * once, right after deployment, if `SUPERADMIN_EMAIL` wasn't set in time.
 */
router.post("/admin/bootstrap-superadmin", async (req, res): Promise<void> => {
  const bootstrapKey = process.env.SUPERADMIN_BOOTSTRAP_KEY;
  if (!bootstrapKey) {
    res.status(404).json({ error: "Not found" });
    return;
  }
  const suppliedKey = req.header("x-bootstrap-key");
  if (!suppliedKey || suppliedKey !== bootstrapKey) {
    res.status(403).json({ error: "Invalid bootstrap key" });
    return;
  }
  const member = (req as Request & { member?: Stored }).member;
  if (!member) {
    res.status(401).json({ error: "Unauthorized" });
    return;
  }
  const item = await update("team-member", member.id, {
    ...member.payload,
    role: "superadmin" as Role,
  });
  await activity(
    "Superadmin bootstrap",
    "team",
    String(member.payload.name ?? "Operator"),
  );
  res.json(withDates(item ?? member));
});

/** Superadmin-only visibility into recent system activity across the app. */
router.get("/admin/system-log", async (req, res): Promise<void> => {
  if (!requireSuperadmin(req, res)) return;
  const items = await records("activity");
  res.json(items.slice(0, 200).map((item) => withDates(item)));
});

/** Superadmin-only: permanently wipes the system activity log. */
router.delete("/admin/system-log", async (req, res): Promise<void> => {
  if (!requireSuperadmin(req, res)) return;
  await db
    .delete(operationRecordsTable)
    .where(eq(operationRecordsTable.entity, "activity"));
  res.status(204).end();
});

/** Superadmin-only: removes a single log entry (row-level clear, not a bulk wipe). */
router.delete("/admin/system-log/:entryId", async (req, res): Promise<void> => {
  if (!requireSuperadmin(req, res)) return;
  const entryId = asId(req.params.entryId);
  if (Number.isNaN(entryId)) {
    res.status(400).json({ error: "Invalid log entry" });
    return;
  }
  await remove("activity", entryId);
  res.status(204).end();
});

router.get("/meetings", async (_req, res): Promise<void> => {
  const items = await records("meeting");
  res.json(items.map((item) => withDates(item)));
});

const MEETING_PROVIDERS = ["internal", "zoom", "google-meet", "teams"] as const;
const JITSI_DOMAIN = process.env.JITSI_DOMAIN?.trim() || "meet.jit.si";

router.post("/meetings", async (req, res): Promise<void> => {
  if (!requireAdmin(req, res)) return;
  // Validate only the fields the base contract is guaranteed to know about;
  // provider/joinUrl/anydeskId are read straight from the body below so a
  // provider value the original schema doesn't declare (zoom, google-meet,
  // teams) is never rejected by it.
  const body = req.body as Record<string, unknown>;
  const parsed = CreateMeetingBody.safeParse({
    title: body.title,
    scheduledAt: body.scheduledAt,
    provider: "internal",
  });
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }

  const rawProvider =
    typeof body.provider === "string" ? body.provider.trim() : "internal";
  const provider = (MEETING_PROVIDERS as readonly string[]).includes(
    rawProvider,
  )
    ? rawProvider
    : "internal";
  const rawJoinUrl =
    typeof body.joinUrl === "string" ? body.joinUrl.trim() : "";
  const rawAnydeskId =
    typeof body.anydeskId === "string" ? body.anydeskId.trim() : "";

  let joinUrl: string;
  let roomName: string | null = null;
  if (provider === "internal") {
    roomName = `operation-database-${randomUUID().replaceAll("-", "")}`;
    joinUrl = `https://${JITSI_DOMAIN}/${roomName}`;
  } else {
    if (!rawJoinUrl) {
      res
        .status(400)
        .json({ error: "Paste the meeting link for this provider." });
      return;
    }
    joinUrl = rawJoinUrl;
  }

  const item = await create("meeting", {
    title: parsed.data.title,
    provider,
    joinUrl,
    roomName,
    scheduledAt: parsed.data.scheduledAt,
    anydeskId: rawAnydeskId || null,
  });
  await activity("Meeting created", "meetings", parsed.data.title);

  const shareNotice = body.shareNotice === true;
  if (shareNotice) {
    const noticeTitle =
      typeof body.noticeTitle === "string" && body.noticeTitle.trim()
        ? body.noticeTitle.trim()
        : `Meeting: ${parsed.data.title}`;
    const noticeBody =
      typeof body.noticeBody === "string" && body.noticeBody.trim()
        ? body.noticeBody.trim()
        : [
            `Scheduled for ${new Date(parsed.data.scheduledAt).toLocaleString()}.`,
            `Join here: ${joinUrl}`,
          ].join("\n");
    const member = (req as Request & { member?: Stored }).member;
    const notice = await create("notice", {
      title: noticeTitle,
      body: noticeBody,
      authorName: String(member?.payload.name ?? "Operator"),
      authorEmail: member?.payload.email ?? null,
      authorRole: member?.payload.role ?? "member",
      meetingId: item.id,
    });
    await activity("Notice published", "notices", noticeTitle);
    res.status(201).json({
      meeting: withDates(item),
      notice: withDates(notice),
    });
    return;
  }

  res.status(201).json(withDates(item));
});

router.delete("/meetings/:meetingId", async (req, res): Promise<void> => {
  if (!requireAdmin(req, res)) return;
  const meetingId = asId(req.params.meetingId);
  if (Number.isNaN(meetingId)) {
    res.status(400).json({ error: "Invalid meeting" });
    return;
  }
  const meeting = await one("meeting", meetingId);
  if (!meeting) {
    res.status(404).json({ error: "Meeting not found" });
    return;
  }
  await remove("meeting", meetingId);
  await activity("Meeting deleted", "meetings", `#${meetingId}`);
  res.status(204).end();
});

export default router;
