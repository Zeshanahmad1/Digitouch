import { Fragment, useState, type ReactNode } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import {
  Check,
  ChevronLeft,
  ChevronRight,
  Copy,
  ExternalLink,
  Globe2,
  History,
  Loader2,
  Search,
  Sparkles,
  Trash2,
  X,
} from "lucide-react";
import { apiFetch } from "@/lib/api-fetch";

type WebSource = {
  title: string;
  url: string;
  domain: string;
  snippet?: string;
};

type WebSearchResult = {
  query: string;
  answer: string;
  sources: WebSource[];
  mode?: "gemini" | "free";
  model?: string;
  searchQueries?: string[];
};

type SearchStatus = {
  enabled: boolean;
  mode: string;
  geminiEnabled?: boolean;
  model?: string;
};

const QUICK_TOPICS = [
  "SMPP v3.4 error codes",
  "RFC 4271 BGP FSM states",
  "ITU-T E.164 dialing plan",
  "SIP 503 vs 480 routing",
  "A2P 10DLC carrier compliance",
  "SS7 SIGTRAN M3UA architecture",
];

const HISTORY_KEY = "ops-web-search-history-v1";

function loadHistory(): string[] {
  try {
    const raw = JSON.parse(localStorage.getItem(HISTORY_KEY) || "[]");
    return Array.isArray(raw) ? raw.filter((x) => typeof x === "string").slice(0, 8) : [];
  } catch {
    return [];
  }
}

function saveHistory(items: string[]) {
  try {
    localStorage.setItem(HISTORY_KEY, JSON.stringify(items.slice(0, 8)));
  } catch {
    /* storage unavailable */
  }
}

function renderInlineMarkdown(line: string): ReactNode[] {
  const parts = line.split(/(\*\*[^*]+\*\*|`[^`]+`)/g);
  return parts.map((part, idx) => {
    if (part.startsWith("**") && part.endsWith("**") && part.length > 4) {
      return (
        <strong key={idx} className="font-bold text-foreground">
          {part.slice(2, -2)}
        </strong>
      );
    }
    if (part.startsWith("`") && part.endsWith("`") && part.length > 2) {
      return (
        <code
          key={idx}
          className="rounded border border-border bg-muted px-1.5 py-0.5 font-mono text-[12px] text-foreground"
        >
          {part.slice(1, -1)}
        </code>
      );
    }
    return <Fragment key={idx}>{part}</Fragment>;
  });
}

function MarkdownAnswer({ text }: { text: string }) {
  const lines = text.split(/\r?\n/);
  const blocks: ReactNode[] = [];
  let listItems: string[] = [];
  let ordered = false;

  const flushList = (keyBase: number) => {
    if (!listItems.length) return;
    const Tag = ordered ? "ol" : "ul";
    blocks.push(
      <Tag
        key={`list-${keyBase}`}
        className={`my-2 space-y-1.5 pl-5 text-sm leading-relaxed text-foreground/90 ${
          ordered ? "list-decimal" : "list-disc"
        }`}
      >
        {listItems.map((item, idx) => (
          <li key={idx}>{renderInlineMarkdown(item)}</li>
        ))}
      </Tag>,
    );
    listItems = [];
  };

  lines.forEach((rawLine, idx) => {
    const line = rawLine.trim();
    if (!line) {
      flushList(idx);
      return;
    }
    const bulletMatch = /^[-*•]\s+(.*)$/.exec(line);
    const numMatch = /^\d+[.)]\s+(.*)$/.exec(line);
    if (bulletMatch) {
      if (listItems.length && ordered) flushList(idx);
      ordered = false;
      listItems.push(bulletMatch[1]);
      return;
    }
    if (numMatch) {
      if (listItems.length && !ordered) flushList(idx);
      ordered = true;
      listItems.push(numMatch[1]);
      return;
    }
    flushList(idx);
    if (line.startsWith("### ")) {
      blocks.push(
        <h4 key={idx} className="mt-3 text-sm font-extrabold tracking-tight text-foreground">
          {renderInlineMarkdown(line.slice(4))}
        </h4>,
      );
    } else if (line.startsWith("## ") || line.startsWith("# ")) {
      blocks.push(
        <h3 key={idx} className="mt-4 text-base font-extrabold tracking-tight text-foreground">
          {renderInlineMarkdown(line.replace(/^#{1,2}\s+/, ""))}
        </h3>,
      );
    } else {
      blocks.push(
        <p key={idx} className="text-sm leading-relaxed text-foreground/90">
          {renderInlineMarkdown(line)}
        </p>,
      );
    }
  });
  flushList(lines.length);

  return <div className="space-y-2">{blocks}</div>;
}

export default function WebSearchPage() {
  const [query, setQuery] = useState("");
  const [offset, setOffset] = useState(0);
  const [mode, setMode] = useState<"auto" | "gemini" | "free">("auto");
  const [recentQueries, setRecentQueries] = useState<string[]>(loadHistory);
  const [copied, setCopied] = useState(false);

  const statusQ = useQuery({
    queryKey: ["web-search-status"],
    queryFn: () => apiFetch<SearchStatus>("/web-search/status"),
    staleTime: 60_000,
  });

  const searchMutation = useMutation({
    mutationFn: async (vars: { q: string; nextOffset: number; selectedMode: "auto" | "gemini" | "free" }) => {
      return apiFetch<WebSearchResult>("/web-search", {
        method: "POST",
        body: JSON.stringify({
          query: vars.q,
          offset: vars.nextOffset,
          mode: vars.selectedMode,
        }),
      });
    },
    onSuccess: (data, vars) => {
      setOffset(vars.nextOffset);
      setRecentQueries((prev) => {
        const next = [data.query, ...prev.filter((x) => x.toLowerCase() !== data.query.toLowerCase())].slice(0, 8);
        saveHistory(next);
        return next;
      });
    },
  });

  const runSearch = (nextQ = query, nextOffset = 0, nextMode = mode) => {
    const clean = nextQ.trim();
    if (clean.length < 3) return;
    setQuery(clean);
    searchMutation.mutate({ q: clean, nextOffset, selectedMode: nextMode });
  };

  const openInAssistant = () => {
    const clean = query.trim() || searchMutation.data?.query || "";
    window.dispatchEvent(
      new CustomEvent("ops-open-assistant", {
        detail: clean ? { prompt: clean, useWebSearch: true } : { useWebSearch: true },
      }),
    );
  };

  const copyAnswer = async () => {
    if (!searchMutation.data?.answer) return;
    try {
      await navigator.clipboard.writeText(searchMutation.data.answer);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1400);
    } catch {
      /* clipboard blocked */
    }
  };

  const geminiReady = Boolean(statusQ.data?.geminiEnabled);
  const activeMode = searchMutation.data?.mode ?? (mode === "free" ? "free" : geminiReady ? "gemini" : "free");

  return (
    <div className="mx-auto max-w-6xl space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-border bg-card p-5 shadow-xs">
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1.5 rounded-md bg-primary/10 px-2.5 py-1 font-mono text-[10px] font-bold uppercase tracking-wider text-primary">
              <Sparkles size={11} />
              Gemini Google Search Grounded
            </span>
            {statusQ.data && (
              <span
                className={`inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1 font-mono text-[10px] font-bold uppercase ${
                  geminiReady
                    ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300"
                    : "border-border bg-muted text-muted-foreground"
                }`}
              >
                <span className={`h-1.5 w-1.5 rounded-full ${geminiReady ? "bg-emerald-500" : "bg-amber-500"}`} />
                {geminiReady
                  ? `${statusQ.data.model || "gemini-4-hydrogen"} · Live Grounding`
                  : "Free Web Engine · Wikipedia + DuckDuckGo"}
              </span>
            )}
          </div>
          <h1 className="mt-2.5 flex items-center gap-2.5 text-2xl font-extrabold tracking-tight">
            <Globe2 size={23} className="text-primary" />
            Web Search &amp; Telecom Intelligence
          </h1>
          <p className="mt-1 text-xs text-muted-foreground">
            Research live Google Search results, RFC specifications, SMPP/SIP/BGP error codes, and carrier compliance directly inside your NOC workspace.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={openInAssistant}
            className="inline-flex items-center gap-2 rounded-xl border border-primary/30 bg-primary/10 px-3.5 py-2 text-xs font-bold text-primary transition-colors hover:bg-primary/15"
          >
            <Sparkles size={14} />
            Open in AI Assistant
          </button>
        </div>
      </div>

      <form
        onSubmit={(e) => {
          e.preventDefault();
          runSearch(query, 0);
        }}
        className="space-y-3 rounded-2xl border border-border bg-card p-4 shadow-xs"
      >
        <div className="flex flex-wrap gap-2">
          <div className="relative min-w-[240px] flex-1">
            <Search size={16} className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-muted-foreground" />
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Ask anything or look up SMPP codes, E.164 rules, BGP ASNs, RFC specs…"
              aria-label="Search query"
              className="w-full rounded-xl border border-input bg-background py-3 pl-10 pr-10 text-sm outline-none focus:border-primary"
            />
            {query && (
              <button
                type="button"
                aria-label="Clear search box"
                onClick={() => setQuery("")}
                className="absolute right-3 top-1/2 -translate-y-1/2 rounded-md p-1 text-muted-foreground hover:bg-muted hover:text-foreground"
              >
                <X size={14} />
              </button>
            )}
          </div>
          <button
            type="submit"
            disabled={searchMutation.isPending || query.trim().length < 3 || statusQ.data?.enabled === false}
            className="inline-flex items-center gap-2 rounded-xl bg-primary px-5 py-3 text-xs font-extrabold text-primary-foreground shadow-sm transition-opacity hover:opacity-95 disabled:opacity-50"
          >
            {searchMutation.isPending ? <Loader2 size={15} className="animate-spin" /> : <Search size={15} />}
            Search Web
          </button>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="mr-1 text-[11px] font-bold text-muted-foreground">Engine:</span>
            {[
              { id: "auto" as const, label: "Auto (Gemini Priority)" },
              { id: "gemini" as const, label: "Gemini Google Grounding" },
              { id: "free" as const, label: "Free Web Fallback" },
            ].map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  setMode(item.id);
                  if (query.trim().length >= 3) runSearch(query, 0, item.id);
                }}
                className={`rounded-lg border px-2.5 py-1 text-[11px] font-bold transition-colors ${
                  mode === item.id
                    ? "border-primary bg-primary/10 text-primary"
                    : "border-border bg-background text-muted-foreground hover:bg-muted hover:text-foreground"
                }`}
              >
                {item.label}
              </button>
            ))}
          </div>
          <span className="font-mono text-[10px] text-muted-foreground">
            Privacy: only your search phrase is queried · zero ticket or customer data sent
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-1.5 border-t border-border/70 pt-3">
          <span className="mr-1 text-[11px] font-bold text-muted-foreground">Quick lookups:</span>
          {QUICK_TOPICS.map((topic) => (
            <button
              key={topic}
              type="button"
              onClick={() => runSearch(topic, 0)}
              className="rounded-lg border border-border bg-muted/40 px-2.5 py-1 text-[11px] font-semibold text-foreground transition-colors hover:border-primary/40 hover:bg-primary/10 hover:text-primary"
            >
              {topic}
            </button>
          ))}
        </div>
      </form>

      {recentQueries.length > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border bg-card/70 px-3.5 py-2.5">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="inline-flex items-center gap-1 text-[11px] font-bold text-muted-foreground">
              <History size={12} /> Recent:
            </span>
            {recentQueries.map((item) => (
              <button
                key={item}
                type="button"
                onClick={() => runSearch(item, 0)}
                className="rounded-md border border-border bg-background px-2.5 py-1 text-xs font-medium hover:border-primary/40 hover:bg-muted"
              >
                {item}
              </button>
            ))}
          </div>
          <button
            type="button"
            onClick={() => {
              setRecentQueries([]);
              saveHistory([]);
            }}
            className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-[11px] font-semibold text-muted-foreground hover:bg-muted hover:text-foreground"
          >
            <Trash2 size={11} /> Clear
          </button>
        </div>
      )}

      {searchMutation.isError && (
        <div role="alert" className="rounded-xl border border-destructive/40 bg-destructive/10 px-4 py-3 text-xs font-bold text-destructive">
          {(searchMutation.error as Error)?.message || "Search failed."}
        </div>
      )}

      {searchMutation.isPending && !searchMutation.data && (
        <div className="space-y-3 rounded-2xl border border-border bg-card p-5">
          <div className="h-4 w-40 animate-pulse rounded bg-muted" />
          <div className="h-4 w-full animate-pulse rounded bg-muted" />
          <div className="h-4 w-5/6 animate-pulse rounded bg-muted" />
          <div className="grid gap-3 pt-2 md:grid-cols-2">
            <div className="h-24 animate-pulse rounded-xl bg-muted" />
            <div className="h-24 animate-pulse rounded-xl bg-muted" />
          </div>
        </div>
      )}

      {searchMutation.data && (
        <div className="space-y-4">
          {searchMutation.data.answer && (
            <section className="rounded-2xl border border-primary/30 bg-card p-5 shadow-xs">
              <div className="mb-3 flex flex-wrap items-center justify-between gap-2 border-b border-border/70 pb-3">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="inline-flex items-center gap-1.5 text-xs font-extrabold uppercase tracking-wider text-primary">
                    <Sparkles size={13} />
                    {activeMode === "gemini" ? "Gemini Grounded Answer" : "Web Summary"}
                  </span>
                  {searchMutation.data.model && (
                    <span className="rounded-md bg-muted px-2 py-0.5 font-mono text-[10px] font-semibold text-muted-foreground">
                      {searchMutation.data.model}
                    </span>
                  )}
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={copyAnswer}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-background px-2.5 py-1 text-[11px] font-bold hover:bg-muted"
                  >
                    {copied ? <Check size={12} className="text-emerald-500" /> : <Copy size={12} />}
                    {copied ? "Copied" : "Copy"}
                  </button>
                  <button
                    type="button"
                    onClick={openInAssistant}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-primary/30 bg-primary/10 px-2.5 py-1 text-[11px] font-bold text-primary hover:bg-primary/15"
                  >
                    <Sparkles size={12} /> Follow up
                  </button>
                </div>
              </div>

              <MarkdownAnswer text={searchMutation.data.answer} />

              {Boolean(searchMutation.data.searchQueries?.length) && (
                <div className="mt-4 flex flex-wrap items-center gap-1.5 border-t border-border/70 pt-3">
                  <span className="text-[10px] font-extrabold uppercase tracking-wider text-muted-foreground">
                    Google queries:
                  </span>
                  {searchMutation.data.searchQueries!.map((sq) => (
                    <button
                      key={sq}
                      type="button"
                      onClick={() => runSearch(sq, 0)}
                      className="rounded-md border border-border bg-muted/40 px-2 py-0.5 font-mono text-[10px] text-foreground/85 hover:border-primary/40"
                    >
                      {sq}
                    </button>
                  ))}
                </div>
              )}
            </section>
          )}

          <section className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-sm font-extrabold">
                Grounded Sources ({searchMutation.data.sources.length})
              </h2>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  disabled={offset <= 0 || searchMutation.isPending}
                  onClick={() => runSearch(searchMutation.data!.query, Math.max(0, offset - 1))}
                  className="inline-flex items-center gap-1 rounded-lg border border-border bg-card px-2.5 py-1 text-xs font-bold disabled:opacity-40"
                >
                  <ChevronLeft size={13} /> Prev
                </button>
                <span className="font-mono text-xs text-muted-foreground">Page {offset + 1}</span>
                <button
                  type="button"
                  disabled={offset >= 9 || searchMutation.isPending || searchMutation.data.sources.length === 0}
                  onClick={() => runSearch(searchMutation.data!.query, Math.min(9, offset + 1))}
                  className="inline-flex items-center gap-1 rounded-lg border border-border bg-card px-2.5 py-1 text-xs font-bold disabled:opacity-40"
                >
                  Next <ChevronRight size={13} />
                </button>
              </div>
            </div>

            {!searchMutation.data.sources.length ? (
              <p className="rounded-2xl border border-dashed border-border bg-card py-10 text-center text-xs text-muted-foreground">
                No external web citations returned for this query. Try broadening your terms.
              </p>
            ) : (
              <div className="grid gap-3 md:grid-cols-2">
                {searchMutation.data.sources.map((src, idx) => (
                  <a
                    key={src.url}
                    href={src.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="group rounded-2xl border border-border bg-card p-4 transition-all hover:border-primary/50 hover:shadow-sm"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <span className="inline-flex items-center gap-1.5 font-mono text-[10px] font-bold uppercase text-primary">
                        <span className="rounded bg-primary/10 px-1.5 py-0.5 text-[10px]">[{idx + 1}]</span>
                        {src.domain}
                      </span>
                      <ExternalLink size={13} className="shrink-0 text-muted-foreground group-hover:text-primary" />
                    </div>
                    <p className="mt-1.5 text-sm font-extrabold leading-snug group-hover:text-primary">
                      {src.title}
                    </p>
                    {src.snippet && (
                      <p className="mt-1.5 line-clamp-3 text-xs leading-relaxed text-muted-foreground">
                        {src.snippet}
                      </p>
                    )}
                  </a>
                ))}
              </div>
            )}
          </section>
        </div>
      )}
    </div>
  );
}
