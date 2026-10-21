/**
 * Turns the meeting assistant's "Action items" markdown into task drafts.
 * Pure (no network, no React) so it can be tested on its own.
 * Input lines look like:  `1. Send the report to the NOC team _(Ayesha)_`
 */
export type ActionDraft = { title: string; notes: string; key: string };

const MAX_TITLE = 160;

export function parseActionItems(markdown: string, meetingTitle = ""): ActionDraft[] {
  const out: ActionDraft[] = [];
  const seen = new Set<string>();
  for (const raw of String(markdown ?? "").split("\n")) {
    let line = raw.trim();
    if (!line) continue;
    // The "nothing detected" placeholder is italic text, not a bullet or numbered item.
    if (!/^(\d+[.)]|[-*•])\s+/.test(line)) continue;
    line = line.replace(/^(\d+[.)]|[-*•])\s+/, "").trim();
    let speaker = "";
    const m = line.match(/\s*_\(([^)]{1,60})\)_\s*$/);
    if (m) { speaker = m[1].trim(); line = line.slice(0, m.index).trim(); }
    line = line.replace(/\*\*/g, "").replace(/\s+/g, " ").trim();
    if (!line) continue;
    const key = line.toLowerCase().replace(/\W+/g, " ").trim();
    if (!key || seen.has(key)) continue;
    seen.add(key);
    const title = line.length > MAX_TITLE ? `${line.slice(0, MAX_TITLE - 1).trimEnd()}…` : line;
    const bits = [speaker ? `Said by ${speaker}` : "", meetingTitle ? `From meeting: ${meetingTitle}` : ""].filter(Boolean);
    out.push({ title, notes: bits.join(" · "), key });
  }
  return out;
}
