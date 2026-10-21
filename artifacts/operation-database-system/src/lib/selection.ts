/** Tiny helpers for "select all / clear" bars. Pure. */
export function toggleId(selected: number[], id: number): number[] {
  return selected.includes(id) ? selected.filter((x) => x !== id) : [...selected, id];
}
/** Selects every visible id, or clears when they are all selected already. */
export function toggleAll(selected: number[], visible: number[]): number[] {
  const all = visible.length > 0 && visible.every((id) => selected.includes(id));
  return all ? selected.filter((id) => !visible.includes(id)) : [...new Set([...selected, ...visible])];
}
/** Drops ids that are no longer on the page (after a refresh or delete). */
export function pruneSelection(selected: number[], visible: number[]): number[] {
  return selected.filter((id) => visible.includes(id));
}
