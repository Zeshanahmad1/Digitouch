import { useEffect, useRef, useState, type ReactNode } from "react";
import { ChevronDown, ChevronRight, Undo2 } from "lucide-react";

export function Collapsible({
  id: _id,
  title,
  defaultOpen = false,
  className = "",
  children,
}: {
  id?: string;
  title: ReactNode;
  defaultOpen?: boolean;
  className?: string;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(defaultOpen);
  return (
    <div className={`rounded-xl border border-border bg-card ${className}`}>
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        className="flex w-full items-center justify-between px-4 py-2.5 text-left text-xs font-bold text-foreground hover:bg-muted/30"
      >
        <span>{title}</span>
        {open ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
      </button>
      {open && <div className="px-4 pb-3 pt-1">{children}</div>}
    </div>
  );
}

export function useUndoDelete(onCommit: (ids: number[]) => Promise<void> | void) {
  const [hidden, setHidden] = useState<number[]>([]);
  const [pending, setPending] = useState<{ ids: number[]; label: string } | null>(null);
  const timer = useRef<number | null>(null);

  const clearTimer = () => {
    if (timer.current) {
      window.clearTimeout(timer.current);
      timer.current = null;
    }
  };

  useEffect(() => () => clearTimer(), []);

  const schedule = (ids: number[], label: string) => {
    if (!ids.length) return;
    clearTimer();
    setHidden((h) => [...new Set([...h, ...ids])]);
    setPending({ ids, label });
    timer.current = window.setTimeout(async () => {
      setPending(null);
      await onCommit(ids);
      setHidden((h) => h.filter((x) => !ids.includes(x)));
    }, 5000);
  };

  const cancel = () => {
    clearTimer();
    if (pending) {
      const ids = pending.ids;
      setHidden((h) => h.filter((x) => !ids.includes(x)));
    }
    setPending(null);
  };

  const view = pending ? (
    <div className="fixed bottom-4 left-1/2 -translate-x-1/2 z-[90] flex items-center gap-3 rounded-xl border border-border bg-slate-900 px-4 py-2.5 text-xs text-white shadow-2xl">
      <span>{pending.label}</span>
      <button
        type="button"
        onClick={cancel}
        className="inline-flex items-center gap-1 rounded-lg bg-primary px-2.5 py-1 font-bold text-primary-foreground"
      >
        <Undo2 size={12} /> Undo
      </button>
    </div>
  ) : null;

  return { hidden, schedule, cancel, view };
}
