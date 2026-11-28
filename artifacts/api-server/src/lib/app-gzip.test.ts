import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const app = readFileSync(new URL("../app.ts", import.meta.url), "utf8");

test("the API gzips JSON answers, and does it before the routes answer", () => {
  assert.match(app, /import \{ gzipJson \} from "\.\/lib\/gzip-json";/);
  const gz = app.indexOf('app.use("/api", gzipJson())');
  const routes = app.indexOf('app.use("/api", router);');
  assert.ok(gz > 0 && routes > gz, "gzip is mounted before the router");
});

test("the gzip layer only wraps res.json, so live streams, downloads and already-encoded answers are untouched", () => {
  const lib = readFileSync(new URL("./gzip-json.ts", import.meta.url), "utf8");
  const code = lib.replace(/\/\*[\s\S]*?\*\//g, "");
  assert.match(code, /res\.json = /);
  assert.doesNotMatch(code, /res\.write|res\.send\s*=|res\.end\s*=/);
  assert.match(lib, /res\.getHeader\("Content-Encoding"\)/);
});
