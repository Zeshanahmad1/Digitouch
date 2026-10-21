/**
 * Text size and sidebar accent colour (the two personalisation options the app did not have yet; light/dark mode,
 * density and font family already exist). Saved in this browser (localStorage) and applied before the first paint.
 */
export const FONT_SCALES = ["small", "medium", "large"] as const;
export type FontScale = (typeof FONT_SCALES)[number];
export const SIDEBAR_ACCENTS = ["teal", "blue", "violet", "rose", "amber", "slate"] as const;
export type SidebarAccent = (typeof SIDEBAR_ACCENTS)[number];

export interface UiPrefs {
  fontScale: FontScale;
  sidebarAccent: SidebarAccent;
}

export const FONT_SCALE_PCT: Record<FontScale, number> = { small: 90, medium: 100, large: 112 };
/** Swatch colours for the settings screen (the real sidebar colours are in index.css, keyed by data-sidebar-accent). */
export const ACCENT_SWATCH: Record<SidebarAccent, string> = { teal: "#4ec9b0", blue: "#3b82f6", violet: "#8b5cf6", rose: "#f43f5e", amber: "#f59e0b", slate: "#94a3b8" };

export const UI_PREFS_KEY = "ops-ui-prefs";
export const defaultUiPrefs = (): UiPrefs => ({ fontScale: "medium", sidebarAccent: "teal" });

export function sanitizeUiPrefs(raw: unknown): UiPrefs {
  const d = defaultUiPrefs();
  if (typeof raw !== "object" || raw === null) return d;
  const r = raw as Record<string, unknown>;
  return {
    fontScale: FONT_SCALES.find((v) => v === r.fontScale) ?? d.fontScale,
    sidebarAccent: SIDEBAR_ACCENTS.find((v) => v === r.sidebarAccent) ?? d.sidebarAccent,
  };
}

export function readUiPrefs(storage: Pick<Storage, "getItem"> | undefined = typeof localStorage === "undefined" ? undefined : localStorage): UiPrefs {
  try {
    return sanitizeUiPrefs(JSON.parse(storage?.getItem(UI_PREFS_KEY) ?? "null"));
  } catch {
    return defaultUiPrefs();
  }
}

export function saveUiPrefs(prefs: UiPrefs, storage: Pick<Storage, "setItem"> | undefined = typeof localStorage === "undefined" ? undefined : localStorage): void {
  try {
    storage?.setItem(UI_PREFS_KEY, JSON.stringify(sanitizeUiPrefs(prefs)));
  } catch {
    /* the choice still applies for this session when storage is blocked */
  }
}

interface RootLike {
  style: { fontSize: string };
  dataset: Record<string, string | undefined>;
}

/** Medium and teal are the app's own defaults, so they leave no trace on the page. */
export function applyUiPrefs(prefs: UiPrefs, root: RootLike = document.documentElement as unknown as RootLike): void {
  root.style.fontSize = prefs.fontScale === "medium" ? "" : `${FONT_SCALE_PCT[prefs.fontScale]}%`;
  if (prefs.sidebarAccent === "teal") delete root.dataset.sidebarAccent;
  else root.dataset.sidebarAccent = prefs.sidebarAccent;
}
