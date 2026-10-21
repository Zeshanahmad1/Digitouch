/** Most-recent-first list of visited paths, de-duplicated and capped. Pure so it is easy to test. */
export function pushRecent(list: string[], path: string, max = 5): string[] {
  if (!path || path === "/") return list;
  return [path, ...list.filter((p) => p !== path)].slice(0, max);
}
