/**
 * "Connect your account": per-user OAuth connections (Google, Microsoft, Slack).
 *
 *   GET    /connections                    my connections + which providers are switched on (no tokens, ever)
 *   POST   /connections/:provider/start    returns the provider sign-in address (state + PKCE stored server-side)
 *   GET    /connections/:provider/callback provider sends the browser back here; the code is exchanged on the server
 *   DELETE /connections/:provider          disconnect my account (best-effort revoke at the provider)
 *   GET    /connections/setup              Cloud Administrator: redirect addresses, missing server settings, steps
 *   GET    /connections/admin              staff: who connected what (no tokens)
 *   DELETE /connections/admin/:id          Cloud Administrator: remove someone's connection
 *
 * Mounted after the sign-in middleware, so req.member is always the signed-in person. A connection belongs to ONE member
 * and is only ever used for that member's own actions.
 */
import { Router, type IRouter, type Request, type Response } from "express";
import { deleteRow, getRow, insertRow, rows, saveRow, type Row } from "../lib/noc-engine";
import {
  PROVIDERS, PROVIDER_IDS, SCOPE_NOTES, buildAuthorizeUrl, challengeFor, decryptText, encryptText, encryptionKeyOk, exchangeCode, hashState, isProvider,
  missingSettings, needsRefresh, newState, newVerifier, redirectUri, refreshTokens, stateValid, tenantOf, type PendingState, type ProviderId,
} from "../lib/oauth";
import { accountEmail, ProviderError } from "../lib/provider-api";
import { logger } from "../lib/logger";
import { activity, records, type Stored } from "./operation";

const router: IRouter = Router();
export const CONN = "user-connection", PENDING = "oauth-pending";
const clean = (v: unknown) => String(v ?? "").trim();
const memberOf = (req: Request) => (req as Request & { member?: Stored }).member;
const roleOf = (req: Request) => clean(memberOf(req)?.payload.role) || "member";
const notFound = (res: Response) => { res.status(404).json({ error: "Not found" }); };
const keyOf = () => String(process.env.CONNECTIONS_ENCRYPTION_KEY ?? "");

function reqBase(req: Request) {
  const proto = clean(req.headers["x-forwarded-proto"]).split(",")[0] || req.protocol;
  const host = clean(req.headers["x-forwarded-host"]).split(",")[0] || clean(req.get("host"));
  return { protocol: proto, host };
}

async function myConnection(memberId: number, provider: ProviderId): Promise<Row | undefined> {
  return (await rows(CONN)).find((r) => Number(r.payload.memberId) === memberId && r.payload.provider === provider);
}

/**
 * Runs `fn` with a fresh access token of THIS member's connection. Refreshes when needed, marks the connection
 * "needs_reconnect" when the provider says the grant is gone, and never exposes the token to callers' responses.
 */
export async function withToken<T>(memberId: number, provider: ProviderId, fn: (token: string, row: Row) => Promise<T>): Promise<T> {
  const row = await myConnection(memberId, provider);
  if (!row || row.payload.status === "needs_reconnect") throw new ProviderError(`Connect your ${PROVIDERS[provider].label} account first.`, 409);
  if (!encryptionKeyOk(process.env)) throw new ProviderError("Account connections are not switched on for this server.", 503);
  let token: string;
  try {
    token = decryptText(clean(row.payload.accessEnc), keyOf());
    if (needsRefresh(Number(row.payload.expiresAt) || null, Date.now()) && row.payload.refreshEnc) {
      const t = await refreshTokens(provider, process.env, decryptText(clean(row.payload.refreshEnc), keyOf()));
      token = t.accessToken;
      await saveRow(CONN, row.id, { ...row.payload, accessEnc: encryptText(t.accessToken, keyOf()), refreshEnc: t.refreshToken ? encryptText(t.refreshToken, keyOf()) : row.payload.refreshEnc, expiresAt: t.expiresAt });
    }
  } catch (e) {
    await saveRow(CONN, row.id, { ...row.payload, status: "needs_reconnect" }).catch(() => undefined);
    throw new ProviderError(e instanceof Error && !/Unreadable/.test(e.message) ? e.message : "The stored connection cannot be used. Connect the account again.", 409);
  }
  try {
    const out = await fn(token, row);
    await saveRow(CONN, row.id, { ...(await getRow(CONN, row.id))?.payload ?? row.payload, lastUsedAt: new Date().toISOString() }).catch(() => undefined);
    return out;
  } catch (e) {
    if (e instanceof ProviderError && e.status === 401) await saveRow(CONN, row.id, { ...row.payload, status: "needs_reconnect" }).catch(() => undefined);
    throw e;
  }
}

const view = (r: Row) => ({ id: r.id, provider: r.payload.provider as string, accountEmail: clean(r.payload.accountEmail) || null, accountName: clean(r.payload.accountName) || null, scopes: Array.isArray(r.payload.scopes) ? r.payload.scopes : [], connectedAt: clean(r.payload.connectedAt), lastUsedAt: clean(r.payload.lastUsedAt) || null, status: clean(r.payload.status) || "active" });

router.get("/connections", async (req, res) => {
  const me = memberOf(req); if (!me) return void res.status(401).json({ error: "Unauthorized" });
  const mine = (await rows(CONN)).filter((r) => Number(r.payload.memberId) === me.id);
  const cloud = roleOf(req) === "superadmin";
  res.set("Cache-Control", "no-store");
  res.json({
    encryptionReady: encryptionKeyOk(process.env),
    providers: PROVIDER_IDS.map((id) => {
      const missing = missingSettings(id, process.env);
      const c = mine.find((r) => r.payload.provider === id);
      return { id, label: PROVIDERS[id].label, features: PROVIDERS[id].features, available: missing.length === 0, ...(cloud ? { missing } : {}), connection: c ? view(c) : null };
    }),
  });
});

router.post("/connections/:provider/start", async (req, res) => {
  const me = memberOf(req); if (!me) return void res.status(401).json({ error: "Unauthorized" });
  if (roleOf(req) === "read_only_member") return void notFound(res);
  const id = req.params.provider;
  if (!isProvider(id)) return void notFound(res);
  if (missingSettings(id, process.env).length) return void res.status(409).json({ error: "This connection is not switched on yet. Ask the Cloud Administrator to finish the setup." });
  const now = Date.now();
  for (const p of (await rows(PENDING)).filter((p) => Number(p.payload.memberId) === me.id || now - Number(p.payload.createdAt) > 60 * 60_000)) await deleteRow(PENDING, p.id).catch(() => undefined);
  const state = newState();
  const verifier = PROVIDERS[id].pkce ? newVerifier() : null;
  await insertRow(PENDING, { stateHash: hashState(state), memberId: me.id, provider: id, verifier, createdAt: now } satisfies PendingState);
  const url = buildAuthorizeUrl(id, process.env, { redirect: redirectUri(id, process.env, reqBase(req)), state, challenge: verifier ? challengeFor(verifier) : undefined });
  res.json({ url });
});

router.get("/connections/:provider/callback", async (req, res) => {
  const back = (q: string) => res.redirect(302, `/my-connections?${q}`);
  const me = memberOf(req); if (!me) return void res.status(401).json({ error: "Unauthorized" });
  const id = req.params.provider;
  if (!isProvider(id)) return void notFound(res);
  if (req.query.error) return void back(`error=${encodeURIComponent(`${PROVIDERS[id].label} did not allow the connection.`)}`);
  const state = clean(req.query.state), code = clean(req.query.code);
  const pendings = await rows(PENDING);
  const pending = pendings.find((p) => p.payload.stateHash === hashState(state));
  if (pending) await deleteRow(PENDING, pending.id).catch(() => undefined); // single use, even when it fails below
  if (!pending || !code || !stateValid(pending.payload as unknown as PendingState, { state, memberId: me.id, provider: id }, Date.now())) {
    return void back(`error=${encodeURIComponent("The sign-in expired or did not match. Please try again.")}`);
  }
  try {
    const tokens = await exchangeCode(id, process.env, { code, redirect: redirectUri(id, process.env, reqBase(req)), verifier: clean(pending.payload.verifier) || null });
    const who = id === "slack" ? { id: tokens.accountId, email: null as string | null } : await accountEmail(fetch, id, tokens.accessToken);
    const payload = {
      memberId: me.id, provider: id, accountEmail: who.email, accountId: who.id ?? tokens.accountId, accountName: tokens.accountName, scopes: tokens.scopes.length ? tokens.scopes : PROVIDERS[id].scopes,
      accessEnc: encryptText(tokens.accessToken, keyOf()), refreshEnc: tokens.refreshToken ? encryptText(tokens.refreshToken, keyOf()) : null, expiresAt: tokens.expiresAt,
      connectedAt: new Date().toISOString(), lastUsedAt: null, status: "active",
    };
    const old = await myConnection(me.id, id);
    // Google only returns a refresh token on first consent; keep the old one if this answer has none.
    if (old) await saveRow(CONN, old.id, { ...payload, refreshEnc: payload.refreshEnc ?? old.payload.refreshEnc ?? null });
    else await insertRow(CONN, payload);
    await activity("Account connected", "security", `${clean(me.payload.name) || "A member"} connected ${PROVIDERS[id].label}`).catch(() => undefined);
    back(`connected=${id}`);
  } catch (e) {
    logger.warn({ provider: id, reason: e instanceof Error ? e.message.slice(0, 120) : "error" }, "Account connection failed");
    back(`error=${encodeURIComponent(e instanceof Error ? e.message.slice(0, 160) : "The connection failed.")}`);
  }
});

router.delete("/connections/:provider", async (req, res) => {
  const me = memberOf(req); if (!me) return void res.status(401).json({ error: "Unauthorized" });
  const id = req.params.provider;
  if (!isProvider(id)) return void notFound(res);
  const row = await myConnection(me.id, id);
  if (!row) return void res.status(204).end();
  try {
    const token = decryptText(clean(row.payload.accessEnc), keyOf());
    if (id === "google") await fetch("https://oauth2.googleapis.com/revoke", { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" }, body: new URLSearchParams({ token }).toString(), signal: AbortSignal.timeout(8000) });
    if (id === "slack") await fetch("https://slack.com/api/auth.revoke", { method: "POST", headers: { Authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(8000) });
  } catch { /* revoke is best-effort: the stored tokens are deleted below either way */ }
  await deleteRow(CONN, row.id);
  await activity("Account disconnected", "security", `${clean(me.payload.name) || "A member"} disconnected ${PROVIDERS[id].label}`).catch(() => undefined);
  res.status(204).end();
});

/* ------------------------------- governance ------------------------------- */
router.get("/connections/admin", async (req, res) => {
  if (!["superadmin", "super_admin", "admin"].includes(roleOf(req))) return void notFound(res);
  const members = new Map((await rows("team-member")).map((m) => [m.id, clean(m.payload.name) || clean(m.payload.email)]));
  res.set("Cache-Control", "no-store");
  res.json((await rows(CONN)).map((r) => ({ ...view(r), memberId: Number(r.payload.memberId), memberName: members.get(Number(r.payload.memberId)) ?? "Removed member" })));
});

/** What people did with their connected accounts (who, which tool, when). Never message text. Admin and above. */
const CONNECTION_ACTIONS = new Set(["Account connected", "Account disconnected", "Connection removed by administrator", "Calendar event created", "Email sent from connected account", "Customer mail looked up", "Slack message posted", "Teams message sent", "Live problems imported"]);
router.get("/connections/activity", async (req, res) => {
  if (!["superadmin", "super_admin", "admin"].includes(roleOf(req))) return void notFound(res);
  const items = (await records("activity")).filter((r) => CONNECTION_ACTIONS.has(clean(r.payload.action))).slice(0, 200);
  res.set("Cache-Control", "no-store");
  res.json(items.map((r) => ({ id: r.id, action: clean(r.payload.action), detail: clean(r.payload.detail), createdAt: r.createdAt.toISOString() })));
});

router.delete("/connections/admin/:id", async (req, res) => {
  if (roleOf(req) !== "superadmin") return void notFound(res);
  const row = await getRow(CONN, Number(req.params.id));
  if (!row) return void notFound(res);
  await deleteRow(CONN, row.id);
  await activity("Connection removed by administrator", "security", `${clean(memberOf(req)?.payload.name)} removed a ${clean(row.payload.provider)} connection`).catch(() => undefined);
  res.status(204).end();
});

const STEPS: Record<ProviderId, string[]> = {
  google: [
    "Open Google Cloud Console and create (or pick) a project.",
    "APIs & Services > Library: enable Gmail API and Google Calendar API.",
    "APIs & Services > OAuth consent screen: choose Internal if your company uses Google Workspace (no review needed). Otherwise choose External, add your users as Test users (up to 100).",
    "Add the scopes listed below to the consent screen.",
    "APIs & Services > Credentials > Create credentials > OAuth client ID > Web application.",
    "Under Authorized redirect URIs paste the redirect address shown here exactly.",
    "Copy the Client ID and Client secret into Replit Secrets under the names shown as missing.",
  ],
  microsoft: [
    "Open Microsoft Entra admin center > App registrations > New registration.",
    "Choose the account types your company needs (single tenant is simplest) and add a Web redirect URI: the address shown here.",
    "Certificates & secrets > New client secret. Copy the secret VALUE immediately.",
    "API permissions > Add > Microsoft Graph > Delegated: User.Read, Mail.Read, Mail.Send, Calendars.ReadWrite, Chat.ReadWrite, ChatMessage.Send, User.ReadBasic.All (offline_access is added by the sign-in). Teams chat scopes may need admin consent.",
    "Copy the Application (client) ID and the secret into Replit Secrets. For a single-tenant app also set MICROSOFT_OAUTH_TENANT to your Directory (tenant) ID.",
  ],
  slack: [
    "Open api.slack.com/apps and Create New App > From scratch.",
    "OAuth & Permissions > Redirect URLs: add the address shown here.",
    "Under User Token Scopes add chat:write, channels:read and groups:read.",
    "Basic Information: copy the Client ID and Client Secret into Replit Secrets under the names shown as missing.",
    "Slack may ask a workspace admin to approve the app the first time someone connects.",
  ],
};

router.get("/connections/setup", async (req, res) => {
  if (roleOf(req) !== "superadmin") return void notFound(res);
  res.set("Cache-Control", "no-store");
  res.json({
    encryptionReady: encryptionKeyOk(process.env),
    encryptionSetting: "CONNECTIONS_ENCRYPTION_KEY (any random text of 32 or more characters; keep it, changing it disconnects everyone)",
    publicUrlSetting: "PUBLIC_APP_URL (optional, e.g. https://your-app.replit.app; recommended so the redirect addresses never change)",
    providers: PROVIDER_IDS.map((id) => ({
      id, label: PROVIDERS[id].label, consoleUrl: PROVIDERS[id].consoleUrl, redirectUri: redirectUri(id, process.env, reqBase(req)), missing: missingSettings(id, process.env), ready: missingSettings(id, process.env).length === 0,
      tenant: id === "microsoft" ? tenantOf(process.env) : null, steps: STEPS[id],
      scopes: PROVIDERS[id].scopes.map((s) => ({ scope: s, why: SCOPE_NOTES[s.split("/").pop() ?? s] ?? "" })),
    })),
  });
});

export default router;
