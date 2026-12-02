import { useState, type ReactNode } from "react";
import { Check, Copy } from "lucide-react";

export const btn =
  "inline-flex items-center gap-1.5 rounded-xl border border-border bg-card px-3 py-2 text-xs font-semibold text-foreground transition-colors hover:bg-muted disabled:opacity-50 whitespace-nowrap shrink-0";

export const btnPrimary =
  "inline-flex items-center gap-1.5 rounded-xl bg-primary px-3.5 py-2 text-xs font-bold text-primary-foreground transition-opacity hover:opacity-90 disabled:opacity-50 whitespace-nowrap shrink-0";

export const field =
  "w-full rounded-xl border border-input bg-background px-3 py-2 text-xs text-foreground outline-none focus:border-primary";

export const card =
  "rounded-2xl border border-border bg-card p-5 space-y-4";

const NOTE_TONES: Record<"amber" | "green" | "red" | "blue" | "grey", string> = {
  amber: "border-amber-500/35 bg-amber-500/10 text-amber-900 dark:text-amber-200",
  green: "border-emerald-500/35 bg-emerald-500/10 text-emerald-900 dark:text-emerald-200",
  red: "border-destructive/35 bg-destructive/10 text-destructive",
  blue: "border-sky-500/35 bg-sky-500/10 text-sky-900 dark:text-sky-200",
  grey: "border-border bg-muted/40 text-muted-foreground",
};

export function Note({
  tone = "grey",
  children,
}: {
  tone?: "amber" | "green" | "red" | "blue" | "grey";
  children: ReactNode;
}) {
  return (
    <div className={`rounded-xl border px-3.5 py-2.5 text-xs leading-relaxed ${NOTE_TONES[tone]}`}>
      {children}
    </div>
  );
}

export function CopyValueButton({ text, label = "Copy" }: { text: string; label?: string }) {
  const [copied, setCopied] = useState(false);
  const onCopy = () => {
    void navigator.clipboard?.writeText(text).then(() => {
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1500);
    });
  };
  return (
    <button type="button" className={btn} onClick={onCopy} disabled={!text}>
      {copied ? <Check size={13} /> : <Copy size={13} />}
      {copied ? "Copied" : label}
    </button>
  );
}

export function StatRow({ items }: { items: Array<{ label: string; value: string | number; mono?: boolean }> }) {
  return (
    <dl className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
      {items.map((item) => (
        <div key={item.label} className="rounded-xl border border-border bg-background/70 px-3.5 py-2.5">
          <dt className="text-[11px] font-medium text-muted-foreground">{item.label}</dt>
          <dd className={`mt-0.5 text-sm font-bold text-foreground ${item.mono ? "font-mono tabular-nums" : "tabular-nums"}`}>
            {item.value}
          </dd>
        </div>
      ))}
    </dl>
  );
}
