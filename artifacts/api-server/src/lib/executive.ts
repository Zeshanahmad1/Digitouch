/** Pure numbers for the CEO's Executive dashboard (read-only). Takes plain ticket facts, returns plain numbers. */
export type ExecTicket = {
  ref: string; open: boolean; priority: string; createdAt: string; dueAt: string | null; resolvedAt: string | null;
  company: string; requesterName: string; assigneeName: string | null; teamName: string | null; source: string; escalationCount: number;
};

const HOUR = 3_600_000, DAY = 86_400_000;
const ms = (v: string | null | undefined) => (v ? Date.parse(v) : NaN);
const round1 = (n: number) => Math.round(n * 10) / 10;

export type SlaStats = { resolved: number; withinSla: number; late: number; stillBreached: number; compliancePct: number | null };

/** SLA compliance over the last `days`: tickets resolved in time / (resolved in time + resolved late + open and already past due). */
export function slaStats(tickets: ExecTicket[], days: number, now: number): SlaStats {
  const from = now - days * DAY;
  let within = 0, late = 0, resolved = 0, still = 0;
  for (const t of tickets) {
    const due = ms(t.dueAt);
    if (!t.open) {
      const done = ms(t.resolvedAt);
      if (!(done >= from && done <= now)) continue;
      resolved += 1;
      if (Number.isNaN(due) || done <= due) within += 1; else late += 1;
    } else if (!Number.isNaN(due) && due <= now) still += 1;
  }
  const denom = within + late + still;
  return { resolved, withinSla: within, late, stillBreached: still, compliancePct: denom ? Math.round((within / denom) * 100) : null };
}

/** Average hours from raised to resolved for tickets resolved in the window (null when none). */
export function avgResolutionHours(tickets: ExecTicket[], days: number, now: number): number | null {
  const from = now - days * DAY;
  const hrs = tickets.filter((t) => !t.open).map((t) => [ms(t.createdAt), ms(t.resolvedAt)] as const)
    .filter(([c, r]) => !Number.isNaN(c) && r >= from && r <= now && r >= c).map(([c, r]) => (r - c) / HOUR);
  return hrs.length ? round1(hrs.reduce((a, b) => a + b, 0) / hrs.length) : null;
}

/** Raised vs resolved per day, oldest first. */
export function dailyTrend(tickets: ExecTicket[], days: number, now: number): Array<{ day: string; raised: number; resolved: number }> {
  const d = Math.min(60, Math.max(1, Math.round(days) || 7));
  const map = new Map<string, { raised: number; resolved: number }>();
  for (let i = d - 1; i >= 0; i--) map.set(new Date(now - i * DAY).toISOString().slice(0, 10), { raised: 0, resolved: 0 });
  for (const t of tickets) {
    const a = map.get(new Date(ms(t.createdAt)).toISOString().slice(0, 10)); if (a && !Number.isNaN(ms(t.createdAt))) a.raised += 1;
    if (!t.open && !Number.isNaN(ms(t.resolvedAt))) { const b = map.get(new Date(ms(t.resolvedAt)).toISOString().slice(0, 10)); if (b) b.resolved += 1; }
  }
  return [...map.entries()].map(([day, v]) => ({ day, ...v }));
}

export type CustomerImpact = { name: string; open: number; breached: number; raised: number };
/** Customers (company, else requester) ranked by how much pain they are in: breached, then open, then raised. */
export function customerImpact(tickets: ExecTicket[], days: number, now: number, limit = 8): CustomerImpact[] {
  const from = now - days * DAY;
  const m = new Map<string, CustomerImpact>();
  for (const t of tickets) {
    const name = (t.company || t.requesterName || "").trim(); if (!name) continue;
    const c = m.get(name) ?? { name, open: 0, breached: 0, raised: 0 };
    if (ms(t.createdAt) >= from) c.raised += 1;
    if (t.open) { c.open += 1; const due = ms(t.dueAt); if (!Number.isNaN(due) && due <= now) c.breached += 1; }
    m.set(name, c);
  }
  return [...m.values()].filter((c) => c.open > 0 || c.raised >= 3)
    .sort((a, b) => b.breached - a.breached || b.open - a.open || b.raised - a.raised || a.name.localeCompare(b.name)).slice(0, limit);
}

export type PersonLoad = { name: string; open: number; resolved: number; breached: number };
/** Workload per assignee: open now, resolved in the window, open and past due. */
export function teamLoad(tickets: ExecTicket[], days: number, now: number, limit = 10): PersonLoad[] {
  const from = now - days * DAY;
  const m = new Map<string, PersonLoad>();
  for (const t of tickets) {
    const name = (t.assigneeName || "").trim(); if (!name) continue;
    const p = m.get(name) ?? { name, open: 0, resolved: 0, breached: 0 };
    if (t.open) { p.open += 1; const due = ms(t.dueAt); if (!Number.isNaN(due) && due <= now) p.breached += 1; }
    else if (ms(t.resolvedAt) >= from) p.resolved += 1;
    m.set(name, p);
  }
  return [...m.values()].filter((p) => p.open || p.resolved).sort((a, b) => b.open - a.open || b.resolved - a.resolved || a.name.localeCompare(b.name)).slice(0, limit);
}

export function bySource(tickets: ExecTicket[], days: number, now: number): Array<[string, number]> {
  const from = now - days * DAY; const m = new Map<string, number>();
  for (const t of tickets) if (ms(t.createdAt) >= from) { const s = (t.source || "other").toLowerCase(); m.set(s, (m.get(s) ?? 0) + 1); }
  return [...m.entries()].sort((a, b) => b[1] - a[1]);
}

export type DigestFacts = { days: number; open: number; raised: number; sla: SlaStats; avgHours: number | null; escalated: number; unassigned: number; devicesDown: number; alarmsFiring: number; pendingRequests: number; topCustomers: CustomerImpact[] };
/** Short plain-text brief the CEO can paste into WhatsApp or e-mail. */
export function digestText(f: DigestFacts, company = "Digi Touch"): string {
  const L = [`${company} - NOC brief (last ${f.days} days)`];
  L.push(`Open tickets: ${f.open} | Raised: ${f.raised} | Resolved: ${f.sla.resolved}`);
  L.push(`SLA compliance: ${f.sla.compliancePct == null ? "n/a" : f.sla.compliancePct + "%"}${f.sla.stillBreached ? ` (${f.sla.stillBreached} open and past due)` : ""}`);
  if (f.avgHours != null) L.push(`Average time to resolve: ${f.avgHours} h`);
  L.push(`Escalated now: ${f.escalated} | Unassigned: ${f.unassigned}`);
  L.push(`Devices down: ${f.devicesDown} | Alarms firing: ${f.alarmsFiring}`);
  if (f.pendingRequests) L.push(`App Requests waiting for a decision: ${f.pendingRequests}`);
  if (f.topCustomers.length) L.push("Customers needing attention: " + f.topCustomers.slice(0, 3).map((c) => `${c.name} (${c.open} open${c.breached ? `, ${c.breached} late` : ""})`).join("; "));
  return L.join("\n");
}

/** Pending App Request reminder rule: first nudge after `firstH` hours, then every `everyH` hours, at most `max` nudges. */
export function requestReminderDue(p: { status?: unknown; createdAt: string; resubmittedAt?: unknown; remindersSent?: unknown; lastReminderAt?: unknown }, now: number, opts = { firstH: 4, everyH: 8, max: 3 }): boolean {
  if (String(p.status) !== "pending") return false;
  const sent = Number(p.remindersSent) || 0;
  if (sent >= opts.max) return false;
  const base = ms(String(p.lastReminderAt ?? "")) || ms(String(p.resubmittedAt ?? "")) || ms(p.createdAt);
  if (Number.isNaN(base)) return false;
  return now - base >= (sent === 0 ? opts.firstH : opts.everyH) * HOUR;
}
