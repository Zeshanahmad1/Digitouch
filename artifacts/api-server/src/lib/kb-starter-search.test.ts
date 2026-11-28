import assert from "node:assert/strict";
import test from "node:test";
import { rankKnowledge, type Doc } from "./support-brain.ts";
import { STARTER_ARTICLES } from "./kb-starter.ts";

const docs: Doc[] = STARTER_ARTICLES.map((s, i) => ({ id: i + 1, source: "kb", title: s.title, body: s.body, keywords: s.keywords }));
const top = (q: string) => rankKnowledge(docs, q, 1)[0]?.doc.title ?? "";

test("the Support Brain finds the right starter article for real customer questions", () => {
  const cases: Array<[string, RegExp]> = [
    ["my sms are not delivered to vodafone uk", /not delivered to one country or operator/i],
    ["smpp bind failed what to do", /SMPP bind failed/i],
    ["what does undeliv status mean", /delivery statuses/i],
    ["calls have no audio one way", /One-way audio/i],
    ["i forgot my password", /Reset your password/i],
    ["how do i dispute my invoice", /dispute a charge/i],
    ["why was i charged for 3 messages", /charged for several parts/i],
    ["we got 429 too many requests from the api", /HTTP API errors|TPS/i],
    ["sip 503 error", /SIP error codes/i],
    ["sudden traffic spike we did not send", /suspicious or unexpected traffic/i],
  ];
  for (const [q, want] of cases) assert.match(top(q), want, q);
});
