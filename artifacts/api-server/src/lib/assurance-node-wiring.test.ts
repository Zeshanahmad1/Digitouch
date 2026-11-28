import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
const src = (p: string) => readFileSync(new URL(p, import.meta.url), "utf8");

test("device routes are open, raw-body signed, and mounted before the signed-in routes", () => {
  assert.match(src("../app.ts"), /\/api\/v1\/assurance\/node/);
  assert.match(src("./security.ts"), /\/api\/v1\/assurance\/node/);
  const idx = src("../routes/index.ts");
  assert.ok(idx.indexOf("publicAssuranceNodeRouter);") > 0 && idx.indexOf("publicAssuranceNodeRouter);") < idx.indexOf("router.use(assuranceRouter);"));
  assert.match(idx, /router\.use\(assuranceNodesRouter\)/);
});
test("every device route except enrollment authenticates first; enrollment is rate limited and strikes bad codes", () => {
  const s = src("../routes/assurance-node-agent.ts");
  assert.equal((s.match(/await authNode\(req, res\)/g) ?? []).length, 3);
  assert.match(s, /enrollRate\.hit/);
  assert.match(s, /strike\(req, "bad-token"\)/);
  assert.ok(s.indexOf("verifySignature(") < s.indexOf("nonces.take("), "signature is checked before the nonce is used");
  assert.ok(!/req\.query/.test(s), "no secrets in the URL");
});
test("privacy rules are enforced on the server", () => {
  const s = src("../routes/assurance-node-agent.ts");
  assert.match(s, /!ref \|\| !t \|\| clean\(t\.payload\.channel\) !== "sms" \|\| !ownsNumber\(node\.input\.sims/);
  assert.match(s, /counted, never stored/);
  assert.ok(!/text: e\.text/.test(s), "the raw message body is never stored, only a short snippet of our own test message");
});
test("node management is gated and append-only", () => {
  const s = src("../routes/assurance-nodes.ts");
  assert.ok(!/\.(update|remove|delete)\(/.test(s.replace(/lastBeat\.delete\(/g, "")));
  assert.equal((s.match(/need\(req, res, "configure"\)/g) ?? []).length, 4);
  assert.match(s, /need\(req, res, "investigate"\)/);
});
