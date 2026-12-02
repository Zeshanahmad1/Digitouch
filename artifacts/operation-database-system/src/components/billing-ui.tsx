import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { ReactNode } from "react";
import { Check, Loader2, RefreshCw, Trash2 } from "lucide-react";

export interface Notice {
  tone: "ok" | "warn" | "error";
  text: string;
}

export const cardCls = "rounded-xl border border-border bg-card p-4 shadow-xs";
export const inputCls =
  "w-full rounded-lg border border-border bg-background px-2.5 py-1.5 text-xs text-foreground placeholder:text-muted-foreground focus:border-primary focus:outline-none disabled:opacity-50";
export const btnCls =
  "inline-flex items-center gap-1.5 rounded-lg border border-border bg-card px-2.5 py-1.5 text-xs font-bold text-foreground hover:bg-muted disabled:cursor-not-allowed disabled:opacity-50";
export const primaryBtnCls =
  "inline-flex items-center gap-1.5 rounded-lg bg-primary px-3 py-1.5 text-xs font-bold text-primary-foreground hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-50";
export const dangerBtnCls =
  "inline-flex items-center gap-1.5 rounded-lg border border-red-500/40 bg-red-500/10 px-2.5 py-1.5 text-xs font-bold text-red-700 hover:bg-red-500/20 disabled:cursor-not-allowed disabled:opacity-50 dark:text-red-300";
export const checkCls = "h-3.5 w-3.5 rounded border-border accent-primary cursor-pointer";
export const thCls = "px-3 py-2 text-left text-[11px] font-bold uppercase tracking-wide text-muted-foreground whitespace-nowrap";
export const tdCls = "px-3 py-2 text-xs text-foreground align-middle";

export function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label className="block space-y-1">
      <span className="block text-[11px] font-bold uppercase tracking-wide text-muted-foreground">{label}</span>
      {children}
    </label>
  );
}

const PILL_TONES: Record<string, string> = {
  emerald: "border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300",
  amber: "border-amber-500/30 bg-amber-500/10 text-amber-700 dark:text-amber-300",
  red: "border-red-500/30 bg-red-500/10 text-red-700 dark:text-red-300",
  cyan: "border-cyan-500/30 bg-cyan-500/10 text-cyan-700 dark:text-cyan-300",
  violet: "border-violet-500/30 bg-violet-500/10 text-violet-700 dark:text-violet-300",
  slate: "border-border bg-muted text-muted-foreground",
};

export function Pill({ tone = "slate", children }: { tone?: string; children: ReactNode }) {
  return (
    <span className={`inline-flex items-center rounded-md border px-2 py-0.5 text-[11px] font-bold ${PILL_TONES[tone] ?? PILL_TONES.slate}`}>
      {children}
    </span>
  );
}

export type SaveState = "idle" | "saving" | "saved" | "error";

export function SaveBadge({ state, error, onRetry }: { state: SaveState; error?: string; onRetry: () => void }) {
  if (state === "idle") return null;
  if (state === "saving") {
    return (
      <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-muted-foreground">
        <Loader2 size={12} className="animate-spin" /> Saving…
      </span>
    );
  }
  if (state === "saved") {
    return (
      <span className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-700 dark:text-emerald-300">
        <Check size={12} /> Saved
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-2 rounded-md border border-red-500/40 bg-red-500/10 px-2 py-1 text-xs font-semibold text-red-700 dark:text-red-300">
      <span>{error || "Save failed"}</span>
      <button type="button" onClick={onRetry} className="inline-flex items-center gap-1 underline">
        <RefreshCw size={11} /> Retry
      </button>
    </span>
  );
}

export interface Selection {
  selected: Set<string>;
  has: (id: string) => boolean;
  toggle: (id: string) => void;
  clear: () => void;
  selectAll: () => void;
  count: number;
}

export function useSelection(ids: string[]): Selection {
  const [selected, setSelected] = useState<Set<string>>(() => new Set());
  const idSet = useMemo(() => new Set(ids), [ids]);

  useEffect(() => {
    setSelected((prev) => {
      let changed = false;
      const next = new Set<string>();
      for (const id of prev) {
        if (idSet.has(id)) next.add(id);
        else changed = true;
      }
      return changed ? next : prev;
    });
  }, [idSet]);

  const has = useCallback((id: string) => selected.has(id), [selected]);
  const toggle = useCallback((id: string) => {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }, []);
  const clear = useCallback(() => setSelected(new Set()), []);
  const selectAll = useCallback(() => setSelected(new Set(ids)), [ids]);

  return { selected, has, toggle, clear, selectAll, count: selected.size };
}

export function SelectAllBox({ ids, selection, label }: { ids: string[]; selection: Selection; label: string }) {
  const all = ids.length > 0 && ids.every((id) => selection.has(id));
  return (
    <input
      type="checkbox"
      className={checkCls}
      aria-label={label}
      checked={all}
      onChange={() => (all ? selection.clear() : selection.selectAll())}
    />
  );
}

export function SelectionBar({
  selection,
  ids,
  noun,
  canDelete,
  onDelete,
}: {
  selection: Selection;
  ids: string[];
  noun: string;
  canDelete: boolean;
  onDelete: (ids?: string[]) => void;
}) {
  if (!selection.count) return null;
  return (
    <BulkBar noun={noun} total={ids.length} count={selection.count} onSelectAll={selection.selectAll} onClear={selection.clear}>
      {canDelete && (
        <button type="button" className={dangerBtnCls} onClick={() => onDelete()}>
          <Trash2 size={12} aria-hidden="true" /> Delete selected ({selection.count})
        </button>
      )}
    </BulkBar>
  );
}

export function BulkBar({
  noun,
  total,
  count,
  onSelectAll,
  onClear,
  children,
}: {
  noun: string;
  total: number;
  count: number;
  onSelectAll: () => void;
  onClear: () => void;
  children?: ReactNode;
}) {
  return (
    <div className="mb-2 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border bg-muted/40 px-3 py-2 text-xs">
      <div className="flex items-center gap-2">
        <span className="font-bold">{count} of {total} {noun} selected</span>
        {count < total && (
          <button type="button" onClick={onSelectAll} className="font-semibold text-primary hover:underline">
            Select all
          </button>
        )}
        {count > 0 && (
          <button type="button" onClick={onClear} className="font-semibold text-muted-foreground hover:underline">
            Clear
          </button>
        )}
      </div>
      <div className="flex flex-wrap items-center gap-2">{children}</div>
    </div>
  );
}

export function useAutosave<T extends { version: number }>({
  save,
  onConflict,
  delayMs = 500,
}: {
  save: (value: T, baseVersion: number) => Promise<{ version: number }>;
  onConflict?: () => void;
  delayMs?: number;
}) {
  const [value, setValue] = useState<T | null>(null);
  const [dirty, setDirty] = useState(false);
  const [state, setState] = useState<SaveState>("idle");
  const [error, setError] = useState("");
  const latestRef = useRef<T | null>(null);
  const versionRef = useRef(0);
  const dirtyRef = useRef(false);
  const timerRef = useRef<number | null>(null);
  const savingRef = useRef(false);

  const flush = useCallback(async (): Promise<boolean> => {
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    const cur = latestRef.current;
    if (!cur || !dirtyRef.current) return true;
    if (savingRef.current) return true;
    savingRef.current = true;
    setState("saving");
    setError("");
    const sentVersion = versionRef.current;
    try {
      const res = await save(cur, sentVersion);
      versionRef.current = res.version;
      latestRef.current = { ...cur, version: res.version };
      setValue((prev) => (prev ? { ...prev, version: res.version } : prev));
      dirtyRef.current = false;
      setDirty(false);
      setState("saved");
      return true;
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Could not save changes.";
      setError(msg);
      setState("error");
      if (/Someone else changed|409/i.test(msg)) onConflict?.();
      return false;
    } finally {
      savingRef.current = false;
    }
  }, [onConflict, save]);

  const adopt = useCallback((next: T) => {
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    latestRef.current = next;
    versionRef.current = next.version;
    dirtyRef.current = false;
    setDirty(false);
    setValue(next);
    setError("");
    setState("idle");
  }, []);

  const change = useCallback(
    (updater: (prev: T) => T) => {
      setValue((prev) => {
        if (!prev) return prev;
        const next = updater(prev);
        latestRef.current = next;
        dirtyRef.current = true;
        setDirty(true);
        if (timerRef.current !== null) window.clearTimeout(timerRef.current);
        timerRef.current = window.setTimeout(() => { void flush(); }, delayMs);
        return next;
      });
    },
    [delayMs, flush],
  );

  const retry = useCallback(() => {
    void flush();
  }, [flush]);

  useEffect(() => () => {
    if (timerRef.current !== null) window.clearTimeout(timerRef.current);
  }, []);

  return { value, dirty, state, error, adopt, change, flush, retry };
}
