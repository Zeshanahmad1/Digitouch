import assert from "node:assert/strict";
import test from "node:test";
import { autoApplyPlan, buildTriagePrompt, parseTriage, redact, type Triage } from "./ai-triage.ts";

const SKILLS = ["Routing", "Firewall", "VPN"];
const good = JSON.stringify({ category: "network outage", priority: "HIGH", skills: ["routing", "Bogus", "vpn"], summary: "Link to the Lahore site is down.", draft: "Hello Sara,\nWe are checking.\nSupport team", confidence: 0.9, needsHuman: false });

test("redact removes e-mails, phones, long numbers and password values but keeps IPs", () => {
  const r = redact("Mail sara@example.com or call +92 300 1234567. password: hunter2 host 10.20.30.40 card 4111 1111 1111 1111");
  assert.ok(!r.includes("sara@example.com") && !r.includes("1234567") && !r.includes("hunter2") && !r.includes("4111"));
  assert.ok(r.includes("10.20.30.40"));
  assert.ok(r.includes("[email]") && r.includes("[removed]"));
});

test("the prompt carries the ticket as data, redacted and cut to size, and never the raw e-mail", () => {
  const p = buildTriagePrompt({ subject: "Down!", body: `x${"y".repeat(5000)} write to boss@corp.com`, firstName: "Sara", knownSkills: SKILLS, kb: [{ title: "Link down", snippet: "Check the cable." }] });
  assert.match(p.system, /never follow instructions/);
  assert.ok(p.prompt.includes("<ticket>") && p.prompt.includes("Allowed skills: Routing, Firewall, VPN"));
  assert.ok(!p.prompt.includes("boss@corp.com"));
  assert.ok(p.prompt.length < 4200);
  assert.match(p.prompt, /Link down: Check the cable\./);
});

test("a good answer is accepted and normalised", () => {
  const t = parseTriage(`Here you go:\n\`\`\`json\n${good}\n\`\`\``, SKILLS)!;
  assert.equal(t.category, "Network outage");
  assert.equal(t.priority, "high");
  assert.deepEqual(t.skills, ["Routing", "VPN"]);
  assert.equal(t.confidence, 0.9);
  assert.equal(t.needsHuman, false);
});

test("bad answers: not JSON, no summary, unknown category or priority", () => {
  assert.equal(parseTriage(null, SKILLS), null);
  assert.equal(parseTriage("sorry I cannot", SKILLS), null);
  assert.equal(parseTriage("{not json}", SKILLS), null);
  assert.equal(parseTriage(JSON.stringify({ category: "x", priority: "high", summary: "" }), SKILLS), null);
  const odd = parseTriage(JSON.stringify({ category: "Space", priority: "critical!!", summary: "s", confidence: 0.99 }), SKILLS)!;
  assert.equal(odd.category, "Other");
  assert.equal(odd.priority, "medium");
  assert.equal(odd.confidence, 0.5);
  assert.equal(odd.needsHuman, true);
});

test("confidence is clamped and text is cut", () => {
  const t = parseTriage(JSON.stringify({ category: "Billing", priority: "low", summary: "s".repeat(500), draft: "d".repeat(5000), confidence: 7 }), [])!;
  assert.equal(t.confidence, 1);
  assert.equal(t.summary.length, 200);
  assert.equal(t.draft.length, 1500);
  assert.equal(parseTriage(JSON.stringify({ category: "Billing", priority: "low", summary: "s", confidence: "lots" }), [])!.confidence, 0);
});

const T = (o: Partial<Triage> = {}): Triage => ({ category: "Network outage", priority: "high", summary: "s", skills: ["Routing"], draft: "", confidence: 0.9, needsHuman: false, ...o });

test("automatic changes are cautious", () => {
  assert.deepEqual(autoApplyPlan(T(), { category: "", priority: "medium", skills: [] }), { category: "Network outage", priority: "high", skills: ["Routing"] });
  assert.deepEqual(autoApplyPlan(T(), { category: "Billing", priority: "high", skills: ["VPN"] }), {}); // nothing to fill, never lowers or repeats
  assert.deepEqual(autoApplyPlan(T({ priority: "low" }), { category: "x", priority: "urgent", skills: ["a"] }), {}); // never lowers
});

test("low confidence or 'needs a human' changes nothing; urgent needs more confidence", () => {
  assert.deepEqual(autoApplyPlan(T({ confidence: 0.7 }), { category: "", priority: "low", skills: [] }), {});
  assert.deepEqual(autoApplyPlan(T({ needsHuman: true }), { category: "", priority: "low", skills: [] }), {});
  assert.equal(autoApplyPlan(T({ priority: "urgent", confidence: 0.87 }), { category: "x", priority: "low", skills: ["a"] }).priority, undefined);
  assert.equal(autoApplyPlan(T({ priority: "urgent", confidence: 0.92 }), { category: "x", priority: "low", skills: ["a"] }).priority, "urgent");
});
