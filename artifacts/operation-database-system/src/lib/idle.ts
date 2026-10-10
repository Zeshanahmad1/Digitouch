/** Idle-session guard: warn shortly before the limit, then sign out. */
export type IdleStage = "active" | "warning" | "expired";
export const IDLE_WARNING_MS = 60_000;

export function idleStage(lastActivity: number, now: number, limitMs: number): IdleStage {
  const idle = now - lastActivity;
  if (idle >= limitMs) return "expired";
  if (idle >= limitMs - IDLE_WARNING_MS) return "warning";
  return "active";
}
export const secondsLeft = (lastActivity: number, now: number, limitMs: number) =>
  Math.max(0, Math.ceil((lastActivity + limitMs - now) / 1000));
