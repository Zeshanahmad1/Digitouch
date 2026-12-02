/**
 * Business-hours SLA engine with pause/resume ledger, separate FRT and Resolution
 * calculations, policy matching, and holiday calendar support.
 */
export type CanonicalTicketStatus =
  | "new"
  | "open"
  | "in_progress"
  | "pending_customer"
  | "on_hold"
  | "escalated"
  | "resolved"
  | "closed";

export type SlaPolicyRule = {
  id?: number;
  name: string;
  priority: string;
  companyDomain?: string | null;
  frtMinutes: number;
  resolutionMinutes: number;
  timezone: string;
  workDays: number[]; // 0=Sun..6=Sat
  workStartHour: number; // 0..23
  workEndHour: number; // 1..24 (24 = full day when start=0)
  holidays: string[]; // YYYY-MM-DD
  active: boolean;
};

export type SlaClockMetrics = {
  policyName: string;
  frtState: "met" | "on_track" | "at_risk" | "breached";
  frtRemainingMinutes: number;
  frtDueAt: string | null;
  resolutionState: "met" | "paused" | "on_track" | "at_risk" | "breached";
  resolutionRemainingMinutes: number;
  resolutionDueAt: string | null;
  businessElapsedMinutes: number;
  pausedMinutes: number;
};

const DEFAULT_MINUTES: Record<string, { frt: number; resolution: number }> = {
  urgent: { frt: 15, resolution: 60 },
  high: { frt: 30, resolution: 240 },
  medium: { frt: 120, resolution: 1440 },
  low: { frt: 240, resolution: 4320 },
};

const STATUS_ALIASES: Record<string, CanonicalTicketStatus> = {
  new: "new",
  open: "open",
  acknowledged: "open",
  "in-progress": "in_progress",
  "in progress": "in_progress",
  in_progress: "in_progress",
  pending: "pending_customer",
  pending_customer: "pending_customer",
  "waiting for customer": "pending_customer",
  "on-hold": "on_hold",
  on_hold: "on_hold",
  escalated: "escalated",
  resolved: "resolved",
  solved: "resolved",
  closed: "closed",
};

export function normalizeCanonicalStatus(
  status: unknown,
  holdState?: unknown,
  managementStatus?: unknown,
): CanonicalTicketStatus {
  const hold = String(holdState ?? "").trim().toLowerCase();
  if (hold === "pending" || hold === "pending_customer") return "pending_customer";
  if (hold === "on-hold" || hold === "on_hold") return "on_hold";
  const mgmt = String(managementStatus ?? "").trim().toLowerCase();
  const base = String(status ?? "").trim().toLowerCase();
  if (base && STATUS_ALIASES[base]) {
    if (base === "open" && mgmt === "new") return "new";
    return STATUS_ALIASES[base];
  }
  if (mgmt && STATUS_ALIASES[mgmt]) return STATUS_ALIASES[mgmt];
  return "open";
}

export function legacyFieldsFromCanonical(status: CanonicalTicketStatus): {
  status: "open" | "in-progress" | "resolved";
  managementStatus: string;
  holdState: "" | "pending" | "on-hold";
  progressPercent?: number;
  progressStage: string;
} {
  switch (status) {
    case "new":
      return { status: "open", managementStatus: "New", holdState: "", progressStage: "New" };
    case "open":
      return { status: "open", managementStatus: "Acknowledged", holdState: "", progressStage: "Triage" };
    case "in_progress":
    case "escalated":
      return { status: "in-progress", managementStatus: "In Progress", holdState: "", progressStage: "Investigation" };
    case "pending_customer":
      return { status: "in-progress", managementStatus: "Pending", holdState: "pending", progressStage: "Vendor/Customer Coordination" };
    case "on_hold":
      return { status: "in-progress", managementStatus: "Pending", holdState: "on-hold", progressStage: "Vendor/Customer Coordination" };
    case "resolved":
    case "closed":
      return { status: "resolved", managementStatus: status === "closed" ? "Closed" : "Resolved", holdState: "", progressPercent: 100, progressStage: "Resolved" };
  }
}

export function matchSlaPolicy(
  policies: SlaPolicyRule[],
  priority: string,
  requesterEmail?: string | null,
): SlaPolicyRule {
  const active = policies.filter((p) => p.active);
  const pLower = String(priority || "medium").toLowerCase();
  const domain = String(requesterEmail ?? "").split("@")[1]?.toLowerCase() ?? "";

  const domainMatch = domain
    ? active.find(
        (p) =>
          p.companyDomain &&
          p.companyDomain.toLowerCase() === domain &&
          p.priority.toLowerCase() === pLower,
      ) ??
      active.find((p) => p.companyDomain && p.companyDomain.toLowerCase() === domain)
    : undefined;
  if (domainMatch) return domainMatch;

  const prioMatch = active.find((p) => !p.companyDomain && p.priority.toLowerCase() === pLower);
  if (prioMatch) return prioMatch;

  const def = DEFAULT_MINUTES[pLower] ?? DEFAULT_MINUTES.medium;
  return {
    name: `Default ${pLower.toUpperCase()}`,
    priority: pLower,
    frtMinutes: def.frt,
    resolutionMinutes: def.resolution,
    timezone: "UTC",
    workDays: [0, 1, 2, 3, 4, 5, 6],
    workStartHour: 0,
    workEndHour: 24,
    holidays: [],
    active: true,
  };
}

function tzParts(ms: number, timezone: string): { day: number; hour: number; minute: number; ymd: string } {
  try {
    const fmt = new Intl.DateTimeFormat("en-CA", {
      timeZone: timezone || "UTC",
      weekday: "short",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      hour12: false,
    });
    const parts = fmt.formatToParts(new Date(ms));
    const map = new Map(parts.map((p) => [p.type, p.value]));
    const wk = map.get("weekday") ?? "Mon";
    const dayMap: Record<string, number> = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };
    return {
      day: dayMap[wk] ?? 1,
      hour: Number(map.get("hour") ?? 0) % 24,
      minute: Number(map.get("minute") ?? 0),
      ymd: `${map.get("year")}-${map.get("month")}-${map.get("day")}`,
    };
  } catch {
    const d = new Date(ms);
    return {
      day: d.getUTCDay(),
      hour: d.getUTCHours(),
      minute: d.getUTCMinutes(),
      ymd: d.toISOString().slice(0, 10),
    };
  }
}

function isWorkingMinute(ms: number, policy: SlaPolicyRule, holidaySet: Set<string>): boolean {
  if (policy.workDays.length === 7 && policy.workStartHour === 0 && policy.workEndHour >= 24 && !holidaySet.size) {
    return true;
  }
  const p = tzParts(ms, policy.timezone);
  if (holidaySet.has(p.ymd)) return false;
  if (!policy.workDays.includes(p.day)) return false;
  return p.hour >= policy.workStartHour && p.hour < policy.workEndHour;
}

/**
 * Counts working minutes between startMs and endMs using 15-minute bucket sampling for fast bounds,
 * or exact wall-clock minutes when 24/7.
 */
export function computeBusinessMinutesBetween(
  startMs: number,
  endMs: number,
  policy: SlaPolicyRule,
): number {
  if (!Number.isFinite(startMs) || !Number.isFinite(endMs) || endMs <= startMs) return 0;
  const holidays = new Set((policy.holidays ?? []).map((h) => h.trim()));
  if (policy.workDays.length === 7 && policy.workStartHour === 0 && policy.workEndHour >= 24 && holidays.size === 0) {
    return Math.round((endMs - startMs) / 60_000);
  }
  const stepMs = 5 * 60_000;
  let totalMin = 0;
  // Cap simulation at 90 days for safety
  const cappedEnd = Math.min(endMs, startMs + 90 * 86_400_000);
  for (let cur = startMs; cur < cappedEnd; cur += stepMs) {
    const chunkEnd = Math.min(cur + stepMs, cappedEnd);
    if (isWorkingMinute(cur, policy, holidays)) {
      totalMin += (chunkEnd - cur) / 60_000;
    }
  }
  return Math.round(totalMin);
}

export function addBusinessMinutes(startMs: number, targetMinutes: number, policy: SlaPolicyRule): Date {
  const holidays = new Set((policy.holidays ?? []).map((h) => h.trim()));
  if (policy.workDays.length === 7 && policy.workStartHour === 0 && policy.workEndHour >= 24 && holidays.size === 0) {
    return new Date(startMs + targetMinutes * 60_000);
  }
  let remaining = Math.max(0, targetMinutes);
  let cur = startMs;
  const stepMin = 15;
  const maxSteps = 90 * 24 * 4;
  for (let i = 0; i < maxSteps && remaining > 0; i++) {
    if (isWorkingMinute(cur, policy, holidays)) {
      remaining -= stepMin;
    }
    cur += stepMin * 60_000;
  }
  return new Date(cur);
}

export function evaluateTicketSla(
  ticket: {
    status: CanonicalTicketStatus;
    priority: string;
    requesterEmail?: string | null;
    createdAt: string | Date;
    firstRespondedAt?: string | Date | null;
    slaPausedAt?: string | Date | null;
    slaPausedTotalMs?: number | null;
    resolvedAt?: string | Date | null;
  },
  policies: SlaPolicyRule[],
  nowMs = Date.now(),
): SlaClockMetrics {
  const policy = matchSlaPolicy(policies, ticket.priority, ticket.requesterEmail);
  const createdMs = ticket.createdAt instanceof Date ? ticket.createdAt.getTime() : Date.parse(String(ticket.createdAt));
  const pausedTotalMs = Math.max(0, Number(ticket.slaPausedTotalMs) || 0);
  const activePauseMs =
    ticket.status === "pending_customer" && ticket.slaPausedAt
      ? Math.max(0, nowMs - (ticket.slaPausedAt instanceof Date ? ticket.slaPausedAt.getTime() : Date.parse(String(ticket.slaPausedAt))))
      : 0;
  const totalPausedMinutes = Math.round((pausedTotalMs + activePauseMs) / 60_000);

  // FRT evaluation
  const frtDueDate = addBusinessMinutes(createdMs, policy.frtMinutes, policy);
  let frtState: SlaClockMetrics["frtState"] = "on_track";
  let frtRemainingMinutes = policy.frtMinutes;
  if (ticket.firstRespondedAt) {
    const respMs =
      ticket.firstRespondedAt instanceof Date
        ? ticket.firstRespondedAt.getTime()
        : Date.parse(String(ticket.firstRespondedAt));
    const frtElapsed = computeBusinessMinutesBetween(createdMs, respMs, policy);
    frtRemainingMinutes = policy.frtMinutes - frtElapsed;
    frtState = frtElapsed <= policy.frtMinutes ? "met" : "breached";
  } else {
    const frtElapsed = computeBusinessMinutesBetween(createdMs, nowMs, policy);
    frtRemainingMinutes = policy.frtMinutes - frtElapsed;
    if (frtRemainingMinutes < 0) frtState = "breached";
    else if (frtRemainingMinutes <= Math.max(5, policy.frtMinutes * 0.25)) frtState = "at_risk";
  }

  // Resolution evaluation
  const endRef =
    (ticket.status === "resolved" || ticket.status === "closed") && ticket.resolvedAt
      ? ticket.resolvedAt instanceof Date
        ? ticket.resolvedAt.getTime()
        : Date.parse(String(ticket.resolvedAt))
      : nowMs;

  const grossBusMin = computeBusinessMinutesBetween(createdMs, endRef, policy);
  const netBusMin = Math.max(0, grossBusMin - totalPausedMinutes);
  const resolutionRemainingMinutes = policy.resolutionMinutes - netBusMin;

  let resolutionState: SlaClockMetrics["resolutionState"] = "on_track";
  if (ticket.status === "resolved" || ticket.status === "closed") {
    resolutionState = netBusMin <= policy.resolutionMinutes ? "met" : "breached";
  } else if (ticket.status === "pending_customer") {
    resolutionState = "paused";
  } else if (resolutionRemainingMinutes < 0) {
    resolutionState = "breached";
  } else if (resolutionRemainingMinutes <= Math.max(15, policy.resolutionMinutes * 0.25)) {
    resolutionState = "at_risk";
  }

  const resDueDate = new Date(
    addBusinessMinutes(createdMs, policy.resolutionMinutes, policy).getTime() + pausedTotalMs + activePauseMs,
  );

  return {
    policyName: policy.name,
    frtState,
    frtRemainingMinutes,
    frtDueAt: frtDueDate.toISOString(),
    resolutionState,
    resolutionRemainingMinutes,
    resolutionDueAt: resDueDate.toISOString(),
    businessElapsedMinutes: netBusMin,
    pausedMinutes: totalPausedMinutes,
  };
}

export function transitionSlaPause(
  prevStatus: CanonicalTicketStatus,
  nextStatus: CanonicalTicketStatus,
  prevPausedAt: Date | null,
  prevPausedTotalMs: number,
  now = new Date(),
): { slaPausedAt: Date | null; slaPausedTotalMs: number } {
  const enteringPending = nextStatus === "pending_customer" && prevStatus !== "pending_customer";
  const leavingPending = prevStatus === "pending_customer" && nextStatus !== "pending_customer";
  if (enteringPending) {
    return { slaPausedAt: now, slaPausedTotalMs: prevPausedTotalMs };
  }
  if (leavingPending && prevPausedAt) {
    const delta = Math.max(0, now.getTime() - prevPausedAt.getTime());
    return { slaPausedAt: null, slaPausedTotalMs: prevPausedTotalMs + delta };
  }
  return { slaPausedAt: prevPausedAt, slaPausedTotalMs: prevPausedTotalMs };
}
