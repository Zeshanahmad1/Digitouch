/** Small shared pieces for the Billing & Routing page: styles, pill, field, selection hook and the autosave hook. */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { ReactNode } from "react";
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

/** "N selected · Delete selected" bar with an inline confirmation (no browser pop-up). */
export function SelectionBar({ selection, noun, onDelete, canDelete, extra }: { selection: Selection; noun: string; onDelete: () => void; canDelete: boolean; extra?: ReactNode }) {
  const [confirming, setConfirming] = useState(false);
  useEffect(() => { if (selection.count === 0) setConfirming(false); }, [selection.count]);
  if (selection.count === 0) return null;
  return (
    <div role="region" aria-label={`${noun} selection`} className="flex flex-wrap items-center gap-2 rounded-lg border border-primary/40 bg-primary/10 px-3 py-2 text-xs font-semibold text-foreground">
      <span>{selection.count} {noun} selected</span>
      <button type="button" className={btnCls} onClick={selection.clear}>Clear</button>
      {extra}
      {canDelete && !confirming && <button type="button" className={dangerBtnCls} onClick={() => setConfirming(true)}>Delete selected ({selection.count})</button>}
      {canDelete && confirming && (
        <>
          <span className="text-red-700 dark:text-red-200">Delete {selection.count} {noun}? This cannot be undone.</span>
          <button type="button" className={dangerBtnCls} onClick={() => { setConfirming(false); onDelete(); }}>Yes, delete</button>
          <button type="button" className={btnCls} onClick={() => setConfirming(false)}>Cancel</button>
        </>
      )}
    </div>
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
