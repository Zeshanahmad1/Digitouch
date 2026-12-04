/**
 * Automatic runtime cryptographic secret provisioning.
 * If an operator sets a secret explicitly in the server environment / shell, that value ALWAYS takes precedence.
 * Otherwise a cryptographically random 32-byte hex key (64 chars) is generated once on first boot, stored
 * append-only in `system-secret`, and loaded into `process.env` at startup so encrypted vaults, signed QR/chat
 * links, route mitigation webhooks, and session signing work out of the box without manual secret entry.
 */
import { randomBytes } from "node:crypto";
import { SECRET_ENTITY, type SecretDeps, type SecretRow } from "./webhook-secret";

export type ManagedSecretSpec = {
  name: string;
  minLength: number;
  purpose: string;
  rotatable: boolean;
};

export const MANAGED_SECRETS: ManagedSecretSpec[] = [
  { name: "ASSURANCE_VAULT_KEY", minLength: 32, purpose: "AES-256-GCM encryption for Messaging Assurance provider tokens & webhook secrets", rotatable: false },
  { name: "CONNECTIONS_ENCRYPTION_KEY", minLength: 32, purpose: "AES-256-GCM encryption for OAuth & work tool connections", rotatable: false },
  { name: "INFRA_VAULT_KEY", minLength: 32, purpose: "AES-256-GCM encryption for VPS host-agent credentials and tenant restore snapshots", rotatable: false },
  { name: "SESSION_SECRET", minLength: 32, purpose: "HMAC signing fallback for internal tokens & sessions", rotatable: true },
  { name: "UTILITY_QR_SECRET", minLength: 16, purpose: "Signature key for Utility Center signed QR payloads", rotatable: true },
  { name: "SUPPORT_CHAT_SECRET", minLength: 16, purpose: "Token signing key for Live Support guest chat portals", rotatable: true },
  { name: "CAREERS_FORM_SECRET", minLength: 16, purpose: "Signature key for public Careers & Assessment submission forms", rotatable: true },
  { name: "ROUTE_MITIGATION_SECRET", minLength: 16, purpose: "HMAC signature key for Alaris & Network Guard route mitigation webhooks", rotatable: true },
  { name: "SUPERADMIN_BOOTSTRAP_KEY", minLength: 24, purpose: "One-time cryptographic claim key for Cloud Administrator recovery", rotatable: true },
];

export type SecretStatusItem = {
  name: string;
  purpose: string;
  configured: boolean;
  source: "env" | "stored" | "generated" | "unset";
  length: number;
  rotatable: boolean;
};

const autoTracked = new Set<string>();
const validFor = (v: unknown, minLength: number) => typeof v === "string" && v.trim().length >= minLength;

export const generateRandomHexKey = (bytes = 32): string => randomBytes(bytes).toString("hex");

export function pickStoredSecret(rows: SecretRow[], name: string, minLength: number): string {
  const mine = rows
    .filter((r) => r.payload?.name === name && validFor(r.payload?.value, minLength))
    .sort((a, b) => b.id - a.id);
  return mine.length ? String(mine[0].payload.value).trim() : "";
}

export async function ensureSystemSecrets(d: SecretDeps): Promise<SecretStatusItem[]> {
  const existingRows = await d.load();
  const gen = d.generate ?? (() => generateRandomHexKey(32));
  const out: SecretStatusItem[] = [];

  for (const spec of MANAGED_SECRETS) {
    const cur = d.env[spec.name];
    if (validFor(cur, spec.minLength) && !autoTracked.has(spec.name)) {
      out.push({ name: spec.name, purpose: spec.purpose, configured: true, source: "env", length: String(cur).length, rotatable: spec.rotatable });
      continue;
    }

    const stored = pickStoredSecret(existingRows, spec.name, spec.minLength);
    if (stored) {
      d.env[spec.name] = stored;
      autoTracked.add(spec.name);
      out.push({ name: spec.name, purpose: spec.purpose, configured: true, source: "stored", length: stored.length, rotatable: spec.rotatable });
      continue;
    }

    const fresh = gen();
    await d.save({ name: spec.name, value: fresh, createdAt: new Date().toISOString() });
    const reloaded = await d.load();
    const settled = pickStoredSecret(reloaded, spec.name, spec.minLength) || fresh;
    d.env[spec.name] = settled;
    autoTracked.add(spec.name);
    out.push({ name: spec.name, purpose: spec.purpose, configured: true, source: "generated", length: settled.length, rotatable: spec.rotatable });
  }

  return out;
}

export function getManagedSecretsStatus(env: Record<string, string | undefined>): SecretStatusItem[] {
  return MANAGED_SECRETS.map((spec) => {
    const val = String(env[spec.name] ?? "").trim();
    const configured = val.length >= spec.minLength;
    return {
      name: spec.name,
      purpose: spec.purpose,
      configured,
      source: !configured ? "unset" : autoTracked.has(spec.name) ? "generated" : "env",
      length: val.length,
      rotatable: spec.rotatable,
    };
  });
}

export function isAutoManagedSecret(name: string): boolean {
  return autoTracked.has(name);
}

export { SECRET_ENTITY };
