/**
 * Chat name = FIRST NAME only. "Ayesha Khan" -> "Ayesha"; an e-mail used as a name ("zeshan.zaman@digi-touch.com")
 * -> "Zeshan". The full name and the address are never shown in chat.
 */
export function displayName(name: unknown, email?: unknown): string {
  const raw = String(name ?? "").trim();
  const pick = raw && !raw.includes("@") ? raw : String(raw.includes("@") ? raw : email ?? "").trim();
  if (!pick) return "Operator";
  if (!pick.includes("@")) return pick.split(/\s+/)[0] ?? pick;
  const local = pick.split("@")[0] ?? "";
  const words = local.replace(/\+.*$/, "").split(/[._\-\s]+/).filter(Boolean);
  if (words.length === 0) return "Operator";
  const w = words[0]!;
  return w.charAt(0).toUpperCase() + w.slice(1);
}
