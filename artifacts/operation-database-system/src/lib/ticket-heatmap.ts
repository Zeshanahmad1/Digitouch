/** Counts tickets by weekday (Mon=0..Sun=6) and hour of day, in the viewer's local time. */
export function buildHeatmap(createdAts: Array<string | null | undefined>): { grid: number[][]; max: number; total: number } {
  const grid = Array.from({ length: 7 }, () => Array<number>(24).fill(0));
  let max = 0;
  let total = 0;
  for (const value of createdAts) {
    const d = new Date(String(value ?? ""));
    if (Number.isNaN(d.getTime())) continue;
    const day = (d.getDay() + 6) % 7;
    const hour = d.getHours();
    grid[day][hour] += 1;
    total += 1;
    if (grid[day][hour] > max) max = grid[day][hour];
  }
  return { grid, max, total };
}
