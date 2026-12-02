import { useEffect, useState } from "react";
import { CheckCircle2, Clock, MessageSquare, Star } from "lucide-react";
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

export function PublicTicketCsatPage({ token }: { token: string }) {
  const [data, setData] = useState<PublicTicketView | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [score, setScore] = useState<number>(0);
  const [comment, setComment] = useState("");
  const [saving, setSaving] = useState(false);
  const [savedMsg, setSavedMsg] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    setLoading(true);
    fetch(`/api/public/ticket-track/${encodeURIComponent(token)}`)
      .then(async (res) => {
        const json = await res.json();
        if (!res.ok) throw new Error(json.error || "Ticket link invalid");
        return json as PublicTicketView;
      })
      .then((json) => {
        if (!active) return;
        setData(json);
        if (json.csat) {
          setScore(json.csat.score);
          setComment(json.csat.comment);
        }
      })
      .catch((err) => {
        if (active) setError(err instanceof Error ? err.message : "Could not load ticket");
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [token]);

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
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not submit rating");
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="min-h-screen bg-background px-4 py-10 text-foreground">
      <div className="mx-auto max-w-3xl space-y-5">
        {loading && (
          <div className="rounded-xl border border-border bg-card p-8 text-center text-sm text-muted-foreground">
            Loading ticket tracking timeline…
          </div>
        )}

        {error && !loading && (
          <div className="rounded-xl border border-destructive/40 bg-destructive/10 p-6 text-sm text-destructive">
            {error}
          </div>
        )}

        {data && (
          <>
            <div className="rounded-xl border border-border bg-card p-6">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border pb-4">
                <div>
                  <div className="font-mono text-xs font-semibold text-primary">{data.dtReference}</div>
                  <h1 className="mt-1 text-lg font-semibold text-foreground">{data.subject}</h1>
                </div>
                <span className="rounded-lg border border-border bg-muted px-3 py-1 text-xs font-semibold capitalize">
                  {statusLabel(data.status)}
                </span>
              </div>

              <div className="mt-4 grid gap-3 text-xs text-muted-foreground sm:grid-cols-3">
                <div>
                  <div className="font-medium text-foreground">Requester</div>
                  <div>{data.requesterName || "Customer"}</div>
                </div>
                <div>
                  <div className="font-medium text-foreground">Assigned Engineer</div>
                  <div>{data.assignedName || "NOC Queue"}</div>
                </div>
                <div>
                  <div className="font-medium text-foreground">Opened</div>
                  <div className="inline-flex items-center gap-1 tabular-nums">
                    <Clock size={12} /> {relativeTime(data.createdAt)}
                  </div>
                </div>
              </div>
            </div>

            {data.canRate && (
              <div className="rounded-xl border border-border bg-card p-6">
                <h2 className="text-sm font-semibold text-foreground">Rate Your Support Experience</h2>
                <p className="mt-1 text-xs text-muted-foreground">
                  This ticket is resolved. Let our engineering team know how we performed.
                </p>
                <div className="mt-4 flex items-center gap-2">
                  {[1, 2, 3, 4, 5].map((n) => (
                    <button
                      key={n}
                      type="button"
                      onClick={() => setScore(n)}
                      className={`flex h-10 w-10 items-center justify-center rounded-lg border transition-colors ${
                        n <= score
                          ? "border-amber-500 bg-amber-500/15 text-amber-500"
                          : "border-border bg-background text-muted-foreground hover:border-amber-400"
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
                  className="mt-3 w-full rounded-lg border border-border bg-background p-3 text-xs text-foreground placeholder:text-muted-foreground focus:border-primary focus:outline-none"
                />
                <div className="mt-3 flex items-center justify-between gap-3">
                  <button
                    type="button"
                    disabled={!score || saving}
                    onClick={submitCsat}
                    className="rounded-lg bg-primary px-4 py-2 text-xs font-semibold text-primary-foreground disabled:opacity-40"
                  >
                    {saving ? "Submitting…" : data.csat ? "Update Rating" : "Submit Rating"}
                  </button>
                  {savedMsg && (
                    <span className="inline-flex items-center gap-1.5 text-xs font-medium text-emerald-600 dark:text-emerald-400">
                      <CheckCircle2 size={14} /> {savedMsg}
                    </span>
                  )}
                </div>
              </div>
            )}

            <div className="rounded-xl border border-border bg-card p-6">
              <div className="mb-4 flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                <MessageSquare size={14} /> Public Conversation History ({data.messages.length})
              </div>
              <div className="space-y-3">
                {data.messages.map((m) => (
                  <div
                    key={m.id}
                    className={`rounded-lg border p-3.5 text-xs ${
                      m.direction === "outbound"
                        ? "border-primary/25 bg-primary/5"
                        : "border-border bg-muted/30"
                    }`}
                  >
                    <div className="mb-1.5 flex items-center justify-between text-[11px] text-muted-foreground">
                      <span className="font-semibold text-foreground">
                        {m.senderName} · {channelLabel(m.channel)}
                      </span>
                      <span className="tabular-nums">{relativeTime(m.createdAt)}</span>
                    </div>
                    <div className="whitespace-pre-wrap leading-relaxed text-foreground">{m.bodyText}</div>
                  </div>
                ))}
              </div>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
