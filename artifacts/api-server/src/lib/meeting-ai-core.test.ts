import test from "node:test";
import assert from "node:assert/strict";
import {
  detectQuestion,
  quickAnswerFromContext,
  retrieveContext,
  summarize,
  summaryToMarkdown,
  type Segment,
} from "./meeting-ai-core.ts";

let n = 0;
const seg = (speaker: string, english: string, extra: Partial<Segment> = {}): Segment => ({
  seq: ++n,
  at: new Date(Date.UTC(2026, 9, 3, 10, 0, n)).toISOString(),
  speaker,
  lang: "en-US",
  text: english,
  english,
  translated: false,
  ...extra,
});

test("detectQuestion: punctuation, interrogatives, confusion, statements", () => {
  assert.equal(detectQuestion("When is the deadline for the migration?"), "question");
  assert.equal(detectQuestion("what is the rollback plan"), "question");
  assert.equal(detectQuestion("Sorry, I don't understand the second step"), "confusion");
  assert.equal(detectQuestion("can you repeat that"), "confusion");
  assert.equal(detectQuestion("how?"), "question");
  assert.equal(detectQuestion("The migration finishes on Friday."), null);
  assert.equal(detectQuestion("   "), null);
  assert.equal(detectQuestion("What a great result"), "question"); // known heuristic limit, documented
});

test("retrieveContext ranks relevant statements and ignores questions", () => {
  const history = [
    seg("Ali", "The database migration is scheduled for Friday night."),
    seg("Sara", "Marketing will review the new landing page copy."),
    seg("Omar", "When does the database migration start?"),
    seg("Ali", "Rollback of the migration uses the nightly snapshot."),
  ];
  const hits = retrieveContext("What is the database migration schedule?", history, 2);
  assert.equal(hits.length, 2);
  assert.ok(hits.every((h) => /migration/i.test(h.text)));
  assert.ok(!hits.some((h) => /\?$/.test(h.text)));
});

test("quickAnswer is honest when nothing relevant was said", () => {
  const r = quickAnswerFromContext("What is the budget?", [seg("Ali", "We met the team today for lunch.")]);
  assert.equal(r.grounded, false);
  assert.equal(r.sources.length, 0);
});

test("quickAnswer is grounded in the transcript", () => {
  const r = quickAnswerFromContext("When is the migration?", [
    seg("Ali", "The migration happens on Friday night after the freeze."),
  ]);
  assert.equal(r.grounded, true);
  assert.match(r.answer, /Friday night/);
});

test("summarize returns the three markdown nodes", () => {
  const segs = [
    seg("Ali", "We reviewed the Q3 outage report together. The outage lasted forty minutes."),
    seg("Sara", "I will send the customer apology email by Monday."),
    seg("Ali", "The outage root cause was an expired certificate on the edge proxy."),
    seg("Omar", "We need to add certificate expiry alerts to monitoring."),
    seg("Ali", "okay"),
    seg("Sara", "Please confirm the new alert thresholds with the NOC lead."),
  ];
  const s = summarize(segs);
  assert.match(s.fullDetails, /Ali:\*\* We reviewed/);
  assert.match(s.keyPoints, /certificate/i);
  assert.match(s.bullets, /^1\. /);
  assert.match(s.bullets, /apology email by Monday/);
  assert.match(s.bullets, /certificate expiry alerts/);
  assert.ok(!/okay/.test(s.bullets));
  const md = summaryToMarkdown("Weekly NOC sync", s);
  assert.match(md, /## Full Meeting Details/);
  assert.match(md, /## Key Point Notes/);
  assert.match(md, /## Bullet Points/);
});

test("summarize handles an empty meeting", () => {
  const s = summarize([]);
  assert.match(s.fullDetails, /No speech captured/);
  assert.match(s.bullets, /No action items/);
});

test("translated segments keep the original wording in the transcript", () => {
  const s = summarize([seg("Bilal", "We will ship on Friday.", { lang: "ur-PK", text: "ہم جمعہ کو بھیجیں گے", translated: true })]);
  assert.match(s.fullDetails, /original \(ur-PK\)/);
});
