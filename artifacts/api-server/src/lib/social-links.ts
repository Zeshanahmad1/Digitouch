/**
 * My Connected Accounts (saved links). Pure logic only (no database, no express) so it is unit-tested.
 * These are plain saved links: no passwords, no tokens, no "connected" claim. Real OAuth connections
 * (Google / Microsoft / Slack) live in routes/connections.ts and are a separate thing.
 */
export const LINK_ENTITY = "social-link";
export const PLATFORMS = ["linkedin", "facebook", "instagram", "x", "github", "youtube", "tiktok", "website", "other"] as const;
export const VISIBILITIES = ["private", "hr", "everyone"] as const;
export type Platform = (typeof PLATFORMS)[number];
export type Visibility = (typeof VISIBILITIES)[number];
export const MAX_LINKS_PER_USER = 30;

export type LinkData = {
  ownerId: number;
  platform: Platform;
  label: string;
  url: string;
  visibility: Visibility;
  note: string;
  order: number;
  pinned: boolean;
};

const HOSTS: Partial<Record<Platform, string[]>> = {
  linkedin: ["linkedin.com", "lnkd.in"],
  facebook: ["facebook.com", "fb.com", "fb.me"],
  instagram: ["instagram.com"],
  x: ["x.com", "twitter.com"],
  github: ["github.com"],
  youtube: ["youtube.com", "youtu.be"],
  tiktok: ["tiktok.com"],
};
const clean = (v: unknown) => String(v ?? "").trim();
const pick = <T extends string>(v: unknown, list: readonly T[], fallback: T): T => (list.includes(clean(v).toLowerCase() as T) ? (clean(v).toLowerCase() as T) : fallback);

/** Accepts "linkedin.com/in/x" or a full address. Only http/https, no embedded user:password, no private/local hosts. */
export function normalizeUrl(raw: unknown): { ok: true; url: string; host: string } | { ok: false; error: string } {
  let v = clean(raw);
  if (!v) return { ok: false, error: "Paste the address of the profile." };
  if (v.length > 500) return { ok: false, error: "The address is too long (max 500 characters)." };
  if (/^[a-z][a-z0-9+.-]*:/i.test(v) && !/^https?:\/\//i.test(v)) return { ok: false, error: "Only http or https addresses are allowed." };
  if (!/^https?:\/\//i.test(v)) v = `https://${v}`;
  let u: URL;
  try { u = new URL(v); } catch { return { ok: false, error: "That is not a valid web address." }; }
  if (u.protocol !== "https:" && u.protocol !== "http:") return { ok: false, error: "Only http or https addresses are allowed." };
  if (u.username || u.password) return { ok: false, error: "The address must not contain a username or password." };
  const host = u.hostname.toLowerCase();
  if (!host.includes(".") || host === "localhost" || /^(\d{1,3}\.){3}\d{1,3}$/.test(host) || host.endsWith(".local") || host.endsWith(".internal")) return { ok: false, error: "Use a public web address." };
  return { ok: true, url: u.toString(), host };
}

export const hostMatches = (host: string, platform: Platform) => {
  const allowed = HOSTS[platform];
  return !allowed || allowed.some((d) => host === d || host.endsWith(`.${d}`));
};

/** Never accept something that looks like a saved password. */
const looksLikeSecret = (s: string) => /\b(password|passwd|pwd|passcode|otp|token|secret)\b\s*[:=]/i.test(s);

export function buildLink(body: Record<string, unknown>, prev: LinkData | undefined, ownerId: number, nextOrder: number): { ok: true; value: LinkData } | { ok: false; error: string } {
  const platform = body.platform === undefined && prev ? prev.platform : pick(body.platform, PLATFORMS, "other");
  const urlIn = body.url === undefined && prev ? prev.url : body.url;
  const n = normalizeUrl(urlIn);
  if (!n.ok) return n;
  if (!hostMatches(n.host, platform)) return { ok: false, error: `That address does not look like a ${platform === "x" ? "X / Twitter" : platform} link. Choose "Other" for a different site.` };
  const label = clean(body.label ?? prev?.label ?? "").slice(0, 80) || n.host;
  const note = clean(body.note ?? prev?.note ?? "").slice(0, 200);
  if (looksLikeSecret(label) || looksLikeSecret(note)) return { ok: false, error: "Do not save passwords or codes here. Only the public profile address is needed." };
  const visibility = body.visibility === undefined && prev ? prev.visibility : pick(body.visibility, VISIBILITIES, "private");
  return { ok: true, value: { ownerId, platform, label, url: n.url, visibility, note, order: prev?.order ?? nextOrder, pinned: body.pinned === undefined ? prev?.pinned ?? false : body.pinned === true } };
}

const HR_VIEWERS = new Set(["hr_manager", "ceo", "director", "superadmin"]);
/** Owner always; "everyone" any signed-in person; "hr" only HR Manager, CEO, Director Operations, Cloud Administrator; "private" nobody else. */
export function canViewLink(link: Pick<LinkData, "ownerId" | "visibility">, viewerId: number, viewerRole: string): boolean {
  if (link.ownerId === viewerId) return true;
  if (link.visibility === "everyone") return true;
  if (link.visibility === "hr") return HR_VIEWERS.has(viewerRole);
  return false;
}

export const compareLinks = (a: LinkData, b: LinkData) => Number(b.pinned) - Number(a.pinned) || a.order - b.order;
