/**
 * Customer satisfaction (CSAT): validation of a rating and the score summaries. Pure code (no database).
 * A customer rates a RESOLVED or CLOSED ticket once, 1 to 5, from the private tracking link; they can change it later.
 */
export type Csat = { score: number; comment: string; at: string };
const clean = (v: unknown) => String(v ?? "").trim();

export function validateRating(body: Record<string, unknown>, now: number): { ok: true; value: Csat } | { ok: false; error: string } {
  const score = Number(body.score);
  if (!Number.isInteger(score) || score < 1 || score > 5) return { ok: false, error: "Choose a rating from 1 to 5." };
  const comment = clean(body.comment);
  if (comment.length > 1000) return { ok: false, error: "The comment can be 1000 characters at most." };
  return { ok: true, value: { score, comment, at: new Date(now).toISOString() } };
}

export const canRate = (status: unknown) => ["resolved", "closed"].includes(clean(status).toLowerCase());

export type Rated = { score: number; agentId: number | null; agentName: string; at: string };
export type Summary = { count: number; average: number | null; satisfiedPct: number | null; distribution: Record<1 | 2 | 3 | 4 | 5, number> };

export function summarize(list: Pick<Rated, "score">[]): Summary {
  const distribution = { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 } as Summary["distribution"];
  for (const r of list) if (r.score >= 1 && r.score <= 5) distribution[r.score as 1 | 2 | 3 | 4 | 5] += 1;
  const count = Object.values(distribution).reduce((a, b) => a + b, 0);
  if (!count) return { count: 0, average: null, satisfiedPct: null, distribution };
  const sum = (Object.entries(distribution) as [string, number][]).reduce((a, [k, n]) => a + Number(k) * n, 0);
  return { count, average: Math.round((sum / count) * 100) / 100, satisfiedPct: Math.round(((distribution[4] + distribution[5]) / count) * 100), distribution };
}

/** Per-agent summaries, best average first. Agents with fewer than `min` ratings are still listed but flagged by the caller. */
export function byAgent(list: Rated[]): Array<{ agentId: number | null; agentName: string } & Summary> {
  const groups = new Map<string, Rated[]>();
  for (const r of list) {
    const key = r.agentId === null ? "none" : String(r.agentId);
    groups.set(key, [...(groups.get(key) ?? []), r]);
  }
  return [...groups.values()]
    .map((g) => ({ agentId: g[0]!.agentId, agentName: g[0]!.agentName || "Unassigned", ...summarize(g) }))
    .sort((a, b) => (b.average ?? 0) - (a.average ?? 0) || b.count - a.count);
}
