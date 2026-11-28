import { test } from "node:test";
import assert from "node:assert/strict";
import { ensureWebhookSecret, pickStored, generateSecret, isAuto, SECRET_NAME } from "./webhook-secret.ts";

const mk = (env: Record<string, string | undefined>, rows: any[] = []) => ({
  env, rows,
  load: async () => rows,
  save: async (p: any) => { rows.push({ id: rows.length + 1, payload: p }); },
});

test("a secret already in the server secrets is never replaced", async () => {
  const d = mk({ [SECRET_NAME]: "x".repeat(20) });
  assert.equal((await ensureWebhookSecret(d)).source, "env");
  assert.equal(d.rows.length, 0);
  assert.equal(d.env[SECRET_NAME], "x".repeat(20));
});
test("with nothing set, a strong secret is generated once and put in the environment", async () => {
  const d = mk({});
  assert.equal((await ensureWebhookSecret(d)).source, "generated");
  assert.equal(d.rows.length, 1);
  assert.ok(String(d.env[SECRET_NAME]).length >= 32);
  assert.ok(isAuto(d.env));
});
test("a restart reuses the stored secret and does not create another", async () => {
  const d = mk({});
  await ensureWebhookSecret(d);
  const first = d.env[SECRET_NAME];
  const e2 = mk({}, d.rows);
  assert.equal((await ensureWebhookSecret(e2)).source, "stored");
  assert.equal(e2.env[SECRET_NAME], first);
  assert.equal(d.rows.length, 1);
});
test("too-short environment values are ignored, newest stored row wins", async () => {
  const rows = [
    { id: 1, payload: { name: SECRET_NAME, value: "a".repeat(20) } },
    { id: 5, payload: { name: SECRET_NAME, value: "b".repeat(20) } },
    { id: 9, payload: { name: SECRET_NAME, value: "short" } },
    { id: 7, payload: { name: "OTHER", value: "c".repeat(20) } },
  ];
  assert.equal(pickStored(rows), "b".repeat(20));
  const d = mk({ [SECRET_NAME]: "short" }, rows);
  assert.equal((await ensureWebhookSecret(d)).source, "stored");
  assert.equal(d.env[SECRET_NAME], "b".repeat(20));
});
test("generated secrets are unique and long", () => {
  assert.notEqual(generateSecret(), generateSecret());
  assert.ok(generateSecret().length >= 64);
});
