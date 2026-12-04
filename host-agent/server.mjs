import http from "node:http";
import { readFileSync, existsSync } from "node:fs";
import { NonceStore, verifySignedHeaders } from "./auth.mjs";
import { executeAllowlistedAction, ALLOWED_ACTIONS } from "./actions.mjs";

const HOST = process.env.HOST_AGENT_BIND || "127.0.0.1";
const PORT = Number(process.env.HOST_AGENT_PORT || 9443);
const KEY_ID = String(process.env.HOST_AGENT_KEY_ID || "primary-vps-01").trim();

function loadSecret() {
  if (process.env.HOST_AGENT_HMAC_SECRET) return process.env.HOST_AGENT_HMAC_SECRET.trim();
  const secretFile = process.env.HOST_AGENT_SECRET_FILE || "/etc/dt-host-agent/hmac.secret";
  if (existsSync(secretFile)) return readFileSync(secretFile, "utf8").trim();
  return "";
}

const SECRET = loadSecret();
const nonceStore = new NonceStore();

function json(res, status, body) {
  res.writeHead(status, {
    "content-type": "application/json; charset=utf-8",
    "cache-control": "no-store",
    "x-content-type-options": "nosniff",
  });
  res.end(JSON.stringify(body));
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on("data", (chunk) => {
      size += chunk.length;
      if (size > 1024 * 1024) {
        reject(new Error("Payload too large"));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on("end", () => resolve(Buffer.concat(chunks).toString("utf8")));
    req.on("error", reject);
  });
}

export const server = http.createServer(async (req, res) => {
  const urlPath = String(req.url || "/").split("?")[0];
  const method = String(req.method || "GET").toUpperCase();

  if (method === "GET" && urlPath === "/healthz") {
    json(res, 200, {
      ok: true,
      service: "dt-host-agent",
      bind: HOST,
      mode: process.env.HOST_AGENT_DRY_RUN === "1" ? "simulated" : "real",
      allowedActions: [...ALLOWED_ACTIONS],
    });
    return;
  }

  let rawBody = "";
  try {
    rawBody = await readBody(req);
  } catch {
    json(res, 413, { ok: false, error: "Payload too large" });
    return;
  }

  const verified = verifySignedHeaders({
    headers: req.headers,
    method,
    path: urlPath,
    rawBody,
    expectedKeyId: KEY_ID,
    secret: SECRET,
    nonceStore,
  });

  if (!verified.ok) {
    json(res, verified.status, { ok: false, error: verified.error });
    return;
  }

  if (method === "POST" && urlPath === "/v1/action") {
    try {
      const parsed = rawBody ? JSON.parse(rawBody) : {};
      const action = String(parsed.action ?? "").trim();
      const params = parsed.params && typeof parsed.params === "object" ? parsed.params : {};
      const result = await executeAllowlistedAction(action, params);
      json(res, 200, { ok: true, action, keyId: verified.keyId, ...result });
    } catch (err) {
      const status = Number(err?.status) || 400;
      json(res, status, { ok: false, error: err instanceof Error ? err.message : "Action failed" });
    }
    return;
  }

  json(res, 404, { ok: false, error: "Not found" });
});

if (process.argv[1] && new URL(import.meta.url).pathname === process.argv[1]) {
  if (!SECRET || SECRET.length < 16) {
    console.error("[dt-host-agent] ERROR: HOST_AGENT_HMAC_SECRET (>= 16 chars) or secret file required.");
    process.exit(1);
  }
  server.listen(PORT, HOST, () => {
    console.log(`[dt-host-agent] Listening privately on http://${HOST}:${PORT} (keyId=${KEY_ID})`);
  });
}
