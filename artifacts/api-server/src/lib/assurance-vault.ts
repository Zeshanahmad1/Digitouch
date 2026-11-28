/**
 * Messaging Assurance: secure storage for provider tokens saved from the app.
 * AES-256-GCM with a key derived (HKDF) from the server secret ASSURANCE_VAULT_KEY. Without that secret nothing is stored (never plaintext).
 * Output "v1.<iv>.<tag>.<cipher>" (base64url). A wrong key or a changed value opens as null, never as garbage.
 */
import { createCipheriv, createDecipheriv, hkdfSync, randomBytes } from "node:crypto";

type Env = Record<string, string | undefined>;
export const vaultReady = (env: Env = process.env): boolean => String(env.ASSURANCE_VAULT_KEY ?? "").length >= 32;
const keyOf = (env: Env): Buffer => Buffer.from(hkdfSync("sha256", String(env.ASSURANCE_VAULT_KEY ?? ""), "dt-assurance-vault-v1", "provider-secrets", 32));
const b64 = (b: Buffer) => b.toString("base64url");

export function seal(plain: string, env: Env = process.env): string {
  if (!vaultReady(env)) throw new Error("vault-not-configured");
  const iv = randomBytes(12);
  const c = createCipheriv("aes-256-gcm", keyOf(env), iv);
  const ct = Buffer.concat([c.update(String(plain), "utf8"), c.final()]);
  return ["v1", b64(iv), b64(c.getAuthTag()), b64(ct)].join(".");
}
export function open(sealed: string, env: Env = process.env): string | null {
  try {
    if (!vaultReady(env)) return null;
    const [v, iv, tag, ct] = String(sealed ?? "").split(".");
    if (v !== "v1" || !iv || !tag || !ct) return null;
    const d = createDecipheriv("aes-256-gcm", keyOf(env), Buffer.from(iv, "base64url"));
    d.setAuthTag(Buffer.from(tag, "base64url"));
    return Buffer.concat([d.update(Buffer.from(ct, "base64url")), d.final()]).toString("utf8");
  } catch { return null; }
}
/** What the screen may show of a secret: dots and the last four characters. */
export const hint = (token: string): string => (token.length >= 8 ? `••••${token.slice(-4)}` : "••••");
