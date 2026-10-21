/** Matching helpers for the global search (all words must appear, case-insensitive). Pure. */
export const tokens = (q: string) => String(q ?? "").toLowerCase().split(/\s+/).map((t) => t.trim()).filter((t) => t.length > 0).slice(0, 6);

export function matchText(q: string, ...fields: Array<unknown>): boolean {
  const words = tokens(q);
  if (!words.length) return false;
  const hay = fields.map((f) => String(f ?? "")).join(" \n ").toLowerCase();
  return words.every((w) => hay.includes(w));
}

/** A short excerpt around the first hit, for result subtitles. */
export function snippet(text: unknown, q: string, width = 90): string {
  const t = String(text ?? "").replace(/\s+/g, " ").trim();
  if (!t) return "";
  const first = tokens(q).map((w) => t.toLowerCase().indexOf(w)).filter((i) => i >= 0).sort((a, b) => a - b)[0] ?? 0;
  const start = Math.max(0, first - Math.floor(width / 3));
  const slice = t.slice(start, start + width);
  return `${start > 0 ? "…" : ""}${slice}${start + width < t.length ? "…" : ""}`;
}
