import assert from "node:assert/strict";
import { test } from "node:test";
import { BUILT_IN } from "./assessment-bank.ts";
import { cleanAnswers, derive, jobGroup, mark, prepare, trackFor, validateBackground, validateCustom, validateGrade, validateInvite, yearsFrom } from "./assessments.ts";

const NOW = Date.parse("2026-10-30T12:00:00Z");
const noc = BUILT_IN.find((a) => a.key === "noc")!;
const perfect = () => Object.fromEntries(noc.questions.filter((q) => q.kind !== "text").map((q) => [q.id, q.answer]));

test("every built-in question is well formed and has a valid answer key", () => {
  for (const a of BUILT_IN) {
    const ids = new Set<string>();
    for (const q of a.questions) {
      assert.ok(!ids.has(q.id), `${a.key}: duplicate id ${q.id}`); ids.add(q.id);
      if (q.kind === "text") { assert.equal(q.options.length, 0); assert.equal(q.answer.length, 0); continue; }
      assert.ok(q.options.length >= 3 && q.options.length <= 6, q.id);
      assert.equal(new Set(q.options).size, q.options.length, `${q.id}: duplicate options`);
      assert.ok(q.answer.length >= 1 && q.answer.every((i) => i >= 0 && i < q.options.length), q.id);
      if (q.kind === "single") assert.equal(q.answer.length, 1, q.id);
    }
    assert.ok(a.durationMin >= 30 && a.passPct >= 65, a.key);
  }
});
test("the candidate's questions never contain the answer key and are shuffled per link", () => {
  const p = prepare(noc, "tokenA"), p2 = prepare(noc, "tokenB");
  assert.ok(p.every((q) => !("answer" in q)));
  assert.equal(p.length, noc.questions.length);
  assert.notDeepEqual(p.map((q) => q.id), p2.map((q) => q.id));
  assert.deepEqual(prepare(noc, "tokenA"), p); // same link, same order (resume works)
  const q0 = p.find((q) => q.kind === "single")!;
  assert.deepEqual(q0.options.map((o) => o.i).sort(), noc.questions.find((q) => q.id === q0.id)!.options.map((_, i) => i));
});
test("marking: all-or-nothing, written answers wait for a person", () => {
  const full = mark(noc, perfect(), null);
  assert.equal(full.autoScore, full.autoMax); assert.equal(full.manualDone, false); assert.equal(full.pct, null); assert.equal(full.passed, null);
  const texts = noc.questions.filter((q) => q.kind === "text");
  const done = mark(noc, perfect(), Object.fromEntries(texts.map((q) => [q.id, q.marks])));
  assert.equal(done.pct, 100); assert.equal(done.passed, true);
  const multi = noc.questions.find((q) => q.kind === "multi")!;
  const part = mark(noc, { ...perfect(), [multi.id]: [multi.answer[0]!] }, null);
  assert.equal(part.autoScore, part.autoMax - multi.marks);
  const none = mark(noc, {}, Object.fromEntries(texts.map((q) => [q.id, 0])));
  assert.equal(none.pct, 0); assert.equal(none.passed, false);
});
test("cleanAnswers drops unknown questions, bad indexes and extra picks", () => {
  const single = noc.questions.find((q) => q.kind === "single")!;
  const other = noc.questions.find((q) => q.kind === "single" && q.id !== single.id)!;
  const out = cleanAnswers(noc, { [single.id]: [0, 1, 2], nope: [1], [other.id]: ["x"] });
  assert.deepEqual(out[single.id], [0]); assert.equal(out.nope, undefined);
  assert.deepEqual(cleanAnswers(noc, { [single.id]: [99, -1] }), {});
});
test("timer is the server's: deadline from the start, auto-submit with saved answers, nothing after", () => {
  const row = { expiresAt: "2026-11-02T00:00:00Z", durationMin: 60 };
  assert.equal(derive(row, [], NOW).state, "invited");
  assert.equal(derive(row, [], Date.parse("2026-11-03T00:00:00Z")).state, "expired");
  const start = { type: "started", at: "2026-10-30T11:30:00Z" };
  const d = derive(row, [start, { type: "saved", at: "2026-10-30T11:40:00Z", answers: { a: [1] }, focusLost: 2 }], NOW);
  assert.equal(d.state, "in_progress"); assert.equal(d.deadline, "2026-10-30T12:30:00.000Z"); assert.deepEqual(d.answers, { a: [1] }); assert.equal(d.focusLost, 2);
  const late = derive(row, [start, { type: "saved", at: "2026-10-30T11:50:00Z", answers: { a: [2] } }], Date.parse("2026-10-30T12:31:00Z"));
  assert.equal(late.state, "timed_out"); assert.deepEqual(late.answers, { a: [2] });
  assert.equal(derive(row, [start, { type: "submitted", at: "2026-10-30T12:00:00Z", answers: {} }], Date.parse("2026-10-30T13:00:00Z")).state, "submitted");
  assert.equal(derive(row, [{ type: "revoked", at: "2026-10-30T10:00:00Z" }], NOW).state, "revoked");
});
test("job and invite and grade validation", () => {
  assert.equal(trackFor({ title: "NOC Engineer" }), "noc"); assert.equal(trackFor({ title: "Billing Executive", department: "Finance" }), "finance");
  assert.equal(trackFor({ title: "Receptionist" }), "general"); assert.equal(trackFor({ title: "NOC Engineer", assessmentKey: "custom-4" }), "custom-4");
  assert.equal(validateInvite({ applicationIds: [] }).ok, false); assert.equal(validateInvite({ applicationIds: [1, 1, 2], expiresInHours: 2 }).ok, false);
  const inv = validateInvite({ applicationIds: [1, 1, 2] }); assert.ok(inv.ok && inv.value.applicationIds.length === 2 && inv.value.expiresInHours === 72);
  const texts = noc.questions.filter((q) => q.kind === "text");
  assert.equal(validateGrade(noc, { scores: {} }).ok, false);
  assert.equal(validateGrade(noc, { scores: Object.fromEntries(texts.map((q) => [q.id, q.marks + 1])) }).ok, false);
  assert.equal(validateGrade(noc, { scores: Object.fromEntries(texts.map((q) => [q.id, 0.3])) }).ok, false);
  assert.equal(validateGrade(noc, { scores: Object.fromEntries(texts.map((q) => [q.id, 1.5])) }).ok, true);
});
test("manual assessment validation", () => {
  const ok = { title: "Shift lead test", durationMin: 30, passPct: 70, questions: [{ kind: "single", text: "What is 2+2 here?", options: ["3", "4"], answer: 1, marks: 2 }, { kind: "text", text: "Explain your approach.", marks: 5 }] };
  const v = validateCustom(ok); assert.ok(v.ok && v.value.questions.length === 2 && v.value.questions[0]!.id === "c-01");
  assert.equal(validateCustom({ ...ok, durationMin: 2 }).ok, false);
  assert.equal(validateCustom({ ...ok, questions: [{ kind: "single", text: "Pick one", options: ["a", "a"], answer: 0 }] }).ok, false);
  assert.equal(validateCustom({ ...ok, questions: [{ kind: "single", text: "Pick one", options: ["a", "b"], answer: [0, 1] }] }).ok, false);
  assert.equal(validateCustom({ ...ok, questions: [{ kind: "multi", text: "Pick some", options: ["a", "b"] }] }).ok, false);
});
test("careers page groups: open, closed in the last 90 days, previous", () => {
  const j = (o: Record<string, unknown>) => ({ status: "open", closingDate: null, closedAt: null, publishedAt: "2026-01-01", ...o }) as never;
  assert.equal(jobGroup(j({}), NOW), "open");
  assert.equal(jobGroup(j({ closingDate: "2026-10-31" }), NOW), "open");
  assert.equal(jobGroup(j({ closingDate: "2026-10-20" }), NOW), "closed");
  assert.equal(jobGroup(j({ status: "closed", closedAt: "2026-09-15T00:00:00Z" }), NOW), "closed");
  assert.equal(jobGroup(j({ status: "closed", closedAt: "2026-03-01T00:00:00Z" }), NOW), "previous");
  assert.equal(jobGroup(j({ status: "closed" }), NOW), "previous");
  for (const s of ["draft", "pending_approval", "approved", "rejected"]) assert.equal(jobGroup(j({ status: s }), NOW), null);
});
const base = { address: { city: "Lahore", country: "Pakistan" }, education: [{ level: "bachelors", degree: "BS Computer Science", institute: "UET", from: "2015", to: "2019", grade: "3.2" }], experience: [{ employer: "Acme", title: "NOC Engineer", from: "2020-01", to: "2022-12" }], declaration: true };
test("background form: required parts, dates, overlaps, years", () => {
  const ok = validateBackground(base, NOW); assert.ok(ok.ok && ok.value.calcYears === 3);
  assert.equal(validateBackground({ ...base, address: { city: "", country: "" } }, NOW).ok, false);
  assert.equal(validateBackground({ ...base, education: [] }, NOW).ok, false);
  assert.equal(validateBackground({ ...base, experience: [] }, NOW).ok, false);
  assert.ok(validateBackground({ ...base, experience: [], fresher: true }, NOW).ok);
  assert.equal(validateBackground({ ...base, declaration: false }, NOW).ok, false);
  assert.equal(validateBackground({ ...base, experience: [{ employer: "Acme", title: "X1", from: "2022-05", to: "2021-01" }] }, NOW).ok, false);
  assert.equal(validateBackground({ ...base, links: { github: "javascript:alert(1)" } }, NOW).ok, false);
  assert.equal(validateBackground({ ...base, expectedSalary: "abc" }, NOW).ok, false);
  assert.equal(yearsFrom([{ employer: "A", title: "t", from: "2020-01", to: "2021-12", current: false, duties: "", leaving: "" }, { employer: "B", title: "t", from: "2021-01", to: "2022-12", current: false, duties: "", leaving: "" }], NOW), 3); // overlap counted once
  assert.equal(yearsFrom([], NOW), null);
});
