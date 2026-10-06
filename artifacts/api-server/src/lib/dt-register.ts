// artifacts/api-server/src/lib/dt-register.ts
/**
 * DT register — one stored table ("dt-register") with a row for every
 *   DTI            incoming ticket (mail received)
 *   DTO            outgoing reply sent on a ticket
 *   FOLLOW_UP      customer follow-up mail on an existing ticket
 *   FOLLOW_UP_REPLY outgoing reply that answers a follow-up
 *
 * Every row carries the ticket's three numbers:
 *   DTI  date-time number of the incoming mail   (DTI20261002927)
 *   DTT  ticket mask                              (DTT-123456)
 *   DTO  date-time number of the reply            (DTO20261002941)
 * A DTO row always repeats the SAME DTI and DTT of its ticket.
 *
 * Rows are written when the event happens and `syncRegister()` back-fills
 * anything that predates the register, so old tickets show up too. Sync only
 * ADDS fields (dtiNumber / dttNumber / dtoNumber); nothing existing changes.
 */
import {
  create,
  records,
  update,
  type Payload,
  type Stored,
} from "../routes/operation";
import { isValidTicketId } from "./ticket-id";
import { uniqueTimestampRef, type TimestampPrefix } from "./ticket-tags";

export const REGISTER_ENTITY = "dt-register";
const FOLLOWUP_ENTITY = "ticket-followup";

export type RegisterKind = "DTI" | "DTO" | "FOLLOW_UP" | "FOLLOW_UP_REPLY";

const clean = (value: unknown) => String(value ?? "").trim();
const TS_PREFIXED = /^DT[IO]\d{9,14}$/i;

/* ---------- number issuing ---------- */

const RESERVED = new Map<string, number>(); // ref -> issued at (ms)

async function collectUsed(): Promise<Set<string>> {
  const [tickets, replies, register] = await Promise.all([
    records("ticket"),
    records("ticket-reply"),
    records(REGISTER_ENTITY),
  ]);
  const used = new Set<string>();
  const add = (v: unknown) => {
    const s = clean(v).toUpperCase();
    if (TS_PREFIXED.test(s)) used.add(s);
  };
  for (const t of tickets) {
    add(t.payload.dtiNumber);
    add(t.payload.dtoNumber);
    add(t.payload.dtReference);
  }
  for (const r of replies) {
    add(r.payload.dtoNumber);
    add(r.payload.dtoReference);
  }
  for (const e of register) {
    add(e.payload.dtiNumber);
    add(e.payload.dtoNumber);
  }
  return used;
}

/** A free DTI/DTO number for `at`. Numbers handed out in the last 10 min stay reserved. */
export async function issueTimestampRef(
  prefix: TimestampPrefix,
  at: Date = new Date(),
): Promise<string> {
  const used = await collectUsed();
  const now = Date.now();
  for (const [ref, issuedAt] of RESERVED) {
    if (now - issuedAt > 10 * 60 * 1000) RESERVED.delete(ref);
    else used.add(ref);
  }
  const ref = uniqueTimestampRef(prefix, at, used);
  RESERVED.set(ref, now);
  return ref;
}

/* ---------- ticket numbers ---------- */

export type TicketNumbers = { dti: string; dtt: string; ticket: Stored };

/**
 * The DTI + DTT of a ticket. A ticket created before this feature has no
 * dtiNumber yet: it is derived from the time the mail was received and saved
 * back (additive field), so every later reply repeats the same DTI.
 */
export async function ensureTicketNumbers(
  ticket: Stored,
  usedShared?: Set<string>,
): Promise<TicketNumbers> {
  const p = ticket.payload;
  const ref = clean(p.dtReference);
  const dtt = clean(p.dttNumber) || (isValidTicketId(ref) ? ref : "");
  let dti =
    clean(p.dtiNumber) || (/^DTI\d{9,14}$/i.test(ref) ? ref.toUpperCase() : "");
  if (!dti && clean(p.dtType) !== "DTO") {
    const at = new Date(clean(p.receivedAt) || ticket.createdAt);
    if (usedShared) {
      dti = uniqueTimestampRef("DTI", at, usedShared);
      usedShared.add(dti);
    } else {
      dti = await issueTimestampRef("DTI", at);
    }
  }
  if (dti !== clean(p.dtiNumber) || dtt !== clean(p.dttNumber)) {
    const next = await update("ticket", ticket.id, {
      ...p,
      dtiNumber: dti || null,
      dttNumber: dtt || null,
    });
    if (next) return { dti, dtt, ticket: next };
  }
  return { dti, dtt, ticket };
}

/* ---------- stored rows ---------- */

export type RegisterRow = {
  key: string;
  kind: RegisterKind;
  ticketId: number;
  dtiNumber: string | null;
  dttNumber: string | null;
  dtoNumber: string | null;
  occurredAt: string;
  actorName: string | null; // who sent this mail
  actorEmail: string | null;
  subject: string;
  followUpId?: number | null;
  followUpSequence?: number | null;
  replyId?: number | null;
  deliveryStatus?: string | null;
};

export async function upsertRegisterRow(row: RegisterRow): Promise<Stored> {
  const existing = (await records(REGISTER_ENTITY)).find(
    (r) => r.payload.key === row.key,
  );
  if (existing) {
    return (
      (await update(REGISTER_ENTITY, existing.id, {
        ...existing.payload,
        ...row,
      })) ?? existing
    );
  }
  return create(REGISTER_ENTITY, row as unknown as Payload);
}

/** Best effort: the register must never block the mail flow it documents. */
export async function recordRegisterRow(row: RegisterRow): Promise<void> {
  try {
    await upsertRegisterRow(row);
  } catch {
    /* syncRegister() repairs a missing row on the next read */
  }
}

let syncing: Promise<void> | null = null;

/** Back-fills the register from tickets / replies / follow-ups. Idempotent. */
export function syncRegister(): Promise<void> {
  if (!syncing) {
    syncing = runSync().finally(() => {
      syncing = null;
    });
  }
  return syncing;
}

async function runSync(): Promise<void> {
  const [tickets, replies, followUps, register] = await Promise.all([
    records("ticket"),
    records("ticket-reply"),
    records(FOLLOWUP_ENTITY),
    records(REGISTER_ENTITY),
  ]);
  const have = new Map(register.map((r) => [clean(r.payload.key), r]));
  const used = await collectUsed();
  const numbers = new Map<number, TicketNumbers>();
  const byRef = new Map<string, Stored>();
  for (const t of tickets) byRef.set(clean(t.payload.dtReference).toUpperCase(), t);

  const numbersOf = async (t: Stored) => {
    let n = numbers.get(t.id);
    if (!n) {
      n = await ensureTicketNumbers(t, used);
      numbers.set(t.id, n);
    }
    return n;
  };
  const write = async (row: RegisterRow) => {
    const existing = have.get(row.key);
    if (!existing) {
      have.set(row.key, await create(REGISTER_ENTITY, row as unknown as Payload));
    } else if (
      row.dtiNumber !== existing.payload.dtiNumber ||
      row.dttNumber !== existing.payload.dttNumber
    ) {
      await update(REGISTER_ENTITY, existing.id, { ...existing.payload, ...row });
    }
  };

  // Tickets: DTI rows (and DTO rows for tickets created as outgoing).
  for (const t of tickets) {
    const p = t.payload;
    if (!clean(p.dtReference)) continue;
    const n = await numbersOf(t);
    const at = clean(p.receivedAt) || t.createdAt.toISOString();
    if (clean(p.dtType) === "DTO") {
      let dto = clean(p.dtoNumber);
      if (!dto) {
        dto = uniqueTimestampRef("DTO", new Date(at), used);
        used.add(dto);
        await update("ticket", t.id, { ...t.payload, dtoNumber: dto });
      }
      const linked = byRef.get(clean(p.linkedDti).toUpperCase());
      const ln = linked ? await numbersOf(linked) : undefined;
      await write({
        key: `TDO:${t.id}`,
        kind: "DTO",
        ticketId: linked?.id ?? t.id,
        dtiNumber: ln?.dti || null,
        dttNumber: ln?.dtt || n.dtt || null,
        dtoNumber: dto,
        occurredAt: at,
        actorName: clean(p.agent) || null,
        actorEmail: null,
        subject: clean(p.subject),
        deliveryStatus: clean(p.deliveryStatus) || null,
      });
      continue;
    }
    await write({
      key: `DTI:${t.id}`,
      kind: "DTI",
      ticketId: t.id,
      dtiNumber: n.dti || null,
      dttNumber: n.dtt || null,
      dtoNumber: null,
      occurredAt: at,
      actorName: clean(p.requesterName || p.senderName) || null,
      actorEmail: clean(p.requesterEmail || p.customerEmail || p.sender).toLowerCase() || null,
      subject: clean(p.cleanSubject || p.subject),
    });
  }

  // Follow-ups, oldest first, so each one can be matched to the reply that answered it.
  const fus = [...followUps].sort(
    (a, b) => Date.parse(clean(a.payload.receivedAt)) - Date.parse(clean(b.payload.receivedAt)),
  );
  const repliesByTicket = new Map<number, Stored[]>();
  for (const r of replies) {
    const id = Number(r.payload.ticketId);
    if (!repliesByTicket.has(id)) repliesByTicket.set(id, []);
    repliesByTicket.get(id)!.push(r);
  }
  for (const list of repliesByTicket.values())
    list.sort((a, b) => Date.parse(clean(a.payload.sentAt)) - Date.parse(clean(b.payload.sentAt)));

  const replyKindOverride = new Map<number, RegisterKind>();
  for (const f of fus) {
    const tid = Number(f.payload.ticketId);
    const at = Date.parse(clean(f.payload.receivedAt));
    const answer = (repliesByTicket.get(tid) ?? []).find(
      (r) => Date.parse(clean(r.payload.sentAt)) >= at && !replyKindOverride.has(r.id),
    );
    if (answer && !clean(answer.payload.replyKind)) replyKindOverride.set(answer.id, "FOLLOW_UP_REPLY");
    if (answer && !f.payload.answeredAt) {
      await update(FOLLOWUP_ENTITY, f.id, {
        ...f.payload,
        answeredAt: clean(answer.payload.sentAt) || null,
        answeredBy: clean(answer.payload.senderName) || null,
        answeredByReplyId: answer.id,
      });
    }
  }

  for (const f of fus) {
    const ticket = tickets.find((t) => t.id === Number(f.payload.ticketId));
    const n = ticket ? await numbersOf(ticket) : undefined;
    await write({
      key: `FU:${f.id}`,
      kind: "FOLLOW_UP",
      ticketId: Number(f.payload.ticketId),
      dtiNumber: n?.dti || null,
      dttNumber: n?.dtt || clean(f.payload.ticketReference) || null,
      dtoNumber: null,
      occurredAt: clean(f.payload.receivedAt) || f.createdAt.toISOString(),
      actorName: clean(f.payload.fromName) || null,
      actorEmail: clean(f.payload.from).toLowerCase() || null,
      subject: clean(f.payload.ticketSubject || f.payload.subject),
      followUpId: f.id,
      followUpSequence: Number(f.payload.sequence) || null,
    });
  }

  // Replies.
  for (const r of replies) {
    const ticket = tickets.find((t) => t.id === Number(r.payload.ticketId));
    const n = ticket ? await numbersOf(ticket) : undefined;
    const sentAt = clean(r.payload.sentAt) || r.createdAt.toISOString();
    let dto = clean(r.payload.dtoNumber);
    if (!dto) {
      const legacy = clean(r.payload.dtoReference).toUpperCase();
      dto = TS_PREFIXED.test(legacy) ? legacy : uniqueTimestampRef("DTO", new Date(sentAt), used);
      used.add(dto);
      await update("ticket-reply", r.id, { ...r.payload, dtoNumber: dto });
    }
    const kind: RegisterKind =
      clean(r.payload.replyKind) === "followup-reply" || replyKindOverride.get(r.id) === "FOLLOW_UP_REPLY"
        ? "FOLLOW_UP_REPLY"
        : "DTO";
    await write({
      key: `DTO:${r.id}`,
      kind,
      ticketId: Number(r.payload.ticketId),
      dtiNumber: n?.dti || null,
      dttNumber: n?.dtt || null,
      dtoNumber: dto,
      occurredAt: sentAt,
      actorName: clean(r.payload.senderName) || null,
      actorEmail: clean(r.payload.senderEmail).toLowerCase() || null,
      subject: clean(r.payload.subject),
      replyId: r.id,
      deliveryStatus: clean(r.payload.deliveryStatus) || null,
    });
  }
}
