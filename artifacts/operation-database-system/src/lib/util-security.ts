/**
 * Security utilities. Everything runs in the browser with the Web Crypto API: nothing typed or generated here is sent to the server,
 * stored, or logged. Passwords and tokens come from crypto.getRandomValues with rejection sampling (no modulo bias).
 */
const webcrypto = (): Crypto => { const c = (globalThis as { crypto?: Crypto }).crypto; if (!c?.getRandomValues) throw new Error("Secure random numbers are not available in this browser."); return c; };

/** Uniform random integer in [0, max). */
export function randomInt(max: number): number {
  if (!Number.isInteger(max) || max <= 0 || max > 2 ** 32) throw new Error("Invalid range");
  const limit = Math.floor(2 ** 32 / max) * max;
  const buf = new Uint32Array(1);
  do webcrypto().getRandomValues(buf); while (buf[0] >= limit);
  return buf[0] % max;
}

export const SETS = { lower: "abcdefghijkmnopqrstuvwxyz", upper: "ABCDEFGHJKLMNPQRSTUVWXYZ", digits: "23456789", symbols: "!@#$%^&*()-_=+[]{};:,.?" };
export const SETS_FULL = { lower: "abcdefghijklmnopqrstuvwxyz", upper: "ABCDEFGHIJKLMNOPQRSTUVWXYZ", digits: "0123456789", symbols: SETS.symbols };

export type PwOptions = { length: number; lower: boolean; upper: boolean; digits: boolean; symbols: boolean; avoidAmbiguous: boolean };
export function generatePassword(o: PwOptions): string {
  const src = o.avoidAmbiguous ? SETS : SETS_FULL;
  const pools = (["lower", "upper", "digits", "symbols"] as const).filter((k) => o[k]).map((k) => src[k]);
  if (!pools.length) throw new Error("Choose at least one character type.");
  const length = Math.min(Math.max(Math.trunc(o.length), pools.length), 128);
  const all = pools.join("");
  const out = pools.map((p) => p[randomInt(p.length)]); // one of every chosen type
  while (out.length < length) out.push(all[randomInt(all.length)]);
  for (let i = out.length - 1; i > 0; i--) { const j = randomInt(i + 1); [out[i], out[j]] = [out[j], out[i]]; }
  return out.join("");
}

export function generatePassphrase(words: string[], count: number, sep = "-"): string {
  if (words.length < 256) throw new Error("Word list too small");
  return Array.from({ length: Math.min(Math.max(count, 3), 12) }, () => words[randomInt(words.length)]).join(sep);
}

export function generateToken(bytes: number, format: "hex" | "base64url"): string {
  const n = Math.min(Math.max(Math.trunc(bytes), 8), 128);
  const b = webcrypto().getRandomValues(new Uint8Array(n));
  return format === "hex" ? Array.from(b, (x) => x.toString(16).padStart(2, "0")).join("") : toBase64(b).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

const COMMON = ["password", "123456", "qwerty", "letmein", "welcome", "admin", "iloveyou", "monkey", "dragon", "abc123", "pakistan", "digitouch", "login", "passw0rd", "111111", "000000"];
export type Strength = { score: 0 | 1 | 2 | 3 | 4; label: string; entropyBits: number; notes: string[] };
/** Estimate only: character-pool entropy minus penalties for common words, repeats and sequences. It cannot know if a password was leaked. */
export function passwordStrength(pw: string): Strength {
  const notes: string[] = [];
  if (!pw) return { score: 0, label: "Empty", entropyBits: 0, notes: [] };
  let pool = 0;
  if (/[a-z]/.test(pw)) pool += 26; if (/[A-Z]/.test(pw)) pool += 26; if (/\d/.test(pw)) pool += 10; if (/[^A-Za-z0-9]/.test(pw)) pool += 32;
  let bits = pw.length * Math.log2(Math.max(pool, 2));
  const lower = pw.toLowerCase();
  if (COMMON.some((c) => lower.includes(c))) { bits = Math.min(bits, 28); notes.push("Contains a very common password or word."); }
  if (/(.)\1{2,}/.test(pw)) { bits -= 8; notes.push("Repeated characters."); }
  if (/(0123|1234|2345|3456|4567|5678|6789|abcd|bcde|cdef|qwer|asdf|zxcv)/i.test(pw)) { bits -= 10; notes.push("Keyboard or number sequence."); }
  if (new Set(pw).size < pw.length / 2) { bits -= 6; notes.push("Few different characters."); }
  if (pw.length < 12) notes.push("Use at least 12 characters.");
  bits = Math.max(0, Math.round(bits));
  const score = (bits < 36 ? 0 : bits < 60 ? 1 : bits < 80 ? 2 : bits < 100 ? 3 : 4) as Strength["score"];
  return { score, label: ["Very weak", "Weak", "Fair", "Strong", "Very strong"][score], entropyBits: bits, notes };
}

export async function sha256Hex(text: string): Promise<string> {
  const subtle = (globalThis as { crypto?: Crypto }).crypto?.subtle;
  if (!subtle) throw new Error("Hashing needs a secure (https) page.");
  const d = await subtle.digest("SHA-256", new TextEncoder().encode(text));
  return Array.from(new Uint8Array(d), (x) => x.toString(16).padStart(2, "0")).join("");
}

/* --------------------------- encoding (UTF-8 safe) --------------------------- */
export function toBase64(bytes: Uint8Array): string { let s = ""; for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000)); return btoa(s); }
export const base64Encode = (t: string, urlSafe = false): string => { const b = toBase64(new TextEncoder().encode(t)); return urlSafe ? b.replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "") : b; };
export function base64Decode(t: string): { text: string } | { error: string } {
  try {
    let s = String(t).trim().replace(/\s+/g, "").replace(/-/g, "+").replace(/_/g, "/");
    if (!/^[A-Za-z0-9+/]*={0,2}$/.test(s)) return { error: "That is not valid Base64." };
    while (s.length % 4) s += "=";
    const bin = atob(s); const bytes = Uint8Array.from(bin, (c) => c.charCodeAt(0));
    return { text: new TextDecoder("utf-8", { fatal: true }).decode(bytes) };
  } catch { return { error: "That is not valid Base64 text (or it does not hold UTF-8 text)." }; }
}
export const urlEncode = (t: string, whole = false): string => (whole ? encodeURI(t) : encodeURIComponent(t));
export function urlDecode(t: string): { text: string } | { error: string } { try { return { text: decodeURIComponent(String(t).replace(/\+/g, " ")) }; } catch { return { error: "That is not valid percent-encoding." }; } }
export const hexEncode = (t: string): string => Array.from(new TextEncoder().encode(t), (x) => x.toString(16).padStart(2, "0")).join("");
export function hexDecode(t: string): { text: string } | { error: string } {
  const h = String(t).replace(/\s+|0x/gi, "");
  if (!/^([0-9a-fA-F]{2})*$/.test(h)) return { error: "Hex text needs an even number of 0-9 / A-F digits." };
  try { return { text: new TextDecoder("utf-8", { fatal: true }).decode(Uint8Array.from(h.match(/../g) ?? [], (x) => parseInt(x, 16))) }; } catch { return { error: "Those bytes are not valid UTF-8 text." }; }
}
export const htmlEscape = (t: string): string => t.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c] as string));
const HTML_UNESCAPE: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', "#39": "'" };
export const htmlUnescape = (t: string): string => t.replace(/&(amp|lt|gt|quot|#39);/g, (_m: string, k: string) => HTML_UNESCAPE[k] ?? "");
