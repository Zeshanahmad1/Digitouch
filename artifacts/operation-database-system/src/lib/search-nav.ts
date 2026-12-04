export type FlattenedSearchItem = {
  kind: string;
  id: string | number;
  href: string;
  label: string;
  title: string;
  subtitle?: string;
  group?: string;
  first: boolean;
};

export function flattenResults(groups: any[] | undefined | null): FlattenedSearchItem[] {
  if (!Array.isArray(groups)) return [];
  const out: FlattenedSearchItem[] = [];
  for (const g of groups) {
    const items = Array.isArray(g?.items) ? g.items : [];
    const groupLabel = String(g?.label ?? g?.kind ?? "Results");
    const kind = String(g?.kind ?? "item");
    items.forEach((item: any, idx: number) => {
      if (!item?.href) return;
      const title = String(item.title || item.label || item.href);
      out.push({
        kind: String(item.kind ?? kind),
        id: item.id ?? `${kind}-${idx}-${item.href}`,
        href: String(item.href),
        label: groupLabel,
        title,
        subtitle: item.subtitle ? String(item.subtitle) : undefined,
        group: groupLabel,
        first: idx === 0,
      });
    });
  }
  return out;
}

export function moveIndex(current: number, delta: number, total: number): number {
  if (total <= 0) return 0;
  return (current + delta + total) % total;
}

export function targetAt(
  index: number,
  quickItems: Array<{ href: string }>,
  recordItems: Array<{ href: string }>,
): string | null {
  const combined = [...(quickItems ?? []), ...(recordItems ?? [])];
  return combined[index]?.href ?? null;
}
