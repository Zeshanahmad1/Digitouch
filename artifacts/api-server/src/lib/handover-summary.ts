/** Builds the end-of-shift handover draft from live data. Pure: the caller supplies the records. */
export type HandoverInput = {
  shiftLabel: string;
  tickets: Array<{ id: number | string; subject?: string | null; status?: string | null; priority?: string | null; assignee?: string | null }>;
  alarms: Array<{ status?: string | null; severity?: string | null; host?: string | null; summary?: string | null }>;
  channels: Array<{ name?: string | null; open?: boolean }>;
};
export type HandoverDraft = {
  counts: { openTickets: number; urgentTickets: number; firingAlarms: number; p1Alarms: number; openChannels: number };
  text: string;
};

const RANK: Record<string, number> = { urgent: 0, high: 1, medium: 2, low: 3 };

export function buildHandoverDraft(input: HandoverInput): HandoverDraft {
  const open = input.tickets.filter((t) => String(t.status ?? "open") !== "resolved");
  const sortedOpen = [...open].sort((a, b) => (RANK[String(a.priority)] ?? 9) - (RANK[String(b.priority)] ?? 9));
  const firing = input.alarms.filter((a) => String(a.status ?? "firing") === "firing");
  const p1 = firing.filter((a) => a.severity === "P1");
  const channels = input.channels.filter((c) => c.open !== false);
  const urgent = open.filter((t) => t.priority === "urgent").length;

  const lines = [
    `Shift handover - ${input.shiftLabel}`,
    "",
    `Open tickets: ${open.length} (urgent: ${urgent})`,
    ...sortedOpen.slice(0, 10).map((t) => `  - #${t.id} [${t.priority ?? "medium"}] ${t.subject ?? ""}${t.assignee ? ` (${t.assignee})` : ""}`),
    "",
    `Unresolved alarms: ${firing.length} (P1: ${p1.length})`,
    ...firing.slice(0, 10).map((a) => `  - [${a.severity ?? "P4"}] ${a.host ?? "unknown"}: ${a.summary ?? ""}`),
    "",
    `Open incident channels: ${channels.length}`,
    ...channels.slice(0, 10).map((c) => `  - ${c.name ?? "channel"}`),
  ];
  return { counts: { openTickets: open.length, urgentTickets: urgent, firingAlarms: firing.length, p1Alarms: p1.length, openChannels: channels.length }, text: lines.join("\n") };
}
