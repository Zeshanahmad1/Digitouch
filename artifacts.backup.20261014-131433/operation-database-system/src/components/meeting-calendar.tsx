// @ts-nocheck -- loosely typed API payloads
import { useMemo, useState } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { addDays, dayKey, groupByDay, monthGrid, sameDay, startOfWeek } from "@/lib/calendar";
import { toolbarButtonClass } from "@/components/toolbar-bits";

const DOW = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
const time = (iso: string) => new Date(iso).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });

/** Month / week / day calendar built from the real meeting list (nothing is invented). */
export default function MeetingCalendar({ meetings }: { meetings: any[] }) {
  const [mode, setMode] = useState<"month" | "week" | "day">("month");
  const [cursor, setCursor] = useState(() => new Date());
  const byDay = useMemo(() => groupByDay(meetings.filter((m) => !m.cancelled)), [meetings]);
  const today = new Date();
  const step = (dir: number) => setCursor((c) => (mode === "month" ? new Date(c.getFullYear(), c.getMonth() + dir, 1) : addDays(c, dir * (mode === "week" ? 7 : 1))));
  const title = mode === "month" ? cursor.toLocaleDateString([], { month: "long", year: "numeric" }) : mode === "week" ? `Week of ${startOfWeek(cursor).toLocaleDateString([], { day: "numeric", month: "short" })}` : cursor.toLocaleDateString([], { weekday: "long", day: "numeric", month: "long" });
  const Chip = ({ m }: { m: any }) => (
    <li className="truncate rounded bg-primary/10 px-1.5 py-0.5 text-[10px] font-bold text-primary" title={`${m.title} · ${time(m.scheduledAt)}`}>{time(m.scheduledAt)} {m.title}</li>
  );
  const dayList = (d: Date) => byDay.get(dayKey(d)) ?? [];

  return (
    <section className="rounded-xl border border-border bg-card" aria-label="Meeting calendar">
      <div className="flex flex-wrap items-center gap-2 border-b border-border px-4 py-3">
        <h2 className="mr-auto text-sm font-extrabold">{title}</h2>
        {(["month", "week", "day"] as const).map((m) => (
          <button key={m} type="button" aria-pressed={mode === m} className={`${toolbarButtonClass} ${mode === m ? "border-primary text-primary" : ""}`} onClick={() => setMode(m)}>{m[0].toUpperCase() + m.slice(1)}</button>
        ))}
        <button type="button" className={toolbarButtonClass} aria-label="Previous" onClick={() => step(-1)}><ChevronLeft size={14} /></button>
        <button type="button" className={toolbarButtonClass} onClick={() => setCursor(new Date())}>Today</button>
        <button type="button" className={toolbarButtonClass} aria-label="Next" onClick={() => step(1)}><ChevronRight size={14} /></button>
      </div>

      {mode === "month" && (
        <div className="overflow-x-auto p-3">
          <div className="grid min-w-[560px] grid-cols-7 gap-px rounded-lg bg-border text-xs">
            {DOW.map((d) => <div key={d} className="bg-muted/40 px-2 py-1.5 text-center text-[10px] font-bold uppercase tracking-wide text-muted-foreground">{d}</div>)}
            {monthGrid(cursor.getFullYear(), cursor.getMonth()).map((d) => {
              const list = dayList(d);
              const inMonth = d.getMonth() === cursor.getMonth();
              return (
                <button key={dayKey(d)} type="button" onClick={() => { setCursor(d); setMode("day"); }} className={`min-h-20 bg-card p-1.5 text-left align-top hover:bg-muted/40 ${inMonth ? "" : "opacity-40"}`}>
                  <span className={`inline-flex h-5 min-w-5 items-center justify-center rounded-full px-1 text-[10px] font-extrabold ${sameDay(d, today) ? "bg-primary text-primary-foreground" : ""}`}>{d.getDate()}</span>
                  <ul className="mt-1 space-y-0.5">{list.slice(0, 2).map((m) => <Chip key={m.id} m={m} />)}{list.length > 2 && <li className="text-[10px] font-bold text-muted-foreground">+{list.length - 2} more</li>}</ul>
                </button>
              );
            })}
          </div>
        </div>
      )}

      {mode === "week" && (
        <div className="grid gap-px bg-border sm:grid-cols-7">
          {Array.from({ length: 7 }, (_, i) => addDays(startOfWeek(cursor), i)).map((d) => (
            <div key={dayKey(d)} className="bg-card p-2">
              <p className={`mb-1 text-[10px] font-bold uppercase tracking-wide ${sameDay(d, today) ? "text-primary" : "text-muted-foreground"}`}>{DOW[(d.getDay() + 6) % 7]} {d.getDate()}</p>
              <ul className="space-y-1">{dayList(d).map((m) => <Chip key={m.id} m={m} />)}{!dayList(d).length && <li className="text-[10px] text-muted-foreground">-</li>}</ul>
            </div>
          ))}
        </div>
      )}

      {mode === "day" && (
        <ul className="divide-y divide-border">
          {dayList(cursor).map((m) => (
            <li key={m.id} className="flex flex-wrap items-center gap-3 px-4 py-3 text-xs">
              <span className="w-16 font-mono font-bold">{time(m.scheduledAt)}</span>
              <span className="min-w-0 flex-1"><strong>{m.title}</strong>{m.agenda && <span className="block truncate text-muted-foreground">{m.agenda}</span>}</span>
              {m.rsvpStatus && <span className="rounded bg-muted px-2 py-0.5 text-[10px] font-bold capitalize">{m.rsvpStatus}</span>}
            </li>
          ))}
          {!dayList(cursor).length && <li className="px-4 py-8 text-center text-xs text-muted-foreground">No meetings on this day.</li>}
        </ul>
      )}
    </section>
  );
}
