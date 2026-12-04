import { createHash, createHmac, timingSafeEqual } from "node:crypto";

export const DEFAULT_MAX_SKEW_MS = 60_000;
export const DEFAULT_NONCE_TTL_MS = 5 * 60_000;

export function sha256Hex(input) {
  return createHash("sha256").update(input ?? "").digest("hex");
}

export function canonicalString({ method, path, timestamp, nonce, rawBody }) {
  const m = String(method || "POST").toUpperCase();
  const p = String(path || "/").split("?")[0];
  const ts = String(timestamp ?? "");
  const n = String(nonce ?? "");
  const bodyHash = sha256Hex(typeof rawBody === "string" ? rawBody : JSON.stringify(rawBody ?? {}));
  return `${m}\n${p}\n${ts}\n${n}\n${bodyHash}`;
}

export function signAgentRequest({ secret, method, path, timestamp, nonce, rawBody }) {
  const payload = canonicalString({ method, path, timestamp, nonce, rawBody });
  return createHmac("sha256", secret).update(payload).digest("hex");
}

export class NonceStore {
  constructor(ttlMs = DEFAULT_NONCE_TTL_MS) {
    this.ttlMs = ttlMs;
    this.seen = new Map();
  }

  consume(nonce, now = Date.now()) {
    this.prune(now);
    if (this.seen.has(nonce)) return false;
    this.seen.set(nonce, now + this.ttlMs);
    return true;
  }

  prune(now = Date.now()) {
    for (const [k, exp] of this.seen.entries()) {
      if (exp <= now) this.seen.delete(k);
    }
  }
}

export function verifySignedHeaders({
  headers,
  method,
  path,
  rawBody,
  expectedKeyId,
  secret,
  nonceStore,
  now = Date.now(),
  maxSkewMs = DEFAULT_MAX_SKEW_MS,
}) {
  if (!secret || String(secret).length < 16) {
    return { ok: false, status: 500, error: "Host agent secret is not configured" };
  }

  const keyId = String(headers["x-infra-key-id"] ?? "").trim();
  const timestampRaw = String(headers["x-infra-timestamp"] ?? "").trim();
  const nonce = String(headers["x-infra-nonce"] ?? "").trim();
  const signature = String(headers["x-infra-signature"] ?? "").trim().toLowerCase();

  if (!keyId || !timestampRaw || !nonce || !signature) {
    return { ok: false, status: 401, error: "Missing authentication headers" };
  }
  if (expectedKeyId && keyId !== expectedKeyId) {
    return { ok: false, status: 403, error: "Unknown key ID" };
  }
  if (!/^[A-Za-z0-9_-]{12,128}$/.test(nonce)) {
    return { ok: false, status: 400, error: "Invalid nonce format" };
  }
  if (!/^\d{10,16}$/.test(timestampRaw)) {
    return { ok: false, status: 400, error: "Invalid timestamp format" };
  }

  const ts = Number(timestampRaw);
  if (!Number.isFinite(ts) || Math.abs(now - ts) > maxSkewMs) {
    return { ok: false, status: 401, error: "Request timestamp expired or skewed" };
  }

  if (!/^[a-f0-9]{64}$/.test(signature)) {
    return { ok: false, status: 401, error: "Invalid HMAC signature format" };
  }

  const expectedSig = signAgentRequest({ secret, method, path, timestamp: timestampRaw, nonce, rawBody });
  const a = Buffer.from(signature, "hex");
  const b = Buffer.from(expectedSig, "hex");
  if (a.length !== b.length || !timingSafeEqual(a, b)) {
    return { ok: false, status: 403, error: "HMAC signature mismatch" };
  }

  if (nonceStore && !nonceStore.consume(nonce, now)) {
    return { ok: false, status: 409, error: "Replay detected: nonce already used" };
  }

  return { ok: true, keyId, timestamp: ts, nonce };
}
