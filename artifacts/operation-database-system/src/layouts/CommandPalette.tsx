import { useEffect, useState, type ComponentType } from "react";
import { Command, CornerDownLeft, Moon, Search, Sparkles, Sun, X } from "lucide-react";
import { apiFetch } from "@/lib/api-fetch";
import { matchesNav } from "@/lib/nav-structure";
import { flattenResults, moveIndex, targetAt } from "@/lib/search-nav";

export type NavItemMeta = {
  href: string;
  label: string;
  icon: ComponentType<{ size?: number; className?: string; "aria-hidden"?: boolean }>;
};

export type SearchGroup = {
  kind: string;
  label: string;
  items: Array<{ id: number; title: string; subtitle: string; href: string }>;
};

type QuickAction = {
  id: string;
  label: string;
  hint: string;
  run: () => void;
};

export function CommandPalette({
  open,
  onClose,
  allowedItems,
  recentPages,
  theme,
  onToggleTheme,
  onNavigate,
}: {
  open: boolean;
  onClose: () => void;
  allowedItems: NavItemMeta[];
  recentPages: string[];
  theme: "light" | "dark";
  onToggleTheme: () => void;
  onNavigate: (href: string) => void;
}) {
  const [query, setQuery] = useState("");
  const [selectedIndex, setSelectedIndex] = useState(0);
  const [searchGroups, setSearchGroups] = useState<SearchGroup[]>([]);
  const [searching, setSearching] = useState(false);
  const [searchFailed, setSearchFailed] = useState(false);

  useEffect(() => {
    if (!open) {
      setQuery("");
      setSelectedIndex(0);
      setSearchGroups([]);
      setSearching(false);
      setSearchFailed(false);
    }
  }, [open]);

  useEffect(() => {
    const term = query.trim();
    if (!open || term.length < 2) {
      setSearchGroups([]);
      setSearching(false);
      setSearchFailed(false);
      return;
    }
    let cancelled = false;
    setSearching(true);
    const timer = window.setTimeout(() => {
      apiFetch<{ groups: SearchGroup[] }>(`/v1/search?q=${encodeURIComponent(term)}`)
        .then((r) => {
          if (!cancelled) {
            setSearchGroups(r.groups ?? []);
            setSearchFailed(false);
          }
        })
        .catch(() => {
          if (!cancelled) {
            setSearchGroups([]);
            setSearchFailed(true);
          }
        })
        .finally(() => {
          if (!cancelled) setSearching(false);
        });
    }, 220);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [query, open]);

  if (!open) return null;

  const recentRank = (href: string) => {
    const i = recentPages.indexOf(href);
    return i < 0 ? 99 : i;
  };

  const quickItems = allowedItems
    .filter((item) => matchesNav(item.label, item.href, query))
    .sort((a, b) => (query.trim() ? 0 : recentRank(a.href) - recentRank(b.href)))
    .slice(0, 12);

  const actions: QuickAction[] = [
    {
      id: "theme",
      label: `Switch to ${theme === "dark" ? "Light" : "Dark"} Theme`,
      hint: "Appearance",
      run: () => {
        onToggleTheme();
        onClose();
      },
    },
    ...(allowedItems.some((i) => i.href === "/tickets")
      ? [{ id: "new-ticket", label: "Open Ticket Command Center", hint: "Support", run: () => onNavigate("/tickets") }]
      : []),
    ...(allowedItems.some((i) => i.href === "/live-support")
      ? [{ id: "live-support", label: "Open Live Support Desk", hint: "Queue", run: () => onNavigate("/live-support") }]
      : []),
    ...(allowedItems.some((i) => i.href === "/messaging-assurance")
      ? [{ id: "assurance", label: "Run Messaging Assurance Test", hint: "Telco", run: () => onNavigate("/messaging-assurance") }]
      : []),
  ].filter((a) => !query.trim() || a.label.toLowerCase().includes(query.trim().toLowerCase()));

  const recordItems = flattenResults(searchGroups);
  const totalRows = quickItems.length + recordItems.length + (query.trim() ? 0 : actions.length);

  const handleEnter = () => {
    if (!query.trim() && selectedIndex >= quickItems.length + recordItems.length) {
      const actionIdx = selectedIndex - (quickItems.length + recordItems.length);
      const act = actions[actionIdx];
      if (act) {
        act.run();
        return;
      }
    }
    const to = targetAt(selectedIndex, quickItems, recordItems);
    if (to) {
      onNavigate(to);
      return;
    }
    if (quickItems[0]) onNavigate(quickItems[0].href);
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Global command palette"
      className="fixed inset-0 z-[100] flex items-start justify-center bg-black/50 backdrop-blur-[2px] p-4 pt-[12vh]"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div className="w-full max-w-xl overflow-hidden rounded-xl border border-border bg-card shadow-2xl">
        <div className="flex items-center gap-2.5 border-b border-border px-3.5 py-2.5">
          <Search className="size-4 text-muted-foreground shrink-0" />
          <input
            autoFocus
            aria-label="Jump to a page or search records"
            value={query}
            onChange={(event) => {
              setQuery(event.target.value);
              setSelectedIndex(0);
            }}
            onKeyDown={(event) => {
              if (event.key === "Escape") onClose();
              else if (event.key === "ArrowDown") {
                event.preventDefault();
                setSelectedIndex((i) => moveIndex(i, 1, Math.max(1, totalRows)));
              } else if (event.key === "ArrowUp") {
                event.preventDefault();
                setSelectedIndex((i) => moveIndex(i, -1, Math.max(1, totalRows)));
              } else if (event.key === "Enter") {
                event.preventDefault();
                handleEnter();
              }
            }}
            placeholder="Jump to workspace, ticket ref, alarm, customer, or action…"
            className="h-8 flex-1 border-0 bg-transparent text-sm text-foreground placeholder:text-muted-foreground outline-none focus-visible:outline-none"
          />
          <button
            type="button"
            onClick={onClose}
            aria-label="Close search"
            className="grid size-7 place-items-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground"
          >
            <X className="size-4" />
          </button>
        </div>

        <div className="max-h-[60vh] overflow-y-auto divide-y divide-border">
          {/* Pages */}
          <div className="p-1.5">
            <div className="px-2.5 py-1 text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
              Workspace Pages
            </div>
            <ul role="listbox">
              {quickItems.length === 0 && !searching && searchGroups.length === 0 && (
                <li className="px-3 py-5 text-center text-xs text-muted-foreground">
                  {query.trim().length >= 2
                    ? searchFailed
                      ? "Live record search is currently unavailable."
                      : "No matching pages or records."
                    : "No matching pages."}
                </li>
              )}
              {quickItems.map((item, index) => {
                const isSelected = index === selectedIndex;
                return (
                  <li key={item.href} role="option" aria-selected={isSelected}>
                    <button
                      type="button"
                      onClick={() => onNavigate(item.href)}
                      onMouseEnter={() => setSelectedIndex(index)}
                      className={`flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-left text-xs font-semibold transition-colors ${
                        isSelected ? "bg-primary/12 text-primary" : "text-foreground hover:bg-muted/60"
                      }`}
                    >
                      <item.icon size={14} aria-hidden />
                      <span className="truncate">{item.label}</span>
                      {!query.trim() && recentPages.includes(item.href) && (
                        <span className="ml-auto rounded border border-border bg-muted/50 px-1.5 py-0.5 text-[10px] font-medium text-muted-foreground">
                          Recent
                        </span>
                      )}
                    </button>
                  </li>
                );
              })}
            </ul>
          </div>

          {/* Live cross-module record results */}
          {query.trim().length >= 2 && (
            <div className="p-1.5" aria-label="Record results" aria-live="polite">
              <div className="flex items-center justify-between px-2.5 py-1 text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
                <span>Live Records</span>
                {searching && <span className="text-primary">Searching…</span>}
              </div>
              {recordItems.map((item, n) => {
                const rowIdx = quickItems.length + n;
                const isSelected = rowIdx === selectedIndex;
                return (
                  <div key={`${item.kind}-${item.id}`}>
                    {item.first && (
                      <p className="px-2.5 pb-1 pt-2 text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
                        {item.label}
                      </p>
                    )}
                    <button
                      type="button"
                      role="option"
                      aria-selected={isSelected}
                      onClick={() => onNavigate(item.href)}
                      onMouseEnter={() => setSelectedIndex(rowIdx)}
                      className={`flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-left text-xs transition-colors ${
                        isSelected ? "bg-primary/12 text-primary" : "hover:bg-muted/60"
                      }`}
                    >
                      <span className="rounded border border-border bg-muted/60 px-1.5 py-0.5 font-mono text-[10px] font-semibold uppercase text-muted-foreground">
                        {item.kind}
                      </span>
                      <span className="min-w-0 flex-1">
                        <strong className="block truncate font-semibold text-foreground">{item.title}</strong>
                        {item.subtitle && <span className="block truncate text-[11px] text-muted-foreground">{item.subtitle}</span>}
                      </span>
                    </button>
                  </div>
                );
              })}
            </div>
          )}

          {/* Quick actions */}
          {!query.trim() && actions.length > 0 && (
            <div className="p-1.5">
              <div className="px-2.5 py-1 text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
                Quick Actions
              </div>
              {actions.map((act, idx) => {
                const rowIdx = quickItems.length + recordItems.length + idx;
                const isSelected = rowIdx === selectedIndex;
                return (
                  <button
                    key={act.id}
                    type="button"
                    onClick={act.run}
                    onMouseEnter={() => setSelectedIndex(rowIdx)}
                    className={`flex w-full items-center justify-between gap-2 rounded-lg px-3 py-2 text-left text-xs font-semibold transition-colors ${
                      isSelected ? "bg-primary/12 text-primary" : "text-foreground hover:bg-muted/60"
                    }`}
                  >
                    <span className="inline-flex items-center gap-2">
                      {act.id === "theme" ? (
                        theme === "dark" ? <Sun className="size-3.5" /> : <Moon className="size-3.5" />
                      ) : (
                        <Sparkles className="size-3.5 text-primary" />
                      )}
                      {act.label}
                    </span>
                    <span className="text-[10px] font-medium text-muted-foreground">{act.hint}</span>
                  </button>
                );
              })}
            </div>
          )}
        </div>

        <footer className="flex items-center justify-between border-t border-border bg-muted/30 px-3.5 py-2 text-[10.5px] text-muted-foreground">
          <span className="inline-flex items-center gap-1">
            <Command className="size-3" />K to toggle · ↑↓ to navigate
          </span>
          <span className="inline-flex items-center gap-1">
            <CornerDownLeft className="size-3" /> Enter to open · Esc to close
          </span>
        </footer>
      </div>
    </div>
  );
}
