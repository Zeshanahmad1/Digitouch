/** Pure helpers behind the Cloud Administrator dashboards (no I/O, unit-tested). */
export type Member = { id: number; name?: string; email?: string; role?: string; status?: string; lastSeenAt?: string | null; createdAt?: string | null };
export type LogEntry = { id: number; action: string; category: string; detail: string | null; createdAt: string };

const DAY = 86_400_000;
const ts = (v?: string | null) => { const n = Date.parse(String(v ?? "")); return Number.isFinite(n) ? n : null; };

export function summarizeUsers(members: Member[], now = Date.now()) {
  const byRole: Record<string, number> = {};
  let online = 0, suspended = 0, neverSeen = 0;
  for (const m of members) {
    const role = String(m.role ?? "member");
    byRole[role] = (byRole[role] ?? 0) + 1;
    if (["suspended", "disabled"].includes(String(m.status ?? ""))) suspended += 1;
    const seen = ts(m.lastSeenAt);
    if (seen === null) neverSeen += 1;
    else if (now - seen < 5 * 60_000) online += 1;
  }
  return { total: members.length, byRole, online, suspended, neverSeen };
}

/** Accounts not seen for `days` days (or never seen and created more than `days` days ago). Cloud Administrator seats are never listed. */
export function inactiveAccounts(members: Member[], days = 30, now = Date.now()): Member[] {
  return members.filter((m) => {
    if (m.role === "superadmin") return false;
    const seen = ts(m.lastSeenAt);
    const basis = seen ?? ts(m.createdAt);
    return basis !== null && now - basis > days * DAY;
  });
}

export type Check = { id: string; label: string; status: "ok" | "warn" | "info"; detail: string };

export function healthChecks(i: { inboxConnected: boolean | null; webhookConfigured: boolean | null; overdueTickets: number; p1Alarms: number; maintenanceActive: boolean; cloudAdmins: number; bootstrapKeyPresent: boolean | null }): Check[] {
  const c: Check[] = [];
  c.push(i.inboxConnected === null ? { id: "inbox", label: "Support inbox", status: "info", detail: "Status unavailable." } : i.inboxConnected ? { id: "inbox", label: "Support inbox", status: "ok", detail: "Connected." } : { id: "inbox", label: "Support inbox", status: "warn", detail: "Not connected: incoming emails will not become tickets. Open Support > Email settings." });
  c.push(i.webhookConfigured === null ? { id: "webhook", label: "Alarm webhook", status: "info", detail: "Status unavailable." } : i.webhookConfigured ? { id: "webhook", label: "Alarm webhook", status: "ok", detail: "Configured." } : { id: "webhook", label: "Alarm webhook", status: "info", detail: "Off. Set NMS_WEBHOOK_SECRET to receive alarms from your monitoring tools." });
  c.push(i.overdueTickets ? { id: "sla", label: "Ticket response targets", status: "warn", detail: `${i.overdueTickets} ticket${i.overdueTickets === 1 ? " is" : "s are"} past the response target.` } : { id: "sla", label: "Ticket response targets", status: "ok", detail: "No overdue tickets." });
  c.push(i.p1Alarms ? { id: "p1", label: "Critical alarms", status: "warn", detail: `${i.p1Alarms} P1 alarm${i.p1Alarms === 1 ? "" : "s"} firing.` } : { id: "p1", label: "Critical alarms", status: "ok", detail: "No P1 alarms firing." });
  c.push(i.maintenanceActive ? { id: "maint", label: "Maintenance mode", status: "warn", detail: "Maintenance is active: users see the maintenance notice." } : { id: "maint", label: "Maintenance mode", status: "ok", detail: "Off." });
  c.push(i.cloudAdmins < 2 ? { id: "admins", label: "Cloud Administrator seats", status: "info", detail: "Only one Cloud Administrator. Recovery works by verified email; keep that mailbox secure." } : { id: "admins", label: "Cloud Administrator seats", status: "ok", detail: `${i.cloudAdmins} seats.` });
  if (i.bootstrapKeyPresent) c.push({ id: "bootstrap", label: "Recovery key", status: "warn", detail: "SUPERADMIN_BOOTSTRAP_KEY is set. Remove it after recovery." });
  return c;
}

export function filterAudit(entries: LogEntry[], f: { category?: string; q?: string; sinceDays?: number | null }, now = Date.now()): LogEntry[] {
  const q = String(f.q ?? "").trim().toLowerCase();
  return entries.filter((e) => {
    if (f.category && f.category !== "all" && e.category !== f.category) return false;
    if (f.sinceDays) { const t = ts(e.createdAt); if (t === null || now - t > f.sinceDays * DAY) return false; }
    return !q || `${e.action} ${e.detail ?? ""} ${e.category}`.toLowerCase().includes(q);
  });
}

/** CSV with spreadsheet-formula characters neutralised. */
export function toCsv(rows: unknown[][]): string {
  const cell = (v: unknown) => { const t = String(v ?? ""); return `"${(/^[=+\-@\t\r]/.test(t) ? `'${t}` : t).replace(/"/g, '""')}"`; };
  return rows.map((r) => r.map(cell).join(",")).join("\n");
}
