import { useEffect, useState } from "react";
import { useLocation } from "wouter";
import { Bell, X } from "lucide-react";
import { dismissAlert, subscribeAlerts, type OverlayAlert } from "@/lib/alert-overlay";

export function AlertOverlay() {
  const [alerts, setAlerts] = useState<OverlayAlert[]>([]);
  const [, setLocation] = useLocation();

  useEffect(() => subscribeAlerts(setAlerts), []);

  if (!alerts.length) return null;

  return (
    <div className="fixed top-16 right-4 z-[85] flex w-80 max-w-[92vw] flex-col gap-2 print:hidden">
      {alerts.map((a) => (
        <div
          key={a.id}
          className="flex items-start gap-2.5 rounded-2xl border border-border bg-card p-3.5 text-xs shadow-xl"
        >
          <Bell size={15} className="mt-0.5 shrink-0 text-primary" />
          <div
            className="flex-1 cursor-pointer"
            onClick={() => {
              if (a.href) setLocation(a.href);
              dismissAlert(a.id);
            }}
          >
            <div className="font-bold text-foreground">{a.title}</div>
            {a.detail && <div className="text-muted-foreground mt-0.5">{a.detail}</div>}
          </div>
          <button
            type="button"
            aria-label="Dismiss alert"
            onClick={() => dismissAlert(a.id)}
            className="p-0.5 text-muted-foreground hover:text-foreground"
          >
            <X size={13} />
          </button>
        </div>
      ))}
    </div>
  );
}
