// @ts-nocheck -- shared small widgets (see the note at the top of src/App.tsx)
import { useEffect, useRef, useState } from "react";
import { ChevronDown, ChevronRight, Undo2 } from "lucide-react";

/** A section the user can hide / show. The choice is remembered per browser under `id`. */
export function Collapsible({ id, title, right, defaultOpen = true, children, className = "" }) {
  const key = `ui-open:${id}`;
  const [open, setOpen] = useState(() => {
    try { const v = localStorage.getItem(key); return v === null ? defaultOpen : v === "1"; } catch { return defaultOpen; }
  });
  const toggle = () => {
    setOpen((o) => { try { localStorage.setItem(key, o ? "0" : "1"); } catch { /* storage unavailable */ } return !o; });
  };
  return (
    <section className={`rounded-lg border bg-card ${className}`}>
      <div className="flex items-center gap-2 px-3 py-2">
        <button type="button" onClick={toggle} aria-expanded={open} className="flex flex-1 items-center gap-2 text-left text-sm font-semibold">
          {open ? <ChevronDown className="h-4 w-4" /> : <ChevronRight className="h-4 w-4" />}
          {title}
        </button>
        {right}
        <button type="button" onClick={toggle} className="rounded border px-2 py-0.5 text-[11px] text-muted-foreground hover:bg-accent">{open ? "Hide" : "Show"}</button>
      </div>
      {open && <div className="border-t p-3">{children}</div>}
    </section>
  );
}

/**
 * Delete with a safety net: items vanish from the screen at once, but the real delete only runs after
 * `delayMs`, during which the toast offers Undo. Closing the page flushes nothing, so nothing is lost by accident
 * (the items simply come back on the next load).
 */
export function useUndoDelete(runDelete, delayMs = 7000) {
  const [hidden, setHidden] = useState([]);
  const [toast, setToast] = useState(null);
  const timer = useRef(null);
  useEffect(() => () => { if (timer.current) clearTimeout(timer.current); }, []);
  const schedule = (ids, label) => {
    if (timer.current) { clearTimeout(timer.current); timer.current = null; }
    setHidden((h) => [...new Set([...h, ...ids])]);
    setToast({ ids, label });
    timer.current = setTimeout(async () => {
      timer.current = null;
      setToast(null);
      try { await runDelete(ids); } finally { setHidden((h) => h.filter((x) => !ids.includes(x))); }
    }, delayMs);
  };
  const undo = () => {
    if (timer.current) { clearTimeout(timer.current); timer.current = null; }
    if (toast) setHidden((h) => h.filter((x) => !toast.ids.includes(x)));
    setToast(null);
  };
  const view = toast ? (
    <div role="status" className="fixed bottom-20 left-1/2 z-[70] flex -translate-x-1/2 items-center gap-3 rounded-lg border bg-foreground px-4 py-2 text-sm text-background shadow-xl">
      <span>{toast.label}</span>
      <button type="button" onClick={undo} className="flex items-center gap-1 font-semibold underline"><Undo2 className="h-3.5 w-3.5" /> Undo</button>
    </div>
  ) : null;
  return { hidden, schedule, view };
}
