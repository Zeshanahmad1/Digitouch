/**
 * Shift handover sign-off: hand your shift to a colleague, they get an alert and an e-mail, they acknowledge, anyone can print the report.
 * Pure rules (no database): the route in routes/handover.ts stores and sends.
 */
export const HANDOVER_ENTITY = "handover";
export type HandoverStatus = "pending" | "acknowledged";
export interface Snapshot { openTickets: number; urgent: number; overdue: number }
export interface HandoverData {
  fromId: number; fromName: string; toId: number; toName: string; summary: string; status: HandoverStatus; createdAt: string; ackAt: string; snapshot: Snapshot;
}
export const BOXES = ["received", "sent", "all"] as const;
export type Box = (typeof BOXES)[number];

const clean = (v: unknown): string => String(v ?? "").replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, " ").trim();

export function parseHandover(body: unknown): { ok: true; toId: number; summary: string } | { ok: false; error: string } {
  const b = (typeof body === "object" && body !== null ? body : {}) as Record<string, unknown>;
  const toId = Number(b.toId);
  const summary = clean(b.summary).slice(0, 4000);
  if (!Number.isInteger(toId) || toId <= 0) return { ok: false, error: "Choose who you are handing over to." };
  if (summary.length < 10) return { ok: false, error: "Write the handover note (at least 10 characters)." };
  return { ok: true, toId, summary };
}

export function snapshotOf(tickets: Array<{ status?: unknown; priority?: unknown; overdue?: unknown; dueAt?: unknown }>, now: Date): Snapshot {
  const open = tickets.filter((t) => !["resolved", "closed", "done"].includes(String(t.status ?? "open").toLowerCase()));
  const due = (t: { overdue?: unknown; dueAt?: unknown }) => t.overdue === true || (typeof t.dueAt === "string" && Date.parse(t.dueAt) < now.getTime());
  return { openTickets: open.length, urgent: open.filter((t) => ["urgent", "critical"].includes(String(t.priority ?? "").toLowerCase())).length, overdue: open.filter(due).length };
}

export const isManagement = (role: string): boolean => ["admin", "super_admin", "superadmin"].includes(role);

export function inBox(row: Pick<HandoverData, "fromId" | "toId">, box: Box, me: number): boolean {
  if (box === "received") return row.toId === me;
  if (box === "sent") return row.fromId === me;
  return row.toId === me || row.fromId === me;
}
/** Management can see every handover in "all"; everybody else sees only their own. */
export function visible(row: Pick<HandoverData, "fromId" | "toId">, box: Box, me: number, management: boolean): boolean {
  return box === "all" && management ? true : inBox(row, box, me);
}
export function canDelete(row: Pick<HandoverData, "fromId" | "toId" | "status">, me: number, management: boolean): boolean {
  if (management) return true;
  return row.status === "acknowledged" && (row.fromId === me || row.toId === me);
}
export function acknowledge(row: HandoverData, me: number, now: Date): HandoverData {
  if (row.toId !== me) throw new Error("Only the person you handed over to can acknowledge it.");
  if (row.status === "acknowledged") return row;
  return { ...row, status: "acknowledged", ackAt: now.toISOString() };
}
