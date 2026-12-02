import { useNavBadges } from "@/hooks/use-nav-badges";

export function fmtCount(n?: number | null): string {
  const v = Math.max(0, Math.floor(Number(n ?? 0)));
  if (!Number.isFinite(v)) return "0";
  return v > 99 ? "99+" : String(v);
}

export function TabCount({ n }: { n?: number }) {
  if (!n) return null;
  return (
    <span className="ml-1.5 inline-flex items-center justify-center rounded-full bg-primary/15 px-1.5 py-0.5 text-[10px] font-bold text-primary">
      {fmtCount(n)}
    </span>
  );
}

export function NavCount({ href }: { href: string }) {
  const counts = useNavBadges();
  const n = counts[href];
  if (!n) return null;
  return (
    <span className="ml-auto inline-flex items-center justify-center rounded-full bg-primary/15 px-1.5 py-0.5 text-[10px] font-bold text-primary">
      {n}
    </span>
  );
}

export function GroupCount({ hrefs }: { hrefs: string[] }) {
  const counts = useNavBadges();
  const total = hrefs.reduce((sum, h) => sum + (counts[h] ?? 0), 0);
  if (!total) return null;
  return (
    <span className="ml-auto inline-flex items-center justify-center rounded-full bg-primary/15 px-1.5 py-0.5 text-[10px] font-bold text-primary">
      {total}
    </span>
  );
}

export function useTabCounts(_scope: string): Record<string, number> {
  return {};
}
