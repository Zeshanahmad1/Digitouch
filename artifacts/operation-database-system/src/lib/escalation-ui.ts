/** How an escalation's delivery is shown: colour, label and the per-channel lines. Pure, so it is tested. */
export type DeliveryInfo = {
  overall?: string;
  inApp?: { ok: boolean; error?: string };
  email?: { status: "sent" | "skipped" | "failed"; message?: string };
  attempts?: number;
};
export type DeliveryView = { tone: "green" | "amber" | "red" | "grey"; label: string; icon: "check" | "alert" | "x" | "clock"; channels: Array<{ name: string; ok: boolean | null; text: string }>; errors: string[]; canRetry: boolean };

export function deliveryView(d: DeliveryInfo | undefined | null): DeliveryView {
  if (!d || !d.overall || d.overall === "pending") {
    return { tone: "grey", label: "Sending", icon: "clock", channels: [], errors: [], canRetry: false };
  }
  const channels: DeliveryView["channels"] = [];
  const errors: string[] = [];
  if (d.inApp) {
    channels.push({ name: "In-app alert", ok: d.inApp.ok, text: d.inApp.ok ? "saved" : "not saved" });
    if (!d.inApp.ok && d.inApp.error) errors.push(`In-app: ${d.inApp.error}`);
  }
  if (d.email) {
    const ok = d.email.status === "sent" ? true : d.email.status === "failed" ? false : null;
    channels.push({ name: "E-mail", ok, text: d.email.status === "sent" ? "sent" : d.email.status === "skipped" ? "skipped" : "failed" });
    if (d.email.status === "failed" && d.email.message) errors.push(`E-mail: ${d.email.message}`);
  }
  if (d.overall === "delivered") return { tone: "green", label: "Delivered", icon: "check", channels, errors, canRetry: false };
  if (d.overall === "partial") return { tone: "amber", label: "Partly delivered", icon: "alert", channels, errors, canRetry: true };
  return { tone: "red", label: "Not delivered", icon: "x", channels, errors, canRetry: true };
}

/** "Open" until the receiver confirms. */
export const statusText = (r: { status?: string; ackBy?: string }) => (r.status === "acknowledged" ? `Acknowledged${r.ackBy ? ` by ${r.ackBy}` : ""}` : "Awaiting acknowledgement");

/** Case-insensitive filter over the visible columns. */
export function matchesFilter(r: Record<string, unknown>, q: string): boolean {
  const needle = q.trim().toLowerCase();
  if (!needle) return true;
  return [r.ticketRef, r.subject, r.fromName, r.toName, r.hop, r.reason, r.requesterName, r.company].some((v) => String(v ?? "").toLowerCase().includes(needle));
}

export type EscRow = { status?: string; createdAt?: string; ackAt?: string; senderTold?: boolean; delivery?: DeliveryInfo | null; [k: string]: unknown };

/** Numbers for the chips above the tables. `received` = rows sent to me, `sent` = rows I raised. */
export function escalationStats(received: EscRow[], sent: EscRow[], now: number) {
  const open = (r: EscRow) => r.status !== "acknowledged";
  const dayAgo = now - 24 * 3_600_000;
  const acked = [...received, ...sent].filter((r) => r.ackAt && r.createdAt);
  const gaps = acked.map((r) => Date.parse(String(r.ackAt)) - Date.parse(String(r.createdAt))).filter((n) => Number.isFinite(n) && n >= 0);
  const avgAckMinutes = gaps.length ? Math.round(gaps.reduce((a, b) => a + b, 0) / gaps.length / 60_000) : null;
  return {
    waitingForMe: received.filter(open).length,
    sentOpen: sent.filter(open).length,
    noAnswer: sent.filter((r) => open(r) && r.senderTold === true).length,
    notDelivered: sent.filter((r) => r.delivery && r.delivery.overall && r.delivery.overall !== "delivered" && r.delivery.overall !== "pending").length,
    acknowledgedToday: acked.filter((r) => Date.parse(String(r.ackAt)) >= dayAgo).length,
    avgAckMinutes,
  };
}

/** "45 min", "2 h 5 min" — for the average acknowledgement time chip. */
export function minutesText(m: number | null): string {
  if (m === null) return "—";
  if (m < 60) return `${m} min`;
  const h = Math.floor(m / 60), r = m % 60;
  return r ? `${h} h ${r} min` : `${h} h`;
}

const csvCell = (v: unknown) => {
  const s = String(v ?? "").replace(/\r?\n/g, " ");
  return /[",]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};
/** CSV of the escalation rows exactly as listed. Cells that start with = + - @ are neutralised for spreadsheets. */
export function escalationsCsv(rows: Array<Record<string, unknown>>): string {
  const head = ["Ticket", "Subject", "Priority", "From", "To", "Hop", "Reason", "Status", "Delivery", "Reminders", "Raised"];
  const safe = (v: unknown) => { const s = String(v ?? ""); return /^[=+\-@]/.test(s) ? `'${s}` : s; };
  const lines = rows.map((r) => [
    r.ticketRef, r.subject, r.priority, r.fromName, r.toName, r.hop, r.reason, statusText(r as { status?: string; ackBy?: string }),
    deliveryView(r.delivery as DeliveryInfo | undefined).label, r.reminders ?? 0, r.createdAt,
  ].map((v) => csvCell(safe(v))).join(","));
  return [head.join(","), ...lines].join("\r\n");
}

/** The same table as escalationsCsv, as rows (first row = header) for the styled Excel download. */
export function escalationsRows(rows: Array<Record<string, unknown>>): unknown[][] {
  const head = ["Ticket", "Subject", "Priority", "From", "To", "Hop", "Reason", "Status", "Delivery", "Reminders", "Raised"];
  return [head, ...rows.map((r) => [
    r.ticketRef, r.subject, r.priority, r.fromName, r.toName, r.hop, r.reason, statusText(r as { status?: string; ackBy?: string }),
    deliveryView(r.delivery as DeliveryInfo | undefined).label, r.reminders ?? 0, r.createdAt,
  ])];
}

/** Same rule as the server (api-server/src/lib/escalation.ts): management any, others only closed ones they sent or received. */
export function canDeleteEscalation(r: { fromId?: unknown; toId?: unknown; status?: unknown }, myId: number, mgmt: boolean): boolean {
  if (mgmt) return true;
  const mine = Number(r.fromId) === myId || Number(r.toId) === myId;
  return mine && String(r.status ?? "") === "acknowledged";
}
