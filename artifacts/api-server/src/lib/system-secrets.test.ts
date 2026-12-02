import { test } from "node:test";
import assert from "node:assert/strict";
import { ensureSystemSecrets, getManagedSecretsStatus, MANAGED_SECRETS, pickStoredSecret } from "./system-secrets";

test("ensureSystemSecrets generates random 64-char hex keys and persists them across reloads", async () => {
  const rows: { id: number; payload: Record<string, unknown> }[] = [];
  const env: Record<string, string | undefined> = { SESSION_SECRET: "explicit-operator-supplied-secret-value-1234" };

  const first = await ensureSystemSecrets({
    env,
    load: async () => rows,
    save: async (payload) => { rows.push({ id: rows.length + 1, payload }); },
  });

  assert.equal(first.length, MANAGED_SECRETS.length);
  assert.equal(first.find((x) => x.name === "SESSION_SECRET")?.source, "env");
  assert.equal(env.SESSION_SECRET, "explicit-operator-supplied-secret-value-1234");
  assert.equal(first.find((x) => x.name === "ASSURANCE_VAULT_KEY")?.source, "generated");
  assert.equal(String(env.ASSURANCE_VAULT_KEY).length, 64);
  assert.equal(String(env.CONNECTIONS_ENCRYPTION_KEY).length, 64);

  // Second boot with persisted operator env + fresh runtime sees stored keys and never regenerates
  const env2: Record<string, string | undefined> = { SESSION_SECRET: "explicit-operator-supplied-secret-value-1234" };
  const second = await ensureSystemSecrets({
    env: env2,
    load: async () => rows,
    save: async () => { throw new Error("should not regenerate stored keys"); },
  });
  assert.equal(env2.ASSURANCE_VAULT_KEY, env.ASSURANCE_VAULT_KEY);
  assert.equal(second.find((x) => x.name === "ASSURANCE_VAULT_KEY")?.source, "stored");
  assert.equal(second.find((x) => x.name === "SESSION_SECRET")?.source, "env");
  assert.equal(pickStoredSecret(rows, "UTILITY_QR_SECRET", 16), env2.UTILITY_QR_SECRET);

  // If operator removes SESSION_SECRET later, it auto-provisions seamlessly
  const env3: Record<string, string | undefined> = {};
  const third = await ensureSystemSecrets({
    env: env3,
    load: async () => rows,
    save: async (payload) => { rows.push({ id: rows.length + 1, payload }); },
  });
  assert.equal(third.find((x) => x.name === "SESSION_SECRET")?.source, "generated");
  assert.equal(String(env3.SESSION_SECRET).length, 64);

  const status = getManagedSecretsStatus(env3);
  assert.ok(status.every((s) => s.configured));
});
