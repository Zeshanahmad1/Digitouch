import assert from "node:assert/strict";
import test from "node:test";
import { buildSlackText, makeLimiter, postSlackMessage, shouldNotify } from "./connector-notify.ts";

test("only P1 and P2 notify", () => {
  assert.deepEqual(["P1", "P2", "P3", "P4"].map(shouldNotify), [true, true, false, false]);
});
test("alarm text from outside cannot ping a channel or inject links", () => {
  const t = buildSlackText({ severity: "P1", status: "firing", host: "<!channel> core-1", summary: "line1\nline2 <https://evil|click> & more", source: "zabbix" });
  assert.ok(!t.includes("<!channel>"));
  assert.ok(!t.includes("<https://evil"));
  assert.match(t, /&lt;!channel&gt;/);
  assert.match(t, /P1 ALARM/);
});
test("resolved messages say so", () => {
  assert.match(buildSlackText({ severity: "P2", status: "resolved", summary: "ok", source: "grafana" }), /RESOLVED/);
});
test("limiter allows the burst, blocks the rest, then resets", () => {
  let t = 0;
  const allow = makeLimiter(2, 1000, () => t);
  assert.deepEqual([allow(), allow(), allow()], [true, true, false]);
  t = 1500;
  assert.equal(allow(), true);
});
test("postSlackMessage: ok, Slack error body, HTTP failure, secret scrubbed", async () => {
  const base = { endpoint: "https://slack.com/api", token: "xoxb-secret-1", channel: "C0123ABCD", text: "hi" };
  let body = "";
  const ok = await postSlackMessage({ ...base, fetchImpl: (async (_u: URL, i: RequestInit) => { body = String(i.body); return new Response(JSON.stringify({ ok: true })); }) as never });
  assert.equal(ok.ok, true);
  assert.equal(JSON.parse(body).channel, "C0123ABCD");
  const refused = await postSlackMessage({ ...base, fetchImpl: (async () => new Response(JSON.stringify({ ok: false, error: "channel_not_found" }))) as never });
  assert.equal(refused.ok, false);
  assert.match(refused.error!, /channel_not_found/);
  const limited = await postSlackMessage({ ...base, fetchImpl: (async () => new Response("", { status: 429 })) as never });
  assert.match(limited.error!, /429/);
  const thrown = await postSlackMessage({ ...base, fetchImpl: (async () => { throw new Error("boom xoxb-secret-1"); }) as never });
  assert.ok(!thrown.error!.includes("xoxb-secret-1"));
  const http = await postSlackMessage({ ...base, endpoint: "http://slack.com/api" });
  assert.equal(http.ok, false);
});
