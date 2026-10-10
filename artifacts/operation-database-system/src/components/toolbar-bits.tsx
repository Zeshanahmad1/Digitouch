// @ts-nocheck -- tiny shared controls
import { useState } from "react";

const base = "inline-flex items-center gap-1.5 rounded-lg border border-border bg-background px-3 py-2 text-xs font-extrabold hover:bg-muted disabled:opacity-50";

/** Copies text to the clipboard and briefly says "Copied". */
export function CopyButton({ text, label = "Copy", className = base }: { text: string; label?: string; className?: string }) {
  const [done, setDone] = useState(false);
  return (
    <button
      type="button"
      className={className}
      aria-label={`${label} to clipboard`}
      onClick={() => {
        void navigator.clipboard?.writeText(String(text ?? "")).then(() => { setDone(true); window.setTimeout(() => setDone(false), 1500); }).catch(() => undefined);
      }}
    >
      {done ? "Copied" : label}
    </button>
  );
}

export const toolbarButtonClass = base;
