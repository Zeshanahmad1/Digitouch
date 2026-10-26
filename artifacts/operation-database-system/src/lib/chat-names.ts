/** Short labels for chat bubbles (like WhatsApp groups): first name only, tiny role tag. */
export function shortName(name: unknown): string {
  const raw = String(name ?? "").trim();
  if (!raw) return "User";
  const base = raw.includes("@") ? raw.split("@")[0] : raw;
  const first = base.split(/[\s._\-+]+/).filter(Boolean)[0] ?? base;
  return first.charAt(0).toUpperCase() + first.slice(1, 14);
}

/** Tiny tag next to the name; ordinary members get none. */
export function roleTag(role: unknown): string {
  switch (String(role ?? "")) {
    case "superadmin": return "Cloud";
    case "super_admin": return "Super";
    case "director": return "Director";
    case "ceo": return "CEO";
    case "admin": return "Admin";
    default: return "";
  }
}
