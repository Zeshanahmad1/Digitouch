import { useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import {
  ChevronLeft,
  ChevronRight,
  ExternalLink,
  Globe2,
  Loader2,
  Search,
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
};

export default function WebSearchPage() {
  const [query, setQuery] = useState("");
  const [offset, setOffset] = useState(0);
  const [recentQueries, setRecentQueries] = useState<string[]>([]);

  const statusQ = useQuery({
    queryKey: ["web-search-status"],
    queryFn: () => apiFetch<{ enabled: boolean; mode: string }>("/web-search/status"),
  });

  const searchMutation = useMutation({
    mutationFn: async (vars: { q: string; nextOffset: number }) => {
      return apiFetch<WebSearchResult>("/web-search", {
        method: "POST",
        body: JSON.stringify({ query: vars.q, offset: vars.nextOffset }),
      });
    },
    onSuccess: (data, vars) => {
      setOffset(vars.nextOffset);
      setRecentQueries((prev) =>
        [data.query, ...prev.filter((x) => x.toLowerCase() !== data.query.toLowerCase())].slice(0, 8),
      );
    },
  });

  const runSearch = (nextQ = query, nextOffset = 0) => {
    const clean = nextQ.trim();
    if (clean.length < 3) return;
    setQuery(clean);
    searchMutation.mutate({ q: clean, nextOffset });
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <p className="font-mono text-[10px] font-semibold uppercase tracking-[.2em] text-primary">
            Tools · Research &amp; Reference
          </p>
          <h1 className="mt-1 flex items-center gap-2 text-2xl font-extrabold tracking-tight">
            <Globe2 size={22} className="text-primary" />
            Web Search
          </h1>
          <p className="mt-1 text-xs text-muted-foreground">
            Search live documentation, RFCs, carrier codes, and public web references directly inside your workspace.
          </p>
        </div>
        {statusQ.data && (
          <span className="rounded-full border border-border bg-card px-3 py-1 font-mono text-[11px] font-bold uppercase text-muted-foreground">
            Engine: {statusQ.data.mode || "live"} · {statusQ.data.enabled ? "Online" : "Disabled"}
          </span>
        )}
      </div>

      <form
        onSubmit={(e) => {
          e.preventDefault();
          runSearch(query, 0);
        }}
        className="flex flex-wrap gap-2 rounded-xl border border-border bg-card p-3"
      >
        <div className="relative min-w-[240px] flex-1">
          <Search size={15} className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-muted-foreground" />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search SMPP error codes, E.164 dialing rules, BGP ASNs, RFCs…"
            className="w-full rounded-lg border border-input bg-background py-2.5 pl-10 pr-3 text-sm outline-none focus:border-primary"
          />
        </div>
        <button
          type="submit"
          disabled={searchMutation.isPending || query.trim().length < 3 || statusQ.data?.enabled === false}
          className="inline-flex items-center gap-1.5 rounded-lg bg-primary px-5 py-2.5 text-xs font-extrabold text-primary-foreground disabled:opacity-50"
        >
          {searchMutation.isPending ? <Loader2 size={14} className="animate-spin" /> : <Search size={14} />}
          Search
        </button>
      </form>

      {recentQueries.length > 0 && (
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="text-[11px] font-bold text-muted-foreground">Recent:</span>
          {recentQueries.map((item) => (
            <button
              key={item}
              type="button"
              onClick={() => runSearch(item, 0)}
              className="rounded-md border border-border bg-card px-2.5 py-1 text-xs hover:bg-muted"
            >
              {item}
            </button>
          ))}
        </div>
      )}

      {searchMutation.isError && (
        <div role="alert" className="rounded-lg border border-destructive/40 bg-destructive/10 px-4 py-3 text-xs font-bold text-destructive">
          {(searchMutation.error as Error)?.message || "Search failed."}
        </div>
      )}

      {searchMutation.data && (
        <div className="space-y-4">
          {searchMutation.data.answer && (
            <section className="rounded-xl border border-primary/30 bg-card p-4">
              <h2 className="mb-2 text-xs font-extrabold uppercase tracking-wider text-primary">
                Summary
              </h2>
              <p className="whitespace-pre-wrap text-sm leading-relaxed">
                {searchMutation.data.answer}
              </p>
            </section>
          )}

          <section className="space-y-2.5">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-extrabold">
                Sources ({searchMutation.data.sources.length})
              </h2>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  disabled={offset <= 0 || searchMutation.isPending}
                  onClick={() => runSearch(searchMutation.data!.query, Math.max(0, offset - 1))}
                  className="inline-flex items-center gap-1 rounded-md border border-border bg-card px-2.5 py-1 text-xs font-bold disabled:opacity-40"
                >
                  <ChevronLeft size={13} /> Prev
                </button>
                <span className="font-mono text-xs text-muted-foreground">Page {offset + 1}</span>
                <button
                  type="button"
                  disabled={offset >= 9 || searchMutation.isPending || searchMutation.data.sources.length === 0}
                  onClick={() => runSearch(searchMutation.data!.query, Math.min(9, offset + 1))}
                  className="inline-flex items-center gap-1 rounded-md border border-border bg-card px-2.5 py-1 text-xs font-bold disabled:opacity-40"
                >
                  Next <ChevronRight size={13} />
                </button>
              </div>
            </div>

            {!searchMutation.data.sources.length ? (
              <p className="rounded-xl border border-dashed border-border bg-card py-10 text-center text-xs text-muted-foreground">
                No external web sources matched this query.
              </p>
            ) : (
              <div className="grid gap-3 md:grid-cols-2">
                {searchMutation.data.sources.map((src) => (
                  <a
                    key={src.url}
                    href={src.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="group rounded-xl border border-border bg-card p-4 transition-colors hover:border-primary/50 hover:bg-muted/30"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <span className="font-mono text-[10px] font-bold uppercase text-primary">
                        {src.domain}
                      </span>
                      <ExternalLink size={12} className="shrink-0 text-muted-foreground group-hover:text-primary" />
                    </div>
                    <p className="mt-1 text-sm font-extrabold leading-snug">{src.title}</p>
                    {src.snippet && (
                      <p className="mt-1.5 line-clamp-3 text-xs text-muted-foreground">{src.snippet}</p>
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
