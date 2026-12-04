/** Pure helpers for the in-app web search (no network, no logger): safe to unit test. */

export type WebSource = { title: string; url: string; domain: string; snippet?: string };
export type WebAnswer = {
  answer: string;
  sources: WebSource[];
  mode?: "gemini" | "free";
  model?: string;
  searchQueries?: string[];
};
export type WebSearchFailure = { error: string; status: number };

/** The question as typed: control characters removed, spaces tidied, 3 to 300 characters. */
export function cleanQuery(v: unknown): string {
  return String(v ?? "").replace(/[\u0000-\u001f\u007f]+/g, " ").replace(/\s+/g, " ").trim().slice(0, 300);
}

/** Only real web pages are ever shown as links (no javascript:, data: or file: addresses). */
export function safeUrl(v: unknown): string | null {
  try {
    const u = new URL(String(v ?? ""));
    return u.protocol === "https:" || u.protocol === "http:" ? u.toString() : null;
  } catch {
    return null;
  }
}
export const domainOf = (url: string): string => {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return "";
  }
};

const clip = (v: unknown, n: number): string => String(v ?? "").replace(/\s+/g, " ").trim().slice(0, n);

type GroundingSupport = {
  segment?: { text?: string };
  groundingChunkIndices?: number[];
};

/* ---------- Gemini Google Search Grounding parser ---------- */
/** Parses Gemini groundingMetadata.groundingChunks into verified, deduplicated WebSource items. */
export function parseGeminiGrounding(candidate: unknown): WebSource[] {
  const meta = (candidate as {
    groundingMetadata?: {
      groundingChunks?: Array<{ web?: { uri?: string; title?: string } }>;
      groundingSupports?: GroundingSupport[];
    };
  })?.groundingMetadata;

  const chunks = meta?.groundingChunks ?? [];
  const supports = meta?.groundingSupports ?? [];

  const snippetByChunk = new Map<number, string>();
  for (const s of supports) {
    const text = clip(s?.segment?.text, 240);
    if (!text) continue;
    for (const idx of s?.groundingChunkIndices ?? []) {
      if (typeof idx === "number" && !snippetByChunk.has(idx)) {
        snippetByChunk.set(idx, text);
      }
    }
  }

  const seen = new Map<string, WebSource>();
  chunks.forEach((c, index) => {
    const rawUri = c?.web?.uri;
    const u = safeUrl(rawUri);
    if (!u || seen.has(u)) return;
    const domain = domainOf(u);
    const title = clip(c?.web?.title, 160) || domain;
    const snippet = snippetByChunk.get(index) || title;
    seen.set(u, {
      url: u,
      title,
      domain,
      snippet,
    });
  });
  return [...seen.values()].slice(0, 20);
}

/** Extracts Google Search queries executed by Gemini Grounding when present. */
export function parseGeminiSearchQueries(candidate: unknown): string[] {
  const raw = (candidate as {
    groundingMetadata?: { webSearchQueries?: unknown[] };
  })?.groundingMetadata?.webSearchQueries;
  if (!Array.isArray(raw)) return [];
  const out: string[] = [];
  const seen = new Set<string>();
  for (const item of raw) {
    const q = clip(item, 140);
    if (q && !seen.has(q.toLowerCase())) {
      seen.add(q.toLowerCase());
      out.push(q);
    }
  }
  return out.slice(0, 8);
}

type Block = { type?: string; text?: string; content?: unknown; citations?: Array<{ url?: string; title?: string }> };
/** Turns legacy text blocks into readable answer plus deduplicated sources. */
export function parseWebAnswer(data: unknown): WebAnswer {
  const blocks: Block[] = Array.isArray((data as { content?: unknown })?.content) ? ((data as { content: Block[] }).content) : [];
  const seen = new Map<string, WebSource>();
  const add = (url: unknown, title: unknown) => {
    const u = safeUrl(url);
    if (!u || seen.has(u)) return;
    seen.set(u, { url: u, title: String(title ?? "").trim().slice(0, 160) || domainOf(u), domain: domainOf(u) });
  };
  let answer = "";
  for (const b of blocks) {
    if (b.type === "text" && typeof b.text === "string") {
      answer += b.text;
      for (const c of b.citations ?? []) add(c.url, c.title);
    }
    if (b.type === "web_search_tool_result" && Array.isArray(b.content)) {
      for (const r of b.content as Array<{ url?: string; title?: string }>) add(r.url, r.title);
    }
  }
  return { answer: answer.replace(/\n{3,}/g, "\n\n").trim(), sources: [...seen.values()].slice(0, 12) };
}

/* ---------- free mode (no key): Wikipedia + DuckDuckGo Instant Answer ---------- */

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
  for (const t of d.RelatedTopics ?? []) {
    if (t.Topics) flat.push(...t.Topics);
    else flat.push(t);
  }
  const related = flat.flatMap((t) => {
    const url = safeUrl(t.FirstURL);
    return url && t.Text ? [{ title: clip(t.Text, 160), url }] : [];
  }).slice(0, 6);
  const direct = typeof d.Answer === "string" ? clip(d.Answer, 400) : "";
  return { abstract: clip(d.AbstractText, 900) || direct, abstractUrl: safeUrl(d.AbstractURL) ?? "", heading: clip(d.Heading, 120), related };
}

/** Joins both free sources into the same shape the AI mode returns. */
export function mergeFree(ddg: ReturnType<typeof parseDuckDuckGo>, wiki: ReturnType<typeof parseWikipedia>): WebAnswer {
  const seen = new Map<string, WebSource>();
  const add = (url: string, title: string, snippet?: string) => {
    if (url && !seen.has(url)) seen.set(url, { url, title: title || domainOf(url), domain: domainOf(url), snippet });
  };
  const parts: string[] = [];
  if (ddg.abstract) {
    parts.push(ddg.abstract);
    add(ddg.abstractUrl, ddg.heading, ddg.abstract);
  }
  for (const w of wiki.slice(0, 3)) {
    if (w.extract && !parts.some((x) => x.startsWith(w.extract.slice(0, 40)))) parts.push(`${w.title}: ${w.extract}`);
  }
  for (const w of wiki) add(w.url, `${w.title} (Wikipedia)`, w.extract);
  for (const r of ddg.related) add(r.url, r.title);
  return { answer: parts.join("\n\n"), sources: [...seen.values()].slice(0, 12) };
}
