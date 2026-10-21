import assert from "node:assert/strict";
import test from "node:test";
import { matchBlock, normIp, parseUserAgent } from "./device-access";

test("normIp strips IPv6-mapped prefix and port", () => {
  assert.equal(normIp("::ffff:1.2.3.4"), "1.2.3.4");
  assert.equal(normIp("1.2.3.4:5555"), "1.2.3.4");
});

test("matchBlock finds an IP anywhere in the chain, and a device id", () => {
  const rules = [{ type: "ip" as const, value: "9.9.9.9" }, { type: "device" as const, value: "abc12345" }];
  assert.ok(matchBlock(rules, ["1.1.1.1", "9.9.9.9"], ""));
  assert.ok(matchBlock(rules, ["2.2.2.2"], "abc12345"));
  assert.equal(matchBlock(rules, ["2.2.2.2"], ""), undefined);
  assert.equal(matchBlock(rules, [], ""), undefined);
});

test("parseUserAgent", () => {
  const p = parseUserAgent("Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/120 Safari/537.36");
  assert.deepEqual(p, { browser: "Chrome", os: "Windows", deviceType: "Desktop" });
});
