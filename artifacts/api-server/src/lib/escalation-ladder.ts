/**
 * Recommended automatic escalation ladder (preset "ladder-v2"), built from the levels that really exist.
 * Every rule moves the ticket one level up ("next level"), so the same ladder works whatever the levels are called.
 * Levels are passed lowest rank first. A rule is only created when its level exists and has a level above it.
 */
export type LadderRule = {
  name: string;
  active: true;
  preset: "ladder-v2";
  trigger: { type: "inactive" | "sla-breach" | "sla-percent"; minutes: number; percent: number; fromLevelKey: string; priorities: string[] };
  target: { kind: "next-level"; levelKey: ""; teamId: null; agentId: null };
};

type Spec = { from: string; type: LadderRule["trigger"]["type"]; minutes: number; percent?: number; priorities?: string[]; title: (lv: string) => string };

const SPECS: Spec[] = [
  { from: "l1", type: "sla-percent", percent: 75, minutes: 10, title: (lv) => `Ladder: ${lv} - 75% of SLA used (stayed 10 min) -> next level` },
  { from: "l2", type: "sla-percent", percent: 90, minutes: 15, title: (lv) => `Ladder: ${lv} - 90% of SLA used (stayed 15 min) -> next level` },
  { from: "l3", type: "sla-breach", minutes: 15, title: (lv) => `Ladder: ${lv} - SLA breached +15 min -> next level` },
  { from: "senior", type: "sla-breach", minutes: 30, title: (lv) => `Ladder: ${lv} - SLA breached +30 min -> next level` },
  { from: "manager", type: "sla-breach", minutes: 60, title: (lv) => `Ladder: ${lv} - SLA breached +60 min -> next level` },
  { from: "l1", type: "inactive", minutes: 10, priorities: ["urgent"], title: (lv) => `Ladder: urgent at ${lv} - no activity 10 min -> next level` },
  { from: "l2", type: "inactive", minutes: 20, priorities: ["urgent"], title: (lv) => `Ladder: urgent at ${lv} - no activity 20 min -> next level` },
  { from: "l1", type: "inactive", minutes: 20, priorities: ["high"], title: (lv) => `Ladder: high at ${lv} - no activity 20 min -> next level` },
  { from: "l2", type: "inactive", minutes: 40, priorities: ["high"], title: (lv) => `Ladder: high at ${lv} - no activity 40 min -> next level` },
];

export function ladderPreset(levelKeys: string[], label: (key: string) => string = (k) => k.toUpperCase()): LadderRule[] {
  const out: LadderRule[] = [];
  for (const s of SPECS) {
    const at = levelKeys.indexOf(s.from);
    if (at < 0 || at === levelKeys.length - 1) continue;
    out.push({
      name: s.title(label(s.from)),
      active: true,
      preset: "ladder-v2",
      trigger: { type: s.type, minutes: s.minutes, percent: s.percent ?? 0, fromLevelKey: s.from, priorities: s.priorities ?? [] },
      target: { kind: "next-level", levelKey: "", teamId: null, agentId: null },
    });
  }
  return out;
}

/**
 * The factory rule "SLA breached -> Operations Manager" jumps straight to the Manager and would skip the ladder.
 * Recognised by its shape (not its name, which an admin may have changed).
 */
export function isLegacySlaJump(p: Record<string, unknown>): boolean {
  const t = (p.trigger ?? {}) as Record<string, unknown>, g = (p.target ?? {}) as Record<string, unknown>;
  const prios = Array.isArray(t.priorities) ? t.priorities : [];
  return t.type === "sla-breach" && !Number(t.minutes) && !String(t.fromLevelKey ?? "").trim() && prios.length === 0 && g.kind === "level" && g.levelKey === "manager";
}
