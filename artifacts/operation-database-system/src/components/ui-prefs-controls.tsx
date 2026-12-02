import { useState } from "react";
import { readUiPrefs, writeUiPrefs, type UiPrefs } from "@/lib/ui-prefs";

const ACCENTS = [
  { id: "", label: "Emerald (Default)", swatch: "#188b7f" },
  { id: "blue", label: "Telecom Blue", swatch: "#2563eb" },
  { id: "violet", label: "Indigo Violet", swatch: "#7c3aed" },
  { id: "rose", label: "Crimson Rose", swatch: "#e11d48" },
  { id: "amber", label: "Signal Amber", swatch: "#d97706" },
  { id: "slate", label: "Carbon Slate", swatch: "#475569" },
] as const;

export function getStoredSidebarAccent(): string {
  try {
    return localStorage.getItem("ops-sidebar-accent") || "";
  } catch {
    return "";
  }
}

export function applySidebarAccent(accent: string) {
  if (typeof document === "undefined") return;
  try {
    if (accent) localStorage.setItem("ops-sidebar-accent", accent);
    else localStorage.removeItem("ops-sidebar-accent");
  } catch {
    /* ignore */
  }
  if (accent) document.documentElement.dataset.sidebarAccent = accent;
  else delete document.documentElement.dataset.sidebarAccent;
}

export function UiPrefsControls() {
  const [prefs, setPrefs] = useState<UiPrefs>(() => readUiPrefs());
  const [accent, setAccent] = useState<string>(() => getStoredSidebarAccent());

  const update = (patch: Partial<UiPrefs>) => {
    setPrefs(writeUiPrefs(patch));
  };

  const selectAccent = (next: string) => {
    setAccent(next);
    applySidebarAccent(next);
  };

  return (
    <div className="mt-4 space-y-4 rounded-xl border border-border/70 bg-muted/20 p-4 text-xs">
      <div>
        <div className="font-semibold text-foreground">Sidebar accent theme</div>
        <div className="text-muted-foreground mb-2.5">Customize the navigation rail highlight palette.</div>
        <div className="flex flex-wrap gap-2">
          {ACCENTS.map((item) => {
            const active = accent === item.id;
            return (
              <button
                key={item.id || "default"}
                type="button"
                aria-pressed={active}
                onClick={() => selectAccent(item.id)}
                className={`inline-flex items-center gap-2 rounded-xl border px-3 py-1.5 text-xs font-bold transition ${
                  active
                    ? "border-primary bg-primary/10 text-primary ring-1 ring-primary/30"
                    : "border-border bg-background text-foreground hover:bg-muted"
                }`}
              >
                <span
                  aria-hidden
                  className="h-3.5 w-3.5 rounded-full border border-black/15"
                  style={{ background: item.swatch }}
                />
                <span>{item.label}</span>
              </button>
            );
          })}
        </div>
      </div>
      <div className="flex items-center justify-between gap-3 border-t border-border/60 pt-3">
        <div>
          <div className="font-semibold text-foreground">Text scale</div>
          <div className="text-muted-foreground">Adjust overall readability across tables and tickets.</div>
        </div>
        <select
          aria-label="Text scale"
          value={prefs.fontScale}
          onChange={(e) => update({ fontScale: e.target.value as UiPrefs["fontScale"] })}
          className="rounded-lg border border-input bg-background px-2.5 py-1.5 text-xs text-foreground"
        >
          <option value="compact">Compact (13px)</option>
          <option value="normal">Standard (14px)</option>
          <option value="comfortable">Comfortable (15px)</option>
        </select>
      </div>
      <label className="flex items-center justify-between gap-3 cursor-pointer">
        <span>
          <span className="font-semibold text-foreground block">High contrast</span>
          <span className="text-muted-foreground">Strengthen borders and text separation for brightly lit NOC screens.</span>
        </span>
        <input
          type="checkbox"
          checked={prefs.highContrast}
          onChange={(e) => update({ highContrast: e.target.checked })}
        />
      </label>
      <label className="flex items-center justify-between gap-3 cursor-pointer">
        <span>
          <span className="font-semibold text-foreground block">Reduced motion</span>
          <span className="text-muted-foreground">Minimize drawer and modal animations.</span>
        </span>
        <input
          type="checkbox"
          checked={prefs.reducedMotion}
          onChange={(e) => update({ reducedMotion: e.target.checked })}
        />
      </label>
      <label className="flex items-center justify-between gap-3 cursor-pointer">
        <span>
          <span className="font-semibold text-foreground block">Tabular numerals</span>
          <span className="text-muted-foreground">Keep SLA timers, ticket IDs, and CDR rates aligned.</span>
        </span>
        <input
          type="checkbox"
          checked={prefs.tabularNums}
          onChange={(e) => update({ tabularNums: e.target.checked })}
        />
      </label>
    </div>
  );
}
