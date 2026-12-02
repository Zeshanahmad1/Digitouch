export type CanonicalStatus =
  | "new"
  | "open"
  | "in_progress"
  | "pending_customer"
  | "on_hold"
  | "escalated"
  | "resolved"
  | "closed";

export type TicketPriority = "low" | "medium" | "high" | "urgent";

export type TicketChannel = "email" | "live_chat" | "sms" | "portal" | "manual";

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

export type TicketCapabilities = {
  role: string;
  scope: "all" | "team_or_assigned" | "finance" | "hr" | "readonly_public";
  canViewAllQueues: boolean;
  canViewInternalNotes: boolean;
  canViewAnalytics: boolean;
  canCreateTicket: boolean;
  canReplyPublic: boolean;
  canWriteInternalNote: boolean;
  canClaimUnassigned: boolean;
  canReassign: boolean;
  canEditFields: boolean;
  canBulkEdit: boolean;
  canMerge: boolean;
  canLinkIncident: boolean;
  canDelete: boolean;
  canManageSlaPolicies: boolean;
  canManageMacros: boolean;
  canExportData: boolean;
  canUseCopilot: boolean;
};

export type TicketItem = {
  id: number;
  legacyRecordId: number | null;
  dtReference: string;
  dtiNumber: string | null;
  subject: string;
  body: string;
  channel: string;
  status: string;
  canonicalStatus: CanonicalStatus;
  priority: TicketPriority;
  category: string;
  ticketType: string;
  sender: string;
  requesterName: string;
  requesterEmail: string;
  requesterCompany: string;
  requesterPhone: string;
  assignedTo: number | null;
  assignedName: string | null;
  teamId: number | null;
  teamName: string | null;
  nocLevel: string | null;
  parentTicketId: number | null;
  mergedIntoTicketId: number | null;
  tags: string[];
  linkedDtos: string[];
  trackToken: string | null;
  aiSummary: string | null;
  aiSentiment: "positive" | "calm" | "frustrated" | "escalation_risk" | null;
  aiConfidence: number | null;
  aiDraft: string | null;
  aiCategory: string | null;
  aiPriority: string | null;
  aiSkills: string[];
  csatScore: number | null;
  csatComment: string | null;
  createdAt: string;
  updatedAt: string;
  resolvedAt: string | null;
  sla: SlaClockMetrics;
  childCount: number;
  messageCount: number;
  viewerCount: number;
};

export type TicketPageResponse = {
  items: TicketItem[];
  total: number;
  page: number;
  limit: number;
  totalPages: number;
  facets: {
    all: number;
    my_assigned: number;
    unassigned: number;
    sla_risk: number;
    pending_customer: number;
    escalated: number;
    major_incidents: number;
    resolved: number;
  };
  capabilities: TicketCapabilities;
};

export type TicketMessageItem = {
  id: number;
  ticketId: number;
  channel: string;
  visibility: "public" | "internal";
  direction: "inbound" | "outbound";
  senderName: string;
  senderEmail: string | null;
  senderRole: string | null;
  dtoReference: string | null;
  subject: string;
  bodyText: string;
  bodyHtml: string | null;
  attachments: Array<{ name: string; type: string; size: number; dataUrl?: string }>;
  deliveryStatus: string;
  deliveryMessage: string | null;
  createdAt: string;
};

export type TicketDetailResponse = {
  ticket: TicketItem;
  messages: TicketMessageItem[];
  customer360: {
    name: string;
    email: string | null;
    company: string | null;
    phone: string | null;
    totalTickets: number;
    openTickets: number;
    avgCsat: number | null;
    priorTickets: Array<{
      id: number;
      dtReference: string;
      subject: string;
      status: string;
      priority: string;
      csatScore: number | null;
      createdAt: string;
    }>;
  };
  links: Array<{
    id: number;
    linkType: string;
    direction: string;
    createdByName: string;
    target: { id: number; dtReference: string; subject: string; status: string; priority: string } | null;
  }>;
  children: Array<{ id: number; dtReference: string; subject: string; status: string; priority: string; assignedName: string | null }>;
  parent: { id: number; dtReference: string; subject: string; status: string } | null;
  mergedDuplicates: Array<{ id: number; dtReference: string; subject: string; createdAt: string }>;
  similarTickets: Array<{ id: number; dtReference: string; subject: string; status: string; priority: string; overlap: number }>;
  timeline: Array<{ id: number; timestamp: string; actorName: string; actorRole: string; action: string; newValue: string | null }>;
  attachments: Array<{ id: number; name: string; type: string; size: number; dataUrl: string | null }>;
  trackUrl: string | null;
  capabilities: TicketCapabilities;
};

export type CopilotInsight = {
  engine: "gemini" | "local";
  model: string;
  summary: string;
  sentiment: "positive" | "calm" | "frustrated" | "escalation_risk";
  sentimentScore: number;
  category: string;
  priority: TicketPriority;
  skills: string[];
  confidence: number;
  needsHuman: boolean;
  suggestedReply: string;
  kbMatches: Array<{ title: string; snippet: string }>;
  generatedAt: string;
  warning?: string;
};

export type TicketMacro = {
  id: number;
  name: string;
  shortcut: string;
  description: string;
  scope: string;
  actions: Record<string, unknown>;
  replyBody: string;
};

export type SavedView = {
  id: number;
  name: string;
  ownerId: number;
  scope: string;
  filters: Record<string, unknown>;
};

export type SlaPolicy = {
  id: number;
  name: string;
  priority: string;
  companyDomain: string | null;
  frtMinutes: number;
  resolutionMinutes: number;
  timezone: string;
  workDays: number[];
  workStartHour: number;
  workEndHour: number;
  holidays: string[];
  active: boolean;
};

export type TicketAnalyticsResponse = {
  days: number;
  totalTickets: number;
  avgFrtMinutes: number | null;
  avgMttrMinutes: number | null;
  slaCompliancePct: number;
  csat: {
    count: number;
    average: number | null;
    satisfiedPct: number | null;
    distribution: Record<1 | 2 | 3 | 4 | 5, number>;
  };
  agentLeaderboard: Array<{
    agentId: number | null;
    agentName: string;
    count: number;
    average: number | null;
    satisfiedPct: number | null;
  }>;
  byChannel: Array<{ channel: string; count: number }>;
  byStatus: Array<{ status: string; count: number }>;
  dailyTrend: Array<{ day: string; created: number; resolved: number; breached: number }>;
  aging: { under4h: number; under24h: number; under72h: number; over72h: number };
};

export const STATUS_OPTIONS: Array<{ value: CanonicalStatus; label: string }> = [
  { value: "new", label: "New" },
  { value: "open", label: "Open" },
  { value: "in_progress", label: "In Progress" },
  { value: "pending_customer", label: "Pending Customer" },
  { value: "on_hold", label: "On Hold" },
  { value: "escalated", label: "Escalated" },
  { value: "resolved", label: "Resolved" },
  { value: "closed", label: "Closed" },
];

export const PRIORITY_OPTIONS: Array<{ value: TicketPriority; label: string }> = [
  { value: "urgent", label: "Urgent" },
  { value: "high", label: "High" },
  { value: "medium", label: "Medium" },
  { value: "low", label: "Low" },
];

export function statusLabel(s: string): string {
  return STATUS_OPTIONS.find((o) => o.value === s)?.label ?? s.replace(/_/g, " ");
}

export function channelLabel(c: string): string {
  switch (c) {
    case "live_chat":
      return "Live Chat";
    case "sms":
      return "SMS";
    case "portal":
      return "Portal";
    case "manual":
      return "Manual";
    case "internal":
      return "Internal Note";
    default:
      return "Email";
  }
}

export function formatMinutesCompact(min: number): string {
  const abs = Math.abs(Math.round(min));
  const prefix = min < 0 ? "-" : "";
  if (abs < 60) return `${prefix}${abs}m`;
  const h = Math.floor(abs / 60);
  const m = abs % 60;
  if (h < 24) return m ? `${prefix}${h}h ${m}m` : `${prefix}${h}h`;
  const d = Math.floor(h / 24);
  const rh = h % 24;
  return rh ? `${prefix}${d}d ${rh}h` : `${prefix}${d}d`;
}

export function relativeTime(iso: string): string {
  const ms = Date.now() - new Date(iso).getTime();
  if (!Number.isFinite(ms) || ms < 0) return "now";
  const m = Math.floor(ms / 60_000);
  if (m < 1) return "just now";
  if (m < 60) return `${m}m ago`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h}h ago`;
  return `${Math.floor(h / 24)}d ago`;
}

export function slaStatusColor(state: SlaClockMetrics["resolutionState"]): string {
  switch (state) {
    case "breached":
      return "text-destructive";
    case "at_risk":
      return "text-amber-600 dark:text-amber-400";
    case "paused":
      return "text-sky-600 dark:text-sky-400";
    case "met":
      return "text-emerald-600 dark:text-emerald-400";
    default:
      return "text-muted-foreground";
  }
}

export function priorityDotColor(p: string): string {
  switch (p) {
    case "urgent":
      return "bg-destructive";
    case "high":
      return "bg-amber-500";
    case "medium":
      return "bg-sky-500";
    default:
      return "bg-muted-foreground/50";
  }
}
