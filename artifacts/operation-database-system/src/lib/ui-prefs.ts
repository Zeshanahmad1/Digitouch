export type UiPrefs = {
  fontScale: "compact" | "normal" | "comfortable";
  reducedMotion: boolean;
  highContrast: boolean;
  tabularNums: boolean;
};

const KEY = "ops-ui-prefs-v1";

export const UI_PREFS_DEFAULTS: UiPrefs = {
  fontScale: "normal",
  reducedMotion: false,
  highContrast: false,
  tabularNums: true,
};

export function readUiPrefs(): UiPrefs {
  try {
    const raw = localStorage.getItem(KEY);
    return raw ? { ...UI_PREFS_DEFAULTS, ...JSON.parse(raw) } : UI_PREFS_DEFAULTS;
  } catch {
    return UI_PREFS_DEFAULTS;
  }
}

export function writeUiPrefs(next: Partial<UiPrefs>): UiPrefs {
  const merged = { ...readUiPrefs(), ...next };
  try {
    localStorage.setItem(KEY, JSON.stringify(merged));
  } catch {
    // storage blocked
  }
  applyUiPrefs(merged);
  return merged;
}

export function applyUiPrefs(prefs: UiPrefs = readUiPrefs()) {
  if (typeof document === "undefined") return;
  const root = document.documentElement;
  root.dataset.fontScale = prefs.fontScale;
  root.dataset.reducedMotion = prefs.reducedMotion ? "1" : "0";
  root.dataset.highContrast = prefs.highContrast ? "1" : "0";
  root.style.fontSize =
    prefs.fontScale === "compact" ? "13px" : prefs.fontScale === "comfortable" ? "15px" : "14px";
}
