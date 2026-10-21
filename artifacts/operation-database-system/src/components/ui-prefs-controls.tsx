import { useState } from "react";
import { ACCENT_SWATCH, FONT_SCALES, SIDEBAR_ACCENTS, applyUiPrefs, readUiPrefs, saveUiPrefs, type FontScale, type SidebarAccent, type UiPrefs } from "@/lib/ui-prefs";

const FONT_LABEL: Record<FontScale, string> = { small: "Small", medium: "Medium", large: "Large" };
const ACCENT_LABEL: Record<SidebarAccent, string> = { teal: "Teal (default)", blue: "Blue", violet: "Violet", rose: "Rose", amber: "Amber", slate: "Slate" };

/** Text size and sidebar accent colour. Applied at once and remembered in this browser. */
export function UiPrefsControls() {
  const [prefs, setPrefs] = useState<UiPrefs>(() => readUiPrefs());
  const change = (next: UiPrefs) => {
    setPrefs(next);
    applyUiPrefs(next);
    saveUiPrefs(next);
  };
  return (
    <div className="mt-5 grid gap-5" aria-label="Text size and sidebar colour">
      <div>
        <p className="text-sm font-extrabold">Text size</p>
        <p className="mt-1 text-xs text-muted-foreground">Makes text and controls across the app smaller or larger.</p>
        <div role="radiogroup" aria-label="Text size" className="mt-3 flex flex-wrap gap-2">
          {FONT_SCALES.map((value) => (
            <button
              key={value}
              type="button"
              role="radio"
              aria-checked={prefs.fontScale === value}
              onClick={() => change({ ...prefs, fontScale: value })}
              className={`rounded-xl border px-4 py-2 font-bold transition ${prefs.fontScale === value ? "border-primary bg-primary/10 text-primary ring-2 ring-primary/10" : "border-border hover:bg-muted"}`}
              style={{ fontSize: value === "small" ? 12 : value === "large" ? 17 : 14 }}
            >
              {FONT_LABEL[value]}
            </button>
          ))}
        </div>
      </div>
      <div>
        <p className="text-sm font-extrabold">Sidebar accent colour</p>
        <p className="mt-1 text-xs text-muted-foreground">Colours the highlight of the active menu item and the logo tile.</p>
        <div role="radiogroup" aria-label="Sidebar accent colour" className="mt-3 flex flex-wrap gap-3">
          {SIDEBAR_ACCENTS.map((value) => (
            <button
              key={value}
              type="button"
              role="radio"
              aria-checked={prefs.sidebarAccent === value}
              aria-label={ACCENT_LABEL[value]}
              title={ACCENT_LABEL[value]}
              onClick={() => change({ ...prefs, sidebarAccent: value })}
              className={`h-9 w-9 rounded-full border-2 transition ${prefs.sidebarAccent === value ? "scale-110 border-foreground ring-2 ring-primary/30" : "border-transparent hover:scale-105"}`}
              style={{ background: ACCENT_SWATCH[value] }}
            />
          ))}
        </div>
      </div>
    </div>
  );
}
