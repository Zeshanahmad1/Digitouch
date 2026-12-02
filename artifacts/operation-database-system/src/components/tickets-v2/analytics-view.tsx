import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { Award, Clock, ShieldCheck, Star, TrendingUp } from "lucide-react";
import { apiFetch } from "@/lib/api-fetch";
import { channelLabel, formatMinutesCompact, type TicketAnalyticsResponse } from "./types";

const CHART_COLORS = ["#6366f1", "#10b981", "#f59e0b", "#0ea5e9", "#ef4444"];

export function TicketAnalyticsView() {
  const [days, setDays] = useState(30);

  const query = useQuery({
    queryKey: ["tickets-v2-analytics", days],
    queryFn: () => apiFetch<TicketAnalyticsResponse>(`/support/v2/analytics?days=${days}`),
  });

  const data = query.data;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-card px-4 py-3">
        <div>
          <h3 className="text-sm font-semibold text-foreground">SLA & CSAT Operational Observatory</h3>
          <p className="text-xs text-muted-foreground">
            Role-scoped business-hours SLA compliance, response velocity, and customer satisfaction
          </p>
        </div>
        <div className="flex items-center gap-1 rounded-lg border border-border bg-muted/40 p-1">
          {[7, 30, 90].map((d) => (
            <button
              key={d}
              type="button"
              onClick={() => setDays(d)}
              className={`rounded-md px-3 py-1 text-xs font-medium transition-colors whitespace-nowrap ${
                days === d ? "bg-background text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground"
              }`}
            >
              {d} Days
            </button>
          ))}
        </div>
      </div>

      {query.isLoading && (
        <div className="rounded-xl border border-border bg-card p-8 text-center text-xs text-muted-foreground">
          Computing real-time SLA and CSAT metrics…
        </div>
      )}

      {data && (
        <>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
            <div className="rounded-xl border border-border bg-card p-4">
              <div className="flex items-center justify-between text-xs text-muted-foreground">
                <span>Ticket Volume</span>
                <TrendingUp size={14} />
              </div>
              <div className="mt-2 font-mono text-2xl font-bold text-foreground tabular-nums">
                {data.totalTickets}
              </div>
              <div className="mt-1 text-[11px] text-muted-foreground">Last {data.days} days</div>
            </div>

            <div className="rounded-xl border border-border bg-card p-4">
              <div className="flex items-center justify-between text-xs text-muted-foreground">
                <span>Avg First Response</span>
                <Clock size={14} />
              </div>
              <div className="mt-2 font-mono text-2xl font-bold text-foreground tabular-nums">
                {data.avgFrtMinutes != null ? formatMinutesCompact(data.avgFrtMinutes) : "—"}
              </div>
              <div className="mt-1 text-[11px] text-muted-foreground">FRT across replied tickets</div>
            </div>

            <div className="rounded-xl border border-border bg-card p-4">
              <div className="flex items-center justify-between text-xs text-muted-foreground">
                <span>Business-Hours MTTR</span>
                <Clock size={14} />
              </div>
              <div className="mt-2 font-mono text-2xl font-bold text-foreground tabular-nums">
                {data.avgMttrMinutes != null ? formatMinutesCompact(data.avgMttrMinutes) : "—"}
              </div>
              <div className="mt-1 text-[11px] text-muted-foreground">Excludes customer pause time</div>
            </div>

            <div className="rounded-xl border border-border bg-card p-4">
              <div className="flex items-center justify-between text-xs text-muted-foreground">
                <span>SLA Compliance</span>
                <ShieldCheck size={14} className="text-emerald-500" />
              </div>
              <div className="mt-2 font-mono text-2xl font-bold text-emerald-600 dark:text-emerald-400 tabular-nums">
                {data.slaCompliancePct}%
              </div>
              <div className="mt-1 text-[11px] text-muted-foreground">Active + resolved SLA evaluation</div>
            </div>

            <div className="rounded-xl border border-border bg-card p-4">
              <div className="flex items-center justify-between text-xs text-muted-foreground">
                <span>CSAT Score</span>
                <Star size={14} className="text-amber-500" />
              </div>
              <div className="mt-2 font-mono text-2xl font-bold text-foreground tabular-nums">
                {data.csat.average != null ? `${data.csat.average} / 5` : "—"}
              </div>
              <div className="mt-1 text-[11px] text-muted-foreground tabular-nums">
                {data.csat.count} ratings · {data.csat.satisfiedPct != null ? `${data.csat.satisfiedPct}% positive` : "No ratings yet"}
              </div>
            </div>
          </div>

          <div className="grid gap-4 lg:grid-cols-3">
            <div className="rounded-xl border border-border bg-card p-4 lg:col-span-2">
              <h4 className="mb-3 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                Daily Intake vs Resolution & Breaches
              </h4>
              <div className="h-[250px] w-full">
                {data.dailyTrend.length ? (
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={data.dailyTrend}>
                      <CartesianGrid strokeDasharray="3 3" opacity={0.2} />
                      <XAxis dataKey="day" tick={{ fontSize: 11 }} />
                      <YAxis tick={{ fontSize: 11 }} allowDecimals={false} />
                      <Tooltip />
                      <Bar dataKey="created" name="Created" fill="#6366f1" radius={[3, 3, 0, 0]} />
                      <Bar dataKey="resolved" name="Resolved" fill="#10b981" radius={[3, 3, 0, 0]} />
                      <Bar dataKey="breached" name="SLA Breached" fill="#ef4444" radius={[3, 3, 0, 0]} />
                    </BarChart>
                  </ResponsiveContainer>
                ) : (
                  <div className="flex h-full items-center justify-center text-xs text-muted-foreground">
                    No ticket activity in the selected window.
                  </div>
                )}
              </div>
            </div>

            <div className="rounded-xl border border-border bg-card p-4">
              <h4 className="mb-3 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                Omnichannel Mix
              </h4>
              <div className="h-[180px] w-full">
                {data.byChannel.length ? (
                  <ResponsiveContainer width="100%" height="100%">
                    <PieChart>
                      <Pie
                        data={data.byChannel.map((c) => ({ ...c, name: channelLabel(c.channel) }))}
                        dataKey="count"
                        nameKey="name"
                        innerRadius={45}
                        outerRadius={72}
                        paddingAngle={3}
                      >
                        {data.byChannel.map((_entry, idx) => (
                          <Cell key={idx} fill={CHART_COLORS[idx % CHART_COLORS.length]} />
                        ))}
                      </Pie>
                      <Tooltip />
                    </PieChart>
                  </ResponsiveContainer>
                ) : (
                  <div className="flex h-full items-center justify-center text-xs text-muted-foreground">
                    No channel data
                  </div>
                )}
              </div>
              <div className="mt-2 space-y-1 text-xs">
                {data.byChannel.map((c, idx) => (
                  <div key={c.channel} className="flex items-center justify-between">
                    <span className="inline-flex items-center gap-2 text-muted-foreground">
                      <span
                        className="h-2.5 w-2.5 rounded-full"
                        style={{ backgroundColor: CHART_COLORS[idx % CHART_COLORS.length] }}
                      />
                      {channelLabel(c.channel)}
                    </span>
                    <span className="font-mono font-semibold text-foreground tabular-nums">{c.count}</span>
                  </div>
                ))}
              </div>
            </div>
          </div>

          <div className="grid gap-4 lg:grid-cols-2">
            <div className="rounded-xl border border-border bg-card p-4">
              <h4 className="mb-3 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                Open Backlog Aging
              </h4>
              <div className="grid grid-cols-4 gap-2">
                {[
                  { label: "< 4 Hours", value: data.aging.under4h, tone: "text-emerald-600 dark:text-emerald-400" },
                  { label: "4h – 24h", value: data.aging.under24h, tone: "text-foreground" },
                  { label: "24h – 72h", value: data.aging.under72h, tone: "text-amber-600 dark:text-amber-400" },
                  { label: "> 72 Hours", value: data.aging.over72h, tone: "text-destructive" },
                ].map((b) => (
                  <div key={b.label} className="rounded-lg border border-border bg-muted/30 p-3 text-center">
                    <div className="text-[11px] text-muted-foreground">{b.label}</div>
                    <div className={`mt-1 font-mono text-xl font-bold tabular-nums ${b.tone}`}>
                      {b.value}
                    </div>
                  </div>
                ))}
              </div>
            </div>

            <div className="rounded-xl border border-border bg-card p-4">
              <div className="mb-3 flex items-center justify-between">
                <h4 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                  Agent CSAT Leaderboard
                </h4>
                <Award size={14} className="text-amber-500" />
              </div>
              {!data.agentLeaderboard.length ? (
                <div className="py-6 text-center text-xs text-muted-foreground">
                  No CSAT survey responses submitted yet.
                </div>
              ) : (
                <div className="divide-y divide-border text-xs">
                  {data.agentLeaderboard.map((a) => (
                    <div key={a.agentName} className="flex items-center justify-between py-2">
                      <span className="font-medium text-foreground">{a.agentName}</span>
                      <div className="flex items-center gap-4 font-mono tabular-nums">
                        <span className="text-muted-foreground">{a.count} surveys</span>
                        <span className="font-semibold text-amber-600 dark:text-amber-400">
                          {a.average ?? "—"} ★
                        </span>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </>
      )}
    </div>
  );
}
