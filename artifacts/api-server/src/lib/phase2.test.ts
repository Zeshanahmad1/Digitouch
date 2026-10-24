import test from "node:test";
import assert from "node:assert/strict";
import { byAgent, canRate, summarize, validateRating } from "./csat.ts";
import { searchArticles, validateArticle } from "./kb.ts";
import { NOTICE_LEVELS, overallStatus, publicStatusOf, validateNotice } from "./status-page.ts";

test("rating validation and who may rate", () => {
  assert.equal(validateRating({ score: 0 }, 1).ok, false);
  assert.equal(validateRating({ score: 6 }, 1).ok, false);
  assert.equal(validateRating({ score: 4.5 }, 1).ok, false);
  assert.equal(validateRating({ score: 5, comment: "x".repeat(1001) }, 1).ok, false);
  const ok = validateRating({ score: "4", comment: " good " }, 0);
  assert.ok(ok.ok && ok.value.score === 4 && ok.value.comment === "good");
  assert.equal(canRate("Resolved"), true);
  assert.equal(canRate("open"), false);
});

test("summary and per-agent scores", () => {
  assert.deepEqual(summarize([]).average, null);
  const s = summarize([{ score: 5 }, { score: 4 }, { score: 2 }, { score: 5 }]);
  assert.equal(s.count, 4);
  assert.equal(s.average, 4);
  assert.equal(s.satisfiedPct, 75);
  const a = byAgent([
    { score: 5, agentId: 1, agentName: "Ali", at: "" }, { score: 5, agentId: 1, agentName: "Ali", at: "" },
    { score: 3, agentId: 2, agentName: "Sara", at: "" }, { score: 4, agentId: null, agentName: "", at: "" },
  ]);
  assert.equal(a[0]?.agentName, "Ali");
  assert.equal(a.find((x) => x.agentId === null)?.agentName, "Unassigned");
});

test("article validation: only publishers can publish; search ranks title first", () => {
  const draft = validateArticle({ title: "Reset your password", body: "Open the sign-in page and choose Forgot password.", published: true }, false);
  assert.ok(draft.ok && draft.value.published === false);
  const pub = validateArticle({ title: "Reset your password", body: "Open the sign-in page and choose Forgot password.", published: true, keywords: "login, Password" }, true);
  assert.ok(pub.ok && pub.value.published === true && pub.value.keywords.join() === "login,password");
  assert.equal(validateArticle({ title: "x", body: "y" }, true).ok, false);
  const list = [
    { title: "Delivery reports", category: "SMS", body: "How to read a delivery report for your messages.", keywords: [], published: true },
    { title: "Reset your password", category: "Account", body: "Choose Forgot password on the sign-in page.", keywords: ["login"], published: true },
  ];
  assert.equal(searchArticles(list, "how do I reset password")[0]?.title, "Reset your password");
  assert.equal(searchArticles(list, "zzzz").length, 0);
  assert.equal(searchArticles(list, "").length, 2);
});

test("status page never shows more than name, place and state", () => {
  assert.equal(publicStatusOf("up"), "operational");
  assert.equal(publicStatusOf("down"), "outage");
  assert.equal(publicStatusOf("whatever"), "unknown");
  const n = (status: any) => ({ name: "LON", place: "London", status });
  assert.equal(overallStatus([n("operational"), n("operational")]), "operational");
  assert.equal(overallStatus([n("operational"), n("degraded")]), "degraded");
  assert.equal(overallStatus([n("operational"), n("outage")]), "outage");
  assert.equal(overallStatus([n("operational")], "warning"), "degraded");
  assert.equal(overallStatus([]), "unknown");
  assert.equal(overallStatus([n("unknown")]), "unknown");
  assert.equal(validateNotice({ message: "ok", level: "info" }).ok, false);
  assert.equal(validateNotice({ message: "Planned upgrade tonight", level: "bad" }).ok, false);
  assert.ok((NOTICE_LEVELS as readonly string[]).includes("outage"));
});
