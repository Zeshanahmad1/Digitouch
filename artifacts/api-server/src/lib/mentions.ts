/**
 * @mentions in team chat. Pure (no database), so it can be tested on its own.
 * "@Ayesha Khan" matches a member's full name; "@Ayesha" matches a first name only when it is unique.
 */
export type Mentionable = { id: number; name: string };

const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const norm = (s: string) => s.toLowerCase().replace(/\s+/g, " ").trim();

export function findMentions(body: string, members: Mentionable[], senderId = 0): number[] {
  const text = String(body ?? "");
  if (!text.includes("@")) return [];
  const people = members.filter((m) => m.id > 0 && m.id !== senderId && norm(m.name));
  const firstCount = new Map<string, number>();
  for (const m of people) {
    const f = norm(m.name).split(" ")[0];
    firstCount.set(f, (firstCount.get(f) ?? 0) + 1);
  }
  const found = new Set<number>();
  // Longest names first so "@Ayesha Khan" is not swallowed by a shorter "@Ayesha".
  const sorted = [...people].sort((a, b) => norm(b.name).length - norm(a.name).length);
  let rest = text;
  for (const m of sorted) {
    const full = new RegExp(`(^|[^\\w@])@${esc(norm(m.name)).replace(/ /g, "\\s+")}(?![\\p{L}\\p{N}_])`, "iu");
    if (full.test(rest)) { found.add(m.id); rest = rest.replace(full, "$1"); }
  }
  for (const m of sorted) {
    if (found.has(m.id)) continue;
    const first = norm(m.name).split(" ")[0];
    if (firstCount.get(first) !== 1) continue;
    if (new RegExp(`(^|[^\\w@])@${esc(first)}(?![\\p{L}\\p{N}_])`, "iu").test(rest)) found.add(m.id);
  }
  return [...found];
}

/** True when the message calls the on-duty people: "@oncall", "@on-call" or "@on call". */
export function mentionsOnCall(body: string): boolean {
  return /(^|[^\w@])@on[- ]?call(?![\p{L}\p{N}_])/iu.test(String(body ?? ""));
}
