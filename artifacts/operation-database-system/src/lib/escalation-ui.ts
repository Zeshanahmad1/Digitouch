export type DeliveryLike = {
  overall?: string;
  label?: string;
  inApp?: { ok?: boolean; error?: string };
  email?: { status?: string; message?: string };
  at?: string;
  attempts?: number;
} | null | undefined;

export type EscalationRecordLike = {
  id: number;
  ticketRef?: string;
  subject?: string;
  priority?: string;
  ticketStatus?: string;
  requesterName?: string;
  requesterEmail?: string;
  company?: string;
  reason?: string;
  problem?: string;
  actionsTaken?: string;
  fromId?: number | string;
  fromName?: string;
  fromLabel?: string;
  fromDesignation?: string;
  toId?: number | string;
  toName?: string;
  toLabel?: string;
  toDesignation?: string;
  status?: string;
  ackAt?: string;
  ackBy?: string;
  createdAt?: string;
  reminders?: number;
  lastRemindedAt?: string;
  senderTold?: boolean;
  delivery?: DeliveryLike;
};

export function canDeleteEscalation(
  r: Pick<EscalationRecordLike, "fromId" | "toId" | "status">,
  myId: number,
  mgmt: boolean,
): boolean {
  if (mgmt) return true;
  const mine = Number(r?.fromId) === myId || Number(r?.toId) === myId;
  return mine && String(r?.status ?? "") === "acknowledged";
}

export function deliveryView(d: DeliveryLike): {
  icon: "check" | "x" | "alert" | "clock";
  tone: "green" | "amber" | "red" | "grey";
  label: string;
  channels: Array<{ name: string; ok: boolean | null; text: string }>;
  errors: string[];
  canRetry: boolean;
} {
  if (!d) {
    return {
      icon: "clock",
      tone: "grey",
      label: "Pending",
      channels: [],
      errors: [],
      canRetry: false,
    };
  }

  const overall = String(d.overall ?? "pending").toLowerCase();
  const channels: Array<{ name: string; ok: boolean | null; text: string }> = [];
  const errors: string[] = [];

  if (d.inApp) {
    const ok = d.inApp.ok === true ? true : d.inApp.ok === false ? false : null;
    channels.push({
      name: "In-app",
      ok,
      text: ok === true ? "saved" : ok === false ? "failed" : "pending",
    });
    if (ok === false && d.inApp.error) errors.push(String(d.inApp.error));
  }

  if (d.email) {
    const st = String(d.email.status ?? "skipped").toLowerCase();
    const ok = st === "sent" ? true : st === "failed" ? false : null;
    channels.push({
      name: "E-mail",
      ok,
      text: st === "sent" ? "sent" : st === "failed" ? "failed" : "skipped",
    });
    if (st === "failed" && d.email.message) errors.push(String(d.email.message));
  }

  if (overall === "delivered") {
    return {
      icon: "check",
      tone: "green",
      label: d.label || "Delivered",
      channels,
      errors,
      canRetry: false,
    };
  }
  if (overall === "partial") {
    return {
      icon: "alert",
      tone: "amber",
      label: d.label || "Partly delivered",
      channels,
      errors,
      canRetry: true,
    };
  }
  if (overall === "failed") {
    return {
      icon: "x",
      tone: "red",
      label: d.label || "Not delivered",
      channels,
      errors,
      canRetry: true,
    };
  }
  return {
    icon: "clock",
    tone: "grey",
    label: d.label || "Sending",
    channels,
    errors,
    canRetry: false,
  };
}

export function escalationStats(
  received: EscalationRecordLike[],
  sent: EscalationRecordLike[],
  nowMs: number,
): {
  waitingForMe: number;
  sentOpen: number;
  noAnswer: number;
  notDelivered: number;
  acknowledgedToday: number;
  avgAckMinutes: number | null;
} {
  const byId = new Map<number, EscalationRecordLike>();
  for (const r of received) byId.set(r.id, r);
  for (const r of sent) byId.set(r.id, r);
  const all = [...byId.values()];

  const waitingForMe = received.filter((r) => r.status !== "acknowledged").length;
  const sentOpen = sent.filter((r) => r.status !== "acknowledged").length;
  const noAnswer = all.filter(
    (r) => r.status !== "acknowledged" && (Boolean(r.senderTold) || Number(r.reminders) >= 3),
  ).length;
  const notDelivered = all.filter(
    (r) => r.delivery?.overall === "failed" || r.delivery?.overall === "partial",
  ).length;

  const dayMs = 86_400_000;
  const acknowledgedToday = all.filter((r) => {
    if (r.status !== "acknowledged" || !r.ackAt) return false;
    const t = Date.parse(r.ackAt);
    return Number.isFinite(t) && nowMs - t <= dayMs;
  }).length;

  const ackDurations = all
    .map((r) => {
      if (r.status !== "acknowledged" || !r.ackAt || !r.createdAt) return NaN;
      return (Date.parse(r.ackAt) - Date.parse(r.createdAt)) / 60_000;
    })
    .filter((m) => Number.isFinite(m) && m >= 0);

  const avgAckMinutes =
    ackDurations.length > 0
      ? ackDurations.reduce((sum, m) => sum + m, 0) / ackDurations.length
      : null;

  return {
    waitingForMe,
    sentOpen,
    noAnswer,
    notDelivered,
    acknowledgedToday,
    avgAckMinutes,
  };
}

export function minutesText(m: number | null | undefined): string {
  if (m == null || !Number.isFinite(m)) return "—";
  if (m < 1) return "<1 min";
  if (m < 60) return `${Math.round(m)} min`;
  const h = Math.floor(m / 60);
  const rem = Math.round(m % 60);
  return rem ? `${h}h ${rem}m` : `${h}h`;
}

export function statusText(r: Pick<EscalationRecordLike, "status" | "ackBy">): string {
  if (r.status === "acknowledged") {
    return r.ackBy ? `Acknowledged by ${r.ackBy}` : "Acknowledged";
  }
  return "Waiting acknowledgement";
}

export function matchesFilter(r: EscalationRecordLike, filter: string): boolean {
  const q = filter.trim().toLowerCase();
  if (!q) return true;
  const haystack = [
    r.ticketRef,
    r.subject,
    r.requesterName,
    r.requesterEmail,
    r.company,
    r.fromName,
    r.fromLabel,
    r.toName,
    r.toLabel,
    r.reason,
    r.problem,
    r.priority,
    r.status,
  ]
    .filter(Boolean)
    .join(" ")
    .toLowerCase();
  return haystack.includes(q);
}

export function escalationsRows(rows: EscalationRecordLike[]): unknown[][] {
  return [
    [
      "Ticket",
      "Subject",
      "Priority",
      "From",
      "To",
      "Reason",
      "Problem",
      "Status",
      "Raised",
      "Acknowledged",
      "Alert delivery",
    ],
    ...rows.map((r) => [
      r.ticketRef ?? "",
      r.subject ?? "",
      r.priority ?? "",
      `${r.fromName ?? ""}${r.fromLabel ? ` (${r.fromLabel})` : ""}`,
      `${r.toName ?? ""}${r.toLabel ? ` (${r.toLabel})` : ""}`,
      r.reason ?? "",
      r.problem ?? "",
      statusText(r),
      r.createdAt ?? "",
      r.ackAt ?? "",
      deliveryView(r.delivery).label,
    ]),
  ];
}
