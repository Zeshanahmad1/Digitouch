import { useMemo, useState, type ReactNode } from "react";
import { ArrowDown, ArrowUp, ArrowUpDown, ChevronDown, ChevronRight, Download, Eye, EyeOff, Trash2 } from "lucide-react";

export const PRIORITY_RANK: Record<string, number> = {
  urgent: 4,
  critical: 4,
  high: 3,
  medium: 2,
  normal: 2,
  low: 1,
};

export function downloadCsv(filename: string, rows: Record<string, unknown>[]) {
  if (!rows.length) return;
  const keys = Array.from(new Set(rows.flatMap((r) => Object.keys(r))));
  const esc = (v: unknown) => `"${String(v ?? "").replace(/"/g, '""')}"`;
  const csv = [keys.join(","), ...rows.map((r) => keys.map((k) => esc(r[k])).join(","))].join("\n");
  const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename.endsWith(".csv") ? filename : `${filename}.csv`;
  a.click();
  URL.revokeObjectURL(url);
}

export function Panel({
  id: _id,
  title,
  defaultOpen = true,
  className = "",
  children,
}: {
  id?: string;
  title?: ReactNode;
  defaultOpen?: boolean;
  className?: string;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(defaultOpen);
  return (
    <section className={`rounded-xl border border-border bg-card ${className}`}>
      {title && (
        <button
          type="button"
          onClick={() => setOpen((o) => !o)}
          className="flex w-full items-center justify-between border-b border-border/60 px-4 py-3 text-left text-xs font-extrabold text-foreground"
        >
          <span className="flex items-center gap-2">{title}</span>
          {open ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
        </button>
      )}
      {open && <div className="p-4">{children}</div>}
    </section>
  );
}

export function HideShow({
  id: _id,
  title,
  defaultOpen = true,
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
    <section className={className}>
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        className="flex w-full items-center justify-between px-4 py-2.5 text-left text-xs font-bold text-foreground"
      >
        <span>{title}</span>
        <span className="inline-flex items-center gap-1 text-[11px] text-muted-foreground">
          {open ? <EyeOff size={12} /> : <Eye size={12} />}
          {open ? "Hide" : "Show"}
        </span>
      </button>
      {open && children}
    </section>
  );
}

export function useHidden(key: string, defaultHidden = false) {
  const storageKey = `ops-hidden-${key}`;
  const [hidden, setHidden] = useState<boolean>(() => {
    try {
      const v = localStorage.getItem(storageKey);
      return v == null ? defaultHidden : v === "1";
    } catch {
      return defaultHidden;
    }
  });
  const toggle = () =>
    setHidden((h) => {
      const next = !h;
      try {
        localStorage.setItem(storageKey, next ? "1" : "0");
      } catch {
        // ignore
      }
      return next;
    });
  return { hidden, setHidden, toggle, open: !hidden, flip: toggle };
}

export function useSort<T>(
  rows: T[],
  getters: Record<string, (row: T) => string | number | null | undefined>,
  initial?: { key: string; dir: "asc" | "desc" },
) {
  const [sort, setSort] = useState<{ key: string; dir: "asc" | "desc" }>(
    initial ?? { key: Object.keys(getters)[0] || "", dir: "asc" },
  );

  const toggle = (key: string) => {
    setSort((prev) =>
      prev.key === key
        ? { key, dir: prev.dir === "asc" ? "desc" : "asc" }
        : { key, dir: "asc" },
    );
  };

  const sorted = useMemo(() => {
    const fn = getters[sort.key];
    if (!fn) return rows;
    const mul = sort.dir === "asc" ? 1 : -1;
    return [...rows].sort((a, b) => {
      const va = fn(a);
      const vb = fn(b);
      if (va == null && vb == null) return 0;
      if (va == null) return 1;
      if (vb == null) return -1;
      if (typeof va === "number" && typeof vb === "number") return (va - vb) * mul;
      return String(va).localeCompare(String(vb)) * mul;
    });
  }, [rows, sort, getters]);

  return { sort, toggle, sorted };
}

export function SortTh({
  api,
  k,
  className = "",
  children,
}: {
  api: { sort: { key: string; dir: "asc" | "desc" }; toggle: (k: string) => void };
  k: string;
  className?: string;
  children: ReactNode;
}) {
  const active = api.sort.key === k;
  return (
    <th className={className}>
      <button
        type="button"
        onClick={() => api.toggle(k)}
        className="inline-flex items-center gap-1 font-bold hover:text-foreground"
      >
        <span>{children}</span>
        {active ? (
          api.sort.dir === "asc" ? <ArrowUp size={11} /> : <ArrowDown size={11} />
        ) : (
          <ArrowUpDown size={11} className="opacity-40" />
        )}
      </button>
    </th>
  );
}

export function useBulkSelect(ids: Array<number | string>) {
  const [selected, setSelected] = useState<Array<number | string>>([]);
  const idSet = useMemo(() => new Set(ids), [ids]);
  const cleanSelected = useMemo(() => selected.filter((id) => idSet.has(id)), [selected, idSet]);

  const toggle = (id: number | string) =>
    setSelected((s) => (s.includes(id) ? s.filter((x) => x !== id) : [...s, id]));
  const toggleAll = () =>
    setSelected((s) => (s.length === ids.length && ids.length > 0 ? [] : [...ids]));
  const clear = () => setSelected([]);
  const has = (id: number | string) => cleanSelected.includes(id);

  return { selected: cleanSelected, ids: cleanSelected, toggle, toggleAll, clear, has };
}

export function BulkBar({
  sel,
  total,
  noun = "items",
  busy = false,
  onDelete,
  onExport,
}: {
  sel: { selected: Array<any>; clear: () => void; toggleAll?: () => void };
  total?: number;
  noun?: string;
  busy?: boolean;
  onDelete?: (ids: any[]) => void;
  onExport?: (ids: any[]) => void;
}) {
  const count = sel.selected.length;
  if (!count && !onExport) return null;
  return (
    <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border bg-muted/20 px-4 py-2 text-xs">
      <div className="flex items-center gap-2 text-muted-foreground">
        {count > 0 ? (
          <>
            <strong className="text-foreground">{count}</strong> {noun} selected
            <button type="button" onClick={sel.clear} className="underline">
              Clear
            </button>
          </>
        ) : (
          <span>{total ?? 0} {noun}</span>
        )}
      </div>
      <div className="flex items-center gap-2">
        {onExport && (
          <button
            type="button"
            onClick={() => onExport(sel.selected)}
            className="inline-flex items-center gap-1 rounded-lg border border-border bg-card px-2.5 py-1 font-semibold hover:bg-muted"
          >
            <Download size={12} /> Export CSV
          </button>
        )}
        {count > 0 && onDelete && (
          <button
            type="button"
            disabled={busy}
            onClick={() => onDelete(sel.selected)}
            className="inline-flex items-center gap-1 rounded-lg border border-destructive/40 bg-destructive/10 px-2.5 py-1 font-semibold text-destructive hover:bg-destructive/20 disabled:opacity-50"
          >
            <Trash2 size={12} /> Delete ({count})
          </button>
        )}
      </div>
    </div>
  );
}

export function useSavedViews(scope: string) {
  const key = `ops-saved-views-${scope}`;
  const [views, setViews] = useState<Array<{ id: string; name: string; data: any }>>(() => {
    try {
      return JSON.parse(localStorage.getItem(key) || "[]");
    } catch {
      return [];
    }
  });

  const save = (name: string, data: any) => {
    const next = [...views, { id: String(Date.now()), name, data }];
    setViews(next);
    try {
      localStorage.setItem(key, JSON.stringify(next));
    } catch {
      // ignore
    }
  };

  const remove = (id: string) => {
    const next = views.filter((v) => v.id !== id);
    setViews(next);
    try {
      localStorage.setItem(key, JSON.stringify(next));
    } catch {
      // ignore
    }
  };

  return { views, save, remove };
}

export function SavedViewsBar({
  api,
  current,
  onApply,
  hasFilters,
  onClear,
}: {
  api: { views: Array<{ id: string; name: string; data: any }>; save: (name: string, data: any) => void; remove: (id: string) => void };
  current: any;
  onApply: (data: any) => void;
  hasFilters?: boolean;
  onClear?: () => void;
}) {
  const [adding, setAdding] = useState(false);
  const [name, setName] = useState("");
  return (
    <div className="flex flex-wrap items-center gap-2 border-b border-border/60 px-4 py-2 text-[11px]">
      <span className="font-semibold text-muted-foreground">Views:</span>
      {api.views.map((v) => (
        <span key={v.id} className="inline-flex items-center gap-1 rounded-full border border-border bg-background px-2.5 py-0.5">
          <button type="button" onClick={() => onApply(v.data)} className="font-semibold text-foreground hover:text-primary">
            {v.name}
          </button>
          <button type="button" onClick={() => api.remove(v.id)} className="text-muted-foreground hover:text-destructive">
            ×
          </button>
        </span>
      ))}
      {adding ? (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (name.trim()) {
              api.save(name.trim(), current);
              setName("");
              setAdding(false);
            }
          }}
          className="inline-flex items-center gap-1"
        >
          <input
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="View name…"
            className="rounded border border-input bg-background px-2 py-0.5 text-[11px]"
          />
          <button type="submit" className="rounded bg-primary px-2 py-0.5 font-bold text-primary-foreground">
            Save
          </button>
          <button type="button" onClick={() => setAdding(false)} className="text-muted-foreground">
            Cancel
          </button>
        </form>
      ) : (
        <button type="button" onClick={() => setAdding(true)} className="text-primary font-semibold hover:underline">
          + Save current view
        </button>
      )}
      {hasFilters && onClear && (
        <button type="button" onClick={onClear} className="ml-auto text-muted-foreground underline">
          Reset filters
        </button>
      )}
    </div>
  );
}
