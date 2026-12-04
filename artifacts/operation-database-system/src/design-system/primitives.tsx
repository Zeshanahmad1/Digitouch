import type { ReactNode } from "react";
import { Loader2, Moon, Sun } from "lucide-react";
import { useTheme } from "@/hooks/use-theme";

export type Tone = "neutral" | "primary" | "success" | "warning" | "destructive" | "info";
export type StatusTone = Tone;

const TONE_CLASS: Record<Tone, string> = {
  neutral: "border-border bg-muted/60 text-muted-foreground",
  primary: "border-primary/30 bg-primary/10 text-primary",
  success: "border-success/30 bg-success/10 text-success",
  warning: "border-warning/35 bg-warning/10 text-warning",
  destructive: "border-destructive/35 bg-destructive/10 text-destructive",
  info: "border-info/30 bg-info/10 text-info",
};

const DOT_CLASS: Record<Tone, string> = {
  neutral: "bg-muted-foreground",
  primary: "bg-primary",
  success: "bg-success",
  warning: "bg-warning",
  destructive: "bg-destructive",
  info: "bg-info",
};

/** Compact operational status indicator (hairline tag, tabular metrics-friendly). */
export function StatusTag({
  tone = "neutral",
  dot = false,
  children,
  className = "",
}: {
  tone?: Tone;
  dot?: boolean;
  children: ReactNode;
  className?: string;
}) {
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-md border px-2 py-0.5 text-[11px] font-semibold leading-4 tracking-tight whitespace-nowrap ${TONE_CLASS[tone]} ${className}`}
    >
      {dot && <span className={`size-1.5 rounded-full shrink-0 ${DOT_CLASS[tone]}`} aria-hidden="true" />}
      {children}
    </span>
  );
}

/** High-density KPI readout tile with tabular numerals and crisp hairline border. */
export function StatMetric({
  label,
  value,
  sublabel,
  icon,
  tone = "neutral",
  onClick,
}: {
  label: string;
  value: string | number;
  sublabel?: string;
  icon?: ReactNode;
  tone?: Tone;
  onClick?: () => void;
}) {
  const accentText =
    tone === "destructive"
      ? "text-destructive"
      : tone === "warning"
        ? "text-warning"
        : tone === "success"
          ? "text-success"
          : tone === "primary"
            ? "text-primary"
            : tone === "info"
              ? "text-info"
              : "text-foreground";

  const Comp = onClick ? "button" : "div";
  return (
    <Comp
      type={onClick ? "button" : undefined}
      onClick={onClick}
      className={`group flex flex-col justify-between gap-2 rounded-xl border border-border bg-card px-4 py-3 text-left transition-colors ${
        onClick ? "hover:border-primary/60 cursor-pointer" : ""
      }`}
    >
      <div className="flex items-center justify-between gap-2">
        <span className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
          {label}
        </span>
        {icon && <span className="text-muted-foreground group-hover:text-foreground transition-colors">{icon}</span>}
      </div>
      <div className="flex items-baseline justify-between gap-2">
        <strong className={`text-2xl font-bold tracking-tight tabular-nums ${accentText}`}>
          {value}
        </strong>
        {sublabel && <span className="text-xs text-muted-foreground tabular-nums truncate">{sublabel}</span>}
      </div>
    </Comp>
  );
}

/** Clean container section with optional title, subtitle, and header actions. Zero nested card clutter. */
export function SectionPanel({
  title,
  subtitle,
  actions,
  children,
  className = "",
  bodyClassName = "",
  noPadding = false,
}: {
  title?: ReactNode;
  subtitle?: ReactNode;
  actions?: ReactNode;
  children: ReactNode;
  className?: string;
  bodyClassName?: string;
  noPadding?: boolean;
}) {
  return (
    <section className={`rounded-xl border border-border bg-card shadow-xs overflow-hidden ${className}`}>
      {(title || actions) && (
        <header className="flex flex-wrap items-center justify-between gap-3 border-b border-border bg-muted/30 px-4 py-3">
          <div className="min-w-0">
            {title && <h2 className="text-sm font-bold tracking-tight text-foreground truncate">{title}</h2>}
            {subtitle && <p className="mt-0.5 text-xs text-muted-foreground">{subtitle}</p>}
          </div>
          {actions && <div className="flex flex-wrap items-center gap-2 shrink-0">{actions}</div>}
        </header>
      )}
      <div className={`${noPadding ? "" : "p-4"} ${bodyClassName}`}>{children}</div>
    </section>
  );
}

/** Accessible tabular grid wrapper enforcing horizontal scroll on small viewports. */
export function DataTable<T>({
  columns,
  rows,
  keyField,
  empty,
  onRowClick,
}: {
  columns: {
    key: string;
    label: ReactNode;
    align?: "left" | "right" | "center";
    className?: string;
    render: (row: T) => ReactNode;
  }[];
  rows: T[];
  keyField: (row: T, index: number) => string | number;
  empty?: ReactNode;
  onRowClick?: (row: T) => void;
}) {
  if (rows.length === 0) {
    return (
      <div className="p-6">
        {empty ?? <EmptyState title="No records found" subtitle="Adjust your filters or check back once activity arrives." />}
      </div>
    );
  }

  return (
    <div className="w-full overflow-x-auto">
      <table className="w-full border-collapse text-left text-[13px]">
        <thead>
          <tr className="border-b border-border bg-muted/40">
            {columns.map((c) => (
              <th
                key={c.key}
                className={`px-3.5 py-2.5 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground whitespace-nowrap ${
                  c.align === "right" ? "text-right" : c.align === "center" ? "text-center" : "text-left"
                } ${c.className ?? ""}`}
              >
                {c.label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-border">
          {rows.map((row, idx) => (
            <tr
              key={keyField(row, idx)}
              onClick={onRowClick ? () => onRowClick(row) : undefined}
              className={`transition-colors ${onRowClick ? "cursor-pointer hover:bg-muted/40" : "hover:bg-muted/25"}`}
            >
              {columns.map((c) => (
                <td
                  key={c.key}
                  className={`px-3.5 py-2.5 align-middle tabular-nums ${
                    c.align === "right" ? "text-right" : c.align === "center" ? "text-center" : "text-left"
                  } ${c.className ?? ""}`}
                >
                  {c.render(row)}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** Deterministic loading shimmer rows matching table / feed layouts. */
export function SkeletonRows({ rows = 4 }: { rows?: number }) {
  return (
    <div className="grid gap-2.5 p-4" aria-busy="true" aria-label="Loading content">
      {Array.from({ length: rows }).map((_, i) => (
        <div
          key={i}
          className="h-10 w-full animate-pulse rounded-lg bg-muted/60"
          style={{ opacity: Math.max(0.45, 1 - i * 0.12) }}
        />
      ))}
    </div>
  );
}

/** Clean centered empty state with icon + single CTA slot. */
export function EmptyState({
  icon,
  title,
  subtitle,
  action,
}: {
  icon?: ReactNode;
  title: string;
  subtitle?: string;
  action?: ReactNode;
}) {
  return (
    <div className="flex flex-col items-center justify-center gap-2 rounded-xl border border-dashed border-border bg-muted/20 px-6 py-10 text-center">
      {icon && <div className="grid size-10 place-items-center rounded-lg bg-muted text-muted-foreground">{icon}</div>}
      <p className="text-sm font-semibold text-foreground">{title}</p>
      {subtitle && <p className="max-w-md text-xs text-muted-foreground leading-relaxed">{subtitle}</p>}
      {action && <div className="mt-2">{action}</div>}
    </div>
  );
}

/** Unified frame for all public-facing portals (Customer Portal, Live Support, Track, Status, Help Center, CSAT). */
export function PortalLayout({
  brandName,
  logoUrl,
  subtitle,
  rightSlot,
  children,
  maxWidth = "max-w-3xl",
  footerText,
}: {
  brandName: string;
  logoUrl?: string | null;
  subtitle?: string;
  rightSlot?: ReactNode;
  children: ReactNode;
  maxWidth?: string;
  footerText?: string;
}) {
  const { theme, toggle } = useTheme();
  return (
    <div className="min-h-dvh flex flex-col bg-background text-foreground antialiased">
      <header className="sticky top-0 z-20 border-b border-border bg-card/90 backdrop-blur-md">
        <div className={`mx-auto flex h-14 ${maxWidth} w-full items-center justify-between gap-3 px-4 sm:px-6`}>
          <div className="flex items-center gap-2.5 min-w-0">
            {logoUrl ? (
              <img src={logoUrl} alt="" className="size-8 rounded-lg border border-border object-cover shrink-0" />
            ) : (
              <div className="grid size-8 place-items-center rounded-lg bg-primary text-xs font-extrabold text-primary-foreground shrink-0">
                {brandName.slice(0, 2).toUpperCase()}
              </div>
            )}
            <div className="min-w-0">
              <div className="truncate text-sm font-bold tracking-tight text-foreground">{brandName}</div>
              {subtitle && <div className="truncate text-[11px] text-muted-foreground">{subtitle}</div>}
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {rightSlot}
            <button
              type="button"
              onClick={toggle}
              aria-label={`Switch to ${theme === "dark" ? "light" : "dark"} mode`}
              className="inline-flex size-8 items-center justify-center rounded-lg border border-border bg-background text-muted-foreground hover:border-primary/50 hover:text-foreground transition-colors"
            >
              {theme === "dark" ? <Sun className="size-4" /> : <Moon className="size-4" />}
            </button>
          </div>
        </div>
      </header>

      <main className={`mx-auto w-full flex-1 ${maxWidth} px-4 py-6 sm:px-6 sm:py-8`}>{children}</main>

      {footerText && (
        <footer className="border-t border-border bg-card/50 py-4 text-center text-xs text-muted-foreground">
          {footerText}
        </footer>
      )}
    </div>
  );
}

/** Small inline spinner button helper. */
export function BusyIcon({ busy }: { busy?: boolean }) {
  return busy ? <Loader2 className="size-3.5 animate-spin" /> : null;
}
