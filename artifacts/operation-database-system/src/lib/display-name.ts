export function displayName(name?: unknown, email?: unknown): string {
  const n = typeof name === "string" ? name.trim() : "";
  if (n) return n;
  if (name && typeof name === "object") {
    const obj = name as { name?: string; email?: string };
    if (obj.name?.trim()) return obj.name.trim();
    if (obj.email?.trim()) return obj.email.trim().split("@")[0];
  }
  const e = typeof email === "string" ? email.trim() : "";
  if (e) return e.split("@")[0];
  return "Operator";
}
