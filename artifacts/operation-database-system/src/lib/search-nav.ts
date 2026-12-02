export function flattenResults(groups: any[] | undefined | null): Array<{ href: string; label: string; group?: string }> {
  if (!Array.isArray(groups)) return [];
  const out: Array<{ href: string; label: string; group?: string }> = [];
  for (const g of groups) {
    const items = Array.isArray(g?.items) ? g.items : [];
    for (const item of items) {
      if (item?.href) out.push({ href: item.href, label: item.title || item.label || item.href, group: g.label });
    }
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
