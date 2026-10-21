// @ts-nocheck -- tiny shared controls, same loose typing as toolbar-bits.tsx
// NEW FILE. Reusable page tools: Hide/Show sections, Select all / Clear / Delete selected,
// Saved views (so users never re-type filters) and CSV export. Nothing existing is changed by this file.
import { downloadStyledObjects } from "@/lib/styled-export";
import { useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
import { Bookmark, ChevronDown, ChevronUp, Download, Eye, EyeOff, Trash2, X } from "lucide-react";
import { toolbarButtonClass } from "@/components/toolbar-bits";

const store = {
  get(key: string): string | null {
    try { return localStorage.getItem(key); } catch { return null; }
  },
  set(key: string, value: string) {
    try { localStorage.setItem(key, value); } catch { /* storage unavailable */ }
  },
};

/* ------------------------------------------------------------------ */
/* 1. Hide / Show for long sections. The choice is remembered per page. */
/* ------------------------------------------------------------------ */
/** Remembered open/closed state for one section of the current page. */
export function useHidden(id: string, defaultOpen = true) {
  const key = `dt-hide:${typeof window !== "undefined" ? window.location.pathname : ""}:${id}`;
  const [open, setOpen] = useState(() => {
    const v = store.get(key);
    return v === null ? defaultOpen : v === "1";
  });
  const flip = () => setOpen((o) => { store.set(key, o ? "0" : "1"); return !o; });
  return { open, flip };
}

/** Same box as the page's own cards, plus a Hide/Show button next to the title. */
export function Panel({ id, title, className, children }: { id: string; title: ReactNode; className: string; children: ReactNode }) {
  const { open, flip } = useHidden(id);
  return (
    <section className={className}>
      <div className="mb-2 flex items-center justify-between gap-2">
        <h2 className="flex items-center gap-1.5 text-sm font-black">{title}</h2>
        <button type="button" className="rounded-lg border border-border px-2 py-1 text-[10px] font-extrabold hover:bg-muted" onClick={flip} aria-expanded={open}>{open ? "Hide" : "Show"}</button>
      </div>
      {open && children}
    </section>
  );
}

export function HideShow({
  id,
  title,
  children,
  defaultOpen = true,
  actions,
  className = "rounded-xl border border-border bg-card",
}: {
  id: string;
  title: ReactNode;
  children: ReactNode;
  defaultOpen?: boolean;
  actions?: ReactNode;
  className?: string;
}) {
  const key = `dt-hide:${typeof window !== "undefined" ? window.location.pathname : ""}:${id}`;
  const [open, setOpen] = useState(() => {
    const v = store.get(key);
    return v === null ? defaultOpen : v === "1";
  });
  const flip = () => {
    setOpen((o) => {
      store.set(key, o ? "0" : "1");
      return !o;
    });
  };
  return (
    <section className={className} aria-label={typeof title === "string" ? title : id}>
      <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5">
        <h2 className="text-sm font-extrabold">{title}</h2>
        <div className="flex items-center gap-2">
          {open && actions}
          <button type="button" className={toolbarButtonClass} onClick={flip} aria-expanded={open}>
            {open ? <EyeOff size={12} /> : <Eye size={12} />} {open ? "Hide" : "Show"}
            {open ? <ChevronUp size={12} /> : <ChevronDown size={12} />}
          </button>
        </div>
      </div>
      {open && <div className="border-t border-border">{children}</div>}
    </section>
  );
}

/* ------------------------------------------------------------------ */
/* 2. Selection: Select all / Clear / Delete selected                  */
/* ------------------------------------------------------------------ */
export function useBulkSelect(ids: Array<string | number>) {
  const [selected, setSelected] = useState<Set<string | number>>(() => new Set());
  const idKey = ids.join("|");
  // Forget ids that are no longer on screen (after a delete or a filter change).
  useEffect(() => {
    setSelected((prev) => {
      const live = new Set(ids);
      const next = new Set([...prev].filter((x) => live.has(x)));
      return next.size === prev.size ? prev : next;
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [idKey]);
  const toggle = useCallback((id: string | number) => {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id); else next.add(id);
      return next;
    });
  }, []);
  const selectAll = useCallback(() => setSelected(new Set(ids)), [idKey]); // eslint-disable-line react-hooks/exhaustive-deps
  const clear = useCallback(() => setSelected(new Set()), []);
  return {
    selected,
    count: selected.size,
    has: (id: string | number) => selected.has(id),
    toggle,
    selectAll,
    clear,
    allSelected: ids.length > 0 && selected.size === ids.length,
    ids: [...selected],
  };
}

/** Bar with Select all, Clear, optional Export and Delete selected (must type DELETE). */
export function BulkBar({
  sel,
  total,
  onDelete,
  onExport,
  busy = false,
  noun = "items",
  canDelete = true,
}: {
  sel: ReturnType<typeof useBulkSelect>;
  total: number;
  onDelete?: (ids: Array<string | number>) => void | Promise<void>;
  onExport?: (ids: Array<string | number>) => void;
  busy?: boolean;
  noun?: string;
  canDelete?: boolean;
}) {
  const [confirming, setConfirming] = useState(false);
  const [typed, setTyped] = useState("");
  if (!total) return null;
  return (
    <div className="flex flex-wrap items-center gap-2 border-b border-border bg-muted/30 px-4 py-2 text-xs">
      <button type="button" className={toolbarButtonClass} onClick={sel.allSelected ? sel.clear : sel.selectAll}>
        {sel.allSelected ? "Unselect all" : `Select all (${total})`}
      </button>
      <button type="button" className={toolbarButtonClass} onClick={() => { sel.clear(); setConfirming(false); setTyped(""); }} disabled={!sel.count}>
        <X size={12} /> Clear selection
      </button>
      {onExport && (
        <button type="button" className={toolbarButtonClass} onClick={() => onExport(sel.count ? sel.ids : [])}>
          <Download size={12} /> Export {sel.count ? "selected" : "all"}
        </button>
      )}
      {onDelete && canDelete && (
        <button type="button" className={toolbarButtonClass} disabled={!sel.count || busy} onClick={() => setConfirming(true)}>
          <Trash2 size={12} /> Delete selected{sel.count ? ` (${sel.count})` : ""}
        </button>
      )}
      <span className="text-[11px] text-muted-foreground">{sel.count ? `${sel.count} of ${total} ${noun} selected` : `${total} ${noun}`}</span>
      {confirming && sel.count > 0 && (
        <span className="flex flex-wrap items-center gap-2">
          <input
            className="w-28 rounded-lg border border-border bg-background px-2 py-1 text-xs"
            aria-label="Type DELETE to confirm"
            placeholder="Type DELETE"
            value={typed}
            onChange={(e) => setTyped(e.target.value)}
          />
          <button
            type="button"
            className={toolbarButtonClass}
            disabled={busy || typed.trim() !== "DELETE"}
            onClick={async () => { await onDelete?.(sel.ids); setConfirming(false); setTyped(""); sel.clear(); }}
          >
            Yes, delete {sel.count}
          </button>
          <button type="button" className="text-[11px] underline" onClick={() => { setConfirming(false); setTyped(""); }}>Cancel</button>
        </span>
      )}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* 3. Saved views: save the current filters under a name, apply later. */
/* ------------------------------------------------------------------ */
type SavedView = { name: string; value: any };

export function useSavedViews(storageKey: string) {
  const key = `dt-views:${storageKey}`;
  const [views, setViews] = useState<SavedView[]>(() => {
    try {
      const raw = JSON.parse(store.get(key) || "[]");
      return Array.isArray(raw) ? raw.filter((v) => v && typeof v.name === "string").slice(0, 12) : [];
    } catch { return []; }
  });
  const persist = (next: SavedView[]) => { setViews(next); store.set(key, JSON.stringify(next)); };
  return {
    views,
    save: (name: string, value: any) => {
      const n = name.trim();
      if (!n) return;
      persist([{ name: n, value }, ...views.filter((v) => v.name !== n)].slice(0, 12));
    },
    remove: (name: string) => persist(views.filter((v) => v.name !== name)),
  };
}

export function SavedViewsBar({
  api,
  current,
  onApply,
  onClear,
  hasFilters,
}: {
  api: ReturnType<typeof useSavedViews>;
  current: any;
  onApply: (value: any) => void;
  onClear?: () => void;
  hasFilters?: boolean;
}) {
  const [name, setName] = useState("");
  const [saving, setSaving] = useState(false);
  return (
    <div className="flex flex-wrap items-center gap-2 px-4 py-2 text-xs">
      <Bookmark size={12} className="text-muted-foreground" />
      {api.views.length === 0 && <span className="text-[11px] text-muted-foreground">No saved views yet</span>}
      {api.views.map((v) => (
        <span key={v.name} className="inline-flex items-center overflow-hidden rounded-full border border-border">
          <button type="button" className="px-2.5 py-1 text-[11px] font-bold hover:bg-muted" onClick={() => onApply(v.value)}>{v.name}</button>
          <button type="button" className="border-l border-border px-1.5 py-1 hover:bg-muted" aria-label={`Remove saved view ${v.name}`} onClick={() => api.remove(v.name)}><X size={10} /></button>
        </span>
      ))}
      {saving ? (
        <span className="inline-flex items-center gap-1.5">
          <input className="w-32 rounded-lg border border-border bg-background px-2 py-1 text-xs" placeholder="View name" value={name} onChange={(e) => setName(e.target.value)} autoFocus />
          <button type="button" className={toolbarButtonClass} disabled={!name.trim()} onClick={() => { api.save(name, current); setName(""); setSaving(false); }}>Save</button>
          <button type="button" className="text-[11px] underline" onClick={() => setSaving(false)}>Cancel</button>
        </span>
      ) : (
        <button type="button" className={toolbarButtonClass} onClick={() => setSaving(true)}><Bookmark size={12} /> Save this view</button>
      )}
      {onClear && hasFilters && <button type="button" className="text-[11px] underline" onClick={onClear}>Clear filters</button>}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* 4. Spreadsheet export (styled Excel file).                          */
/* ------------------------------------------------------------------ */
export function downloadCsv(filename: string, rows: Array<Record<string, any>>) {
  if (!rows.length) return;
  // Every spreadsheet download uses the same styled Excel layout (see lib/styled-export.ts).
  const title = filename.replace(/\.(csv|xlsx)$/i, "").replace(/[-_]+/g, " ").replace(/^./, (c) => c.toUpperCase());
  downloadStyledObjects(filename, rows, title);
}

/** Keeps a text draft in the browser so nothing typed is lost on refresh; call clear() after a successful save. */
export function useDraft(key: string, initial = "") {
  const k = `dt-draft:${key}`;
  const [value, setValue] = useState(() => store.get(k) ?? initial);
  useEffect(() => { store.set(k, value); }, [k, value]);
  const clear = useCallback(() => { setValue(initial); try { localStorage.removeItem(k); } catch { /* ignore */ } }, [k, initial]);
  return { value, setValue, clear, restored: useMemo(() => Boolean(store.get(k)), []) }; // eslint-disable-line react-hooks/exhaustive-deps
}

/* ------------------------------------------------------------------ */
/* 5. Ascending / descending sort for any table (click a header).      */
/* ------------------------------------------------------------------ */
export function useSort<T>(
  rows: T[],
  getters: Record<string, (r: T) => string | number | null | undefined>,
  initial: { key: string; dir: "asc" | "desc" },
) {
  const [sort, setSort] = useState(initial);
  const sorted = useMemo(() => {
    const get = getters[sort.key];
    if (!get) return rows;
    const empty = (v: any) => v == null || v === "";
    return [...rows].sort((a, b) => {
      const x = get(a), y = get(b);
      if (empty(x) && empty(y)) return 0;
      if (empty(x)) return 1; // empty values always last, in both directions
      if (empty(y)) return -1;
      const c = typeof x === "number" && typeof y === "number" ? x - y : String(x).localeCompare(String(y), undefined, { numeric: true, sensitivity: "base" });
      return sort.dir === "asc" ? c : -c;
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rows, sort]);
  const toggle = (key: string) => setSort((s) => (s.key === key ? { key, dir: s.dir === "asc" ? "desc" : "asc" } : { key, dir: "asc" }));
  return { sorted, sort, toggle };
}

export function SortTh({ api, k, children, className = "" }: { api: ReturnType<typeof useSort>; k: string; children: ReactNode; className?: string }) {
  const active = api.sort.key === k;
  return (
    <th className={className} aria-sort={active ? (api.sort.dir === "asc" ? "ascending" : "descending") : "none"}>
      <button type="button" className="inline-flex items-center gap-1 font-[inherit] uppercase tracking-[inherit]" onClick={() => api.toggle(k)} title="Click to sort; click again to reverse">
        {children}
        <span className={active ? "" : "opacity-30"} aria-hidden="true">{active ? (api.sort.dir === "asc" ? "▲" : "▼") : "↕"}</span>
      </button>
    </th>
  );
}

export const PRIORITY_RANK: Record<string, number> = { urgent: 4, high: 3, medium: 2, low: 1 };
