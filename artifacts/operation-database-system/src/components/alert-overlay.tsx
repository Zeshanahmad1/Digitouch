import { useEffect, useRef, useState } from "react";
import { useLocation } from "wouter";
import { AlertTriangle, Bell, CheckCircle2, X } from "lucide-react";
import { MAX_VISIBLE, OVERLAY_MS, mergeAlert, onAnnounce, pruneAlerts, type OverlayAlert } from "@/lib/alert-overlay";

const ICON = { critical: AlertTriangle, warn: AlertTriangle, info: Bell, ok: CheckCircle2 } as const;

/** The 5-second "what just happened" cards shown with every alert sound. Hover a card to keep it open; click it to open the page. */
export function AlertOverlay() {
  const [list, setList] = useState<OverlayAlert[]>([]);
  const [, setLocation] = useLocation();
  const hover = useRef(false);

  useEffect(() => onAnnounce((a) => setList((cur) => mergeAlert(pruneAlerts(cur, Date.now()), a, MAX_VISIBLE))), []);
  useEffect(() => {
    if (!list.length) return;
    const t = window.setInterval(() => { if (!hover.current) setList((cur) => { const next = pruneAlerts(cur, Date.now()); return next.length === cur.length ? cur : next; }); }, 250);
    return () => window.clearInterval(t);
  }, [list.length]);

  if (!list.length) return null;
  return (
    <div className="ao-stack" onMouseEnter={() => { hover.current = true; }} onMouseLeave={() => { hover.current = false; setList((cur) => cur.map((a) => ({ ...a, at: Date.now() }))); }}>
      {list.map((a) => {
        const Icon = ICON[a.tone];
        return (
          <div key={a.key} className={`ao-card ao-${a.tone}`} role={a.tone === "critical" ? "alert" : "status"} aria-live={a.tone === "critical" ? "assertive" : "polite"}>
            <button type="button" className="ao-main" onClick={() => { if (a.href) setLocation(a.href); setList((cur) => cur.filter((x) => x.key !== a.key)); }} disabled={!a.href} title={a.href ? "Open" : undefined}>
              <Icon size={18} aria-hidden="true" />
              <span className="ao-text">
                <strong>{a.title}{a.count > 1 ? ` ×${a.count}` : ""}</strong>
                {a.detail && <small>{a.detail}</small>}
              </span>
            </button>
            <button type="button" className="ao-x" aria-label="Dismiss" onClick={() => setList((cur) => cur.filter((x) => x.key !== a.key))}><X size={14} /></button>
            <span className="ao-bar" style={{ animationDuration: `${OVERLAY_MS}ms`, animationPlayState: "running" }} key={`${a.key}-${a.at}`} />
          </div>
        );
      })}
    </div>
  );
}
