export function joinName(first?: unknown, last?: unknown): string {
  return [typeof first === "string" ? first.trim() : "", typeof last === "string" ? last.trim() : ""]
    .filter(Boolean)
    .join(" ");
}
