/**
 * When does an automatic escalation rule fire? Pure and unit-tested; noc-engine.ts calls it once a minute.
 *
 * Trigger types (the "minutes" field means something slightly different for each):
 *   inactive     no agent activity for `minutes`                                   (unchanged)
 *   sla-breach   the SLA due time has passed; waits `minutes` more, counted from the later of
 *                "due time" and "ticket arrived at this level" (0 = as before)
 *   sla-percent  `percent` of the SLA window (created -> due) is used up, and the ticket has been at
 *                this level for at least `minutes`. The minimum stay stops a late ticket from racing
 *                up the whole ladder one level per minute.
 * `fromLevelKey` (only at this level) and `priorities` (only these priorities) narrow any rule.
 */
export type Trigger = { type?: unknown; minutes?: unknown; percent?: unknown; fromLevelKey?: unknown; priorities?: unknown };
export type TicketFacts = {
  level: string | null;
  priority: string;
  createdAt: string | null;
  dueAt: string | null;
  routedAt: string | null;
  lastAgentActivityAt: string | null;
};

const MIN = 60_000;
const ms = (s: string | null | undefined): number | null => {
  const t = s ? Date.parse(s) : NaN;
  return Number.isFinite(t) ? t : null;
};
const str = (v: unknown): string => (typeof v === "string" ? v.trim() : "");
const num = (v: unknown): number => {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
};

/** Share of the SLA window already used, in percent (can pass 100). null when there is no usable window. */
export function slaUsedPercent(createdAt: string | null, dueAt: string | null, now: number): number | null {
  const c = ms(createdAt), d = ms(dueAt);
  if (c === null || d === null || d <= c) return null;
  return ((now - c) / (d - c)) * 100;
}

export function triggerFires(trig: Trigger, f: TicketFacts, now: number): boolean {
  const prios = Array.isArray(trig.priorities) ? trig.priorities.map(String) : [];
  if (prios.length && !prios.includes(f.priority)) return false;
  const from = str(trig.fromLevelKey);
  if (from && from !== f.level) return false;
  const wait = Math.max(0, num(trig.minutes)) * MIN;

  switch (str(trig.type)) {
    case "inactive": {
      const last = ms(f.lastAgentActivityAt) ?? ms(f.routedAt) ?? ms(f.createdAt);
      return last !== null && now - last >= wait;
    }
    case "sla-breach": {
      const due = ms(f.dueAt);
      if (due === null) return false;
      const since = Math.max(due, ms(f.routedAt) ?? 0);
      return since + wait < now;
    }
    case "sla-percent": {
      const need = num(trig.percent);
      const used = slaUsedPercent(f.createdAt, f.dueAt, now);
      if (need <= 0 || used === null) return false;
      const arrived = ms(f.routedAt) ?? ms(f.createdAt) ?? 0;
      return used >= need && now - arrived >= wait;
    }
    default:
      return false;
  }
}
