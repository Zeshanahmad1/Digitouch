/** Small shared pieces for the Billing & Routing page: styles, pill, field, selection hook and the autosave hook. */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { ReactNode, RefObject } from "react";
import { ApiError } from "@/lib/api-fetch";

export const inputCls =
  "w-full rounded-[9px] border border-input bg-background px-2.5 py-1.5 text-[13px] text-foreground placeholder:text-muted-foreground outline-none focus:border-primary focus:ring-1 focus:ring-primary disabled:opacity-50";
export const cellInputCls =
  "w-full min-w-0 rounded border border-transparent bg-transparent px-1.5 py-1 text-xs text-foreground outline-none hover:border-border focus:border-primary focus:bg-background";
export const btnCls =
  "inline-flex items-center gap-1.5 rounded-[9px] border border-border bg-card px-3 py-1.5 text-xs font-semibold text-foreground hover:bg-accent disabled:cursor-not-allowed disabled:opacity-50";
export const primaryBtnCls =
  "inline-flex items-center gap-1.5 rounded-[9px] bg-primary px-3 py-1.5 text-xs font-bold text-primary-foreground hover:bg-primary/90 disabled:cursor-not-allowed disabled:opacity-50";
export const dangerBtnCls =
  "inline-flex items-center gap-1.5 rounded-[9px] border border-destructive/50 bg-card px-3 py-1.5 text-xs font-semibold text-destructive hover:bg-destructive/10 disabled:cursor-not-allowed disabled:opacity-50";
export const cardCls = "rounded-[14px] border border-border bg-card p-4";
export const thCls = "whitespace-nowrap px-3 py-2 text-left text-[11px] font-bold uppercase tracking-wide text-muted-foreground";
export const tdCls = "px-3 py-2 align-middle text-sm text-foreground";
export const checkCls = "h-4 w-4 cursor-pointer accent-primary disabled:cursor-not-allowed";

export type Tone = "emerald" | "amber" | "red" | "cyan" | "slate" | "violet";

export function Pill({ tone, children }: { tone: Tone; children: ReactNode }) {
  const map: Record<Tone, string> = {
    emerald: "border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300",
    amber: "border-amber-500/40 bg-amber-500/10 text-amber-700 dark:text-amber-300",
    red: "border-red-500/40 bg-red-500/10 text-red-700 dark:text-red-300",
    cyan: "border-primary/40 bg-primary/10 text-primary",
    violet: "border-violet-500/40 bg-violet-500/10 text-violet-700 dark:text-violet-300",
    slate: "border-border bg-muted text-muted-foreground",
  };
  return <span className={`inline-block whitespace-nowrap rounded-full border px-2 py-0.5 text-[11px] font-bold ${map[tone]}`}>{children}</span>;
}

export function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label className="block text-[11px] font-bold uppercase tracking-wide text-muted-foreground">
      {label}
      <div className="mt-1 normal-case tracking-normal">{children}</div>
    </label>
  );
}

export interface Notice {
  tone: "ok" | "warn" | "error";
  text: string;
}

/* ------------------------------------------------------------------ */
/* Selection (select all + delete selected)                            */
/* ------------------------------------------------------------------ */

export interface Selection {
  selected: ReadonlySet<string>;
  count: number;
  has: (id: string) => boolean;
  toggle: (id: string) => void;
  /** Selects every id in `ids`, or clears them when they are all selected already. */
  toggleAll: (ids: string[]) => void;
  clear: () => void;
  allSelected: (ids: string[]) => boolean;
  someSelected: (ids: string[]) => boolean;
}

/** Keeps a set of selected ids; ids that no longer exist are dropped automatically. */
export function useSelection(existingIds: string[]): Selection {
  const [raw, setRaw] = useState<ReadonlySet<string>>(new Set());
  const exists = useMemo(() => new Set(existingIds), [existingIds]);
  const selected = useMemo(() => {
    let changed = false;
    const next = new Set<string>();
    for (const id of raw) {
      if (exists.has(id)) next.add(id);
      else changed = true;
    }
    return changed ? next : raw;
  }, [raw, exists]);
  const toggle = useCallback((id: string) => setRaw((prev) => { const n = new Set(prev); if (n.has(id)) n.delete(id); else n.add(id); return n; }), []);
  const toggleAll = useCallback((ids: string[]) => setRaw((prev) => {
    const all = ids.length > 0 && ids.every((id) => prev.has(id));
    const n = new Set(prev);
    for (const id of ids) { if (all) n.delete(id); else n.add(id); }
    return n;
  }), []);
  const clear = useCallback(() => setRaw(new Set()), []);
  return {
    selected, count: selected.size, has: (id) => selected.has(id), toggle, toggleAll, clear,
    allSelected: (ids) => ids.length > 0 && ids.every((id) => selected.has(id)),
    someSelected: (ids) => ids.some((id) => selected.has(id)),
  };
}

/** Header checkbox: checked when every row is selected, indeterminate when only some are. */
export function SelectAllBox({ ids, selection, label }: { ids: string[]; selection: Selection; label: string }) {
  const ref = useRef<HTMLInputElement>(null);
  const all = selection.allSelected(ids);
  const some = !all && selection.someSelected(ids);
  useEffect(() => { if (ref.current) ref.current.indeterminate = some; }, [some]);
  return <input ref={ref} type="checkbox" className={checkCls} aria-label={label} checked={all} disabled={ids.length === 0} onChange={() => selection.toggleAll(ids)} />;
}

/** Upload button: a real button, the chosen file name, and "Remove file". Works with code that reads `inputRef.current.files[0]`. */
export function UploadButton({ inputRef, accept, label = "Upload file", disabled, onPick, ariaLabel }: { inputRef?: RefObject<HTMLInputElement | null>; accept: string; label?: string; disabled?: boolean; onPick?: (file: File | null) => void; ariaLabel?: string }) {
  const own = useRef<HTMLInputElement>(null);
  const ref = (inputRef ?? own) as RefObject<HTMLInputElement>;
  const [name, setName] = useState("");
  return (
    <div className="inline-flex flex-wrap items-center gap-2">
      <input ref={ref} type="file" accept={accept} className="hidden" aria-label={ariaLabel ?? label} onChange={(e) => { const f = e.target.files?.[0] ?? null; setName(f ? f.name : ""); onPick?.(f); }} />
      <button type="button" className={primaryBtnCls} disabled={disabled} onClick={() => ref.current?.click()}>
        <span aria-hidden="true">⬆</span> {name ? "Change file" : label}
      </button>
      {name && (
        <>
          <span className="max-w-[14rem] truncate rounded-md border border-border bg-muted px-2 py-1 text-[11px] font-semibold" title={name}>{name}</span>
          <button type="button" className={btnCls} onClick={() => { if (ref.current) ref.current.value = ""; setName(""); onPick?.(null); }}>Remove file</button>
        </>
      )}
    </div>
  );
}

/** Always-visible bulk bar: Select all · Clear all · Delete selected · Delete all (each delete asks first, inline). */
export function BulkBar({ noun, total, count, onSelectAll, onClear, onDeleteSelected, onDeleteAll, children, leading }: {
  noun: string; total: number; count: number; onSelectAll: () => void; onClear: () => void;
  onDeleteSelected?: () => void; onDeleteAll?: () => void; children?: ReactNode; leading?: ReactNode;
}) {
  const [ask, setAsk] = useState<"" | "selected" | "all">("");
  useEffect(() => { if (ask === "selected" && count === 0) setAsk(""); if (ask === "all" && total === 0) setAsk(""); }, [count, total, ask]);
  return (
    <div role="toolbar" aria-label={`${noun} actions`} className="flex flex-wrap items-center gap-2 rounded-lg border border-border bg-muted/40 px-3 py-2 text-xs font-semibold text-foreground">
      {leading}
      <button type="button" className={btnCls} disabled={total === 0 || count === total} onClick={onSelectAll}>☑ Select all ({total})</button>
      <button type="button" className={btnCls} disabled={count === 0} onClick={() => { setAsk(""); onClear(); }}>✕ Clear all</button>
      <span className="text-muted-foreground" aria-live="polite">{count} of {total} {noun} selected</span>
      {children}
      {ask === "" && onDeleteSelected && <button type="button" className={dangerBtnCls} disabled={count === 0} onClick={() => setAsk("selected")}>🗑 Delete selected ({count})</button>}
      {ask === "" && onDeleteAll && <button type="button" className={dangerBtnCls} disabled={total === 0} onClick={() => setAsk("all")}>🗑 Delete all ({total})</button>}
      {ask !== "" && (
        <>
          <span className="text-red-700 dark:text-red-200">Delete {ask === "all" ? `ALL ${total}` : count} {noun}? This cannot be undone.</span>
          <button type="button" className={dangerBtnCls} onClick={() => { const a = ask; setAsk(""); if (a === "all") onDeleteAll?.(); else onDeleteSelected?.(); }}>Yes, delete</button>
          <button type="button" className={btnCls} onClick={() => setAsk("")}>Cancel</button>
        </>
      )}
    </div>
  );
}

/**
 * Selection toolbar for a table. With `ids` (every row in the table) it is always visible and shows
 * Select all / Clear all / Delete selected / Delete all. Without `ids` it keeps the old behaviour (only shows once rows are selected).
 */
export function SelectionBar({ selection, noun, onDelete, canDelete, extra, ids, upload }: { selection: Selection; noun: string; onDelete: (ids: string[]) => void; canDelete: boolean; extra?: ReactNode; ids?: string[]; upload?: ReactNode }) {
  if (!ids) {
    if (selection.count === 0) return null;
    return <BulkBar noun={noun} total={selection.count} count={selection.count} onSelectAll={() => undefined} onClear={selection.clear} onDeleteSelected={canDelete ? () => onDelete([...selection.selected]) : undefined}>{extra}</BulkBar>;
  }
  return (
    <BulkBar
      noun={noun} total={ids.length} count={ids.filter((i) => selection.has(i)).length} leading={upload}
      onSelectAll={() => { if (!selection.allSelected(ids)) selection.toggleAll(ids); }}
      onClear={selection.clear}
      onDeleteSelected={canDelete ? () => onDelete([...selection.selected]) : undefined}
      onDeleteAll={canDelete ? () => onDelete([...ids]) : undefined}
    >{extra}</BulkBar>
  );
}

/* ------------------------------------------------------------------ */
/* Autosave for a server document with a version number                */
/* ------------------------------------------------------------------ */

export type SaveState = "idle" | "dirty" | "saving" | "saved" | "error";

export interface Autosave<T extends { version: number }> {
  value: T | null;
  /** Apply a change locally and schedule a save. */
  change: (fn: (current: T) => T) => void;
  /** Replace the value with a copy that came from the server (not marked as unsaved). */
  adopt: (next: T | null) => void;
  state: SaveState;
  error: string;
  retry: () => void;
  /** Saves now; resolves true when everything is saved, false when the save failed. */
  flush: () => Promise<boolean>;
  dirty: boolean;
}

interface AutosaveOptions<T> {
  save: (value: T, baseVersion: number) => Promise<{ version: number }>;
  onConflict: () => void;
  delay?: number;
}

export function useAutosave<T extends { version: number }>(opt: AutosaveOptions<T>): Autosave<T> {
  const [value, setValue] = useState<T | null>(null);
  const [state, setState] = useState<SaveState>("idle");
  const [error, setError] = useState("");
  const valueRef = useRef<T | null>(null);
  const dirtyRef = useRef(false);
  const busyRef = useRef(false);
  const failedRef = useRef(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const optRef = useRef(opt);
  optRef.current = opt;
  const waiters = useRef<(() => void)[]>([]);
  const runRef = useRef<() => Promise<void>>(async () => {});

  const settle = () => {
    if (busyRef.current) return;
    if (dirtyRef.current && !failedRef.current) return;
    const list = waiters.current;
    waiters.current = [];
    for (const resolve of list) resolve();
  };

  const schedule = useCallback(() => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => { timer.current = null; void runRef.current(); }, optRef.current.delay ?? 700);
  }, []);

  runRef.current = async () => {
    if (busyRef.current || !dirtyRef.current || valueRef.current === null) return;
    busyRef.current = true;
    dirtyRef.current = false;
    failedRef.current = false;
    setState("saving");
    const sent = valueRef.current;
    try {
      const res = await optRef.current.save(sent, sent.version);
      if (valueRef.current) {
        valueRef.current = { ...valueRef.current, version: res.version };
        setValue(valueRef.current);
      }
      setError("");
      setState(dirtyRef.current ? "dirty" : "saved");
    } catch (err) {
      if (err instanceof ApiError && err.status === 409) {
        dirtyRef.current = false;
        setError(err.message);
        setState("error");
        optRef.current.onConflict();
      } else {
        dirtyRef.current = true;
        failedRef.current = true;
        setError(err instanceof Error ? err.message : "Saving failed.");
        setState("error");
      }
    } finally {
      busyRef.current = false;
      // edits made while this save was in flight are saved right after it, unless the save just failed
      if (dirtyRef.current && !failedRef.current) schedule();
      settle();
    }
  };

  const change = useCallback((fn: (current: T) => T) => {
    if (valueRef.current === null) return;
    valueRef.current = fn(valueRef.current);
    setValue(valueRef.current);
    dirtyRef.current = true;
    failedRef.current = false;
    setState("dirty");
    schedule();
  }, [schedule]);

  const adopt = useCallback((next: T | null) => {
    valueRef.current = next;
    dirtyRef.current = false;
    failedRef.current = false;
    if (timer.current) { clearTimeout(timer.current); timer.current = null; }
    setValue(next);
    setState("idle");
  }, []);

  const retry = useCallback(() => { setError(""); failedRef.current = false; void runRef.current(); }, []);

  const flush = useCallback(() => new Promise<boolean>((resolve) => {
    if (timer.current) { clearTimeout(timer.current); timer.current = null; }
    const done = () => resolve(!dirtyRef.current && !failedRef.current);
    if (!dirtyRef.current && !busyRef.current) { done(); return; }
    waiters.current.push(done);
    void runRef.current();
  }), []);

  useEffect(() => {
    const warn = (e: BeforeUnloadEvent) => { if (dirtyRef.current || busyRef.current) { e.preventDefault(); e.returnValue = ""; } };
    window.addEventListener("beforeunload", warn);
    return () => { window.removeEventListener("beforeunload", warn); if (timer.current) clearTimeout(timer.current); };
  }, []);

  return { value, change, adopt, state, error, retry, flush, dirty: state === "dirty" || state === "saving" };
}

export function SaveBadge({ state, error, onRetry }: { state: SaveState; error: string; onRetry: () => void }) {
  if (state === "saving") return <span className="text-[11px] font-semibold text-amber-700 dark:text-amber-300" role="status">Saving…</span>;
  if (state === "dirty") return <span className="text-[11px] font-semibold text-amber-700 dark:text-amber-300" role="status">Unsaved changes…</span>;
  if (state === "saved") return <span className="text-[11px] font-semibold text-emerald-700 dark:text-emerald-300" role="status">All changes saved</span>;
  if (state === "error") {
    return (
      <span className="inline-flex items-center gap-2 text-[11px] font-semibold text-red-700 dark:text-red-300" role="alert">
        Not saved: {error}
        <button type="button" onClick={onRetry} className="rounded border border-red-500/40 px-1.5 py-0.5 hover:bg-red-500/20">Retry</button>
      </span>
    );
  }
  return null;
}
