/** Small shared building blocks for the Utility Center panels (same Tailwind look as the other tool pages; nothing global is changed). */
import type { ReactNode } from "react";
import { CopyButton } from "@/components/toolbar-bits";

export const btn = "inline-flex items-center gap-1.5 rounded-lg border border-border bg-background px-3 py-2 text-xs font-extrabold hover:bg-muted disabled:opacity-50";
export const primary = "inline-flex items-center gap-1.5 rounded-lg bg-primary px-3.5 py-2 text-xs font-extrabold text-primary-foreground hover:opacity-90 disabled:opacity-50";
export const field = "mt-1 w-full rounded-lg border border-input bg-background px-3 py-2 text-sm outline-none focus:border-primary";
export const mono = `${field} font-mono`;
export const card = "rounded-2xl border border-border bg-card p-4 shadow-sm";

export const Label = ({ text, children, hint }: { text: string; children: ReactNode; hint?: string }) => (
  <label className="block text-xs font-bold">{text}{children}{hint && <span className="mt-1 block text-[11px] font-medium text-muted-foreground">{hint}</span>}</label>
);

export function Note({ tone = "grey", children }: { tone?: "grey" | "red" | "amber" | "green"; children: ReactNode }) {
  const t = { grey: "border-border bg-muted/50", red: "border-red-500/40 bg-red-500/10 text-red-700 dark:text-red-300", amber: "border-amber-500/40 bg-amber-500/10 text-amber-800 dark:text-amber-300", green: "border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300" }[tone];
  return <div role={tone === "red" ? "alert" : undefined} className={`rounded-xl border px-3.5 py-2.5 text-xs font-semibold ${t}`}>{children}</div>;
}

/** One labelled result with a copy button. */
export const Row = ({ k, v, copy = true }: { k: string; v: ReactNode; copy?: boolean }) => (
  <div className="flex items-start justify-between gap-3 border-b border-border/60 py-1.5 text-sm last:border-0">
    <span className="text-xs font-bold text-muted-foreground">{k}</span>
    <span className="flex items-center gap-2 text-right font-mono text-[13px] font-semibold break-all">{v}{copy && typeof v === "string" && v !== "—" && <CopyButton text={v} label="Copy" className="rounded border border-border px-1.5 py-0.5 text-[10px] font-bold hover:bg-muted" />}</span>
  </div>
);

export const Panel2 = ({ title, children, right }: { title?: string; children: ReactNode; right?: ReactNode }) => (
  <section className={card}>{(title || right) && <div className="mb-3 flex items-center justify-between gap-2">{title && <h2 className="text-sm font-black">{title}</h2>}{right}</div>}<div className="space-y-3">{children}</div></section>
);

export const Grid = ({ children, cols = 2 }: { children: ReactNode; cols?: 2 | 3 }) => <div className={`grid gap-3 ${cols === 3 ? "sm:grid-cols-3" : "sm:grid-cols-2"}`}>{children}</div>;
export const ErrorLine = ({ text }: { text?: string | null }) => (text ? <Note tone="red">{text}</Note> : null);

/** Saves text as a file the person asked for (nothing leaves the browser). */
export function saveText(name: string, text: string, type = "text/plain") {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const a = document.createElement("a"); a.href = url; a.download = name; a.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 2000);
}
export function saveBytes(name: string, bytes: Uint8Array, type: string) {
  const url = URL.createObjectURL(new Blob([bytes as unknown as BlobPart], { type }));
  const a = document.createElement("a"); a.href = url; a.download = name; a.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 4000);
}
export const humanSize = (n: number) => (n < 1024 ? `${n} B` : n < 1048576 ? `${(n / 1024).toFixed(1)} KB` : `${(n / 1048576).toFixed(2)} MB`);
