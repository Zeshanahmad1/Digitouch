// @ts-nocheck -- loosely typed API payloads (see note at the top of src/App.tsx)
import { useState } from "react";
import { Link } from "wouter";
import { useQuery } from "@tanstack/react-query";
import { Activity, ArrowLeft, BookOpen, Headphones, Search } from "lucide-react";
import { apiFetch } from "@/lib/api-fetch";
import { PortalShell } from "@/components/portal";
import { poll } from "@/lib/poll";
import { EmptyState, SectionPanel, SkeletonRows, StatusTag, type Tone } from "@/design-system/primitives";

const OVERALL_META: Record<string, { label: string; tone: Tone }> = {
  operational: { label: "All systems operational", tone: "success" },
  degraded: { label: "Some services are experiencing degradation", tone: "warning" },
  outage: { label: "Service disruption in progress", tone: "destructive" },
  unknown: { label: "Status telemetry initializing", tone: "neutral" },
};

const NODE_META: Record<string, { label: string; tone: Tone }> = {
  operational: { label: "Operational", tone: "success" },
  degraded: { label: "Degraded", tone: "warning" },
  outage: { label: "Outage", tone: "destructive" },
  unknown: { label: "Unknown", tone: "neutral" },
};

/** Public status page (no sign-in): published infrastructure nodes with state and incident notices. */
export function StatusPage() {
  const q = useQuery({
    queryKey: ["public-status"],
    queryFn: () => apiFetch<any>("/public/status"),
    refetchInterval: poll(30000),
    retry: 1,
  });
  const d = q.data;
  const overall = OVERALL_META[d?.overall] ?? OVERALL_META.unknown;

  return (
    <PortalShell embed={false} subtitle="Real-Time Infrastructure & Service Status">
      <div className="space-y-4">
        <SectionPanel
          title={
            <span className="inline-flex items-center gap-2">
              <Activity className="size-4 text-primary" /> Platform Service Status
            </span>
          }
          subtitle={d?.updatedAt ? `Last verified at ${new Date(d.updatedAt).toLocaleTimeString()} · Auto-refreshes` : "Checking live node health…"}
          actions={
            <div className="flex items-center gap-2">
              <StatusTag tone={overall.tone} dot>{overall.label}</StatusTag>
              <Link
                href="/portal"
                className="inline-flex h-8 items-center rounded-lg bg-primary px-3 text-xs font-semibold text-primary-foreground hover:bg-primary/90 transition-colors"
              >
                Report issue
              </Link>
            </div>
          }
        >
          {q.isLoading && <SkeletonRows rows={4} />}
          {q.isError && (
            <p className="rounded-lg border border-destructive/35 bg-destructive/10 px-3 py-2 text-xs text-destructive" role="alert">
              Unable to reach status service. Please retry in a moment.
            </p>
          )}
          {d && (
            <div className="space-y-4">
              {d.notice && (
                <div
                  role="status"
                  className={`rounded-lg border p-3 text-xs font-medium ${
                    d.notice.level === "outage"
                      ? "border-destructive/35 bg-destructive/10 text-destructive"
                      : d.notice.level === "warning"
                        ? "border-warning/35 bg-warning/10 text-warning"
                        : "border-info/35 bg-info/10 text-info"
                  }`}
                >
                  {d.notice.message}
                </div>
              )}

              {!d.nodes.length ? (
                <EmptyState
                  title="No public nodes published yet"
                  subtitle="Service endpoints appear here once enabled by operations."
                />
              ) : (
                <div className="divide-y divide-border rounded-xl border border-border overflow-hidden">
                  {d.nodes.map((n: any) => {
                    const nodeState = NODE_META[n.status] ?? NODE_META.unknown;
                    return (
                      <div key={n.name} className="flex items-center justify-between gap-3 bg-card px-4 py-3 text-xs">
                        <div className="min-w-0">
                          <span className="font-semibold text-foreground">{n.name}</span>
                          {n.place && <span className="ml-2 text-muted-foreground">· {n.place}</span>}
                        </div>
                        <StatusTag tone={nodeState.tone} dot>{nodeState.label}</StatusTag>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}
        </SectionPanel>
      </div>
    </PortalShell>
  );
}

/** Public help center (no sign-in): search and read published knowledge base articles. */
export function HelpCenter() {
  const articleId = Number(new URLSearchParams(window.location.search).get("a")) || 0;
  const [text, setText] = useState("");
  const [query, setQuery] = useState("");
  const list = useQuery({
    queryKey: ["public-kb", query],
    queryFn: () => apiFetch<any>(`/public/kb?q=${encodeURIComponent(query)}`),
    enabled: !articleId,
    retry: 1,
  });
  const one = useQuery({
    queryKey: ["public-kb-one", articleId],
    queryFn: () => apiFetch<any>(`/public/kb/${articleId}`),
    enabled: !!articleId,
    retry: false,
  });

  if (articleId) {
    return (
      <PortalShell embed={false} subtitle="Knowledge Base & Documentation">
        <SectionPanel
          actions={
            <div className="flex items-center gap-2">
              <Link
                href="/help"
                className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-border bg-background px-3 text-xs font-semibold hover:border-primary/50"
              >
                <ArrowLeft className="size-3.5" /> All articles
              </Link>
              <Link
                href="/live-support-portal"
                className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-primary px-3 text-xs font-semibold text-primary-foreground"
              >
                <Headphones className="size-3.5" /> Live Support
              </Link>
            </div>
          }
        >
          {one.isLoading && <SkeletonRows rows={5} />}
          {one.isError && (
            <EmptyState
              title="Article not found"
              subtitle="This knowledge base document may have been moved or unpublished."
            />
          )}
          {one.data && (
            <article className="space-y-4">
              <StatusTag tone="primary">{one.data.category || "Documentation"}</StatusTag>
              <h1 className="text-xl font-bold tracking-tight text-foreground">{one.data.title}</h1>
              <div className="whitespace-pre-wrap text-sm leading-relaxed text-foreground/90">{one.data.body}</div>
            </article>
          )}
        </SectionPanel>
      </PortalShell>
    );
  }

  return (
    <PortalShell embed={false} subtitle="Knowledge Base & Troubleshooting Guides">
      <div className="space-y-4">
        <SectionPanel
          title={
            <span className="inline-flex items-center gap-2">
              <BookOpen className="size-4 text-primary" /> Help Center
            </span>
          }
          subtitle="Search operational guides, configuration answers, and troubleshooting steps."
          actions={
            <Link
              href="/portal"
              className="inline-flex h-8 items-center rounded-lg bg-primary px-3 text-xs font-semibold text-primary-foreground hover:bg-primary/90 transition-colors"
            >
              Contact support
            </Link>
          }
        >
          <form
            onSubmit={(e) => {
              e.preventDefault();
              setQuery(text.trim());
            }}
            className="flex gap-2"
          >
            <div className="relative flex-1">
              <Search className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 size-4 text-muted-foreground" />
              <input
                aria-label="Search help articles"
                placeholder="Search guides, routing, billing, SIP/SMPP..."
                value={text}
                onChange={(e) => setText(e.target.value)}
                maxLength={120}
                className="h-9 w-full rounded-lg border border-input bg-background pl-9 pr-3 text-xs"
              />
            </div>
            <button
              type="submit"
              className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-primary px-4 text-xs font-semibold text-primary-foreground hover:bg-primary/90 transition-colors"
            >
              Search
            </button>
          </form>

          <div className="mt-4">
            {list.isLoading && <SkeletonRows rows={4} />}
            {list.data && !list.data.length && (
              <EmptyState
                title={query ? "No matching articles" : "No articles published yet"}
                subtitle={query ? "Try a shorter keyword or reach out directly via Live Support." : "Our team is preparing documentation."}
              />
            )}
            {Boolean(list.data?.length) && (
              <div className="divide-y divide-border rounded-xl border border-border overflow-hidden">
                {list.data.map((a: any) => (
                  <Link
                    key={a.id}
                    href={`/help?a=${a.id}`}
                    className="block bg-card px-4 py-3 hover:bg-muted/40 transition-colors"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-sm font-semibold text-foreground">{a.title}</span>
                      <StatusTag tone="neutral">{a.category}</StatusTag>
                    </div>
                    {a.snippet && <p className="mt-1 text-xs text-muted-foreground line-clamp-2">{a.snippet}</p>}
                  </Link>
                ))}
              </div>
            )}
          </div>
        </SectionPanel>
      </div>
    </PortalShell>
  );
}
