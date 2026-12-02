export function buildHeatmap(timestamps: Array<string | number | Date | null | undefined>) {
  // 7 rows (Mon..Sun) x 24 columns (0..23)
  const grid: number[][] = Array.from({ length: 7 }, () => Array(24).fill(0));
  let total = 0;
  let max = 1;

  for (const raw of timestamps ?? []) {
    if (!raw) continue;
    const d = raw instanceof Date ? raw : new Date(raw);
    if (Number.isNaN(d.getTime())) continue;
    const jsDay = d.getDay(); // 0 Sun..6 Sat
    const monIdx = (jsDay + 6) % 7; // 0 Mon..6 Sun
    const hr = d.getHours();
    grid[monIdx][hr] += 1;
    total += 1;
    if (grid[monIdx][hr] > max) max = grid[monIdx][hr];
  }

  return { grid, total, max };
}
