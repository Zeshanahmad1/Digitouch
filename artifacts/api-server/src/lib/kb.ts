/**
 * Knowledge base: article validation and search. Pure code (no database).
 * Articles are plain text (shown with line breaks, never as HTML), so nothing typed into one can run in a reader's browser.
 */
export type Article = { title: string; category: string; body: string; keywords: string[]; published: boolean };
const clean = (v: unknown) => String(v ?? "").trim();

export function validateArticle(body: Record<string, unknown>, canPublish: boolean, existing?: Partial<Article>): { ok: true; value: Article } | { ok: false; error: string } {
  const pick = (k: keyof Article, fb: unknown) => (body[k] === undefined ? (existing?.[k] ?? fb) : body[k]);
  const title = clean(pick("title", ""));
  if (title.length < 4 || title.length > 160) return { ok: false, error: "Title must be 4 to 160 characters." };
  const text = String(pick("body", "")).replace(/\r\n/g, "\n").trim();
  if (text.length < 20 || text.length > 20000) return { ok: false, error: "The article text must be 20 to 20000 characters." };
  const category = clean(pick("category", "General")).slice(0, 60) || "General";
  const raw = pick("keywords", []);
  const keywords = [...new Set((Array.isArray(raw) ? raw : clean(raw).split(",")).map((k) => clean(k).toLowerCase()).filter((k) => k.length >= 2 && k.length <= 40))].slice(0, 15);
  // Only people who may publish can make an article public; everyone else saves drafts.
  const wanted = pick("published", false) === true;
  const published = canPublish ? wanted : false;
  return { ok: true, value: { title, category, body: text, keywords, published } };
}

const STOP = new Set(["the", "a", "an", "and", "or", "of", "to", "for", "in", "on", "is", "are", "my", "how", "do", "i", "can", "what", "with", "not", "it", "this", "that"]);
const words = (s: string) => clean(s).toLowerCase().replace(/[^\p{L}\p{N}\s]/gu, " ").split(/\s+/).filter((w) => w.length > 1 && !STOP.has(w));

/** Articles that contain the search words: title counts most, then keywords, then the text. Empty query = newest order is kept. */
export function searchArticles<T extends Article>(list: T[], query: string, limit = 20): T[] {
  const q = words(query);
  if (!q.length) return list.slice(0, limit);
  return list
    .map((a) => {
      const title = a.title.toLowerCase(), kw = a.keywords.join(" "), text = a.body.toLowerCase();
      let score = 0;
      for (const w of q) score += (title.includes(w) ? 5 : 0) + (kw.includes(w) ? 3 : 0) + (text.includes(w) ? 1 : 0);
      return { a, score };
    })
    .filter((x) => x.score > 0)
    .sort((x, y) => y.score - x.score)
    .slice(0, limit)
    .map((x) => x.a);
}
