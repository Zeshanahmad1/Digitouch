import assert from "node:assert/strict";
import test from "node:test";
import { matchText, snippet, tokens } from "./search-match.ts";

test("all words must match, in any field, any case", () => {
  assert.equal(matchText("vpn drop", "VPN connection", "drops every hour"), true);
  assert.equal(matchText("vpn router", "VPN connection", "drops"), false);
  assert.equal(matchText("   ", "anything"), false);
  assert.equal(matchText("x", null, undefined), false);
});
test("tokens are capped and trimmed", () => {
  assert.deepEqual(tokens("  a  b "), ["a", "b"]);
  assert.equal(tokens("1 2 3 4 5 6 7 8").length, 6);
});
test("snippet centres on the first hit and adds ellipses", () => {
  const text = "x".repeat(200) + " needle here " + "y".repeat(200);
  const s = snippet(text, "needle", 60);
  assert.ok(s.includes("needle"));
  assert.ok(s.startsWith("…") && s.endsWith("…"));
  assert.equal(snippet("short text", "short", 60), "short text");
  assert.equal(snippet("", "q"), "");
});
