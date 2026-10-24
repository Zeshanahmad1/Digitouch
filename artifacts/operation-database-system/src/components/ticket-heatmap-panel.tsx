// @ts-nocheck -- loosely typed API payloads
import { useMemo } from "react";
import { getListTicketsQueryKey, useListTickets } from "@workspace/api-client-react";
import { buildHeatmap } from "@/lib/ticket-heatmap";
import { poll } from "@/lib/poll";

const DAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

/** When do tickets arrive? Weekday x hour, built from the real ticket list. */
export default function TicketHeatmapPanel() {
  const list = useListTickets({ query: { queryKey: getListTicketsQueryKey(), refetchInterval: poll(60000) } });
  const heat = useMemo(() => buildHeatmap((list.data ?? []).map((t: any) => t.createdAt)), [list.data]);
  return (
    <section className="rounded-xl border border-border bg-card" aria-label="Ticket arrival heatmap">
      <div className="border-b border-border px-4 py-3">
        <h2 className="text-sm font-extrabold">Ticket arrival heatmap</h2>
        <p className="text-xs text-muted-foreground">{heat.total} tickets by weekday and hour (your local time). Darker means busier. Useful for planning shifts.</p>
      </div>
      {!heat.total ? (
        <p className="px-4 py-6 text-center text-xs text-muted-foreground">{list.isLoading ? "Loading…" : "No tickets yet."}</p>
      ) : (
        <div className="overflow-x-auto p-4">
          <div className="min-w-[640px]">
            <div className="ml-10 grid grid-cols-[repeat(24,minmax(0,1fr))] gap-[2px] text-[9px] text-muted-foreground">
              {Array.from({ length: 24 }, (_, h) => <span key={h} className="text-center">{h % 3 === 0 ? h : ""}</span>)}
            </div>
            {heat.grid.map((row, day) => (
              <div key={DAYS[day]} className="mt-[2px] flex items-center gap-2">
                <span className="w-8 text-[10px] font-bold text-muted-foreground">{DAYS[day]}</span>
                <div className="grid flex-1 grid-cols-[repeat(24,minmax(0,1fr))] gap-[2px]">
                  {row.map((count, hour) => (
                    <div
                      key={hour}
                      title={`${DAYS[day]} ${String(hour).padStart(2, "0")}:00 · ${count} ticket${count === 1 ? "" : "s"}`}
                      className="h-5 rounded-sm bg-primary"
                      style={{ opacity: count ? 0.15 + 0.85 * (count / heat.max) : 0.06 }}
                    />
                  ))}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </section>
  );
}
