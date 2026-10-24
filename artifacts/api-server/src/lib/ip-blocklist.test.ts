import test from "node:test";
import assert from "node:assert/strict";
import { BlockEngine, ipInList, normalizeIp, trustedClientIp } from "./ip-blocklist.ts";

const mk = (extra = {}) => { let t = 1_000_000; const e = new BlockEngine({ now: () => t, ...extra }); return { e, tick: (ms: number) => { t += ms; } }; };
const A = "203.0.113.7";

test("addresses are normalised and the client IP is taken from the trusted proxy hop", () => {
  assert.equal(normalizeIp("::ffff:203.0.113.7"), "203.0.113.7");
  assert.equal(normalizeIp("203.0.113.7:5544"), "203.0.113.7");
  assert.equal(normalizeIp("[2001:db8::1]:443"), "2001:db8::1");
  assert.equal(normalizeIp("not an ip"), "");
  assert.equal(trustedClientIp({ forwardedFor: "6.6.6.6, 203.0.113.7", remote: "10.0.0.1" }, 1), "203.0.113.7");
  assert.equal(trustedClientIp({ forwardedFor: "6.6.6.6, 203.0.113.7, 34.1.1.1", remote: "10.0.0.1" }, 2), "203.0.113.7");
  assert.equal(trustedClientIp({ forwardedFor: "6.6.6.6", remote: "198.51.100.2" }, 0), "198.51.100.2");
  assert.equal(trustedClientIp({ remote: "198.51.100.2" }, 1), "198.51.100.2");
});

test("allow-list accepts addresses and CIDR ranges", () => {
  assert.equal(ipInList("198.51.100.20", ["198.51.100.0/24"]), true);
  assert.equal(ipInList("198.51.101.20", ["198.51.100.0/24"]), false);
  assert.equal(ipInList("203.0.113.7", ["203.0.113.7"]), true);
});

test("strikes add up and block; blocks expire by themselves", () => {
  const { e, tick } = mk();
  assert.equal(e.strike(A, "sign-in"), null);
  const b = e.strike(A, "sign-in")!;
  assert.equal(b.ip, A);
  assert.equal(b.until - b.blockedAt, 15 * 60_000);
  assert.ok(e.isBlocked(A));
  tick(15 * 60_000 + 1);
  assert.equal(e.isBlocked(A), null);
});

test("strikes outside the window do not add up", () => {
  const { e, tick } = mk();
  e.strike(A, "sign-in");
  tick(11 * 60_000);
  assert.equal(e.strike(A, "sign-in"), null);
});

test("repeat offences get longer blocks", () => {
  const { e, tick } = mk();
  e.strike(A, "sign-in"); e.strike(A, "sign-in");
  tick(16 * 60_000);
  e.strike(A, "sign-in");
  const second = e.strike(A, "sign-in")!;
  assert.equal(second.offences, 2);
  assert.equal(second.until - second.blockedAt, 60 * 60_000);
});

test("private, allow-listed and shared (office / proxy) addresses are never auto-blocked", () => {
  const { e } = mk({ allow: ["203.0.113.9"] });
  for (let i = 0; i < 10; i += 1) { assert.equal(e.strike("10.1.2.3", "sign-in"), null); assert.equal(e.strike("203.0.113.9", "sign-in"), null); }
  e.noteSignedIn(A, "u1"); e.noteSignedIn(A, "u2");
  assert.ok(e.strike(A, "sign-in") === null && e.strike(A, "sign-in") !== null, "two people is not yet shared");
  e.unblock(A);
  e.noteSignedIn(A, "u3");
  assert.equal(e.isShared(A), true);
  for (let i = 0; i < 10; i += 1) assert.equal(e.strike(A, "sign-in"), null);
});

test("manual block, unblock, load and list", () => {
  const { e, tick } = mk();
  const m = e.block("198.51.100.5", "Manual: test", "manual", true, 60_000);
  assert.equal(m.manual, true);
  assert.equal(e.list().length, 1);
  assert.equal(e.unblock("198.51.100.5"), true);
  assert.equal(e.list().length, 0);
  e.load([{ ip: "198.51.100.6", reason: "r", kind: "sign-in", blockedAt: 1, until: 1_000_000 + 5000, offences: 2, manual: false }, { ip: "198.51.100.7", reason: "r", kind: "x", blockedAt: 1, until: 5, offences: 1, manual: false }]);
  assert.equal(e.list().length, 1);
  tick(6000);
  assert.deepEqual(e.prune(), ["198.51.100.6"]);
});
