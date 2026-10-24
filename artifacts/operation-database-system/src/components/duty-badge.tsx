// @ts-nocheck -- small sidebar widget, same convention as the other operations components
import { useQuery } from "@tanstack/react-query";
import { apiFetch } from "@/lib/api-fetch";
import { poll } from "@/lib/poll";

const hhmm = (iso) => new Date(iso).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
const day = (iso) => new Date(iso).toLocaleDateString([], { weekday: "short" });

/**
 * One short duty line shown INSIDE the existing profile card (no second card, no second name).
 * Only NOC agents get it; it comes from the real shift schedule.
 */
export function DutyLine() {
  const q = useQuery({ queryKey: ["my-duty"], queryFn: () => apiFetch("/noc/me"), refetchInterval: poll(60_000), staleTime: 30_000, retry: false });
  const a = q.data;
  if (!a) return null;
  const on = a.onDuty === true;
  const next = a.nextShift;
  const dot = on ? "bg-emerald-500" : a.onDuty === false ? "bg-slate-400" : "bg-amber-500";
  const text = on ? `On duty${a.shiftEnd ? ` until ${a.shiftEnd}` : ""}` : next ? `Off duty · next ${day(next.startsAt)} ${hhmm(next.startsAt)}` : a.onDuty === false ? "Off duty" : "No shift scheduled";
  return (
    <span className="mt-0.5 flex items-center gap-1.5 text-[11px] text-muted-foreground" data-testid="duty-line" title="My duty">
      <span className={`h-2 w-2 shrink-0 rounded-full ${dot}`} aria-hidden="true" />
      <span className="truncate">{text}</span>
    </span>
  );
}
