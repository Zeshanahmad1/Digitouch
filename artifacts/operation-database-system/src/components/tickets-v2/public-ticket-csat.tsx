import { useCallback, useEffect, useState } from "react";
import { Check, CheckCircle2, Clock, Copy, MessageSquare, Star, Wifi } from "lucide-react";
import { PortalShell } from "@/components/portal";
import { subscribePublicLive } from "@/lib/live-events";
import { EmptyState, SectionPanel, SkeletonRows, StatusTag, type Tone } from "@/design-system/primitives";
import { channelLabel, relativeTime, statusLabel } from "./types";

type PublicTicketView = {
  dtReference: string;
  subject: string;
  status: string;
  priority: string;
  requesterName: string;
  assignedName: string | null;
  createdAt: string;
  resolvedAt: string | null;
  canRate: boolean;
  csat: { score: number; comment: string; at: string | null } | null;
  messages: Array<{
    id: number;
    channel: string;
    direction: string;
    senderName: string;
    bodyText: string;
    createdAt: string;
  }>;
};

const STATUS_TONE: Record<string, Tone> = {
  new: "info",
  open: "primary",
  pending: "warning",
  pending_customer: "warning",
  resolved: "success",
  closed: "neutral",
};

export function PublicTicketCsatPage({ token }: { token: string }) {
  const [data, setData] = useState<PublicTicketView | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [score, setScore] = useState<number>(0);
  const [comment, setComment] = useState("");
  const [saving, setSaving] = useState(false);
  const [savedMsg, setSavedMsg] = useState<string | null>(null);
  const [liveConnected, setLiveConnected] = useState(false);
  const [copied, setCopied] = useState(false);

  const loadTicket = useCallback(
    async (silent = false) => {
      if (!silent) setLoading(true);
      try {
        const res = await fetch(`/api/public/ticket-track/${encodeURIComponent(token)}`);
        const json = await res.json();
        if (!res.ok) throw new Error(json.error || "Ticket link invalid");
        const view = json as PublicTicketView;
        setData(view);
        setError(null);
        if (view.csat && !silent) {
          setScore(view.csat.score);
          setComment(view.csat.comment);
        }
      } catch (err) {
        if (!silent) setError(err instanceof Error ? err.message : "Could not load ticket");
      } finally {
        if (!silent) setLoading(false);
      }
    },
    [token],
  );

  useEffect(() => {
    void loadTicket(false);
    const unsub = subscribePublicLive(
      token,
      (eventType) => {
        if (eventType === "ticket:updated" || eventType === "ticket:message") {
          void loadTicket(true);
        }
      },
      setLiveConnected,
    );
    const timer = window.setInterval(() => {
      if (!document.hidden) void loadTicket(true);
    }, 30_000);
    return () => {
      unsub();
      window.clearInterval(timer);
    };
  }, [token, loadTicket]);

  const submitCsat = async () => {
    if (!score || score < 1 || score > 5) return;
    setSaving(true);
    setSavedMsg(null);
    setError(null);
    try {
      const res = await fetch(`/api/public/ticket-track/${encodeURIComponent(token)}/csat`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ score, comment }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Could not submit rating");
      setSavedMsg("Thank you! Your feedback has been recorded.");
      void loadTicket(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not submit rating");
    } finally {
      setSaving(false);
    }
  };

  return (
    <PortalShell embed={false} subtitle="Ticket Tracking & Feedback">
      <div className="space-y-4">
        {loading && (
          <SectionPanel>
            <SkeletonRows rows={5} />
          </SectionPanel>
        )}

        {error && !loading && (
          <EmptyState title="Unable to load ticket" subtitle={error} />
        )}

        {data && (
          <>
            <SectionPanel
              title={
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-mono text-xs text-primary">{data.dtReference}</span>
                  <span>{data.subject}</span>
                </div>
              }
              subtitle="Live engineering ticket timeline"
              actions={
                <div className="flex items-center gap-2">
                  <StatusTag tone={liveConnected ? "success" : "neutral"} dot>
                    <Wifi className="size-3" /> {liveConnected ? "Live" : "Sync"}
                  </StatusTag>
                  <StatusTag tone={STATUS_TONE[data.status.toLowerCase()] ?? "neutral"}>
                    {statusLabel(data.status)}
                  </StatusTag>
                  <button
                    type="button"
                    onClick={() => {
                      void navigator.clipboard?.writeText(window.location.href).catch(() => undefined);
                      setCopied(true);
                      window.setTimeout(() => setCopied(false), 1800);
                    }}
                    className="inline-flex h-7 items-center gap-1 rounded-md border border-border bg-background px-2 text-[11px] font-semibold hover:border-primary/50"
                  >
                    {copied ? <Check className="size-3 text-success" /> : <Copy className="size-3" />}
                    {copied ? "Copied" : "Copy link"}
                  </button>
                </div>
              }
            >
              <div className="grid gap-3 text-xs text-muted-foreground sm:grid-cols-3">
                <div className="rounded-lg border border-border bg-muted/25 px-3 py-2">
                  <div className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">Requester</div>
                  <div className="mt-0.5 font-semibold text-foreground">{data.requesterName || "Customer"}</div>
                </div>
                <div className="rounded-lg border border-border bg-muted/25 px-3 py-2">
                  <div className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">Assigned Engineer</div>
                  <div className="mt-0.5 font-semibold text-foreground">{data.assignedName || "NOC Queue"}</div>
                </div>
                <div className="rounded-lg border border-border bg-muted/25 px-3 py-2">
                  <div className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">Opened</div>
                  <div className="mt-0.5 inline-flex items-center gap-1 font-semibold text-foreground tabular-nums">
                    <Clock size={12} /> {relativeTime(data.createdAt)}
                  </div>
                </div>
              </div>
            </SectionPanel>

            {data.canRate && (
              <SectionPanel
                title="Rate Your Support Experience"
                subtitle="This ticket is resolved. Let our engineering team know how we performed."
              >
                <div className="flex flex-wrap items-center gap-2">
                  {[1, 2, 3, 4, 5].map((n) => (
                    <button
                      key={n}
                      type="button"
                      onClick={() => setScore(n)}
                      aria-label={`Rate ${n} out of 5 stars`}
                      className={`flex size-10 items-center justify-center rounded-lg border transition-colors ${
                        n <= score
                          ? "border-warning bg-warning/15 text-warning"
                          : "border-border bg-background text-muted-foreground hover:border-warning/60"
                      }`}
                    >
                      <Star size={18} fill={n <= score ? "currentColor" : "none"} />
                    </button>
                  ))}
                  <span className="ml-2 font-mono text-xs font-semibold text-foreground tabular-nums">
                    {score ? `${score} / 5` : "Select stars"}
                  </span>
                </div>
                <textarea
                  value={comment}
                  onChange={(e) => setComment(e.target.value)}
                  rows={3}
                  placeholder="Optional comment about resolution speed or communication…"
                  className="mt-3 w-full rounded-lg border border-input bg-background p-3 text-xs text-foreground placeholder:text-muted-foreground"
                />
                <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
                  <button
                    type="button"
                    disabled={!score || saving}
                    onClick={submitCsat}
                    className="inline-flex h-9 items-center rounded-lg bg-primary px-4 text-xs font-semibold text-primary-foreground hover:bg-primary/90 disabled:opacity-40 transition-colors"
                  >
                    {saving ? "Submitting…" : data.csat ? "Update Rating" : "Submit Rating"}
                  </button>
                  {savedMsg && (
                    <span className="inline-flex items-center gap-1.5 text-xs font-medium text-success">
                      <CheckCircle2 size={14} /> {savedMsg}
                    </span>
                  )}
                </div>
              </SectionPanel>
            )}

            <SectionPanel
              title={
                <span className="inline-flex items-center gap-2">
                  <MessageSquare className="size-4 text-primary" /> Public Conversation ({data.messages.length})
                </span>
              }
            >
              {data.messages.length === 0 ? (
                <EmptyState title="No public messages yet" subtitle="Engineer updates will stream here automatically." />
              ) : (
                <div className="space-y-3">
                  {data.messages.map((m) => (
                    <div
                      key={m.id}
                      className={`rounded-lg border p-3.5 text-xs ${
                        m.direction === "outbound"
                          ? "border-primary/25 bg-primary/5"
                          : "border-border bg-muted/25"
                      }`}
                    >
                      <div className="mb-1.5 flex items-center justify-between gap-2 text-[11px] text-muted-foreground">
                        <span className="font-semibold text-foreground">
                          {m.senderName} · {channelLabel(m.channel)}
                        </span>
                        <span className="tabular-nums">{relativeTime(m.createdAt)}</span>
                      </div>
                      <div className="whitespace-pre-wrap leading-relaxed text-foreground">{m.bodyText}</div>
                    </div>
                  ))}
                </div>
              )}
            </SectionPanel>
          </>
        )}
      </div>
    </PortalShell>
  );
}
