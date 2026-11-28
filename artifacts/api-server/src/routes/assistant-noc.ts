/** Data side of the assistant's NOC answers (read-only). Used by routes/assistant.ts. */
import { records } from "./operation";
import { ENTITY, adapt, getAgents, rows } from "../lib/noc-engine";
import type { Kind } from "../lib/noc-engine";
import { WR, canView as canViewRooms, ownerOf, statusOf as roomStatus } from "../lib/war-room";
import { CH, canView as canViewChanges, isActive, statusOf as changeStatus } from "../lib/change-mgmt";
import { filterAlarms, formatAlarms, formatBoard, formatChanges, formatRooms, formatSlaRisk, slaRisk, type AlarmLine, type Board, type ChangeLine, type NocIntent, type RoomLine, type RiskTicket } from "../lib/assistant-noc";

const clean = (v: unknown) => String(v ?? "").trim();
export type NocAnswer = { text: string; action?: { type: "navigate"; path: string; label: string } };

async function alarms(): Promise<AlarmLine[]> {
  return (await rows("noc-alarm"))
    .filter((r) => clean(r.payload.status) === "firing" && r.payload.suppressed !== true)
    .map((r) => ({ severity: clean(r.payload.severity) || "P4", host: clean(r.payload.host), summary: clean(r.payload.summary) || clean(r.payload.title), at: r.createdAt.toISOString() }));
}

async function openRooms(): Promise<RoomLine[]> {
  const [heads, evs] = await Promise.all([records(WR.room), records(WR.ev)]);
  const by = new Map<number, Array<{ id: number; type: string; ownerId?: number; ownerName?: string }>>();
  for (const e of evs) {
    const k = Number(e.payload.roomId);
    const l = by.get(k) ?? [];
    l.push({ id: e.id, type: clean(e.payload.type), ownerId: e.payload.ownerId ? Number(e.payload.ownerId) : undefined, ownerName: clean(e.payload.ownerName) || undefined });
    by.set(k, l);
  }
  const out: RoomLine[] = [];
  for (const h of heads) {
    const events = (by.get(h.id) ?? []).sort((a, b) => a.id - b.id);
    const status = roomStatus(events);
    if (status === "resolved") continue;
    const owner = ownerOf({ openedById: Number(h.payload.openedById), openedBy: clean(h.payload.openedByName) }, events);
    out.push({ id: h.id, severity: clean(h.payload.severity) || "P3", title: clean(h.payload.title), status, owner: owner.name });
  }
  return out;
}

async function activeChanges(): Promise<ChangeLine[]> {
  const [heads, evs] = await Promise.all([records(CH.req), records(CH.ev)]);
  const by = new Map<number, Array<{ id: number; type: string; byId: number; outcome?: string }>>();
  for (const e of evs) {
    const k = Number(e.payload.changeId);
    const l = by.get(k) ?? [];
    l.push({ id: e.id, type: clean(e.payload.type), byId: Number(e.payload.byId), outcome: clean(e.payload.outcome) || undefined });
    by.set(k, l);
  }
  const out: ChangeLine[] = [];
  for (const h of heads) {
    const needed = Number(h.payload.needed) || 1;
    const st = changeStatus(needed, by.get(h.id) ?? []);
    if (!isActive(st.status)) continue;
    out.push({ id: h.id, title: clean(h.payload.title), risk: clean(h.payload.risk) || "medium", status: st.status, startsAt: clean(h.payload.startsAt), approvals: st.approvals, needed });
  }
  return out;
}

async function riskTickets(memberId: number, mgmt: boolean, now: number) {
  const list: RiskTicket[] = [];
  for (const kind of ["ticket", "complaint"] as Kind[]) {
    for (const r of await rows(ENTITY[kind])) {
      const t = adapt(kind, r);
      if (!t.open || (!mgmt && t.assigneeId !== memberId)) continue;
      list.push({ ref: t.ref, subject: t.subject, priority: t.priority, dueAt: t.dueAt, assigneeName: t.assigneeName });
    }
  }
  return slaRisk(list, now);
}

export async function answerNoc(intent: NocIntent, who: { id: number; role: string }, mgmt: boolean, now: number): Promise<NocAnswer> {
  switch (intent.kind) {
    case "alarms": {
      const list = filterAlarms(await alarms(), intent.routeOnly, intent.criticalOnly);
      return { text: formatAlarms(list, intent), action: { type: "navigate", path: "/monitoring", label: "Open Monitoring" } };
    }
    case "incidents": {
      if (!canViewRooms(who.role)) return { text: "Your role cannot open the Incident War Room." };
      return { text: formatRooms(await openRooms()), action: { type: "navigate", path: "/war-room", label: "Open War Room" } };
    }
    case "changes": {
      if (!canViewChanges(who.role)) return { text: "Your role cannot open Change Management." };
      return { text: formatChanges(await activeChanges()), action: { type: "navigate", path: "/change-management", label: "Open Change Management" } };
    }
    case "sla_risk":
      return { text: formatSlaRisk(await riskTickets(who.id, mgmt, now)), action: { type: "navigate", path: "/tickets", label: "Open Tickets" } };
    case "board": {
      const [al, tickets, onDuty] = await Promise.all([alarms(), riskTickets(who.id, mgmt, now), getAgents()]);
      const rooms = canViewRooms(who.role) ? await openRooms() : [];
      const changes = canViewChanges(who.role) ? await activeChanges() : [];
      const board: Board = {
        alarmsP1: al.filter((a) => a.severity === "P1").length, alarmsOpen: al.length,
        incidents: rooms.length, incidentsP1: rooms.filter((r) => r.severity === "P1").length,
        changesActive: changes.length, changesWaiting: changes.filter((c) => c.status === "pending_approval").length,
        slaRisk: tickets.length, slaOverdue: tickets.filter((t) => t.minutes < 0).length,
        onDuty: onDuty.filter((a) => a.active && a.onDuty === true).length,
      };
      return { text: formatBoard(board), action: { type: "navigate", path: "/noc-operations", label: "Open NOC Operations" } };
    }
  }
}
