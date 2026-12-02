export type ActionItem = {
  key: string;
  title: string;
  notes: string;
  owner?: string;
  due?: string;
};

export function parseActionItems(raw: string): ActionItem[] {
  if (!raw || typeof raw !== "string") return [];
  const seen = new Set<string>();
  const out: ActionItem[] = [];
  for (const rawLine of raw.split(/\r?\n/)) {
    const cleaned = rawLine
      .replace(/^[-*•\d.)\s]+/, "")
      .replace(/^\[[ xX]\]\s*/, "")
      .trim();
    if (!cleaned || cleaned.length < 3) continue;
    const key = cleaned.toLowerCase().replace(/\s+/g, " ");
    if (seen.has(key)) continue;
    seen.add(key);
    const title = cleaned.length > 110 ? `${cleaned.slice(0, 107).trimEnd()}...` : cleaned;
    out.push({
      key,
      title,
      notes: cleaned,
    });
  }
  return out;
}
