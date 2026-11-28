/** Pure helpers for the in-app web search (no network, no logger): safe to unit test. */

export type WebSource = { title: string; url: string; domain: string; snippet?: string };
export type WebAnswer = { answer: string; sources: WebSource[] };
export type WebSearchFailure = { error: string; status: number };

/** The question as typed: control characters removed, spaces tidied, 3 to 300 characters. */
export function cleanQuery(v: unknown): string {
  return String(v ?? "").replace(/[\u0000-\u001f\u007f]+/g, " ").replace(/\s+/g, " ").trim().slice(0, 300);
}

/** Only real web pages are ever shown as links (no javascript:, data: or file: addresses). */
export function safeUrl(v: unknown): string | null {
  try { const u = new URL(String(v ?? "")); return u.protocol === "https:" || u.protocol === "http:" ? u.toString() : null; } catch { return null; }
}
const domainOf = (url: string): string => { try { return new URL(url).hostname.replace(/^www\./, ""); } catch { return ""; } };

type Block = { type?: string; text?: string; content?: unknown; citations?: Array<{ url?: string; title?: string }> };
/** Turns the API reply into one readable answer plus a de-duplicated list of the pages used. */
export function parseWebAnswer(data: unknown): WebAnswer {
  const blocks: Block[] = Array.isArray((data as { content?: unknown })?.content) ? ((data as { content: Block[] }).content) : [];
  const seen = new Map<string, WebSource>();
  const add = (url: unknown, title: unknown) => {
    const u = safeUrl(url); if (!u || seen.has(u)) return;
    seen.set(u, { url: u, title: String(title ?? "").trim().slice(0, 160) || domainOf(u), domain: domainOf(u) });
  };
  let answer = "";
  for (const b of blocks) {
    if (b.type === "text" && typeof b.text === "string") { answer += b.text; for (const c of b.citations ?? []) add(c.url, c.title); }
    if (b.type === "web_search_tool_result" && Array.isArray(b.content)) for (const r of b.content as Array<{ url?: string; title?: string }>) add(r.url, r.title);
  }
  return { answer: answer.replace(/\n{3,}/g, "\n\n").trim(), sources: [...seen.values()].slice(0, 12) };
}


/* ---------- Brave Search (free tier, 2,000/month, needs a key from brave.com/search/api): real ranked web results ---------- */
const stripTags = (v: unknown): string => String(v ?? "").replace(/<\/?[a-z]+[^>]*>/gi, "").replace(/&amp;/g, "&").replace(/&#x27;/g, "'").replace(/&quot;/g, '"');

/** Brave's Web Search API reply -> a Google-style ranked list of {title, url, snippet}. Nothing here is an AI summary. */
export function parseBrave(data: unknown): WebSource[] {
  const results = (data as { web?: { results?: Array<{ title?: string; url?: string; description?: string }> } })?.web?.results ?? [];
  const out: WebSource[] = [];
  const seen = new Set<string>();
  for (const r of results) {
    const u = safeUrl(r.url); if (!u || seen.has(u)) continue;
    seen.add(u);
    out.push({ url: u, title: clip(stripTags(r.title), 160) || domainOf(u), domain: domainOf(u), snippet: clip(stripTags(r.description), 280) });
  }
  return out.slice(0, 20);
}

/* ---------- free mode (no key): Wikipedia + DuckDuckGo Instant Answer ---------- */
const clip = (v: unknown, n: number): string => String(v ?? "").replace(/\s+/g, " ").trim().slice(0, n);

/** Wikipedia "generator=search" reply -> ordered pages with a short intro each. */
export function parseWikipedia(data: unknown): Array<{ title: string; url: string; extract: string }> {
  const pages = (data as { query?: { pages?: Record<string, { title?: string; fullurl?: string; extract?: string; index?: number }> } })?.query?.pages ?? {};
  return Object.values(pages)
    .sort((a, b) => (a.index ?? 99) - (b.index ?? 99))
    .map((p) => ({ title: clip(p.title, 160), url: safeUrl(p.fullurl) ?? "", extract: clip(p.extract, 600) }))
    .filter((p) => p.title && p.url);
}

type DdgTopic = { Text?: string; FirstURL?: string; Topics?: DdgTopic[] };
/** DuckDuckGo Instant Answer reply -> short abstract plus related links. */
export function parseDuckDuckGo(data: unknown): { abstract: string; abstractUrl: string; heading: string; related: Array<{ title: string; url: string }> } {
  const d = (data ?? {}) as { AbstractText?: string; AbstractURL?: string; Heading?: string; Answer?: unknown; RelatedTopics?: DdgTopic[] };
  const flat: DdgTopic[] = [];
  for (const t of d.RelatedTopics ?? []) { if (t.Topics) flat.push(...t.Topics); else flat.push(t); }
  const related = flat.flatMap((t) => { const url = safeUrl(t.FirstURL); return url && t.Text ? [{ title: clip(t.Text, 160), url }] : []; }).slice(0, 6);
  const direct = typeof d.Answer === "string" ? clip(d.Answer, 400) : "";
  return { abstract: clip(d.AbstractText, 900) || direct, abstractUrl: safeUrl(d.AbstractURL) ?? "", heading: clip(d.Heading, 120), related };
}

/** Joins both free sources into the same shape the AI mode returns. */
export function mergeFree(ddg: ReturnType<typeof parseDuckDuckGo>, wiki: ReturnType<typeof parseWikipedia>): WebAnswer {
  const seen = new Map<string, WebSource>();
  const add = (url: string, title: string) => { if (url && !seen.has(url)) seen.set(url, { url, title: title || domainOf(url), domain: domainOf(url) }); };
  const parts: string[] = [];
  if (ddg.abstract) { parts.push(ddg.abstract); add(ddg.abstractUrl, ddg.heading); }
  for (const w of wiki.slice(0, 3)) { if (w.extract && !parts.some((x) => x.startsWith(w.extract.slice(0, 40)))) parts.push(`${w.title}: ${w.extract}`); }
  for (const w of wiki) add(w.url, `${w.title} (Wikipedia)`);
  for (const r of ddg.related) add(r.url, r.title);
  return { answer: parts.join("\n\n"), sources: [...seen.values()].slice(0, 12) };
}
