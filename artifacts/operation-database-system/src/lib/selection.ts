export function toggleId(selected: number[], id: number): number[] {
  return selected.includes(id) ? selected.filter((x) => x !== id) : [...selected, id];
}

export function toggleAll(selected: number[], allIds: number[]): number[] {
  if (!allIds.length) return [];
  const allPicked = allIds.every((id) => selected.includes(id));
  return allPicked ? [] : [...allIds];
}

export function pruneSelection(selected: number[], validIds: number[]): number[] {
  const valid = new Set(validIds);
  return selected.filter((id) => valid.has(id));
}
