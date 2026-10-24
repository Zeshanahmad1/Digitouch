// artifacts/operation-database-system/src/components/open-ticket-summary.tsx
import { useQuery } from "@tanstack/react-query";
import { Inbox } from "lucide-react";
import { apiFetch } from "@/lib/api-fetch";
import { DtTag } from "./ticket-table";
import { poll } from "@/lib/poll";

type Stats = {
  total: number;
  openCount: number;
  closedCount: number;
  retentionDue: number;
  byStatus: Record<string, number>;
  byCompany: Record<string, number>;
  openTickets: {
    id: number;
    dtReference: string | null;
    dtType: string | null;
    subject: string;
    company: string | null;
    status: string;
    priority: string;
  }[];
};

/** Remaining open tickets: counts, per-company split, and every open ID. */
export function OpenTicketSummary({
  refreshKey,
  onSelect,
}: {
  refreshKey?: unknown;
  onSelect?: (ticketId: number) => void;
}) {
  const stats = useQuery({
    queryKey: ["support-ticket-stats", refreshKey],
    queryFn: () => apiFetch<Stats>("/support/ticket-stats"),
    refetchInterval: poll(60_000),
  });
  const data = stats.data;
  const topCompanies = Object.entries<number>(data?.byCompany ?? {})
    .sort((a, b) => b[1] - a[1])
    .slice(0, 4);

  return (
    <section className="saas-card rounded-2xl border border-border bg-card p-4 shadow-sm">
      <div className="flex flex-wrap items-center gap-x-6 gap-y-3">
        <div className="flex items-center gap-3">
          <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-info/10 text-info">
            <Inbox size={18} />
          </span>
          <div>
            <p className="text-2xl font-medium leading-none text-foreground">
              {stats.isLoading
                ? "…"
                : stats.isError
                  ? "—"
                  : (data?.openCount ?? 0)}
            </p>
            <p className="mt-1 text-[11px] font-medium uppercase tracking-wide text-muted-foreground">
              Open tickets remaining
            </p>
          </div>
        </div>

        <dl className="flex flex-wrap gap-x-5 gap-y-1 text-xs font-medium text-muted-foreground">
          <div>
            <dt className="inline text-muted-foreground">Closed </dt>
            <dd className="inline">
              {stats.isError ? "—" : (data?.closedCount ?? 0)}
            </dd>
          </div>
          {Object.entries<number>(data?.byStatus ?? {}).map(([k, v]) => (
            <div key={k}>
              <dt className="inline capitalize text-muted-foreground">
                {k.replace("-", " ")}{" "}
              </dt>
              <dd className="inline">{v}</dd>
            </div>
          ))}
          {(data?.retentionDue ?? 0) > 0 && (
            <div className="text-warning">
              <dt className="inline">Retention due </dt>
              <dd className="inline">{data?.retentionDue}</dd>
            </div>
          )}
        </dl>

        {topCompanies.length > 0 && (
          <div className="flex flex-wrap gap-1.5 text-[11px] font-medium">
            {topCompanies.map(([company, n]) => (
              <span
                key={company}
                className="rounded-full bg-muted px-2.5 py-1 text-muted-foreground"
              >
                {company} · {n}
              </span>
            ))}
          </div>
        )}
      </div>

      {stats.isError && (
        <div
          role="alert"
          className="mt-3 flex flex-wrap items-center gap-2 border-t border-warning/30 pt-3 text-xs text-warning"
        >
          <span>Ticket summary could not be loaded.</span>
          <button
            type="button"
            onClick={() => void stats.refetch()}
            className="rounded-md border border-warning/30 px-2.5 py-1.5 font-bold hover:bg-warning/10 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber-700"
          >
            Retry
          </button>
        </div>
      )}

      {(data?.openTickets.length ?? 0) > 0 && (
        <div className="mt-3 flex max-h-[76px] flex-wrap gap-1.5 overflow-y-auto border-t border-border pt-3">
          {data!.openTickets.map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => onSelect?.(t.id)}
              title={t.subject}
              className="rounded-md transition hover:ring-2 hover:ring-info/30"
            >
              {t.dtReference ? (
                <DtTag reference={t.dtReference} type={t.dtType} />
              ) : (
                <span className="rounded-md border border-border bg-muted/50 px-1.5 py-0.5 font-mono text-[10px] font-medium text-muted-foreground">
                  #{t.id}
                </span>
              )}
            </button>
          ))}
        </div>
      )}
    </section>
  );
}
