/**
 * NOC questions for the in-app assistant (free, no AI service, English + Roman Urdu).
 * Pure: it understands the question and formats the answer. routes/assistant-noc.ts reads the data.
 * Read-only: nothing here changes a record.
 */
export type NocIntent =
  | { kind: "board" }
  | { kind: "sla_risk" }
  | { kind: "incidents" }
  | { kind: "changes" }
  | { kind: "alarms"; routeOnly: boolean; criticalOnly: boolean };

const norm = (s: string) => String(s ?? "").toLowerCase().replace(/[^\p{L}\p{N}#\-:\s]/gu, " ").replace(/\s+/g, " ").trim();

/** Returns the NOC question, or null so the normal assistant handles the message. */
export function parseNocIntent(message: string): NocIntent | null {
  const raw = String(message ?? "").trim().slice(0, 500);
  const t = norm(raw);
  if (!t) return null;
  if (/\b(DTT-?\d{6}|[A-Z]{2,5}-\d{3,})\b/i.test(raw)) return null; // a ticket reference: ticket commands own it
  if (/^\s*(?:find|search|look up|dhundo|dhoond|talash|task|reminder|remind me|assign|done|complete)\b/i.test(raw)) return null;

  if (/\b(noc (?:status|summary|board|overview)|status board|network status|situation|kya chal raha|sab kaisa|aaj ka noc)\b/.test(t)) return { kind: "board" };
  if (/\bsla\b.*\b(risk|warning|warn|breach|breaching|soon|danger|khatre)\b|\b(about to breach|breaching soon|near breach|due soon|due in|breach hone)\b/.test(t)) return { kind: "sla_risk" };
  if (/\b(incidents?|war ?rooms?|outages?|p1 rooms?)\b/.test(t)) return { kind: "incidents" };
  if (/\b(changes?|change requests?|change approvals?)\b/.test(t) && !/\b(change (?:my|the) (?:password|name|status|priority))\b/.test(t)) return { kind: "changes" };
  if (/\b(alarms?|alerts?|(?:routes?|gateways?|vendors?|links?|smpp|binds?)(?: is| are| ka| ki)? (?:down|fail|failing|band|kharab)|down (?:routes?|links?))\b/.test(t)) {
    return {
      kind: "alarms",
      routeOnly: /\b(routes?|gateways?|vendors?|links?|smpp|binds?)\b/.test(t),
      criticalOnly: /\b(critical|p1|urgent|major)\b/.test(t),
    };
  }
  return null;
}

export const NOC_HELP = [
  "• “noc status” gives the whole picture: alarms, incidents, changes, SLA risk",
  "• “alarms”, “critical alarms”, “route down” (open alarms, route/vendor/link ones for the last)",
  "• “incidents” or “war room” lists open incidents",
  "• “pending changes” lists changes waiting for approval or in progress",
  "• “sla risk” lists open tickets that are overdue or due within 2 hours",
];

export const NOC_SUGGESTIONS = ["NOC status", "Alarms", "Incidents", "Pending changes", "SLA risk"];

/* ------------------------------ formatting ------------------------------ */
const SEV: Record<string, number> = { P1: 0, P2: 1, P3: 2, P4: 3 };
export type AlarmLine = { severity: string; host: string; summary: string; at: string };
const ROUTE_WORDS = /\b(route|gateway|vendor|link|smpp|bind|sip|trunk|carrier|dlr)\b/i;

export function filterAlarms(list: AlarmLine[], routeOnly: boolean, criticalOnly: boolean): AlarmLine[] {
  return list
    .filter((a) => (!routeOnly || ROUTE_WORDS.test(`${a.host} ${a.summary}`)) && (!criticalOnly || ["P1", "P2"].includes(a.severity)))
    .sort((a, b) => (SEV[a.severity] ?? 4) - (SEV[b.severity] ?? 4) || Date.parse(b.at) - Date.parse(a.at));
}

export function formatAlarms(list: AlarmLine[], opts: { routeOnly: boolean; criticalOnly: boolean }, max = 8): string {
  const title = `${opts.criticalOnly ? "Critical (P1/P2) " : "Open "}${opts.routeOnly ? "route/vendor " : ""}alarms`;
  if (!list.length) return `${title}: none. 🎉`;
  const lines = list.slice(0, max).map((a) => `• [${a.severity || "P4"}] ${a.host || "unknown"}: ${a.summary.slice(0, 80)}`);
  return `${title}: ${list.length}\n${lines.join("\n")}${list.length > max ? `\n…and ${list.length - max} more.` : ""}`;
}

export type RoomLine = { id: number; severity: string; title: string; status: string; owner: string };
export function formatRooms(list: RoomLine[], max = 8): string {
  if (!list.length) return "Open incidents: none. 🎉";
  const sorted = [...list].sort((a, b) => (SEV[a.severity] ?? 4) - (SEV[b.severity] ?? 4) || b.id - a.id);
  return `Open incidents: ${list.length}\n${sorted.slice(0, max).map((r) => `• #${r.id} [${r.severity}] ${r.title.slice(0, 70)} (${r.status}${r.owner ? `, owner ${r.owner}` : ""})`).join("\n")}${list.length > max ? `\n…and ${list.length - max} more.` : ""}`;
}

export type ChangeLine = { id: number; title: string; risk: string; status: string; startsAt: string; approvals: number; needed: number };
const STATUS_LABEL: Record<string, string> = { pending_approval: "waiting approval", approved: "approved", in_progress: "in progress" };
export function formatChanges(list: ChangeLine[], max = 8): string {
  if (!list.length) return "Active changes: none.";
  const order: Record<string, number> = { in_progress: 0, pending_approval: 1, approved: 2 };
  const sorted = [...list].sort((a, b) => (order[a.status] ?? 3) - (order[b.status] ?? 3) || Date.parse(a.startsAt) - Date.parse(b.startsAt));
  const lines = sorted.slice(0, max).map((c) => {
    const when = Number.isFinite(Date.parse(c.startsAt)) ? ` · ${new Date(c.startsAt).toISOString().slice(0, 16).replace("T", " ")} UTC` : "";
    const ap = c.status === "pending_approval" ? ` ${c.approvals}/${c.needed} approvals` : "";
    return `• #${c.id} ${c.title.slice(0, 60)} (${c.risk} risk, ${STATUS_LABEL[c.status] ?? c.status}${ap}${when})`;
  });
  return `Active changes: ${list.length}\n${lines.join("\n")}${list.length > max ? `\n…and ${list.length - max} more.` : ""}`;
}

export type RiskTicket = { ref: string; subject: string; priority: string; dueAt?: string | null; assigneeName?: string | null };
/** Open tickets already overdue or due within `windowMin` minutes, most urgent first. */
export function slaRisk(list: RiskTicket[], now: number, windowMin = 120): Array<RiskTicket & { minutes: number }> {
  const out: Array<RiskTicket & { minutes: number }> = [];
  for (const t of list) {
    const due = t.dueAt ? Date.parse(t.dueAt) : NaN;
    if (!Number.isFinite(due)) continue;
    const minutes = Math.round((due - now) / 60_000);
    if (minutes <= windowMin) out.push({ ...t, minutes });
  }
  return out.sort((a, b) => a.minutes - b.minutes);
}

export function formatSlaRisk(list: Array<RiskTicket & { minutes: number }>, max = 8): string {
  if (!list.length) return "SLA risk: no open ticket is overdue or due within 2 hours. 🎉";
  const lines = list.slice(0, max).map((t) => {
    const m = t.minutes;
    const when = m < 0 ? `OVERDUE by ${Math.abs(m) >= 60 ? `${Math.round(Math.abs(m) / 60)} h` : `${Math.abs(m)} min`}` : `due in ${m >= 60 ? `${Math.round(m / 60)} h` : `${m} min`}`;
    return `• ${t.ref} · ${t.subject.slice(0, 55)} (${t.priority}, ${when}${t.assigneeName ? `, ${t.assigneeName}` : ", unassigned"})`;
  });
  const overdue = list.filter((t) => t.minutes < 0).length;
  return `SLA risk: ${list.length} (${overdue} already overdue)\n${lines.join("\n")}${list.length > max ? `\n…and ${list.length - max} more.` : ""}`;
}

export type Board = { alarmsP1: number; alarmsOpen: number; incidents: number; incidentsP1: number; changesActive: number; changesWaiting: number; slaRisk: number; slaOverdue: number; onDuty: number };
export function formatBoard(b: Board): string {
  const flags: string[] = [];
  if (b.alarmsP1) flags.push(`${b.alarmsP1} P1 alarm(s)`);
  if (b.incidentsP1) flags.push(`${b.incidentsP1} P1 incident(s)`);
  if (b.slaOverdue) flags.push(`${b.slaOverdue} SLA overdue`);
  return [
    flags.length ? `⚠ Needs attention: ${flags.join(", ")}` : "✅ Nothing critical right now.",
    `• Alarms open: ${b.alarmsOpen}`,
    `• Incidents open: ${b.incidents}`,
    `• Changes: ${b.changesActive} active (${b.changesWaiting} waiting approval)`,
    `• SLA risk tickets: ${b.slaRisk}`,
    `• On duty now: ${b.onDuty}`,
  ].join("\n");
}
