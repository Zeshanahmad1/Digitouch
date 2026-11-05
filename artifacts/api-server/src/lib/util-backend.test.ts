import assert from "node:assert/strict";
import test from "node:test";
import { isNonPublicIp, parseTarget, parsePorts, allowedPorts, policyFor, resolveTarget, tcpCheck, parsePing, maskInternal, DEFAULT_PORTS } from "./net-guard";
import { FxCache, parseRates, fetchHistory } from "./util-fx-server";
import { sign, verify, parseRef, qrPayload } from "./util-qr";

test("non-public address detection fails closed", () => {
  for (const ip of ["127.0.0.1", "10.1.2.3", "172.16.0.1", "172.31.255.255", "192.168.0.1", "169.254.169.254", "100.64.0.1", "0.0.0.0", "224.0.0.1", "255.255.255.255", "198.18.0.1", "192.0.2.5", "203.0.113.9",
    "::", "::1", "fe80::1", "fc00::1", "fd12::1", "ff02::1", "::ffff:127.0.0.1", "::ffff:7f00:1", "::ffff:10.0.0.1", "64:ff9b::a00:1", "2001:db8::1", "2002:7f00:1::1", "2002:a9fe:a9fe::", "abc", "", "999.1.1.1", "1.2.3"])
    assert.equal(isNonPublicIp(ip), true, ip);
  for (const ip of ["8.8.8.8", "1.1.1.1", "172.32.0.1", "100.63.255.255", "193.0.0.1", "2001:4860:4860::8888", "2606:4700:4700::1111", "::ffff:8.8.8.8", "2002:808:808::"])
    assert.equal(isNonPublicIp(ip), false, ip);
});

test("targets: only host names or IPs", () => {
  const ok = (s: string) => parseTarget(s).ok;
  assert.equal(ok("example.com"), true); assert.equal(ok("8.8.8.8"), true); assert.equal(ok("[2001:4860:4860::8888]"), true); assert.equal(ok("Sub.Example.COM."), true);
  for (const bad of ["http://example.com", "example.com/path", "user@example.com", "example.com:80", "localhost", "exa mple.com", "", "2130706433", "0x7f.0.0.1", "127.1", "010.1.1.1", "a".repeat(300) + ".com", "-bad.com", "ex_ample.com", "https://127.0.0.1"]) assert.equal(ok(bad), false, bad);
  const h = parseTarget("Sub.Example.COM.") as any; assert.equal(h.target.host, "sub.example.com");
});

test("resolution: every address must be public; names are pinned to what we resolved", async () => {
  const pub = async () => [{ address: "93.184.216.34", family: 4 }];
  const mixed = async () => [{ address: "93.184.216.34", family: 4 }, { address: "10.0.0.5", family: 4 }];
  const internal = async () => [{ address: "192.168.1.10", family: 4 }];
  const none = async () => [];
  const boom = async () => { throw new Error("ENOTFOUND"); };
  const member = policyFor("member", "10.0.0.0/8"), cloud = policyFor("superadmin", "10.0.0.0/8"), cloudNone = policyFor("superadmin", "");
  assert.deepEqual(await resolveTarget({ kind: "host", host: "a.com" }, member, pub), { ok: true, addresses: ["93.184.216.34"], internal: false });
  assert.equal((await resolveTarget({ kind: "host", host: "a.com" }, member, mixed) as any).code, "BLOCKED"); // one private answer blocks the lot
  assert.equal((await resolveTarget({ kind: "host", host: "a.com" }, member, internal) as any).code, "BLOCKED");
  assert.equal((await resolveTarget({ kind: "ip", ip: "127.0.0.1" }, member, pub) as any).code, "BLOCKED");
  assert.equal((await resolveTarget({ kind: "ip", ip: "169.254.169.254" }, cloud, pub) as any).code, "BLOCKED"); // metadata is outside the allow-list
  assert.equal((await resolveTarget({ kind: "ip", ip: "10.1.1.1" }, cloud, pub) as any).ok, true); // cloud admin + allow-listed range
  assert.equal((await resolveTarget({ kind: "ip", ip: "10.1.1.1" }, member, pub) as any).code, "BLOCKED"); // same range, not cloud admin
  assert.equal((await resolveTarget({ kind: "ip", ip: "10.1.1.1" }, cloudNone, pub) as any).code, "BLOCKED"); // no allow-list configured
  assert.equal((await resolveTarget({ kind: "ip", ip: "172.16.0.1" }, cloud, pub) as any).code, "BLOCKED"); // not in 10/8
  assert.equal((await resolveTarget({ kind: "host", host: "x.com" }, member, none) as any).code, "NO_ADDRESS");
  assert.equal((await resolveTarget({ kind: "host", host: "x.com" }, member, boom) as any).code, "NO_ADDRESS");
});

test("ports: approved list, at most five", () => {
  const a = allowedPorts(undefined); assert.deepEqual(a, DEFAULT_PORTS);
  assert.deepEqual(allowedPorts("22, 443,bad,70000"), [22, 443]);
  assert.deepEqual(parsePorts("443, 80 443", a), { ok: true, ports: [443, 80] });
  assert.equal(parsePorts([22, 80, 443, 25, 53, 110], a).ok, false);
  assert.equal((parsePorts("6379x", a) as any).ok, false); assert.equal((parsePorts("1", a) as any).ok, false); assert.equal((parsePorts("0", a) as any).ok, false); assert.equal((parsePorts("", a) as any).ok, false);
});

test("tcp check uses the injected connector and reports states", async () => {
  let t = 1000; const now = () => (t += 25);
  const r = await tcpCheck("93.184.216.34", [80, 22, 443], async (_a, p) => (p === 80 ? "open" : p === 22 ? "closed" : "timeout"), 3000, now);
  assert.deepEqual(r.map((x) => [x.port, x.state, x.ms === null]), [[80, "open", false], [22, "closed", true], [443, "timeout", true]]);
});

test("ping parser", () => {
  const out = "4 packets transmitted, 3 received, 25% packet loss, time 3004ms\nrtt min/avg/max/mdev = 10.1/12.5/15.9/2.0 ms";
  assert.deepEqual(parsePing(out), { sent: 4, received: 3, lossPct: 25, minMs: 10.1, avgMs: 12.5, maxMs: 15.9 });
  assert.equal(parsePing("garbage"), null);
  assert.equal(parsePing("4 packets transmitted, 0 received, 100% packet loss")!.avgMs, null);
});

test("internal DNS answers are hidden from people who may not see them", () => {
  assert.deepEqual(maskInternal(["8.8.8.8", "10.0.0.1", "mail.x.com"], false), ["8.8.8.8", "(private address hidden)", "mail.x.com"]);
  assert.deepEqual(maskInternal(["10.0.0.1"], true), ["10.0.0.1"]);
});

const body = (extra: object = {}) => ({ result: "success", provider: "https://www.exchangerate-api.com", time_last_update_utc: "Tue, 03 Nov 2026 00:02:31 +0000", terms_of_use: "https://www.exchangerate-api.com/terms", base_code: "USD", rates: { USD: 1, PKR: 280.5, EUR: 0.92, GBP: 0.79, JPY: 151.2 }, ...extra });
test("rate parsing validates the provider's answer", () => {
  const s = parseRates(body(), "https://open.er-api.com/v6/latest/USD", 5);
  assert.equal(s.rates.PKR, "280.5"); assert.equal(s.base, "USD"); assert.equal(s.providerUpdatedAt, "2026-11-03T00:02:31.000Z");
  assert.throws(() => parseRates({ result: "error" }, "u", 0)); assert.throws(() => parseRates({ rates: { USD: 1, PKR: 2 } }, "u", 0)); assert.throws(() => parseRates(null, "u", 0));
  assert.equal(Object.keys(parseRates(body({ rates: { USD: 1, PKR: 280.5, EUR: 0.9, GBP: 0.8, JPY: 150, bad: 3, XXX: -1, ZZZ: 0 } }), "u", 0).rates).length, 5);
});

test("cache: fresh reuse, stale labelling on failure, honest error with no copy, no fallback provider", async () => {
  let clock = 0, calls = 0, fail = false; const urls: string[] = [];
  const fetcher = async (u: string) => { calls++; urls.push(u); if (fail) throw new Error("network down"); return { ok: true, status: 200, json: async () => body() }; };
  const c = new FxCache({ url: "https://p/usd", ttlMs: 60_000, staleAfterMs: 3_600_000, fetcher, now: () => clock });
  const a = await c.get() as any; assert.equal(a.stale, false); assert.equal(calls, 1);
  clock = 30_000; await c.get(); assert.equal(calls, 1); // still fresh
  clock = 90_000; fail = true; const b = await c.get() as any; assert.equal(calls, 2);
  assert.equal(b.stale, true); assert.match(b.staleReason, /could not be reached/); assert.equal(b.rates.PKR, "280.5"); assert.equal(b.ageMinutes, 2);
  assert.deepEqual([...new Set(urls)], ["https://p/usd"]); // never another provider
  const empty = new FxCache({ url: "https://p/usd", ttlMs: 1, staleAfterMs: 1, fetcher: async () => { throw new Error("nope"); } });
  const e = await empty.get() as any; assert.match(e.error, /unavailable/);
  const bad = new FxCache({ url: "u", ttlMs: 1, staleAfterMs: 1, fetcher: async () => ({ ok: false, status: 503, json: async () => ({}) }) });
  assert.match(((await bad.get()) as any).error, /HTTP 503/);
  clock = 0; fail = false; const old = new FxCache({ url: "u", ttlMs: 10, staleAfterMs: 1000, fetcher, now: () => clock }); await old.get(); clock = 5000; fail = false; // refetch succeeds -> fresh again
  assert.equal(((await old.get()) as any).stale, false);
});

test("history: honest about unsupported pairs and bad input", async () => {
  const ok = async () => ({ ok: true, status: 200, json: async () => ({ rates: { "2026-10-02": { EUR: 0.93 }, "2026-10-01": { EUR: 0.92 } } }) });
  const r = await fetchHistory("USD", "EUR", "2026-10-01", "2026-10-02", ok, "https://h/v1") as any; assert.deepEqual(r.points, [{ date: "2026-10-01", rate: "0.92" }, { date: "2026-10-02", rate: "0.93" }]);
  assert.match(((await fetchHistory("USD", "PKR", "2026-10-01", "2026-10-02", async () => ({ ok: false, status: 404, json: async () => ({}) }), "https://h/v1")) as any).error, /no data/);
  assert.ok("error" in (await fetchHistory("USD", "USD", "2026-10-01", "2026-10-02", ok, "https://h")));
  assert.ok("error" in (await fetchHistory("USD", "EUR", "2024-01-01", "2026-10-02", ok, "https://h")));
  assert.ok("error" in (await fetchHistory("usd", "EUR", "2026-10-01", "2026-10-02", ok, "https://h")));
  assert.ok("error" in (await fetchHistory("USD", "EUR", "2026-10-01", "2026-10-02", ok, "")));
});

test("QR signatures: genuine codes verify, edited ones do not", () => {
  const secret = "unit-test-secret-0123456789";
  const sig = sign("ticket", 42, secret);
  assert.equal(sig.length, 16); assert.equal(verify("ticket", 42, sig, secret), true);
  assert.equal(verify("ticket", 43, sig, secret), false); assert.equal(verify("asset", 42, sig, secret), false); assert.equal(verify("ticket", 42, sig, "other-secret-0123456789"), false);
  assert.equal(verify("ticket", 42, sig.slice(0, 15) + "x", secret), false); assert.equal(verify("ticket", 42, "short", secret), false); assert.equal(verify("device", 42, sig, secret), false); assert.equal(verify("ticket", -1, sig, secret), false);
  const url = qrPayload("https://app.example.com/", "asset", 7, sign("asset", 7, secret));
  assert.match(url, /^https:\/\/app\.example\.com\/utility-center\?tool=qr&ref=asset\.7\.[A-Za-z0-9_-]{16}$/);
  const ref = new URL(url).searchParams.get("ref"); assert.deepEqual(parseRef(ref), { kind: "asset", id: 7, sig: sign("asset", 7, secret) });
  assert.equal(parseRef("ticket.1.short"), null); assert.equal(parseRef("user.1.aaaaaaaaaaaaaaaa"), null);
});
