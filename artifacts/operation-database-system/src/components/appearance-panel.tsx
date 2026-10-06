import { useEffect, useRef } from "react";
import {
  Check,
  CircleHelp,
  Contrast,
  Layers3,
  RotateCcw,
  SlidersHorizontal,
  Sparkles,
  Type,
  Volume2,
  VolumeX,
  X,
} from "lucide-react";
import {
  useAppearance,
  type AppearanceDensity,
  type AppearanceFont,
  type AppearanceTheme,
  type BackgroundTint,
  type ChatBubbleStyle,
} from "@/contexts/appearance-context";

type Choice<T extends string> = {
  value: T;
  label: string;
  detail: string;
};

const themes: Choice<AppearanceTheme>[] = [
  { value: "daylight", label: "Daylight", detail: "Clear and bright" },
  { value: "dusk", label: "Dusk", detail: "Warm focus mode" },
  { value: "midnight", label: "Midnight", detail: "Low-light workspace" },
];
const fonts: Choice<AppearanceFont>[] = [
  { value: "manrope", label: "Manrope", detail: "Friendly and crisp" },
  { value: "jakarta", label: "Jakarta", detail: "Open and energetic" },
  { value: "dm-sans", label: "DM Sans", detail: "Quiet and compact" },
];
const densities: Choice<AppearanceDensity>[] = [
  { value: "comfortable", label: "Comfortable", detail: "Balanced spacing" },
  { value: "compact", label: "Compact", detail: "More signal per screen" },
  { value: "roomy", label: "Roomy", detail: "More breathing room" },
];
const bubbles: Choice<ChatBubbleStyle>[] = [
  { value: "soft", label: "Soft corner", detail: "Warm, WhatsApp-inspired" },
  { value: "sharp", label: "Signal edge", detail: "Crisp operator notes" },
  { value: "pill", label: "Pill", detail: "Light and conversational" },
];
const tints: Choice<BackgroundTint>[] = [
  { value: "mist", label: "Sea mist", detail: "Cool blue-green" },
  { value: "lilac", label: "Lilac", detail: "A quiet violet cast" },
  { value: "mint", label: "Mint", detail: "Fresh and calm" },
  { value: "sand", label: "Sand", detail: "Warm neutral" },
];

function ChoiceGroup<T extends string>({
  label,
  detail,
  value,
  options,
  onChange,
}: {
  label: string;
  detail: string;
  value: T;
  options: Choice<T>[];
  onChange: (value: T) => void;
}) {
  return (
    <fieldset className="space-y-2">
      <legend className="text-xs font-extrabold text-foreground">{label}</legend>
      <p className="text-[11px] leading-4 text-muted-foreground">{detail}</p>
      <div className="grid gap-2 sm:grid-cols-3">
        {options.map((option) => {
          const selected = value === option.value;
          return (
            <button
              key={option.value}
              type="button"
              aria-pressed={selected}
              onClick={() => onChange(option.value)}
              className={`relative min-h-[58px] rounded-lg border px-3 py-2 text-left transition-[transform,background-color,border-color,box-shadow] hover:-translate-y-0.5 ${
                selected
                  ? "border-primary bg-primary/10 text-primary shadow-sm"
                  : "border-border bg-background/70 text-foreground hover:border-primary/45 hover:bg-muted"
              }`}
            >
              <span className="block pr-5 text-[11px] font-extrabold">
                {option.label}
              </span>
              <span className="mt-1 block text-[10px] leading-3 text-muted-foreground">
                {option.detail}
              </span>
              {selected && (
                <Check
                  aria-hidden="true"
                  size={14}
                  className="absolute right-2 top-2 text-primary"
                />
              )}
            </button>
          );
        })}
      </div>
    </fieldset>
  );
}

export function AppearancePanel() {
  const {
    theme,
    font,
    density,
    chatBubble,
    backgroundTint,
    sounds,
    updateAppearance,
    resetAppearance,
    settingsOpen,
    setSettingsOpen,
  } = useAppearance();
  const closeButtonRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!settingsOpen) return;
    closeButtonRef.current?.focus();
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setSettingsOpen(false);
    };
    document.addEventListener("keydown", onKeyDown);
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", onKeyDown);
      document.body.style.overflow = previousOverflow;
    };
  }, [setSettingsOpen, settingsOpen]);

  if (!settingsOpen) return null;

  return (
    <div className="fixed inset-0 z-[70]" role="presentation">
      <button
        type="button"
        aria-label="Close appearance settings"
        onClick={() => setSettingsOpen(false)}
        className="absolute inset-0 bg-slate-950/35 backdrop-blur-[2px]"
      />
      <aside
        role="dialog"
        aria-modal="true"
        aria-labelledby="appearance-title"
        className="animate-rise absolute right-0 top-0 flex h-full w-full max-w-[460px] flex-col border-l border-border bg-card text-card-foreground shadow-2xl"
      >
        <div className="flex items-start justify-between border-b border-border px-5 py-5 sm:px-7">
          <div>
            <div className="mb-3 inline-flex items-center gap-2 rounded-full bg-primary/10 px-2.5 py-1 text-[10px] font-extrabold uppercase tracking-[.16em] text-primary">
              <SlidersHorizontal size={12} />
              Workspace feel
            </div>
            <h2 id="appearance-title" className="text-xl font-extrabold tracking-tight">
              Make the room yours
            </h2>
            <p className="mt-1 max-w-sm text-xs leading-5 text-muted-foreground">
              These preferences stay on this device and follow you across the operations workspace.
            </p>
          </div>
          <button
            ref={closeButtonRef}
            type="button"
            aria-label="Close appearance settings"
            onClick={() => setSettingsOpen(false)}
            className="rounded-full border border-border bg-background p-2 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
          >
            <X size={17} />
          </button>
        </div>

        <div className="no-scrollbar flex-1 space-y-7 overflow-y-auto px-5 py-6 sm:px-7">
          <ChoiceGroup
            label="Theme"
            detail="Choose the light level that suits the shift."
            value={theme}
            options={themes}
            onChange={(value) => updateAppearance("theme", value)}
          />
          <ChoiceGroup
            label="Typeface"
            detail="A small change that can make long queues feel calmer."
            value={font}
            options={fonts}
            onChange={(value) => updateAppearance("font", value)}
          />
          <ChoiceGroup
            label="Information density"
            detail="Tune how much of the workspace fits around your signal."
            value={density}
            options={densities}
            onChange={(value) => updateAppearance("density", value)}
          />
          <ChoiceGroup
            label="Chat bubbles"
            detail="Give team conversations a little more personality."
            value={chatBubble}
            options={bubbles}
            onChange={(value) => updateAppearance("chatBubble", value)}
          />
          <ChoiceGroup
            label="Background tint"
            detail="A subtle cast behind panels keeps the room from feeling flat."
            value={backgroundTint}
            options={tints}
            onChange={(value) => updateAppearance("backgroundTint", value)}
          />

          <div className="rounded-xl border border-border bg-muted/55 p-4">
            <div className="flex items-start gap-3">
              <div className="rounded-lg bg-primary/10 p-2 text-primary">
                {sounds ? <Volume2 size={17} /> : <VolumeX size={17} />}
              </div>
              <div className="min-w-0 flex-1">
                <p className="text-xs font-extrabold">Notification sounds</p>
                <p className="mt-1 text-[11px] leading-4 text-muted-foreground">
                  Keep a gentle audio cue for new messages, notices, and meeting invites.
                </p>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={sounds}
                aria-label="Notification sounds"
                onClick={() => updateAppearance("sounds", !sounds)}
                className={`relative h-6 w-11 shrink-0 rounded-full p-1 transition-colors ${
                  sounds ? "bg-primary" : "bg-muted-foreground/35"
                }`}
              >
                <span
                  className={`block h-4 w-4 rounded-full bg-card shadow-sm transition-transform ${
                    sounds ? "translate-x-5" : "translate-x-0"
                  }`}
                />
              </button>
            </div>
          </div>

          <div className="grid gap-3 rounded-xl border border-dashed border-primary/30 bg-primary/[.04] p-4 sm:grid-cols-[auto_1fr]">
            <CircleHelp size={17} className="mt-0.5 text-primary" />
            <p className="text-[11px] leading-5 text-muted-foreground">
              Chat styling applies to the shared conversation surfaces. Data tools, support states, and legacy manager screens keep their existing behavior.
            </p>
          </div>
        </div>

        <div className="flex items-center justify-between border-t border-border bg-background/65 px-5 py-4 sm:px-7">
          <div className="flex items-center gap-2 text-[10px] font-bold uppercase tracking-[.12em] text-muted-foreground">
            <Sparkles size={13} className="text-accent" />
            Saved locally
          </div>
          <button
            type="button"
            onClick={resetAppearance}
            className="inline-flex items-center gap-2 rounded-md border border-border bg-card px-3 py-2 text-xs font-extrabold text-foreground transition-colors hover:bg-muted"
          >
            <RotateCcw size={13} />
            Reset defaults
          </button>
        </div>
      </aside>
    </div>
  );
}