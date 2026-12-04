/**
 * Cryptographic helpers for Infrastructure vault encryption and host-agent HMAC signing.
 * Secrets (host-agent HMAC shared secrets, tenant restore snapshots) are encrypted at rest
 * with AES-256-GCM and HKDF-SHA256 — never stored or returned in plaintext.
 */
import { createCipheriv, createDecipheriv, createHash, createHmac, hkdfSync, randomBytes } from "node:crypto";

type Env = Record<string, string | undefined>;

function resolveRawVaultSecret(env: Env = process.env): string {
  const candidate =
    String(env.INFRA_VAULT_KEY ?? "").trim() ||
    String(env.CONNECTIONS_ENCRYPTION_KEY ?? "").trim() ||
    String(env.ASSURANCE_VAULT_KEY ?? "").trim() ||
    String(env.SESSION_SECRET ?? "").trim();
  if (candidate.length < 16) {
    throw new Error("INFRA_VAULT_KEY (or equivalent 32+ char vault key) is required before encrypting infrastructure secrets.");
  }
  return candidate;
}

export function infraVaultReady(env: Env = process.env): boolean {
  try {
    return resolveRawVaultSecret(env).length >= 16;
  } catch {
    return false;
  }
}

function deriveKey(env: Env = process.env): Buffer {
  return Buffer.from(
    hkdfSync("sha256", resolveRawVaultSecret(env), "dt-infra-vault-v1", "infra-secrets", 32),
  );
}

export function encryptInfraSecret(plaintext: string, env: Env = process.env): string {
  const key = deriveKey(env);
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  const encrypted = Buffer.concat([cipher.update(plaintext, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `v1:${iv.toString("hex")}:${tag.toString("hex")}:${encrypted.toString("hex")}`;
}

export function decryptInfraSecret(ciphertext: string, env: Env = process.env): string {
  const parts = String(ciphertext ?? "").split(":");
  if (parts.length !== 4 || parts[0] !== "v1") {
    throw new Error("Invalid encrypted secret envelope");
  }
  const [, ivHex, tagHex, dataHex] = parts;
  const key = deriveKey(env);
  const decipher = createDecipheriv("aes-256-gcm", key, Buffer.from(ivHex, "hex"));
  decipher.setAuthTag(Buffer.from(tagHex, "hex"));
  const decrypted = Buffer.concat([decipher.update(Buffer.from(dataHex, "hex")), decipher.final()]);
  return decrypted.toString("utf8");
}

export function sha256Hex(input: string): string {
  return createHash("sha256").update(input).digest("hex");
}

export function maskSecretPreview(secret: string): string {
  const clean = String(secret ?? "").trim();
  if (!clean) return "";
  if (clean.length <= 8) return "••••••••";
  return `${clean.slice(0, 4)}••••${clean.slice(-4)}`;
}

export function buildSignedAgentHeaders(opts: {
  keyId: string;
  secret: string;
  method: string;
  path: string;
  rawBody: string;
  timestamp?: number;
  nonce?: string;
}): Record<string, string> {
  const ts = String(opts.timestamp ?? Date.now());
  const nonce = opts.nonce ?? randomBytes(16).toString("hex");
  const method = opts.method.toUpperCase();
  const cleanPath = opts.path.split("?")[0];
  const bodyHash = sha256Hex(opts.rawBody);
  const canonical = `${method}\n${cleanPath}\n${ts}\n${nonce}\n${bodyHash}`;
  const sig = createHmac("sha256", opts.secret).update(canonical).digest("hex");

  return {
    "content-type": "application/json",
    "x-infra-key-id": opts.keyId,
    "x-infra-timestamp": ts,
    "x-infra-nonce": nonce,
    "x-infra-signature": sig,
  };
}
