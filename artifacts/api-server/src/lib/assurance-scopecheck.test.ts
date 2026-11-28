import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { inScope, normAsset, type Asset } from "./assurance.ts";

const A = (kind: any, value: string): Asset => ({ id: 1, kind, value: normAsset(kind, value), label: "", expiresAt: "", approvedBy: "x", at: "", revoked: false } as any);

test("number formats are normalised the same way on both sides", () => {
  const list = [A("msisdn", "+44 7700 900123")];
  assert.ok(inScope(list, "msisdn", "447700900123"));
  assert.ok(inScope(list, "msisdn", "+44-7700-900123"));
  assert.ok(!inScope(list, "msisdn", "07700900123"), "local format is a different number and must be approved separately");
});
test("scope check route is wired and guarded by the create permission", () => {
  const s = readFileSync(new URL("../routes/assurance-campaigns.ts", import.meta.url), "utf8");
  assert.match(s, /\/assurance\/scope\/check/); assert.match(s, /need\(req, res, "create"\)/);
});
