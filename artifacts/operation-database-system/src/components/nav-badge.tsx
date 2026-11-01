// @ts-nocheck -- loosely typed API payloads (see the note at the top of src/App.tsx)
/** Number badges for the sidebar (per page and per group) and for the tabs of HR, Recruitment and Finance. A badge shows only when the number is above zero. */
import { useNavCounts } from "@/hooks/use-nav-badges";

export const fmtCount = (n: number) => (n > 99 ? "99+" : String(n));

export function NavCount({ href }: { href: string }) {
  const c = useNavCounts()?.nav?.[href];
  if (!c || c.n <= 0) return null;
  return <span className={`nb${c.warn ? " nb-warn" : ""}`} aria-label={`${c.n} waiting`}>{fmtCount(c.n)}</span>;
}

export function GroupCount({ hrefs }: { hrefs: string[] }) {
  const nav = useNavCounts()?.nav;
  if (!nav) return null;
  const rows = hrefs.map((h) => nav[h]).filter(Boolean);
  const n = rows.reduce((s, r) => s + r.n, 0);
  if (n <= 0) return null;
  return <span className={`nb nb-group${rows.some((r) => r.warn && r.n > 0) ? " nb-warn" : ""}`} aria-label={`${n} waiting in this group`}>{fmtCount(n)}</span>;
}

/** Counts for the tab bar of one workspace: { tabKey: number }. */
export function useTabCounts(area: "hr" | "recruitment" | "finance"): Record<string, number> {
  return (useNavCounts()?.tabs?.[area] ?? {}) as Record<string, number>;
}

export function TabCount({ n }: { n?: number }) {
  return n && n > 0 ? <span className="nb nb-inline" aria-label={`${n} waiting`}>{fmtCount(n)}</span> : null;
}
