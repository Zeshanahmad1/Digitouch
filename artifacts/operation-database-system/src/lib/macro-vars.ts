/** Fills {{customer}}, {{ref}}, {{subject}}, {{agent}} in a reply template. Unknown {{words}} and empty values are left as they are. */
export type MacroVars = { customer?: string; ref?: string; subject?: string; agent?: string };

export function fillMacro(body: string, vars: MacroVars): string {
  return String(body ?? "").replace(/\{\{\s*([a-z]+)\s*\}\}/gi, (whole, key: string) => {
    const v = (vars as Record<string, string | undefined>)[key.toLowerCase()];
    return v && v.trim() ? v.trim() : whole;
  });
}

/** First name of "Ali Khan <ali@x.com>" or "ali.khan@x.com" style senders, for a friendly greeting. */
export function firstName(sender: string): string {
  const name = String(sender ?? "").replace(/<[^>]*>/g, "").replace(/["']/g, "").trim();
  const base = name.includes("@") ? name.split("@")[0]!.replace(/[._-]+/g, " ") : name;
  const first = base.split(/\s+/)[0] ?? "";
  return first ? first[0]!.toUpperCase() + first.slice(1) : "";
}
