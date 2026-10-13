/** Calendar helpers for the meetings view. Weeks start on Monday. Pure and unit-tested. */
export type Dated = { id: number; scheduledAt?: string | null };

export const startOfDay = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate());
export const addDays = (d: Date, n: number) => { const x = new Date(d); x.setDate(x.getDate() + n); return x; };
export const sameDay = (a: Date, b: Date) => a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();
export const startOfWeek = (d: Date) => addDays(startOfDay(d), -((d.getDay() + 6) % 7));
export const dayKey = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

/** 6 weeks x 7 days grid that contains the whole month, starting on Monday. */
export function monthGrid(year: number, month: number): Date[] {
  const first = startOfWeek(new Date(year, month, 1));
  return Array.from({ length: 42 }, (_, i) => addDays(first, i));
}

export function groupByDay<T extends Dated>(items: T[]): Map<string, T[]> {
  const map = new Map<string, T[]>();
  for (const it of items) {
    const t = Date.parse(String(it.scheduledAt ?? ""));
    if (!Number.isFinite(t)) continue;
    const key = dayKey(new Date(t));
    map.set(key, [...(map.get(key) ?? []), it].sort((a, b) => Date.parse(String(a.scheduledAt)) - Date.parse(String(b.scheduledAt))));
  }
  return map;
}
