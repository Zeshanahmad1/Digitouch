import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import { setNotificationSoundsEnabled } from "@/lib/notification-sound";

export type AppearanceTheme = "daylight" | "dusk" | "midnight";
export type AppearanceFont = "manrope" | "jakarta" | "dm-sans";
export type AppearanceDensity = "comfortable" | "compact" | "roomy";
export type ChatBubbleStyle = "soft" | "sharp" | "pill";
export type BackgroundTint = "mist" | "lilac" | "mint" | "sand";

export type AppearanceSettings = {
  theme: AppearanceTheme;
  font: AppearanceFont;
  density: AppearanceDensity;
  chatBubble: ChatBubbleStyle;
  backgroundTint: BackgroundTint;
  sounds: boolean;
};

type AppearanceContextValue = AppearanceSettings & {
  updateAppearance: <K extends keyof AppearanceSettings>(
    key: K,
    value: AppearanceSettings[K],
  ) => void;
  resetAppearance: () => void;
  settingsOpen: boolean;
  setSettingsOpen: (open: boolean) => void;
};

const STORAGE_KEY = "digi-touch-appearance";
const defaults: AppearanceSettings = {
  theme: "daylight",
  font: "manrope",
  density: "comfortable",
  chatBubble: "soft",
  backgroundTint: "mist",
  sounds: true,
};

const tintValues: Record<BackgroundTint, string> = {
  mist: "198 48% 96%",
  lilac: "246 42% 97%",
  mint: "157 38% 96%",
  sand: "36 48% 96%",
};

const fontValues: Record<AppearanceFont, string> = {
  manrope: "'Manrope', sans-serif",
  jakarta: "'Plus Jakarta Sans', sans-serif",
  "dm-sans": "'DM Sans', sans-serif",
};

const AppearanceContext = createContext<AppearanceContextValue | null>(null);

function readStoredAppearance(): AppearanceSettings {
  if (typeof window === "undefined") return defaults;
  try {
    const saved = JSON.parse(
      window.localStorage.getItem(STORAGE_KEY) ?? "null",
    ) as Partial<AppearanceSettings> | null;
    return { ...defaults, ...(saved ?? {}) };
  } catch {
    return defaults;
  }
}

export function AppearanceProvider({ children }: { children: ReactNode }) {
  const [appearance, setAppearance] =
    useState<AppearanceSettings>(readStoredAppearance);
  const [settingsOpen, setSettingsOpen] = useState(false);

  const updateAppearance = useCallback(
    <K extends keyof AppearanceSettings>(
      key: K,
      value: AppearanceSettings[K],
    ) => {
      setAppearance((current) => ({ ...current, [key]: value }));
    },
    [],
  );

  const resetAppearance = useCallback(() => setAppearance(defaults), []);

  useEffect(() => {
    const root = document.documentElement;
    const body = document.body;
    root.classList.toggle("dark", appearance.theme === "midnight");
    root.dataset.theme = appearance.theme;
    body.dataset.density = appearance.density;
    root.style.setProperty("--app-font-sans", fontValues[appearance.font]);
    root.style.setProperty("--appearance-tint", tintValues[appearance.backgroundTint]);
    setNotificationSoundsEnabled(appearance.sounds);
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(appearance));
    } catch {
      // Appearance should still work when storage is unavailable.
    }
  }, [appearance]);

  const value = useMemo(
    () => ({
      ...appearance,
      updateAppearance,
      resetAppearance,
      settingsOpen,
      setSettingsOpen,
    }),
    [appearance, resetAppearance, settingsOpen, updateAppearance],
  );

  return (
    <AppearanceContext.Provider value={value}>
      {children}
    </AppearanceContext.Provider>
  );
}

export function useAppearance() {
  const context = useContext(AppearanceContext);
  if (!context) {
    throw new Error("useAppearance must be used inside AppearanceProvider");
  }
  return context;
}