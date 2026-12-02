import { and, desc, eq } from "drizzle-orm";
import { displayName } from "../lib/display-name";
import { randomUUID } from "node:crypto";
import { Router, type IRouter, type Request } from "express";
import { clerkClient } from "@clerk/express";
import { getAuthCompat as getAuth, getLocalProfile, hasClerkConfigured } from "../lib/auth-compat";
import { db, operationRecordsTable } from "@workspace/db";
import { bumpRecords, cachedRead } from "../lib/records-cache";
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
  isInboxAutoSyncRunning,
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
import { newPortalTrackToken, portalTrackUrl } from "../lib/portal-links";

import { decideAccess } from "../lib/access-control";
import { isTeamWideGroup, validMemberIds } from "../lib/chat-access";
import { canViewNewKinds } from "../lib/people-chat";
import { emailAccess } from "../lib/email-prefs";
import { requireLayer } from "../lib/layer-guard";
import { hasPlatformFlag, isPlatformOwnerEmail, mayManageAccount, platformOwnerConfigured } from "../lib/platform-owner";
import { collapseAuthDuplicates, hasRecentEquivalentAuthEvent } from "../lib/activity-dedupe";
import { BLOCKED_STATUSES, resolveAssignedNocLevel, bootstrapRoleFor, ownerEmailFrom, roleRank } from "../lib/roles";
import { afterTicketCreated, getAgents, isAutoEscalationRunning, notifyMember } from "../lib/noc-engine";
import { findMentions, mentionsOnCall } from "../lib/mentions";
import { blockedFor, recordDevice } from "./devices";
import { mailboxFlagOn } from "../lib/mailbox-flag";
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
      req,
    );
  } catch (err) {
    const reason = err instanceof Error ? err.message : "";
    const safeIdentityErrors = new Set([
      "Unable to verify this sign-in with Clerk. Account role was not changed.",
      "A verified email is required to create a team-member profile safely.",
      "Multiple roster records match this verified email. Ask the Cloud Administrator to resolve the duplicate accounts.",
      "The existing account has no stored role. Ask the Cloud Administrator to repair the roster identity.",
    ]);
    if (safeIdentityErrors.has(reason)) {
      res.status(409).json({ error: reason, accountResolutionRequired: true });
    } else {
      res.status(500).json({ error: "Failed to resolve account" });
    }
    return;
  }
  // Cloud Administrator controls: maintenance mode + per-page on/off, lock and
  // read-only. Enforced here for every authenticated API request.
  const member = (req as Request & { member?: Stored }).member;
  if (member && member.payload.role !== "superadmin" && BLOCKED_STATUSES.has(String(member.payload.status ?? ""))) {
    const p = (req.originalUrl || req.url || "").split("?")[0].replace(/^\/api(?=\/|$)/, "");
    if (!(p === "/team/me" || p.startsWith("/access"))) {
      res.status(403).json({ error: "Your account is suspended. Contact the Cloud Administrator.", accountStatus: String(member.payload.status) });
      return;
    }
  }
  const apiPath = (req.originalUrl || req.url || "")
    .split("?")[0]
    .replace(/^\/api(?=\/|$)/, "");
  // Cloud Administrator can block an IP address or a device. Cloud Administrators
  // themselves are never blocked, so nobody can lock the owner out.
  if (member && member.payload.role !== "superadmin" && apiPath !== "/auth/sign-out-event") {
    const block = await blockedFor(req).catch(() => undefined);
    if (block) {
      res.status(403).json({ error: "Your access has been blocked by the Cloud Administrator.", accessBlocked: true });
      return;
    }
  }
  if (
    member?.payload.role === "read_only_member" &&
    ["POST", "PUT", "PATCH", "DELETE"].includes(req.method.toUpperCase()) &&
    !["/auth/sign-in-event", "/auth/sign-out-event"].includes(apiPath)
  ) {
    res.status(403).json({ error: "This account is read-only. Contact the Cloud Administrator to change its role.", readOnly: true });
    return;
  }
  if (member) {
    const decision = await decideAccess({
      isCloudAdmin: member.payload.role === "superadmin",
      method: req.method,
      apiPath,
      memberId: member.id,
    });
    if (!decision.allowed) {
      res.status(decision.status).json(decision.body);
      return;
    }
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
    platformOwner: hasPlatformFlag(record.payload),
    status: record.payload.status ?? "active",
    nocLevel: resolveAssignedNocLevel(record.payload.nocLevel, record.payload.levelKey),
    designation: record.payload.designation ?? "",
    avatarUrl: String(record.payload.avatarUrl ?? "").trim() || null,
    teamIds: Array.isArray(record.payload.teamIds) ? record.payload.teamIds : [],
    availability: record.payload.availability ?? "available",
    lastSeenAt: record.payload.lastSeenAt ?? null,
    createdAt: record.createdAt.toISOString(),
    updatedAt: record.updatedAt.toISOString(),
  };
}

export async function records(entity: string): Promise<Stored[]> {
  return cachedRead(entity, "op", () => recordsUncached(entity));
}
async function recordsUncached(entity: string): Promise<Stored[]> {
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

export async function create(entity: string, payload: Payload): Promise<Stored> {
  try { return await createRaw(entity, payload); } finally { bumpRecords(entity); }
}
async function createRaw(
  entity: string,
  payload: Payload,
): Promise<Stored> {
  const [result] = await db
    .insert(operationRecordsTable)
    .values({ entity, payload })
    .returning();
  return stored(result);
}

export async function update(entity: string, id: number, payload: Payload): Promise<Stored | undefined> {
  try { return await updateRaw(entity, id, payload); } finally { bumpRecords(entity); }
}
async function updateRaw(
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
  try { return await removeRaw(entity, id); } finally { bumpRecords(entity); }
}
async function removeRaw(entity: string, id: number): Promise<boolean> {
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
  // A group with no explicit members is team-wide: every active team member is a recipient.
  if (isTeamWideGroup(conversation.payload.kind, conversation.payload.memberIds)) {
    return (await records("team-member"))
      .filter((item) => !BLOCKED_STATUSES.has(String(item.payload.status ?? "")))
      .map((item) => item.id)
      .filter((id) => id !== senderId);
  }
  return validMemberIds(conversation.payload.memberIds).filter((id) => id !== senderId);
}

export function canViewConversation(conversation: Stored, member: Stored): boolean {
  // Private 1-to-1 chats and channels have their own rules (people-chat.ts): roles do not widen access to them.
  const special = canViewNewKinds({ kind: conversation.payload.kind, visibility: conversation.payload.visibility, memberIds: conversation.payload.memberIds }, member.id);
  if (special !== null) return special;
  const role = String(member.payload.role ?? "member");
  if (["superadmin", "super_admin", "admin"].includes(role)) return true;
  const kind = String(conversation.payload.kind ?? "");
  if (kind === "broadcast") return true;
  // Groups created without an explicit member list are for the whole team (NOC Agents included).
  if (isTeamWideGroup(kind, conversation.payload.memberIds)) return true;
  const memberIds = validMemberIds(conversation.payload.memberIds);
  // A direct or group conversation must explicitly include its participant.
  return memberIds.includes(member.id);
}

async function decorateChatMessage(
  message: Stored,
  conversation: Stored | undefined,
  viewerId = 0,
) {
  const senderId = Number(message.payload.senderId ?? 0);
  const recipients = conversation
    ? await chatRecipients(conversation, senderId)
    : [];

  const reactionRows = (await records("chat-message-reaction")).filter((row) => Number(row.payload.messageId) === message.id);
  const reactions = ["👍", "❤️", "😂", "👀", "✅"].map((emoji) => {
    const people = reactionRows.filter((row) => row.payload.emoji === emoji);
    return { emoji, count: people.length, reacted: people.some((row) => Number(row.payload.memberId) === viewerId) };
  }).filter((item) => item.count > 0);
  if (recipients.length === 0) {
    return { ...withDates(message), deliveryStatus: "sent", reactions };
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
    reactions,
  };
}

export async function markConversationDelivered(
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

type Role = "member" | "admin" | "super_admin" | "director" | "ceo" | "superadmin" | "read_only_member" | "finance_manager" | "hr_manager";

/**
 * Secure superadmin bootstrap.
 *
 * If `SUPERADMIN_EMAIL` is set, only the account signing in with that exact
 * email (case-insensitive) is ever granted superadmin automatically — and
 * it is re-asserted on every sign-in, so the seat can never be taken by
 * whoever happens to sign up first. Everyone else always starts as a plain
 * "member" and must be promoted by an existing superadmin.
 *
 * There is no "first signup wins" fallback. When `SUPERADMIN_EMAIL` is unset the
 * built-in owner address is used, so public administrator setup can never be
 * reopened by an empty roster. Only a Clerk-verified address can match.
 */
function resolveBootstrapRole(verifiedEmail: string): Role {
  return bootstrapRoleFor(verifiedEmail, process.env.SUPERADMIN_EMAIL);
}

/**
 * Resolves (and lazily provisions) the real team-member record for the
 * signed-in Clerk user. Role is decided by `resolveBootstrapRole` above and
 * never by anything the client sends — this replaces the old
 * client-controlled "x-role" header, which anyone could spoof.
 */
function storedRoleRank(role: unknown): number {
  const rank: Record<string, number> = {
    member: 0,
    read_only_member: 0,
    admin: 1,
    super_admin: 2,
    director: 2.4,
    ceo: 2.5, // only decides which duplicate record to keep; gives no powers
    superadmin: 3,
  };
  return rank[String(role ?? "member")] ?? 0;
}

async function currentMember(userId: string, req?: Request): Promise<Stored> {
  const all = await records("team-member");
  const byClerkId = all.find((item) => item.payload.clerkUserId === userId);

  let name = "New operator";
  let clerkFirstName = "";
  let clerkLastName = "";
  let email = "";
  let verifiedEmail = "";
  let verifiedEmails: string[] = [];
  let identityLookupSucceeded = false;
  if (!hasClerkConfigured()) {
    const localProf = getLocalProfile(userId, req);
    if (localProf?.email) {
      identityLookupSucceeded = true;
      verifiedEmail = localProf.email;
      verifiedEmails = [localProf.email];
      email = localProf.email;
      name = localProf.name || localProf.email;
      const parts = name.split(/\s+/).filter(Boolean);
      clerkFirstName = parts[0] ?? "";
      clerkLastName = parts.slice(1).join(" ");
    } else if (byClerkId) {
      identityLookupSucceeded = true;
      name = String(byClerkId.payload.name ?? "New operator");
      email = String(byClerkId.payload.email ?? "");
      verifiedEmail = email.trim().toLowerCase();
      verifiedEmails = verifiedEmail ? [verifiedEmail] : [];
    } else {
      throw new Error("A verified email is required to create a team-member profile safely.");
    }
  } else {
    try {
      const user = await clerkClient.users.getUser(userId);
      identityLookupSucceeded = true;
      const primary = user.emailAddresses.find(
        (address) => address.id === user.primaryEmailAddressId,
      );
      const verifiedAddresses = user.emailAddresses.filter(
        (address) => address.verification?.status === "verified",
      );
      const verifiedPrimary = verifiedAddresses.find(
        (address) => address.id === user.primaryEmailAddressId,
      );
      verifiedEmails = [...new Set(
        verifiedAddresses.map((address) => String(address.emailAddress ?? "").trim()).filter(Boolean),
      )];
      verifiedEmail = String(verifiedPrimary?.emailAddress ?? verifiedEmails[0] ?? "").trim();
      email = String(primary?.emailAddress ?? user.emailAddresses[0]?.emailAddress ?? verifiedEmail).trim();
      clerkFirstName = String(user.firstName ?? "").trim();
      clerkLastName = String(user.lastName ?? "").trim();
      name =
        [user.firstName, user.lastName].filter(Boolean).join(" ").trim() ||
        email ||
        "New operator";
    } catch {
      // An already-linked identity may continue using its stored role during a
      // temporary Clerk lookup outage. Never provision or link a new account
      // from an unverified identity.
      if (!byClerkId) {
        throw new Error("Unable to verify this sign-in with Clerk. Account role was not changed.");
      }
      name = String(byClerkId.payload.name ?? "New operator");
      email = String(byClerkId.payload.email ?? "");
    }
  }

  const normalizeEmail = (value: unknown) => String(value ?? "").trim().toLowerCase();
  const ownerEmail = ownerEmailFrom(process.env.SUPERADMIN_EMAIL);
  const verifiedEmailKeys = new Set(verifiedEmails.map(normalizeEmail).filter(Boolean));
  const isPlatformOwnerAccount = Boolean(
    identityLookupSucceeded && [...verifiedEmailKeys].some((e) => isPlatformOwnerEmail(e, process.env.PLATFORM_OWNER_EMAIL)),
  );
  const isOwnerEmail = isPlatformOwnerAccount || Boolean(
    identityLookupSucceeded && ownerEmail && verifiedEmailKeys.has(ownerEmail),
  );
  const emailMatches = identityLookupSucceeded && verifiedEmailKeys.size
    ? all.filter((item) => verifiedEmailKeys.has(normalizeEmail(item.payload.email)))
    : [];

  // Resolve by exact Clerk identity first, then a unique verified-email match.
  // When an earlier release has already created a second default-member row
  // for the same signed-in identity, keep the exact-ID row as the live record
  // but reconcile its role/profile from the existing verified-email record
  // once. This avoids both silent downgrade and repeated re-promotion after an
  // intentional later role change. Duplicate source rows are not deleted.
  let existing = byClerkId;
  if (!existing && emailMatches.length === 1) existing = emailMatches[0];
  else if (!existing && emailMatches.length > 1 && isOwnerEmail) {
    existing = [...emailMatches].sort((a, b) => storedRoleRank(b.payload.role) - storedRoleRank(a.payload.role))[0];
  } else if (!existing && emailMatches.length > 1) {
    throw new Error("Multiple roster records match this verified email. Ask the Cloud Administrator to resolve the duplicate accounts.");
  }

  if (existing) {
    const previousClerkId = String(existing.payload.clerkUserId ?? "").trim();
    const emailKey = normalizeEmail(verifiedEmail);
    const priorResolvedEmail = normalizeEmail(existing.payload.verifiedEmailRoleResolvedFor);
    const roleProfile = emailMatches.length
      ? [...emailMatches].sort((a, b) => storedRoleRank(b.payload.role) - storedRoleRank(a.payload.role))[0]
      : undefined;
    const hasConflictingDuplicateRole = Boolean(
      identityLookupSucceeded && verifiedEmails.length && priorResolvedEmail !== emailKey &&
      emailMatches.some((item) => item.id !== existing.id && String(item.payload.role ?? "member") !== String(existing!.payload.role ?? "member")),
    );
    if (hasConflictingDuplicateRole && !isOwnerEmail) {
      // Never guess between conflicting role records. In particular, do not
      // silently downgrade an administrator to a default member or silently
      // elevate a member from another duplicate row. The configured owner is
      // handled explicitly by SUPERADMIN_EMAIL below.
      throw new Error("Multiple roster records match this verified email. Ask the Cloud Administrator to resolve the duplicate accounts.");
    }
    const shouldReconcileDuplicateProfile = Boolean(
      identityLookupSucceeded && verifiedEmails.length && roleProfile &&
      roleProfile.id !== existing.id && priorResolvedEmail !== emailKey &&
      (!hasConflictingDuplicateRole || isOwnerEmail),
    );
    const merged = { ...existing.payload } as Record<string, unknown>;
    if (shouldReconcileDuplicateProfile && roleProfile) {
      if (storedRoleRank(roleProfile.payload.role) > storedRoleRank(merged.role)) {
        merged.role = roleProfile.payload.role;
      }
      // Retain the live row's non-empty values; fill only gaps from the
      // existing verified-email roster record so NOC navigation/assignment
      // metadata is not lost if a default duplicate was created earlier.
      const fillMissing = [
        "nocLevel", "levelKey", "designationId", "designation", "teamIds",
        "skills", "managerId", "shiftStart", "shiftEnd", "availability",
      ];
      for (const field of fillMissing) {
        const currentValue = merged[field];
        const isEmpty = currentValue === undefined || currentValue === null || currentValue === "" || (Array.isArray(currentValue) && currentValue.length === 0);
        if (isEmpty && roleProfile.payload[field] !== undefined && roleProfile.payload[field] !== null && roleProfile.payload[field] !== "") {
          merged[field] = roleProfile.payload[field];
        }
      }
      merged.verifiedEmailRoleResolvedFor = emailKey;
    }
    // Existing identities must retain their recorded authority. If the stored
    // role is absent, fail account resolution instead of silently downgrading
    // the identity to the generic member/NOC role. New profiles get an explicit
    // bootstrap role in the creation branch below.
    if (!isOwnerEmail && (typeof merged.role !== "string" || !merged.role.trim())) {
      throw new Error("The existing account has no stored role. Ask the Cloud Administrator to repair the roster identity.");
    }
    const nextRole = isOwnerEmail ? "superadmin" : (merged.role as Role);
    const refreshed = await update("team-member", existing.id, {
      ...merged,
      clerkUserId: userId,
      name: merged.name || name,
      // Back-fill first / last name from the sign-in account ONLY for old records that never stored them and still carry the same name.
      ...(!String(merged.firstName ?? "").trim() && !String(merged.lastName ?? "").trim() && (clerkFirstName || clerkLastName) && (!merged.name || merged.name === name)
        ? { firstName: clerkFirstName, lastName: clerkLastName }
        : {}),
      email: (normalizeEmail(merged.email) && verifiedEmailKeys.has(normalizeEmail(merged.email)))
        ? merged.email
        : (verifiedEmail || email || merged.email),
      role: nextRole,
      // Platform Owner: set (and removed again) ONLY from the verified e-mail matching PLATFORM_OWNER_EMAIL.
      platformOwner: isPlatformOwnerAccount,
      // Keep suspended/disabled state intact, except the configured Cloud
      // Administrator account, which retains the existing owner recovery rule.
      status: isOwnerEmail ? "active" : merged.status ?? "active",
      lastSeenAt: new Date().toISOString(),
    });
    if (previousClerkId && previousClerkId !== userId && identityLookupSucceeded && verifiedEmail) {
      await activity(
        "Verified sign-in identity relinked",
        "auth",
        `Existing team-member profile ${existing.id} was linked by verified email.`,
      ).catch(() => undefined);
    }
    if (shouldReconcileDuplicateProfile && roleProfile) {
      await activity(
        "Verified-email role/profile reconciled",
        "auth",
        `Signed-in team-member profile ${existing.id} was reconciled with verified-email profile ${roleProfile.id}; no rows were deleted.`,
      ).catch(() => undefined);
    }
    return refreshed ?? existing;
  }

  if (!identityLookupSucceeded || !verifiedEmail) {
    throw new Error("A verified email is required to create a team-member profile safely.");
  }
  const hasCloudAdmin = all.some((item) => item.payload.role === "superadmin");
  const isFirstCloudAdmin = isPlatformOwnerAccount || isOwnerEmail || !hasCloudAdmin;
  const bootstrapRole: Role = isFirstCloudAdmin ? "superadmin" : resolveBootstrapRole(verifiedEmail);
  const isCloudAdminBootstrap = bootstrapRole === "superadmin";
  return create("team-member", {
    clerkUserId: userId,
    name,
    ...(clerkFirstName || clerkLastName ? { firstName: clerkFirstName, lastName: clerkLastName } : {}),
    email: verifiedEmail,
    role: bootstrapRole,
    ...(isCloudAdminBootstrap
      ? { designation: "Cloud Administrator" }
      : { nocLevel: "l1", levelKey: "l1", designation: "Junior NOC Engineer" }),
    platformOwner: isPlatformOwnerAccount,
    status: "active",
    lastSeenAt: new Date().toISOString(),
  });
}

function memberRole(req: Request): Role {
  const member = (req as Request & { member?: Stored }).member;
  return (member?.payload.role as Role | undefined) ?? "member";
}

/** Everyone who can work in the app (NOC Agent up to CEO / Cloud Administrator) except Read-only Members. */
function requireCollab(req: Request, res: any): boolean {
  const member = (req as Request & { member?: Stored }).member;
  if (!member || memberRole(req) === "read_only_member") {
    res.status(403).json({ error: "Your account is read-only and cannot create this." });
    return false;
  }
  return true;
}
const isAdminRole = (req: Request) => ["admin", "super_admin", "director", "ceo", "superadmin"].includes(memberRole(req));
/** Admin / Super Admin / Cloud Administrator, or the person who created the record. */
function ownsOrAdmin(req: Request, p: Record<string, unknown>): boolean {
  if (isAdminRole(req)) return true;
  const m = (req as Request & { member?: Stored }).member;
  if (!m) return false;
  if (p.createdById != null && Number(p.createdById) === m.id) return true;
  const mail = String(m.payload.email ?? "").trim().toLowerCase();
  return Boolean(mail) && String(p.authorEmail ?? "").trim().toLowerCase() === mail;
}

/**
 * Leaders (Admin up to the CEO, plus the Cloud Administrator) may moderate meetings, team-chat groups and notices created by other people.
 * Creating them is open to everyone who can collaborate (see requireCollab); only moderating other people's items needs this check.
 */
function requireLeader(
  req: Request,
  res: any,
): boolean {
  if (!["admin", "super_admin", "director", "ceo", "superadmin"].includes(memberRole(req))) {
    res.status(403).json({ error: "Leader access required" });
    return false;
  }
  return true;
}

function requireAdmin(
  req: Request,
  res: Parameters<IRouter["get"]>[1] extends never ? never : any,
): boolean {
  if (!["admin", "super_admin", "superadmin"].includes(memberRole(req))) {
    res.status(403).json({ error: "Admin access required" });
    return false;
  }
  return true;
}

/** DT Generator: open to every signed-in role. Read-only accounts can look at the register but cannot create references. */
function requireTicketIdAccess(req: Request, res: any): boolean {
  const member = (req as Request & { member?: Stored }).member;
  if (!member) { res.status(401).json({ error: "Sign in required." }); return false; }
  if (memberRole(req) === "read_only_member") { res.status(403).json({ error: "Read-only accounts cannot generate ticket references." }); return false; }
  return true;
}

/**
 * Shared support mailbox. Reading the (password-free) settings is open to every team member;
 * changing or testing it is for staff, or for NOC agents when the owner sets
 * NOC_AGENTS_CAN_EDIT_MAILBOX=true. Deleting the mailbox always stays with admins.
 */
function requireEmailAccess(req: Request, res: any, mode: "read" | "write"): boolean {
  const access = emailAccess(memberRole(req), { agentsCanEditMailbox: mailboxFlagOn() });
  const allowed = mode === "read" ? access.sharedMailbox !== "none" : access.sharedMailboxEdit;
  if (!allowed) {
    res.status(403).json({ error: mode === "read" ? "Email settings are not available for this account." : "Only administrators can change the shared mailbox." });
    return false;
  }
  return true;
}

/** Database Manager and Duplicate Engine are available to management, the CEO and to
 * regular members (NOC Agents). Read-only accounts are denied.
 * This mirrors the existing NocToolsOnly front-end route gate without granting
 * broader administrator access to the rest of the API.
 */
function requireNocToolsAccess(
  req: Request,
  res: Parameters<IRouter["get"]>[1] extends never ? never : any,
): boolean {
  const role = memberRole(req);
  if (role === "read_only_member") {
    res.status(403).json({ error: "Read-only accounts cannot access data-management tools." });
    return false;
  }
  if (["admin", "super_admin", "superadmin"].includes(role)) return true;
  // The CEO may view and manage these two tools only; this grants no other admin power.
  if (role === "ceo" || role === "director") return true;
  // Every regular member (NOC Agent / team member) may use these two tools.
  if (role === "member") return true;
  res.status(403).json({ error: "NOC-level or administrator access required." });
  return false;
}

/**
 * Gate for the Cloud Administrator panel: user-role management and system
 * logs. Anyone else gets a plain 404 so the panel's existence is not revealed.
 * (The stored role value stays "superadmin" so existing accounts keep working.)
 */
function requireSuperadmin(
  req: Request,
  res: Parameters<IRouter["get"]>[1] extends never ? never : any,
): boolean {
  if (memberRole(req) !== "superadmin") {
    res.status(404).json({ error: "Not found" });
    return false;
  }
  return true;
}

type EmailProbeState = "checking" | "ready" | "unavailable" | "unconfigured";
let emailProbeCache: { smtp: { state: EmailProbeState }; imap: { state: EmailProbeState }; checkedAt: string | null } = {
  smtp: { state: "checking" }, imap: { state: "checking" }, checkedAt: null,
};
let emailProbeCheckedAt = 0;
let emailProbeInFlight: Promise<void> | null = null;
function emailProbeState(result: { ok: boolean; message: string }): EmailProbeState {
  if (result.ok) return "ready";
  return /incomplete|required|not configured|credentials are not configured/i.test(result.message)
    ? "unconfigured"
    : "unavailable";
}
function startCachedEmailProbe(config: ReturnType<typeof toConfig>) {
  if (!emailProbeInFlight && (!emailProbeCheckedAt || Date.now() - emailProbeCheckedAt > 60_000)) {
    emailProbeCache = { ...emailProbeCache, smtp: { state: "checking" }, imap: { state: "checking" } };
    emailProbeInFlight = Promise.all([
      testSmtpConnection(config, false),
      testImapConnection({ imapHost: config.imapHost, imapPort: config.imapPort, imapSecure: config.imapSecure, imapUsername: config.imapUsername, imapPassword: config.imapPassword }),
    ]).then(([smtp, imap]) => {
      emailProbeCache = { smtp: { state: emailProbeState(smtp) }, imap: { state: emailProbeState(imap) }, checkedAt: new Date().toISOString() };
      emailProbeCheckedAt = Date.now();
    }).catch(() => {
      emailProbeCache = { smtp: { state: "unavailable" }, imap: { state: "unavailable" }, checkedAt: new Date().toISOString() };
      emailProbeCheckedAt = Date.now();
    }).finally(() => { emailProbeInFlight = null; });
  }
  return emailProbeCache;
}

router.get("/monitoring/health", async (req, res): Promise<void> => {
  if (!requireAdmin(req, res)) return;
  const checkedAt = new Date().toISOString();
  let database = "healthy";
  let databaseError: string | null = null;
  try { await db.select({ id: operationRecordsTable.id }).from(operationRecordsTable).limit(1); }
  catch (error) { database = "unavailable"; databaseError = error instanceof Error ? error.message.slice(0, 180) : "Database probe failed"; }
  let mailbox: Record<string, unknown> = { state: "unknown" };
  let emailProbe = emailProbeCache;
  try {
    const config = toConfig(await getSupportEmailRecord());
    emailProbe = startCachedEmailProbe(config);
    mailbox = {
      state: !config.email ? "unconfigured" : config.verified ? "verified" : "unverified",
      autoSyncEnabled: config.autoSyncEnabled === true,
      lastSyncedAt: config.lastSyncedAt ?? null,
      syncWorkerRunning: isInboxAutoSyncRunning(),
    };
  } catch { mailbox = { state: "unavailable", syncWorkerRunning: isInboxAutoSyncRunning() }; }
  let activeMembers = 0; let openTickets = 0;
  if (database === "healthy") {
    const [members, tickets] = await Promise.all([records("team-member"), records("ticket")]);
    activeMembers = members.filter((m) => String(m.payload.status ?? "active") === "active").length;
    openTickets = tickets.filter((t) => !["resolved", "closed"].includes(String(t.payload.status ?? "").toLowerCase())).length;
  }
  const services = [
    { service: "database", state: database },
    { service: "api", state: "healthy" },
    { service: "ticket-routing", state: database === "healthy" ? (activeMembers ? "ready" : "no-active-members") : "unavailable" },
    { service: "email-integration", state: String(mailbox.state) },
    { service: "smtp-outbound", state: emailProbe.smtp.state },
    { service: "imap-inbox", state: emailProbe.imap.state },
    { service: "email-background-sync", state: isInboxAutoSyncRunning() ? (mailbox.autoSyncEnabled ? "running" : "idle") : "not-running" },
    { service: "noc-auto-escalation", state: isAutoEscalationRunning() ? "running" : "not-running" },
  ];
  res.json({ checkedAt, emailProbeCheckedAt: emailProbe.checkedAt, databaseError, services, metrics: { activeMembers, openTickets, uptimeSeconds: Math.floor((Date.now() - startedAt) / 1000) } });
});

router.get("/monitoring/alerts/acknowledgements", async (req, res): Promise<void> => {
  if (!requireAdmin(req, res)) return;
  const items = await records("monitoring-alert-ack");
  res.json(items.map((item) => ({ id: item.id, key: item.payload.key, acknowledgedAt: item.payload.acknowledgedAt, acknowledgedBy: item.payload.acknowledgedBy })).slice(0, 500));
});

router.post("/monitoring/alerts/acknowledgements", async (req, res): Promise<void> => {
  if (!requireAdmin(req, res)) return;
  const key = typeof req.body?.key === "string" ? req.body.key.trim().slice(0, 700) : "";
  if (!key) { res.status(400).json({ error: "Alert identity key is required." }); return; }
  const existing = (await records("monitoring-alert-ack")).find((item) => item.payload.key === key);
  if (existing) { res.json({ acknowledged: true, duplicate: true }); return; }
  const member = (req as Request & { member?: Stored }).member;
  const actorName = String(member?.payload.name ?? member?.payload.email ?? "Administrator");
  await create("monitoring-alert-ack", { key, acknowledgedAt: new Date().toISOString(), acknowledgedBy: actorName, memberId: member?.id ?? null });
  await activity("Monitoring alert acknowledged", "monitoring", key.slice(0, 220));
  res.json({ acknowledged: true, duplicate: false });
});

router.get("/dashboard/summary", async (req, res): Promise<void> => {
  if (!requireAdmin(req, res)) return;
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

// Security-type entries (sign-ins, role and account changes, audit) are for staff only.
const SECURITY_ACTIVITY = /secur|auth|sign[- ]?in|login|access|role|account|audit|password|session/i;
router.get("/activity", async (req, res): Promise<void> => {
  const viewer = (req as unknown as { member?: Stored }).member;
  const staff = roleRank(String(viewer?.payload.role ?? "member")) >= 1;
  const items = (await records("activity")).filter((item) => staff || !SECURITY_ACTIVITY.test(`${String(item.payload.category ?? "")} ${String(item.payload.action ?? "")}`));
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

router.get("/databases", async (req, res): Promise<void> => {
  if (!requireNocToolsAccess(req, res)) return;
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
  if (!requireNocToolsAccess(req, res)) return;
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
  if (!requireNocToolsAccess(req, res)) return;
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
  if (!requireNocToolsAccess(req, res)) return;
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
  if (!requireNocToolsAccess(req, res)) return;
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
  if (!requireNocToolsAccess(req, res)) return;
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
  if (!requireNocToolsAccess(req, res)) return;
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
    if (!requireNocToolsAccess(req, res)) return;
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
    if (!requireNocToolsAccess(req, res)) return;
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

router.get("/duplicate-analyses", async (req, res): Promise<void> => {
  if (!requireNocToolsAccess(req, res)) return;
  const items = await records("duplicate-analysis");
  res.json(items.map((item) => withDates(item)));
});

router.post("/duplicate-analyses", async (req, res): Promise<void> => {
  if (!requireNocToolsAccess(req, res)) return;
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
  const rawBody = req.body as Record<string, unknown> | undefined;
  const filename = String(parsed.data.name || rawBody?.filename || "upload.csv");
  const item = await create("duplicate-analysis", {
    filename,
    idColumn: parsed.data.idColumn,
    totalRows: parsed.data.rows.length,
    duplicateRows,
    uniqueRows: parsed.data.rows.length - duplicateRows,
    patterns,
  });
  await activity(
    "Duplicate analysis completed",
    "duplicates",
    filename,
  );
  res.status(201).json(withDates(item));
});

router.get(
  "/duplicate-analyses/:analysisId",
  async (req, res): Promise<void> => {
    if (!requireNocToolsAccess(req, res)) return;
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

router.get("/support/tickets", async (req, res): Promise<void> => {
  const items = await records("ticket");
  // Historical tickets must keep their existing references. Do not generate
  // a new DTI just because a legacy record has no recent reference.
  res.json(items.map((item) => ({ ...withDates(item), trackUrl: portalTrackUrl(item.payload.trackToken, req) })));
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
    trackToken: newPortalTrackToken(),
  });
  await activity("Support ticket created", "tickets", parsed.data.subject);
  void afterTicketCreated("ticket", item.id, "manual");
  void import("../lib/ticket-workspace-store").then((m) => m.syncLegacyTicket(item.id)).catch(() => undefined);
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
  const merged: Payload = { ...current.payload, ...body.data };
  // Keep every screen in sync: the register reads `managementStatus`, the inbox
  // reads `status` (same mapping the inline grid uses).
  const nextStatus = String((body.data as Payload).status ?? "");
  if (nextStatus && nextStatus !== current.payload.status) {
    const label =
      nextStatus === "resolved" ? "Resolved" : nextStatus === "in-progress" ? "In Progress" : "New";
    merged.managementStatus = label;
    merged.progressStage = label;
    merged.resolvedAt = label === "Resolved" ? new Date().toISOString() : null;
    if (label === "Resolved") merged.progressPercent = 100;
    merged.lastAction = `Status set to ${label}`;
    merged.lastActionAt = new Date().toISOString();
  }
  const item = await update("ticket", current.id, merged);
  if (!item) {
    res.status(404).json({ error: "Ticket not found" });
    return;
  }
  await activity("Support ticket updated", "tickets");
  void import("../lib/ticket-workspace-store").then((m) => m.syncLegacyTicket(item.id)).catch(() => undefined);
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
  void import("../lib/ticket-workspace-store").then((m) => m.removeLegacyTicketMirror(ticketId)).catch(() => undefined);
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
    const params = SendTicketReplyParams.safeParse({
      ticketId: asId(req.params.ticketId),
    });
    {
      // Enforce strict 9-role RBAC on legacy reply route too (read_only_member / ceo / director never reply).
      const actorMember = (req as Request & { member?: Stored }).member;
      const role = memberRole(req);
      if (role === "read_only_member" || role === "ceo" || role === "director") {
        res.status(403).json({ error: "Read-only roles cannot send ticket replies" });
        return;
      }
      const probe = params.success ? await one("ticket", params.data.ticketId) : undefined;
      const mine = Boolean(probe && actorMember && Number(probe.payload.assignedTo) === actorMember.id);
      if (role === "member" && !mine) {
        res.status(403).json({ error: "Only the assigned NOC agent or an admin can reply to this ticket" });
        return;
      }
    }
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
    let portalToken = String(ticket.payload.trackToken ?? '').trim();
    if (!/^[a-f0-9]{48}$/i.test(portalToken)) {
      portalToken = newPortalTrackToken();
      const refreshed = await update('ticket', ticket.id, { ...ticket.payload, trackToken: portalToken });
      if (refreshed) Object.assign(ticket, refreshed);
    }
    const result = await sendSupportEmailReply({
      to: recipient,
      replyTo: recipient,
      subject: wireSubject,
      body: outgoingText,
      html: rawHtml || null,
      messageId: ticket.payload.messageId as string | null | undefined,
      inReplyTo: thread.inReplyTo,
      references: thread.references,
      portalUrl: portalTrackUrl(portalToken, req),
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
      void import("../lib/ticket-workspace-store").then((m) => m.syncLegacyMessage(ticket.id, {
        channel: "email",
        direction: "outbound",
        senderName: String(member?.payload.name ?? "Operator"),
        senderEmail: member?.payload.email ? String(member.payload.email) : null,
        senderRole: String(member?.payload.role ?? "member"),
        dtoReference: dtoReference || null,
        subject: taggedSubject,
        bodyText: body.data.body,
        deliveryStatus: "sent",
      })).catch(() => undefined);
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
  if (!requireTicketIdAccess(req, res)) return;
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
  if (!requireTicketIdAccess(req, res)) return;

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

  let linkedPortalToken = linkedTicket ? String(linkedTicket.payload.trackToken ?? '').trim() : '';
  if (linkedTicket && !/^[a-f0-9]{48}$/i.test(linkedPortalToken)) {
    linkedPortalToken = newPortalTrackToken();
    const refreshed = await update('ticket', linkedTicket.id, { ...linkedTicket.payload, trackToken: linkedPortalToken });
    if (refreshed) linkedTicket = refreshed;
  }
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
        portalUrl: portalTrackUrl(linkedPortalToken, req),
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

let emailSelfHealRunning = false;

router.get("/support/email-config", async (req, res): Promise<void> => {
  if (!requireEmailAccess(req, res, "read")) return;
  const config = toConfig(await getSupportEmailRecord());
  // Self-heal: a saved mailbox that is marked unverified (for example after a
  // transient failure at save time) is re-tested, at most once a minute. The test
  // runs in the BACKGROUND: an unreachable or slow mail server used to hold this
  // request open, which left the settings screen stuck on "Loading…". The next
  // refresh shows the result.
  const lastTested = config.lastTestedAt ? Date.parse(config.lastTestedAt) : 0;
  if (
    !config.verified &&
    config.imapHost &&
    config.imapUsername &&
    config.imapPassword &&
    Date.now() - lastTested > 60_000 &&
    !emailSelfHealRunning
  ) {
    emailSelfHealRunning = true;
    void (async () => {
      try {
        const test = await testImapConnection(config);
        await saveSupportEmailConfig({
          verified: test.ok,
          lastTestedAt: new Date().toISOString(),
          lastTestMessage: test.message,
        });
      } catch (error) {
        console.warn("[support-email] background re-test failed", error);
        await saveSupportEmailConfig({
          lastTestedAt: new Date().toISOString(),
          lastTestMessage: "Connection test could not complete. Check the mail server settings.",
        }).catch(() => undefined);
      } finally {
        emailSelfHealRunning = false;
      }
    })();
  }
  res.json(publicConfig(config));
});

router.put("/support/email-config", async (req, res): Promise<void> => {
  if (!requireEmailAccess(req, res, "write")) return;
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
  if (!requireEmailAccess(req, res, "write")) return;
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
    if (!requireEmailAccess(req, res, "write")) return;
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
  if (!requireEmailAccess(req, res, "write")) return;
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
    if (!requireEmailAccess(req, res, "write")) return;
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

router.get("/chat/presence", async (req, res): Promise<void> => {
  const viewer = (req as Request & { member?: Stored }).member;
  if (!viewer) { res.status(401).json({ error: "Unauthorized" }); return; }
  const now = Date.now();
  const people = (await records("team-member")).filter((item) => String(item.payload.status ?? "active") === "active");
  res.json(people.map((item) => {
    const lastSeenAt = String(item.payload.lastSeenAt ?? "");
    const seen = Date.parse(lastSeenAt);
    return { id: item.id, name: String(item.payload.name ?? "Operator"), role: String(item.payload.role ?? "member"), lastSeenAt: lastSeenAt || null, online: Number.isFinite(seen) && now - seen <= 90_000 };
  }));
});

router.get("/chat/conversations", async (req, res): Promise<void> => {
  const currentMember = (req as Request & { member?: Stored }).member;
  const memberId = Number(currentMember?.id ?? 0);
  const items = (await records("conversation")).filter((item) => currentMember && canViewConversation(item, currentMember));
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

      const archivedMap = (item.payload.archivedAt ?? {}) as Record<string, unknown>;
      const archivedAt = memberId > 0 ? (archivedMap[String(memberId)] ?? null) : null;

      return { ...withDates(item), unreadCount, archivedAt };
    }),
  );
});

router.post("/chat/conversations/:conversationId/archive", async (req, res): Promise<void> => {
  const conversationId = asId(req.params.conversationId);
  const member = (req as Request & { member?: Stored }).member;
  const memberId = Number(member?.id ?? 0);
  if (!Number.isInteger(conversationId) || conversationId <= 0 || memberId <= 0) {
    res.status(400).json({ error: "Invalid conversation" });
    return;
  }
  const conversation = await one("conversation", conversationId);
  if (!conversation || !member || !canViewConversation(conversation, member)) {
    res.status(404).json({ error: "Conversation not found" });
    return;
  }
  const archived = Boolean((req.body as Record<string, unknown>)?.archived);
  const archivedMap = { ...(conversation.payload.archivedAt as Record<string, unknown> ?? {}) };
  archivedMap[String(memberId)] = archived ? new Date().toISOString() : null;
  await update("conversation", conversationId, { ...conversation.payload, archivedAt: archivedMap });
  res.json({ archived });
});

router.post("/chat/conversations", async (req, res): Promise<void> => {
  if (!requireCollab(req, res)) return;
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
  // `category` tags a group as one of the organization's standing rooms (Leaders / NOC / Managers)
  // instead of an ad-hoc group, so Team chat can show it under the right room. Only a leader
  // (Admin / Super Admin / Cloud Admin / Director / CEO) may start one of those three; anyone
  // who can create a group at all may still make an ordinary ad-hoc one (category left out).
  const ROOM_CATEGORIES = ["leaders", "noc", "managers"] as const;
  const rawCategory = (req.body as Record<string, unknown>)?.category;
  const category = typeof rawCategory === "string" && (ROOM_CATEGORIES as readonly string[]).includes(rawCategory) ? rawCategory : null;
  if (category && !isAdminRole(req)) { res.status(403).json({ error: "Only a leader can start a Leaders, NOC or Managers room." }); return; }
  const item = await create("conversation", {
    name: parsed.data.name,
    kind: parsed.data.kind,
    memberIds: parsed.data.memberIds,
    description:
      typeof rawDescription === "string" && rawDescription.trim()
        ? rawDescription.trim()
        : null,
    avatarUrl: typeof rawAvatarUrl === "string" ? rawAvatarUrl : null,
    category,
    createdById: ((req as Request & { member?: Stored }).member)?.id ?? null,
  });
  await activity("Conversation created", "chat", parsed.data.name);
  res.status(201).json(withDates(item));
});

router.delete(
  "/chat/conversations/:conversationId",
  async (req, res): Promise<void> => {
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
    const me = (req as Request & { member?: Stored }).member;

    // Deletion: a private 1-to-1 chat can be deleted by either of its two people; a group only by an admin (as before).
    const ownDirect = kind === "direct" && !!me && validMemberIds(conversation.payload.memberIds).includes(me.id);
    const ownGroup = kind === "group" && !!me && Number(conversation.payload.createdById) === me.id;
    if (!ownDirect && !ownGroup && !requireLeader(req, res)) return;
    if (kind !== "group" && !ownDirect) { // (ownGroup implies kind === "group")
      res.status(400).json({
        error: "Only group and private 1-to-1 conversations can be deleted.",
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
    if (!conversation || !member || !canViewConversation(conversation, member)) { res.status(404).json({ error: "Conversation not found" }); return; }

    if (memberId > 0) {
      await markConversationDelivered(parsed.data.conversationId, memberId);
    }

    const items = await records("chat-message");
    // "Clear chat" hides the history for the person who cleared it only; the other people still see it.
    const clearedMap = (conversation.payload.clearedAt ?? {}) as Record<string, unknown>;
    const clearedAt = Date.parse(String(clearedMap[String(memberId)] ?? ""));
    // "Remove for me" (hide-for-me) hides one specific message for the viewer only; everyone else still sees it.
    const hiddenIds = new Set(
      (await records("chat-message-hide"))
        .filter((row) => Number(row.payload.memberId) === memberId)
        .map((row) => Number(row.payload.messageId)),
    );
    const filtered = items.filter(
      (item) =>
        item.payload.conversationId === parsed.data.conversationId &&
        (!Number.isFinite(clearedAt) || item.createdAt.getTime() > clearedAt) &&
        !hiddenIds.has(item.id),
    );

    // Oldest first (like WhatsApp): the newest message is always at the bottom. records() returns newest first.
    filtered.sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime() || a.id - b.id);

    const result = [];
    for (const item of filtered) {
      result.push(await decorateChatMessage(item, conversation, memberId));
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
    const conversation = await one("conversation", conversationId);
    if (!member || !conversation || !canViewConversation(conversation, member)) { res.status(404).json({ error: "Conversation not found" }); return; }
    let quotedBody: string | null = null;
    if (params.data.quotedMessageId) {
      const quoted = await one("chat-message", params.data.quotedMessageId);
      quotedBody = quoted ? String(quoted.payload.body ?? "") : null;
    }
    const item = await create("chat-message", {
      conversationId,
      senderId: member?.id ?? 0,
      senderName: displayName(member?.payload.name, member?.payload.email),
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
      senderName: displayName(member?.payload.name, member?.payload.email),
    });
    // @mentions: tell each named person who can actually see this conversation. Never blocks sending.
    try {
      const all = await records("team-member");
      const hit = new Set(findMentions(String(params.data.body ?? ""), all.map((m) => ({ id: m.id, name: String(m.payload.name ?? "") })), Number(member.id)));
      for (const m of all) {
        if (hit.has(m.id) && canViewConversation(conversation, m)) {
          void notifyMember(m.id, `${String(member.payload.name ?? "Someone")} mentioned you in chat`, String(params.data.body ?? "").slice(0, 200), "/chat");
        }
      }
      // @oncall / @on-call: everyone on duty right now (who can see this chat) gets the alert.
      if (mentionsOnCall(String(params.data.body ?? ""))) {
        const onDuty = new Set((await getAgents()).filter((a) => a.onDuty === true && a.active).map((a) => a.id));
        for (const m of all) {
          if (onDuty.has(m.id) && m.id !== Number(member.id) && canViewConversation(conversation, m)) {
            void notifyMember(m.id, `${String(member.payload.name ?? "Someone")} called on-call in chat`, String(params.data.body ?? "").slice(0, 200), "/chat");
          }
        }
      }
    } catch { /* mentions are best effort */ }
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
    if (!conversation || !member || !canViewConversation(conversation, member)) {
      res.status(404).json({ error: "Conversation not found" });
      return;
    }

    await markConversationRead(conversationId, memberId);
    publish({ type: "chat-read", conversationId });
    res.sendStatus(204);
  },
);

router.post("/chat/messages/:messageId/pin", async (req, res): Promise<void> => {
  if (!requireLeader(req, res)) return;
  const messageId = asId(req.params.messageId);
  const message = Number.isInteger(messageId) ? await one("chat-message", messageId) : undefined;
  if (!message) { res.status(404).json({ error: "Message not found" }); return; }
  const pinnedAt = message.payload.pinnedAt ? null : new Date().toISOString();
  const saved = await update("chat-message", message.id, { ...message.payload, pinnedAt, pinnedBy: pinnedAt ? Number((req as Request & { member?: Stored }).member?.id ?? 0) : null });
  await activity(pinnedAt ? "Chat message pinned" : "Chat message unpinned", "chat", `Message #${message.id}`);
  publish({ type: "chat", conversationId: Number(message.payload.conversationId), messageId: message.id, senderId: 0, senderName: "System" });
  res.json(saved ? withDates(saved) : { id: message.id, pinnedAt });
});

router.post("/chat/messages/:messageId/reactions", async (req, res): Promise<void> => {
  const messageId = asId(req.params.messageId);
  const member = (req as Request & { member?: Stored }).member;
  const emoji = String(req.body?.emoji ?? "");
  const allowed = new Set(["👍", "❤️", "😂", "👀", "✅"]);
  if (!Number.isInteger(messageId) || !member || !allowed.has(emoji)) { res.status(400).json({ error: "Choose a supported reaction." }); return; }
  const message = await one("chat-message", messageId);
  if (!message) { res.status(404).json({ error: "Message not found" }); return; }
  const conversation = await one("conversation", Number(message.payload.conversationId));
  if (!conversation || !canViewConversation(conversation, member)) { res.status(404).json({ error: "Conversation not found" }); return; }
  const rows = await records("chat-message-reaction");
  const existing = rows.find((row) => Number(row.payload.messageId) === messageId && Number(row.payload.memberId) === member.id && row.payload.emoji === emoji);
  if (existing) await remove("chat-message-reaction", existing.id);
  else await create("chat-message-reaction", { messageId, memberId: member.id, memberName: String(member.payload.name ?? "Operator"), emoji, at: new Date().toISOString() });
  res.json({ changed: true, active: !existing });
});

router.patch("/chat/messages/:messageId", async (req, res): Promise<void> => {
  const messageId = asId(req.params.messageId);
  const member = (req as Request & { member?: Stored }).member;
  if (!Number.isInteger(messageId) || !member) {
    res.status(400).json({ error: "Invalid message" });
    return;
  }
  const message = await one("chat-message", messageId);
  if (!message) {
    res.status(404).json({ error: "Message not found" });
    return;
  }
  const isOwner = Number(message.payload.senderId ?? 0) === member.id;
  if (!isOwner && !isAdminRole(req)) {
    res.status(403).json({ error: "You can only edit your own messages." });
    return;
  }
  const body = String((req.body as Record<string, unknown>)?.body ?? "").trim();
  if (!body) {
    res.status(400).json({ error: "Message text cannot be empty." });
    return;
  }
  if (body.length > 4000) {
    res.status(400).json({ error: "Message is too long (max 4000 characters)." });
    return;
  }
  const saved = await update("chat-message", messageId, {
    ...message.payload,
    body,
    editedAt: new Date().toISOString(),
  });
  await activity("Chat message edited", "chat", `Message #${messageId}`);
  publish({ type: "chat", conversationId: Number(message.payload.conversationId), messageId, senderId: 0, senderName: "System" });
  res.json(saved ? withDates(saved) : { id: messageId, body });
});

router.post("/chat/messages/:messageId/hide-for-me", async (req, res): Promise<void> => {
  const messageId = asId(req.params.messageId);
  const member = (req as Request & { member?: Stored }).member;
  if (!Number.isInteger(messageId) || !member) {
    res.status(400).json({ error: "Invalid message" });
    return;
  }
  const message = await one("chat-message", messageId);
  if (!message) {
    res.status(404).json({ error: "Message not found" });
    return;
  }
  const existing = (await records("chat-message-hide")).find(
    (row) => Number(row.payload.messageId) === messageId && Number(row.payload.memberId) === member.id,
  );
  if (!existing) {
    await create("chat-message-hide", { messageId, memberId: member.id, at: new Date().toISOString() });
  }
  res.sendStatus(204);
});

router.post("/chat/messages/:messageId/forward", async (req, res): Promise<void> => {
  const messageId = asId(req.params.messageId);
  const member = (req as Request & { member?: Stored }).member;
  if (!Number.isInteger(messageId) || !member) {
    res.status(400).json({ error: "Invalid message" });
    return;
  }
  const message = await one("chat-message", messageId);
  if (!message) {
    res.status(404).json({ error: "Message not found" });
    return;
  }
  const sourceConversation = await one("conversation", Number(message.payload.conversationId));
  if (!sourceConversation || !canViewConversation(sourceConversation, member)) {
    res.status(404).json({ error: "Message not found" });
    return;
  }
  const rawTargets = (req.body as Record<string, unknown>)?.toConversationIds;
  const targetIds = Array.isArray(rawTargets)
    ? Array.from(new Set(rawTargets.map((value) => Number(value)).filter((value) => Number.isInteger(value) && value > 0)))
    : [];
  if (targetIds.length === 0) {
    res.status(400).json({ error: "Choose at least one conversation to forward to." });
    return;
  }
  if (targetIds.length > 10) {
    res.status(400).json({ error: "You can forward to at most 10 conversations at once." });
    return;
  }
  const createdIds: number[] = [];
  for (const targetId of targetIds) {
    const target = await one("conversation", targetId);
    if (!target || !canViewConversation(target, member)) continue;
    const forwarded = await create("chat-message", {
      conversationId: targetId,
      senderId: member.id,
      senderName: displayName(member.payload.name, member.payload.email),
      senderEmail: member.payload.email ?? null,
      senderRole: member.payload.role ?? "member",
      body: String(message.payload.body ?? ""),
      attachmentName: message.payload.attachmentName ?? null,
      attachmentUrl: message.payload.attachmentUrl ?? null,
      forwardedFromId: messageId,
      forwardedFromName: String(message.payload.senderName ?? "someone"),
    });
    createdIds.push(forwarded.id);
    publish({ type: "chat", conversationId: targetId, messageId: forwarded.id, senderId: member.id, senderName: displayName(member.payload.name, member.payload.email) });
  }
  if (createdIds.length === 0) {
    res.status(403).json({ error: "You don't have access to any of the chosen conversations." });
    return;
  }
  await activity("Chat message forwarded", "chat", `Message #${messageId} to ${createdIds.length} conversation(s)`);
  res.status(201).json({ forwarded: createdIds.length });
});

router.delete("/chat/messages/:messageId", async (req, res): Promise<void> => {
  const parsed = DeleteMessageParams.safeParse({
    messageId: asId(req.params.messageId),
  });
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }
  const member = (req as Request & { member?: Stored }).member;
  const message = await one("chat-message", parsed.data.messageId);
  if (!message) {
    res.status(404).json({ error: "Message not found" });
    return;
  }
  const isOwner = !!member && Number(message.payload.senderId ?? 0) === member.id;
  if (!isOwner && !isAdminRole(req)) {
    res.status(403).json({ error: "Leader access required" });
    return;
  }
  await remove("chat-message", parsed.data.messageId);
  await activity("Chat message deleted", "chat");
  publish({ type: "chat", conversationId: Number(message.payload.conversationId), messageId: parsed.data.messageId, senderId: 0, senderName: "System" });
  res.sendStatus(204);
});

router.get("/notifications", async (req, res): Promise<void> => {
  const member = (req as Request & { member?: Stored }).member;
  const memberId = Number(member?.id ?? 0);
  if (!memberId) {
    res.status(401).json({ error: "Unauthorized" });
    return;
  }

  const [messages, notices, meetings, tickets, followUps, receipts, conversations] =
    await Promise.all([
      records("chat-message"),
      records("notice"),
      records("meeting"),
      records("ticket"),
      records("ticket-followup"),
      records("notification-receipt"),
      records("conversation"),
    ]);
  const conversationsById = new Map(conversations.map((item) => [item.id, item]));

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
    const conversation = conversationsById.get(Number(message.payload.conversationId));
    if (!conversation || !member || !canViewConversation(conversation, member)) continue;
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

  const currentMemberForNotifications = (req as Request & { member?: Stored }).member;
  for (const notice of notices.slice(-80)) {
    if (!currentMemberForNotifications || !noticeVisibleToMember(notice.payload, currentMemberForNotifications)) continue;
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

  const reminderNow = Date.now();
  for (const meeting of meetings.slice(-50)) {
    if (!currentMemberForNotifications || !meetingVisibleToMember(meeting.payload, currentMemberForNotifications)) continue;
    const title = String(meeting.payload.title ?? "Meeting");
    const scheduledAt = String(meeting.payload.scheduledAt ?? "");
    result.push({
      id: `meeting-${meeting.id}`,
      kind: "meeting",
      targetId: meeting.id,
      title,
      body: `Scheduled for ${scheduledAt}`,
      createdAt: meeting.createdAt.toISOString(),
      read: isRead("meeting", meeting.id),
    });
    const startsAt = Date.parse(scheduledAt);
    // On-demand reminder visible to the intended audience in the 30 minutes
    // before start; receipt persistence prevents repeated unread reminders.
    if (Number.isFinite(startsAt) && startsAt >= reminderNow && startsAt <= reminderNow + 30 * 60_000) {
      const minutes = Math.max(1, Math.ceil((startsAt - reminderNow) / 60_000));
      result.push({
        id: `meeting-reminder-${meeting.id}`,
        kind: "meeting-reminder",
        targetId: meeting.id,
        title: `Meeting reminder: ${title}`,
        body: `Starts in about ${minutes} minute(s) · ${scheduledAt}`,
        createdAt: new Date(reminderNow).toISOString(),
        read: isRead("meeting-reminder", meeting.id),
      });
    }
  }

  for (const ticket of tickets.slice(-80)) {
    const assignedTo = String(ticket.payload.assignedTo ?? "");
    const sender = String(ticket.payload.sender ?? "");
    const email = String(member?.payload.email ?? "");
    // assignedTo stores the member id (older rows may hold the e-mail).
    if (assignedTo && assignedTo !== email && Number(assignedTo) !== memberId) continue;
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
  const isAdminMember = ["admin", "super_admin", "superadmin", "manager"].includes(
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

  // Persisted NOC notices for this person: assignments, escalations, shifts.
  for (const n of (await records("noc-notification")).filter((r) => Number(r.payload.memberId) === memberId).slice(0, 60)) {
    result.push({
      id: `noc-${n.id}`,
      kind: "noc",
      targetId: n.id,
      title: String(n.payload.title ?? "NOC update"),
      body: String(n.payload.body ?? ""),
      link: String(n.payload.link ?? ""),
      level: String(n.payload.level ?? "info"),
      createdAt: n.createdAt.toISOString(),
      read: isRead("noc", n.id),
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
      !["chat", "notice", "meeting", "meeting-reminder", "ticket", "followup", "noc"].includes(kind)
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

  const [messages, notices, meetings, tickets, receipts, conversations, followUps] = await Promise.all([
    records("chat-message"),
    records("notice"),
    records("meeting"),
    records("ticket"),
    records("notification-receipt"),
    records("conversation"),
    records("ticket-followup"),
  ]);
  const conversationsById = new Map(conversations.map((item) => [item.id, item]));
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

  const currentMember = (req as Request & { member?: Stored }).member;
  for (const message of messages) {
    const conversation = conversationsById.get(Number(message.payload.conversationId));
    if (Number(message.payload.senderId ?? 0) !== memberId && currentMember && conversation && canViewConversation(conversation, currentMember)) {
      await mark("chat", message.id);
    }
  }
  for (const notice of notices) {
    if (currentMember && noticeVisibleToMember(notice.payload, currentMember)) await mark("notice", notice.id);
  }
  const reminderNow = Date.now();
  for (const meeting of meetings) {
    if (!currentMember || !meetingVisibleToMember(meeting.payload, currentMember)) continue;
    await mark("meeting", meeting.id);
    const startsAt = Date.parse(String(meeting.payload.scheduledAt ?? ""));
    if (Number.isFinite(startsAt) && startsAt >= reminderNow && startsAt <= reminderNow + 30 * 60_000) {
      await mark("meeting-reminder", meeting.id);
    }
  }
  const email = String(currentMember?.payload.email ?? "");
  const isAdminMember = ["admin", "super_admin", "superadmin", "manager"].includes(String(currentMember?.payload.role ?? ""));
  for (const ticket of tickets) {
    const assignedTo = String(ticket.payload.assignedTo ?? "");
    const sender = String(ticket.payload.sender ?? "");
    if (assignedTo && assignedTo !== email && Number(assignedTo) !== memberId) continue;
    if (!assignedTo && sender && sender === email) continue;
    await mark("ticket", ticket.id);
  }
  const ticketsById = new Map(tickets.map((ticket) => [ticket.id, ticket]));
  for (const followUp of followUps) {
    const ticket = ticketsById.get(Number(followUp.payload.ticketId));
    const assignedTo = ticket?.payload.assignedTo;
    const assignedToMe = assignedTo != null && (Number(assignedTo) === memberId || String(assignedTo).toLowerCase() === email.toLowerCase());
    if (assignedTo && !assignedToMe && !isAdminMember) continue;
    if (followUp.payload.status === "new") await mark("followup", followUp.id);
  }
  for (const n of (await records("noc-notification")).filter((r) => Number(r.payload.memberId) === memberId)) await mark("noc", n.id);

  res.status(204).end();
});

function noticeMetadata(body: Record<string, unknown>) {
  const roleValue = String(body.targetRole ?? "all").trim();
  const allowedRoles = new Set(["all", "member", "admin", "super_admin", "director", "ceo", "superadmin"]);
  if (!allowedRoles.has(roleValue)) throw new Error("Choose a valid target role.");
  const teamIds = String(body.targetTeamIds ?? "").split(/[ ,]+/).map((v) => Number(v)).filter((id) => Number.isInteger(id) && id > 0).slice(0, 100);
  const priority = String(body.priority ?? "normal").toLowerCase();
  if (!["normal", "high", "critical"].includes(priority)) throw new Error("Choose a valid notice priority.");
  const expiresRaw = String(body.expiresAt ?? "").trim();
  const expiresAt = expiresRaw ? new Date(expiresRaw).toISOString() : null;
  if (expiresRaw && !expiresAt) throw new Error("Enter a valid expiry date.");
  return { targetRoles: roleValue === "all" ? [] : [roleValue], targetTeamIds: [...new Set(teamIds)], priority, pinned: body.pinned === true, expiresAt };
}

export function noticeVisibleToMember(payload: Record<string, unknown>, member: Stored): boolean {
  const roles = Array.isArray(payload.targetRoles) ? payload.targetRoles.map(String) : [];
  const teams = Array.isArray(payload.targetTeamIds) ? payload.targetTeamIds.map(Number) : [];
  const role = String(member.payload.role ?? "member");
  const memberTeams = Array.isArray(member.payload.teamIds) ? member.payload.teamIds.map(Number) : [];
  if (roles.length && !roles.includes(role)) return false;
  if (teams.length && !teams.some((id) => memberTeams.includes(id))) return false;
  const expiry = String(payload.expiresAt ?? "");
  if (expiry && Date.parse(expiry) <= Date.now() && !["superadmin", "super_admin", "admin"].includes(role)) return false;
  return true;
}

router.get("/notices", async (req, res): Promise<void> => {
  const member = (req as Request & { member?: Stored }).member;
  if (!member) { res.status(401).json({ error: "Unauthorized" }); return; }
  const items = (await records("notice")).filter((item) => noticeVisibleToMember(item.payload, member)).sort((a, b) => Number(Boolean(b.payload.pinned)) - Number(Boolean(a.payload.pinned)) || b.createdAt.getTime() - a.createdAt.getTime());
  res.json(items.map((item) => withDates(item)));
});

router.get("/notices/history", async (req, res): Promise<void> => {
  if (!requireLeader(req, res)) return;
  const items = await records("notice-history");
  res.json(items.slice(0, 100).map((item) => withDates(item)));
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
    if (!member || !noticeVisibleToMember(notice.payload, member)) { res.status(404).json({ error: "Notice not found" }); return; }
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
  if (!requireCollab(req, res)) return;
  const parsed = CreateNoticeBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }
  const member = (req as Request & { member?: Stored }).member;
  let metadata: ReturnType<typeof noticeMetadata>;
  try { metadata = noticeMetadata((req.body ?? {}) as Record<string, unknown>); }
  catch (error) { res.status(400).json({ error: error instanceof Error ? error.message : "Invalid notice targeting." }); return; }
  const item = await create("notice", {
    ...parsed.data, ...metadata,
    authorName: String(member?.payload.name ?? "Operator"),
    authorEmail: member?.payload.email ?? null,
    authorRole: member?.payload.role ?? "member",
    createdById: member?.id ?? null,
    // A Cloud Administrator broadcast is locked: only the Cloud Administrator can delete it.
    // The flag is honoured only when the sender really is the Cloud Administrator.
    broadcast: (req.body as Record<string, unknown> | undefined)?.broadcast === true && member?.payload.role === "superadmin",
  });
  await create("notice-history", { noticeId: item.id, action: "published", title: String(item.payload.title ?? ""), body: String(item.payload.body ?? ""), by: String(member?.payload.name ?? "Operator"), at: item.createdAt.toISOString() });
  await activity("Notice published", "notices", parsed.data.title);
  // Broadcast only a change signal, not protected announcement text; clients fetch
  // the notice through the role/team-filtered API before displaying it.
  publish({ type: "notice-changed", id: item.id, priority: String(item.payload.priority ?? "normal"), createdAt: item.createdAt.toISOString() });
  res.status(201).json(withDates(item));
});

router.patch("/notices/:noticeId", async (req, res): Promise<void> => {
  if (!requireCollab(req, res)) return;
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
  if (!ownsOrAdmin(req, current.payload)) { res.status(403).json({ error: "You can edit only your own notices." }); return; }
  const member = (req as Request & { member?: Stored }).member;
  let metadata: ReturnType<typeof noticeMetadata>;
  try { metadata = noticeMetadata({ ...current.payload, ...(req.body ?? {}) as Record<string, unknown> }); }
  catch (error) { res.status(400).json({ error: error instanceof Error ? error.message : "Invalid notice targeting." }); return; }
  await create("notice-history", { noticeId: current.id, action: "edited", title: String(current.payload.title ?? ""), body: String(current.payload.body ?? ""), by: String(member?.payload.name ?? "Operator"), at: new Date().toISOString() });
  const item = await update("notice", current.id, { ...current.payload, ...body.data, ...metadata });
  if (!item) { res.status(404).json({ error: "Notice not found" }); return; }
  res.json(withDates(item));
});

router.delete("/notices/:noticeId", async (req, res): Promise<void> => {
  if (!requireCollab(req, res)) return;
  const parsed = DeleteNoticeParams.safeParse({
    noticeId: asId(req.params.noticeId),
  });
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }
  const current = await one("notice", parsed.data.noticeId);
  const member = (req as Request & { member?: Stored }).member;
  if (current && !ownsOrAdmin(req, current.payload)) { res.status(403).json({ error: "You can delete only your own notices." }); return; }
  if (current?.payload.broadcast === true && member?.payload.role !== "superadmin") {
    res.status(403).json({ error: "This is a Cloud Administrator broadcast. Only the Cloud Administrator can delete it." });
    return;
  }
  if (current) await create("notice-history", { noticeId: current.id, action: "deleted", title: String(current.payload.title ?? ""), body: String(current.payload.body ?? ""), by: String(member?.payload.name ?? "Operator"), at: new Date().toISOString() });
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
  const role = memberRole(req);
  if (role !== "superadmin" && role !== "super_admin") { res.status(404).json({ error: "Not found" }); return; }
  const items = await records("team-member");
  res.json(items.map((item) => memberView(item)));
});

router.patch(
  "/team/members/:memberId/role",
  async (req, res): Promise<void> => {
    // Only the Cloud Administrator panel can assign or change roles — admins have
    // full CRUD everywhere else, but never over other people's roles.
    if (!requireSuperadmin(req, res)) return;
    const params = UpdateMemberRoleParams.safeParse({
      memberId: asId(req.params.memberId),
    });
    const requestedRole = typeof req.body?.role === "string" ? req.body.role : "";
    const allowedRoles = new Set<Role>(["member", "admin", "super_admin", "director", "ceo", "superadmin", "read_only_member", "finance_manager", "hr_manager"]);
    if (!params.success || !allowedRoles.has(requestedRole as Role)) {
      res.status(400).json({ error: "Invalid role update" });
      return;
    }
    const current = await one("team-member", params.data.memberId);
    if (!current) {
      res.status(404).json({ error: "NOC personnel not found" });
      return;
    }
    const actorM = (req as Request & { member?: Stored }).member;
    if (actorM) {
      const verdict = mayManageAccount(
        { id: actorM.id, role: String(actorM.payload.role ?? ""), platformOwner: hasPlatformFlag(actorM.payload) },
        { id: current.id, role: String(current.payload.role ?? ""), platformOwner: hasPlatformFlag(current.payload) },
        platformOwnerConfigured(process.env.PLATFORM_OWNER_EMAIL),
      );
      if (!verdict.ok) { res.status(403).json({ error: verdict.reason }); return; }
    }
    if (
      current.payload.role === "superadmin" &&
      requestedRole !== "superadmin" &&
      (await records("team-member")).filter((m) => m.payload.role === "superadmin").length < 2
    ) {
      res.status(409).json({ error: "This is the last Cloud Administrator and cannot be demoted." });
      return;
    }
    const item = await update("team-member", current.id, {
      ...current.payload,
      role: requestedRole as Role,
    });
    if (!item) {
      res.status(404).json({ error: "NOC personnel not found" });
      return;
    }
    await activity(
      "Team role updated",
      "team",
      `${current.payload.name ?? "Member"} → ${requestedRole}`,
    );
    // Role and permission changes must reach open sessions immediately, even
    // when this compatibility endpoint is used instead of /org/users/:id.
    publish({ type: "member-changed", memberId: current.id });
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
  if (!requireLayer(req, res, "remove accounts")) return;
  const memberId = asId(req.params.memberId);
  if (Number.isNaN(memberId)) {
    res.status(400).json({ error: "Invalid NOC personnel" });
    return;
  }
  const target = await one("team-member", memberId);
  if (!target) {
    res.status(404).json({ error: "NOC personnel not found" });
    return;
  }
  const caller = (req as Request & { member?: Stored }).member;
  if (caller && caller.id === memberId) {
    res.status(400).json({ error: "You cannot remove your own account." });
    return;
  }
  if (caller) {
    const verdict = mayManageAccount(
      { id: caller.id, role: String(caller.payload.role ?? ""), platformOwner: hasPlatformFlag(caller.payload) },
      { id: target.id, role: String(target.payload.role ?? ""), platformOwner: hasPlatformFlag(target.payload) },
      platformOwnerConfigured(process.env.PLATFORM_OWNER_EMAIL),
    );
    if (!verdict.ok) { res.status(403).json({ error: verdict.reason }); return; }
  }
  await remove("team-member", memberId);
  await activity(
    "NOC personnel removed",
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
  // Recovery is for the owner only: even with the key, the caller's stored
  // (Clerk-verified) email must be the Cloud Administrator address.
  if (String(member.payload.email ?? "").trim().toLowerCase() !== ownerEmailFrom(process.env.SUPERADMIN_EMAIL)) {
    res.status(403).json({ error: "Recovery is limited to the Cloud Administrator email." });
    return;
  }
  const item = await update("team-member", member.id, {
    ...member.payload,
    role: "superadmin" as Role,
    status: "active",
  });
  await activity(
    "Cloud Administrator bootstrap",
    "team",
    String(member.payload.name ?? "Operator"),
  );
  res.json(withDates(item ?? member));
});

/** One audit event per authenticated Clerk session. The server derives the
 * session identity from verified auth, never from request-body input. */
const signInEventInFlight = new Set<string>();
router.post("/auth/sign-in-event", async (req, res): Promise<void> => {
  const auth = getAuth(req);
  const sessionId = String(auth.sessionId ?? "").trim();
  const member = (req as Request & { member?: Stored }).member;
  if (!auth.userId || !sessionId || !member) {
    res.status(401).json({ error: "Authenticated session required" });
    return;
  }
  if (signInEventInFlight.has(sessionId)) {
    res.status(200).json({ recorded: false, reason: "already-recording" });
    return;
  }
  signInEventInFlight.add(sessionId);
  try {
    await recordDevice(req, auth.userId, sessionId).catch(() => undefined);
    const activityRows = await records("activity");
    const existing = activityRows.find((item) => item.payload.action === "User signed in" && item.payload.sessionId === sessionId)
      || (hasRecentEquivalentAuthEvent(activityRows, { action: "User signed in", detail: `${String(member.payload.name ?? "User")} · ${String(member.payload.email ?? "")}` }) ? true : undefined);
    if (existing) {
      res.status(200).json({ recorded: false, reason: "already-recorded" });
      return;
    }
    // The activity row itself is the canonical audit record and idempotency marker.
    // Avoid a second marker write that could split the audit trail on partial failure.
    await create("activity", { action: "User signed in", category: "auth", detail: `${String(member.payload.name ?? "User")} · ${String(member.payload.email ?? "")}`, sessionId, eventSource: "authenticated-shell" });
    res.status(201).json({ recorded: true });
  } finally {
    signInEventInFlight.delete(sessionId);
  }
});

/** One sign-out audit record per authenticated Clerk session, without affecting sign-in idempotency. */
const signOutEventInFlight = new Set<string>();
router.post("/auth/sign-out-event", async (req, res): Promise<void> => {
  const auth = getAuth(req);
  const sessionId = String(auth.sessionId ?? "").trim();
  const member = (req as Request & { member?: Stored }).member;
  if (!auth.userId || !sessionId || !member) { res.status(401).json({ error: "Authenticated session required" }); return; }
  if (signOutEventInFlight.has(sessionId)) { res.status(200).json({ recorded: false, reason: "already-recording" }); return; }
  signOutEventInFlight.add(sessionId);
  try {
    const activityRows = await records("activity");
    const existing = activityRows.find((item) => item.payload.action === "User signed out" && item.payload.sessionId === sessionId)
      || (hasRecentEquivalentAuthEvent(activityRows, { action: "User signed out", detail: `${String(member.payload.name ?? "User")} · ${String(member.payload.email ?? "")}` }) ? true : undefined);
    if (existing) { res.status(200).json({ recorded: false, reason: "already-recorded" }); return; }
    await create("activity", { action: "User signed out", category: "auth", detail: `${String(member.payload.name ?? "User")} · ${String(member.payload.email ?? "")}`, sessionId, eventSource: "sign-out-control" });
    res.status(201).json({ recorded: true });
  } finally { signOutEventInFlight.delete(sessionId); }
});

/** Cloud Administrator-only visibility into recent system activity across the app. */
router.get("/admin/system-log", async (req, res): Promise<void> => {
  if (!requireSuperadmin(req, res)) return;
  // Session-scoped idempotency happens in /auth/sign-in-event. Do not collapse
  // events by user/time here: a user can legitimately create two sessions close together.
  // Repeated sign-in/out rows (several sessions within 2 minutes) are shown once.
  // Stored rows are untouched; this only affects what the log displays.
  const items = collapseAuthDuplicates(await records("activity"));
  res.json(items.slice(0, 200).map((item) => withDates(item)));
});

/** Cloud Administrator-only: permanently wipes the system activity log. */
router.delete("/admin/system-log", async (req, res): Promise<void> => {
  if (!requireSuperadmin(req, res)) return;
  await db
    .delete(operationRecordsTable)
    .where(eq(operationRecordsTable.entity, "activity"));
  bumpRecords("activity");
  res.status(204).end();
});

/** Cloud Administrator-only: removes a single log entry (row-level clear, not a bulk wipe). */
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

export function meetingVisibleToMember(payload: Record<string, unknown>, member: Stored): boolean {
  const roleTarget = String(payload.targetRole ?? "all");
  const teams = Array.isArray(payload.targetTeamIds) ? payload.targetTeamIds.map(Number) : [];
  const memberTeams = Array.isArray(member.payload.teamIds) ? member.payload.teamIds.map(Number) : [];
  const role = String(member.payload.role ?? "member");
  if (roleTarget !== "all" && roleTarget !== role) return false;
  if (teams.length && !teams.some((id) => memberTeams.includes(id))) return false;
  const invites = Array.isArray(payload.inviteeIds) ? payload.inviteeIds.map(Number) : [];
  if (invites.length && !invites.includes(member.id)) return false;
  return true;
}

router.get("/meetings", async (req, res): Promise<void> => {
  const member = (req as Request & { member?: Stored }).member;
  if (!member) { res.status(401).json({ error: "Unauthorized" }); return; }
  const role = String(member.payload.role ?? "member");
  const items = (await records("meeting")).filter((item) => ["superadmin", "super_admin", "admin"].includes(role) || Number(item.payload.createdById) === member.id || meetingVisibleToMember(item.payload, member)); // the organiser always sees their own meeting
  const rsvps = await records("meeting-rsvp");
  res.json(items.map((item) => ({ ...withDates(item), rsvpStatus: String(rsvps.find((r) => Number(r.payload.meetingId) === item.id && Number(r.payload.memberId) === member.id)?.payload.status ?? "none") })));
});

router.post("/meetings/:meetingId/rsvp", async (req, res): Promise<void> => {
  const meetingId = asId(req.params.meetingId);
  const member = (req as Request & { member?: Stored }).member;
  const status = String(req.body?.status ?? "");
  if (!member || !Number.isInteger(meetingId) || !["accepted", "declined", "tentative"].includes(status)) { res.status(400).json({ error: "Choose accepted, declined or tentative." }); return; }
  const meeting = await one("meeting", meetingId);
  const role = String(member.payload.role ?? "member");
  const canManageAllMeetings = ["superadmin", "super_admin", "admin"].includes(role);
  if (!meeting || (!canManageAllMeetings && !meetingVisibleToMember(meeting.payload, member))) { res.status(404).json({ error: "Meeting not found" }); return; }
  const rows = await records("meeting-rsvp");
  const current = rows.find((row) => Number(row.payload.meetingId) === meetingId && Number(row.payload.memberId) === member.id);
  const payload = { meetingId, memberId: member.id, memberName: String(member.payload.name ?? "Operator"), status, updatedAt: new Date().toISOString() };
  if (current) await update("meeting-rsvp", current.id, { ...current.payload, ...payload }); else await create("meeting-rsvp", payload);
  await activity("Meeting RSVP updated", "meetings", `#${meetingId}: ${status}`);
  res.json({ meetingId, status });
});

const MEETING_PROVIDERS = ["internal", "zoom", "google-meet", "teams"] as const;
const JITSI_DOMAIN = process.env.JITSI_DOMAIN?.trim() || "meet.jit.si";

router.post("/meetings", async (req, res): Promise<void> => {
  if (!requireCollab(req, res)) return;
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

  const targetRole = typeof body.targetRole === "string" ? body.targetRole : "all";
  const allowedTargetRoles = new Set(["all", "member", "admin", "super_admin", "director", "ceo", "superadmin"]);
  if (!allowedTargetRoles.has(targetRole)) {
    res.status(400).json({ error: "Invalid meeting audience role." });
    return;
  }
  const targetTeamIds = Array.isArray(body.targetTeamIds)
    ? [...new Set(body.targetTeamIds.map(Number).filter((id) => Number.isSafeInteger(id) && id > 0))].slice(0, 100)
    : String(body.targetTeamIds ?? "").split(/[ ,]+/).map(Number).filter((id) => Number.isSafeInteger(id) && id > 0).slice(0, 100);
  const agenda = typeof body.agenda === "string" ? body.agenda.trim().slice(0, 4000) : "";
  const notes = typeof body.notes === "string" ? body.notes.trim().slice(0, 8000) : "";
  const item = await create("meeting", {
    title: parsed.data.title,
    provider,
    joinUrl,
    roomName,
    scheduledAt: parsed.data.scheduledAt,
    anydeskId: rawAnydeskId || null,
    agenda,
    notes,
    targetRole,
    targetTeamIds,
    createdById: ((req as Request & { member?: Stored }).member)?.id ?? null,
    createdByName: String(((req as Request & { member?: Stored }).member)?.payload.name ?? ""),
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
  if (!requireCollab(req, res)) return;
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
  if (!ownsOrAdmin(req, meeting.payload)) { res.status(403).json({ error: "You can delete only meetings you created." }); return; }
  await remove("meeting", meetingId);
  await activity("Meeting deleted", "meetings", `#${meetingId}`);
  res.status(204).end();
});

export default router;
