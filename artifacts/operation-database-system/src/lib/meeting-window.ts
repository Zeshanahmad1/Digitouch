/**
 * Which meetings count as "upcoming" and which as "past".
 *
 * A meeting that was scheduled for "now" (the form only has minute precision) or started a few minutes ago is
 * still on, so it stays under Upcoming for a short grace window instead of dropping into Past history the second
 * it is created. Meetings without a valid date are kept under Upcoming so they are never lost.
 */
export const MEETING_GRACE_MS = 30 * 60_000;

export type MeetingView = "upcoming" | "past" | "all";

const timeOf = (value: unknown) => Date.parse(String(value ?? ""));

export function isUpcomingMeeting(scheduledAt: unknown, now = Date.now()): boolean {
  const t = timeOf(scheduledAt);
  return !Number.isFinite(t) || t >= now - MEETING_GRACE_MS;
}

export function meetingInView(scheduledAt: unknown, view: string, now = Date.now()): boolean {
  if (view === "all") return true;
  return view === "past" ? !isUpcomingMeeting(scheduledAt, now) : isUpcomingMeeting(scheduledAt, now);
}

/** Upcoming: soonest first. Past history and All: most recent first. Returns a new array. */
export function sortMeetings<T extends { scheduledAt?: unknown; id?: unknown }>(items: T[], view: string): T[] {
  const dir = view === "upcoming" ? 1 : -1;
  const key = (m: T) => { const t = timeOf(m.scheduledAt); return Number.isFinite(t) ? t : Number.MAX_SAFE_INTEGER; };
  return [...items].sort((a, b) => (key(a) - key(b)) * dir || (Number(a.id) - Number(b.id)) * dir);
}

/** Where a just-created meeting will be listed, so the page can switch to that view and show it straight away. */
export function viewForNewMeeting(scheduledAt: unknown, now = Date.now()): "upcoming" | "past" {
  return isUpcomingMeeting(scheduledAt, now) ? "upcoming" : "past";
}
