import test from "node:test";
import assert from "node:assert/strict";
import { PROVIDERS, buildAuthorizeUrl, challengeFor, decryptText, encryptText, encryptionKeyOk, exchangeCode, hashState, missingSettings, needsRefresh, newState, parseTokenResponse, redirectUri, refreshTokens, stateValid } from "./oauth";

const env = { GOOGLE_OAUTH_CLIENT_ID: "gid", GOOGLE_OAUTH_CLIENT_SECRET: "gsec", SLACK_OAUTH_CLIENT_ID: "sid", SLACK_OAUTH_CLIENT_SECRET: "ssec" };
const KEY = "k".repeat(40);

test("encryption round-trips and rejects tampering / wrong key", () => {
  const box = encryptText("refresh-token-123", KEY);
  assert.ok(!box.includes("refresh-token"));
  assert.equal(decryptText(box, KEY), "refresh-token-123");
  assert.throws(() => decryptText(box, "x".repeat(40)));
  const parts = box.split("."); parts[3] = Buffer.from("evil").toString("base64url");
  assert.throws(() => decryptText(parts.join("."), KEY));
});

test("encryption key must be 32+ characters", () => {
  assert.equal(encryptionKeyOk({ CONNECTIONS_ENCRYPTION_KEY: "short" }), false);
  assert.equal(encryptionKeyOk({ CONNECTIONS_ENCRYPTION_KEY: KEY }), true);
});

test("missingSettings names what is absent", () => {
  assert.deepEqual(missingSettings("google", {}), ["GOOGLE_OAUTH_CLIENT_ID", "GOOGLE_OAUTH_CLIENT_SECRET", "CONNECTIONS_ENCRYPTION_KEY"]);
  assert.deepEqual(missingSettings("google", { ...env, CONNECTIONS_ENCRYPTION_KEY: KEY }), []);
});

test("redirect uri uses PUBLIC_APP_URL when set", () => {
  assert.equal(redirectUri("google", { PUBLIC_APP_URL: "https://noc.example.com/" }, { protocol: "http", host: "x" }), "https://noc.example.com/api/connections/google/callback");
  assert.equal(redirectUri("slack", {}, { protocol: "https", host: "a.b" }), "https://a.b/api/connections/slack/callback");
});

test("state is single use material: valid only for same member/provider and within ttl", () => {
  const s = newState();
  const p = { stateHash: hashState(s), memberId: 4, provider: "google" as const, verifier: null, createdAt: 1000 };
  assert.equal(stateValid(p, { state: s, memberId: 4, provider: "google" }, 2000), true);
  assert.equal(stateValid(p, { state: s, memberId: 5, provider: "google" }, 2000), false);
  assert.equal(stateValid(p, { state: s, memberId: 4, provider: "slack" }, 2000), false);
  assert.equal(stateValid(p, { state: "other", memberId: 4, provider: "google" }, 2000), false);
  assert.equal(stateValid(p, { state: s, memberId: 4, provider: "google" }, 1000 + 11 * 60_000), false);
});

test("authorize url carries PKCE, offline access and no client secret", () => {
  const u = new URL(buildAuthorizeUrl("google", env, { redirect: "https://a/cb", state: "st", challenge: challengeFor("v") }));
  assert.equal(u.hostname, "accounts.google.com");
  assert.equal(u.searchParams.get("client_id"), "gid");
  assert.equal(u.searchParams.get("code_challenge_method"), "S256");
  assert.equal(u.searchParams.get("access_type"), "offline");
  assert.ok(!u.toString().includes("gsec"));
});

test("slack uses user_scope and never scope", () => {
  const u = new URL(buildAuthorizeUrl("slack", env, { redirect: "https://a/cb", state: "st" }));
  assert.ok(u.searchParams.get("user_scope"));
  assert.equal(u.searchParams.get("scope"), null);
});

test("token parsing: google/microsoft and slack shapes", () => {
  const g = parseTokenResponse("google", { access_token: "a", refresh_token: "r", expires_in: 3600, scope: "x y" }, 0);
  assert.equal(g.accessToken, "a"); assert.equal(g.refreshToken, "r"); assert.equal(g.expiresAt, 3_600_000);
  const s = parseTokenResponse("slack", { ok: true, authed_user: { id: "U1", access_token: "xoxp-1", scope: "chat:write" }, team: { name: "T" } }, 0);
  assert.equal(s.accessToken, "xoxp-1");
  assert.throws(() => parseTokenResponse("google", { error: "invalid_grant" }, 0));
});

test("exchange and refresh send the secret only in the POST body to the fixed token url", async () => {
  const calls: { url: string; body: string }[] = [];
  const f = (async (url: string, init: RequestInit) => { calls.push({ url: String(url), body: String(init.body) }); return new Response(JSON.stringify({ access_token: "a", refresh_token: "r", expires_in: 3600 }), { status: 200 }); }) as unknown as typeof fetch;
  await exchangeCode("google", env, { code: "c", redirect: "https://a/cb", verifier: "v" }, f, 0);
  await refreshTokens("google", env, "r", f, 0);
  assert.equal(calls.length, 2);
  for (const c of calls) { assert.equal(c.url, PROVIDERS.google.tokenUrl("common")); assert.ok(c.body.includes("client_secret=gsec")); }
  assert.ok(calls[0].body.includes("code_verifier=v"));
});

test("needsRefresh within one minute of expiry", () => {
  assert.equal(needsRefresh(null, 0), false);
  assert.equal(needsRefresh(100_000, 50_000), true);
  assert.equal(needsRefresh(1_000_000, 50_000), false);
});
