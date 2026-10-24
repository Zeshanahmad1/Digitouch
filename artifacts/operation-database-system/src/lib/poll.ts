import { isLive } from "@/lib/live-events";

/**
 * Polling interval that relaxes while the live event stream is connected.
 * Live: the interval is tripled, but never above 90 s (an interval that is already longer stays as it is).
 * Not live (stream down or not opened yet): the original interval, so screens never go stale.
 * Intervals under 3 s are left alone.
 */
export function pollMs(ms: number, live: boolean): number {
  if (!live || ms < 3000) return ms;
  return Math.min(Math.max(ms, 90_000), ms * 3);
}

/** Use as `refetchInterval: poll(15000)`. React Query calls it before every refresh. */
export const poll = (ms: number) => (): number => pollMs(ms, isLive());
