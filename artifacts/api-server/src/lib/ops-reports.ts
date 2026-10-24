/** Pure calculations for Phase 3: workload, weekly report, route quality score, audit filtering, CSV and backup checks. */

const DAY = 86_400_000;
const ms = (iso: unknown): number | null => {
  const t = Date.parse(String(iso ?? ""));
  return Number.isFinite(t) ? t : null;
};

export type TicketLite = { open: boolean; priority: "low" | "medium" | "high" | "urgent"; assigneeId: number | null; dueAt: string | null; createdAt: string; resolvedAt: string | null };
export type AgentLite = { id: number; name: string; availability: string; onDuty: boolean | null };

export type WorkloadRow = { agentId: number | null; name: string; availability: string; onDuty: boolean | null; open: number; urgent: number; overdue: number; oldestOpenHours: number | null; resolved7d: number };

/** One row per agent plus an "Unassigned" row. Overdue means open and past its due time. Resolved counts tickets with a resolvedAt in the last 7 days. */
export function workload(tickets: TicketLite[], agents: AgentLite[], now: number): WorkloadRow[] {
  const blank = (agentId: number | null, name: string, availability = "", onDuty: boolean | null = null): WorkloadRow => ({ agentId, name, availability, onDuty, open: 0, urgent: 0, overdue: 0, oldestOpenHours: null, resolved7d: 0 });
  const map = new Map<number | null, WorkloadRow>(agents.map((a) => [a.id, blank(a.id, a.name, a.availability, a.onDuty)]));
  map.set(null, blank(null, "Unassigned"));
  for (const t of tickets) {
    const row = map.get(t.assigneeId && map.has(t.assigneeId) ? t.assigneeId : null)!;
    if (t.open) {
      row.open++;
      if (t.priority === "urgent" || t.priority === "high") row.urgent++;
      const due = ms(t.dueAt);
      if (due !== null && due < now) row.overdue++;
      const created = ms(t.createdAt);
      if (created !== null) {
        const hours = Math.max(0, Math.round(((now - created) / 3_600_000) * 10) / 10);
        row.oldestOpenHours = row.oldestOpenHours === null ? hours : Math.max(row.oldestOpenHours, hours);
      }
    } else {
      const r = ms(t.resolvedAt);
      if (r !== null && now - r <= 7 * DAY && r <= now) row.resolved7d++;
    }
  }
  return [...map.values()].sort((a, b) => (a.agentId === null ? 1 : 0) - (b.agentId === null ? 1 : 0) || b.open - a.open || a.name.localeCompare(b.name));
}

export type AlarmLite = { severity: string; host: string; source: string; createdAt: string; status: string; suppressed: boolean; grouped: boolean };

export type WeeklyInput = { tickets: TicketLite[]; alarms: AlarmLite[]; plannedWindows: number; changes: number; blockedIps: number; csat: number[] };
export type WeeklyReport = {
  from: string; to: string;
  tickets: { created: number; resolved: number; stillOpen: number; byPriority: Record<string, number> };
  alarms: { total: number; p1: number; p2: number; suppressed: number; grouped: number; topHosts: Array<{ host: string; count: number }> };
  plannedWindows: number; changes: number; blockedIps: number;
  csat: { count: number; average: number | null };
};

export function weeklyReport(input: WeeklyInput, now: number): WeeklyReport {
  const from = now - 7 * DAY;
  const inWin = (iso: string) => { const t = ms(iso); return t !== null && t >= from && t <= now; };
  const created = input.tickets.filter((t) => inWin(t.createdAt));
  const byPriority: Record<string, number> = { urgent: 0, high: 0, medium: 0, low: 0 };
  for (const t of created) byPriority[t.priority] = (byPriority[t.priority] ?? 0) + 1;
  const alarms = input.alarms.filter((a) => inWin(a.createdAt));
  const hostCount = new Map<string, number>();
  for (const a of alarms) if (a.host) hostCount.set(a.host, (hostCount.get(a.host) ?? 0) + 1);
  const sev = (s: string) => alarms.filter((a) => a.severity.toUpperCase() === s).length;
  const scores = input.csat.filter((n) => Number.isFinite(n) && n >= 1 && n <= 5);
  return {
    from: new Date(from).toISOString(), to: new Date(now).toISOString(),
    tickets: { created: created.length, resolved: input.tickets.filter((t) => !t.open && t.resolvedAt && inWin(t.resolvedAt)).length, stillOpen: input.tickets.filter((t) => t.open).length, byPriority },
    alarms: { total: alarms.length, p1: sev("P1"), p2: sev("P2"), suppressed: alarms.filter((a) => a.suppressed).length, grouped: alarms.filter((a) => a.grouped).length, topHosts: [...hostCount].map(([host, count]) => ({ host, count })).sort((a, b) => b.count - a.count || a.host.localeCompare(b.host)).slice(0, 5) },
    plannedWindows: input.plannedWindows, changes: input.changes, blockedIps: input.blockedIps,
    csat: { count: scores.length, average: scores.length ? Math.round((scores.reduce((s, n) => s + n, 0) / scores.length) * 100) / 100 : null },
  };
}

export type RouteScore = { route: string; score: number; grade: "good" | "watch" | "poor"; p1: number; p2: number; lastIssueAt: string | null; quarantined: boolean };

/** 100 minus 25 per P1 and 8 per P2 alarm in the last 7 days (each capped), minus 30 while the route is isolated. Planned-work alarms do not count. */
export function routeScores(alarms: AlarmLite[], routes: Array<{ route: string; quarantined: boolean }>, now: number): RouteScore[] {
  const names = new Set(routes.map((r) => r.route));
  const recent = alarms.filter((a) => a.source === "route-guard" && !a.suppressed && a.host && (ms(a.createdAt) ?? 0) >= now - 7 * DAY);
  for (const a of recent) names.add(a.host);
  const isolated = new Set(routes.filter((r) => r.quarantined).map((r) => r.route));
  const out: RouteScore[] = [];
  for (const route of names) {
    const mine = recent.filter((a) => a.host === route);
    const p1 = mine.filter((a) => a.severity.toUpperCase() === "P1").length;
    const p2 = mine.filter((a) => a.severity.toUpperCase() === "P2").length;
    const q = isolated.has(route);
    const score = Math.max(0, 100 - Math.min(75, p1 * 25) - Math.min(40, p2 * 8) - (q ? 30 : 0));
    const last = mine.map((a) => ms(a.createdAt) ?? 0).sort((a, b) => b - a)[0];
    out.push({ route, score, grade: score >= 85 ? "good" : score >= 60 ? "watch" : "poor", p1, p2, lastIssueAt: last ? new Date(last).toISOString() : null, quarantined: q });
  }
  return out.sort((a, b) => a.score - b.score || a.route.localeCompare(b.route));
}

export type AuditItem = { at: string; source: string; action: string; detail: string; by: string };
export type AuditFilter = { q?: string; source?: string; fromMs?: number | null; toMs?: number | null; limit?: number };

export function filterAudit(items: AuditItem[], f: AuditFilter): AuditItem[] {
  const q = (f.q ?? "").trim().toLowerCase();
  const out = items.filter((i) => {
    const t = ms(i.at) ?? 0;
    if (f.source && f.source !== "all" && i.source !== f.source) return false;
    if (f.fromMs != null && t < f.fromMs) return false;
    if (f.toMs != null && t > f.toMs) return false;
    return !q || `${i.action} ${i.detail} ${i.by} ${i.source}`.toLowerCase().includes(q);
  });
  out.sort((a, b) => (ms(b.at) ?? 0) - (ms(a.at) ?? 0));
  return out.slice(0, Math.min(Math.max(f.limit ?? 300, 1), 2000));
}

/** CSV with quoting, and a leading apostrophe on cells that a spreadsheet would run as a formula. */
export function toCsv(header: string[], lines: Array<Array<string | number | null | undefined>>): string {
  const cell = (v: string | number | null | undefined) => {
    let s = String(v ?? "").replace(/\r?\n/g, " ");
    if (/^[=+\-@\t]/.test(s) && !/^-?\d+(\.\d+)?$/.test(s)) s = `'${s}`;
    return /[",]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  return [header, ...lines].map((r) => r.map(cell).join(",")).join("\n") + "\n";
}

/* ------------------------------- backup check ------------------------------- */
const SECRET_KEY = /token|secret|password|passwd|apikey|api_key|authorization|signature|private/i;

/** Removes secret-looking fields (deeply) so an export can be handed around safely. */
export function scrub(value: unknown, depth = 0): unknown {
  if (depth > 8) return null;
  if (Array.isArray(value)) return value.map((v) => scrub(v, depth + 1));
  if (value && typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) out[k] = SECRET_KEY.test(k) ? "[removed]" : scrub(v, depth + 1);
    return out;
  }
  return value;
}

export type EntityStat = { entity: string; count: number; newestAt: string | null };
export type BackupHealth = { level: "ok" | "warning" | "critical"; messages: string[]; daysSinceExport: number | null };
export const CORE_ENTITIES = ["team-member", "complaint-ticket", "ticket", "organization", "gateway-node", "runbook"];

export function backupHealth(stats: EntityStat[], lastExportAt: string | null, now: number): BackupHealth {
  const messages: string[] = [];
  let level: BackupHealth["level"] = "ok";
  const bump = (l: BackupHealth["level"]) => { if (l === "critical" || level === "ok") level = l; };
  const exp = ms(lastExportAt);
  const daysSinceExport = exp === null ? null : Math.floor((now - exp) / DAY);
  if (daysSinceExport === null) { messages.push("No data export has been downloaded yet."); bump("warning"); }
  else if (daysSinceExport > 14) { messages.push(`The last export is ${daysSinceExport} days old.`); bump("critical"); }
  else if (daysSinceExport > 7) { messages.push(`The last export is ${daysSinceExport} days old.`); bump("warning"); }
  const have = new Map(stats.map((s) => [s.entity, s.count]));
  if (!(have.get("team-member") ?? 0)) { messages.push("There are no team members in the database."); bump("critical"); }
  if (!messages.length) messages.push("Export is recent and the core records are present.");
  return { level, messages, daysSinceExport };
}
