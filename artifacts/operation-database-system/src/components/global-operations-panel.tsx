import { useEffect, useState } from "react";
import { Clock, Globe2, X } from "lucide-react";

const ZONES = [
  { label: "UTC", tz: "UTC" },
  { label: "Karachi", tz: "Asia/Karachi" },
  { label: "Dubai", tz: "Asia/Dubai" },
  { label: "London", tz: "Europe/London" },
  { label: "New York", tz: "America/New_York" },
];

export function HeaderGlobalClock({ onOpen }: { onOpen: () => void }) {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const t = window.setInterval(() => setNow(new Date()), 1000);
    return () => window.clearInterval(t);
  }, []);

  const utcStr = now.toISOString().slice(11, 16);
  return (
    <button
      type="button"
      onClick={onOpen}
      className="inline-flex items-center gap-1.5 rounded-xl border border-border bg-card px-2.5 py-1.5 text-xs font-mono text-foreground hover:bg-muted/60 transition-colors"
      title="Global NOC Clocks & Operations Zones"
    >
      <Clock size={13} className="text-primary" />
      <span>{utcStr} UTC</span>
    </button>
  );
}

export default function GlobalOperationsPanel({ open, onClose }: { open?: boolean; onClose: () => void }) {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const t = window.setInterval(() => setNow(new Date()), 1000);
    return () => window.clearInterval(t);
  }, []);

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-[90] flex items-center justify-center bg-black/50 backdrop-blur-xs p-4" onClick={onClose}>
      <div
        className="w-full max-w-md rounded-2xl border border-border bg-card p-5 shadow-2xl space-y-4"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2 font-bold text-sm text-foreground">
            <Globe2 size={16} className="text-primary" />
            Global NOC Timezones
          </div>
          <button type="button" onClick={onClose} className="p-1 rounded-lg hover:bg-muted">
            <X size={15} />
          </button>
        </div>
        <div className="divide-y divide-border/60 text-xs">
          {ZONES.map((z) => (
            <div key={z.tz} className="flex items-center justify-between py-2.5">
              <div>
                <div className="font-semibold text-foreground">{z.label}</div>
                <div className="text-[11px] text-muted-foreground">{z.tz}</div>
              </div>
              <div className="font-mono text-sm font-bold text-foreground">
                {now.toLocaleTimeString([], { timeZone: z.tz, hour: "2-digit", minute: "2-digit", second: "2-digit" })}
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
