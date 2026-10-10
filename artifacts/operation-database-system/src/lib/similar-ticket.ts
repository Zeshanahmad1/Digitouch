const STOP = new Set(["the", "a", "an", "and", "or", "of", "to", "for", "in", "on", "is", "are", "my", "our", "your", "with", "not", "no", "i", "we", "it", "this", "that", "please", "issue", "problem"]);
const words = (text: string) => new Set(String(text ?? "").toLowerCase().replace(/[^\p{L}\p{N}\s]/gu, " ").split(/\s+/).filter((w) => w.length > 2 && !STOP.has(w)));

/** Open tickets whose subject overlaps the one being typed (shared keywords), best match first. */
export function findSimilarOpenTickets<T extends { id: number; subject?: string | null; status?: string | null }>(subject: string, tickets: T[], limit = 3): T[] {
  const mine = words(subject);
  if (mine.size < 2) return [];
  return tickets
    .filter((t) => t.status !== "resolved")
    .map((t) => {
      const theirs = words(String(t.subject ?? ""));
      let shared = 0;
      mine.forEach((w) => { if (theirs.has(w)) shared += 1; });
      return { t, score: shared / Math.min(mine.size, Math.max(theirs.size, 1)), shared };
    })
    .filter((x) => x.shared >= 2 && x.score >= 0.5)
    .sort((a, b) => b.score - a.score)
    .slice(0, limit)
    .map((x) => x.t);
}
