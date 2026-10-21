const stamp = (d: Date) => d.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");
const esc = (s: string) => String(s ?? "").replace(/\\/g, "\\\\").replace(/\n/g, "\\n").replace(/[,;]/g, (m) => `\\${m}`);

/** A single-event iCalendar file (opens in Google Calendar, Outlook, Apple Calendar). Returns null for an invalid start. */
export function meetingIcs(m: { id: number | string; title: string; startsAt: string; durationMinutes?: number | null; description?: string | null; url?: string | null }): string | null {
  const start = new Date(m.startsAt);
  if (Number.isNaN(start.getTime())) return null;
  const end = new Date(start.getTime() + Math.max(5, Number(m.durationMinutes) || 30) * 60_000);
  const lines = [
    "BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Operations Workspace//Meetings//EN", "CALSCALE:GREGORIAN", "BEGIN:VEVENT",
    `UID:meeting-${m.id}@operations-workspace`, `DTSTAMP:${stamp(new Date())}`, `DTSTART:${stamp(start)}`, `DTEND:${stamp(end)}`,
    `SUMMARY:${esc(m.title)}`,
    ...(m.description ? [`DESCRIPTION:${esc(m.description)}`] : []),
    ...(m.url ? [`URL:${m.url}`, `LOCATION:${esc(m.url)}`] : []),
    "END:VEVENT", "END:VCALENDAR",
  ];
  return lines.join("\r\n") + "\r\n";
}
