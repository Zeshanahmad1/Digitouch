/** Keyboard navigation helpers for the search dialog (pure). Pages come first, then the record results, as one list. */
export type RecordItem = { id: number; title: string; subtitle: string; href: string };
export type RecordGroup = { kind: string; label: string; items: RecordItem[] };
export type FlatRecord = RecordItem & { kind: string; label: string; first: boolean };

export function flattenResults(groups: RecordGroup[]): FlatRecord[] {
  const out: FlatRecord[] = [];
  for (const g of groups) g.items.forEach((item, i) => out.push({ ...item, kind: g.kind, label: g.label, first: i === 0 }));
  return out;
}

/** Moves the highlighted row by delta, staying inside the list (no wrap, so Enter never jumps unexpectedly). */
export function moveIndex(current: number, delta: number, total: number): number {
  if (total <= 0) return 0;
  return Math.min(Math.max(current + delta, 0), total - 1);
}

/** What Enter opens: a page row or a record row. */
export function targetAt(index: number, pages: Array<{ href: string }>, records: Array<{ href: string }>): string | null {
  if (index < 0) return null;
  if (index < pages.length) return pages[index].href;
  return records[index - pages.length]?.href ?? null;
}
