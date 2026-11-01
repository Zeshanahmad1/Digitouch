import assert from "node:assert/strict";
import test from "node:test";
import { DEFAULT_TEMPLATES, canDecide, decideSelection, effectiveStatus, evaluateCandidate, hashToken, makePdf, mailDocumentLink, newToken, renderTemplate, unresolved, validateRule, validateResponse, validateSelectionInput, validateTemplate, money, DEFAULT_RULE } from "./offers.ts";

const now = Date.parse("2027-03-01T00:00:00Z");
test("interview-based selection rule", () => {
  assert.equal(evaluateCandidate({ count: 2, average: 4.1, recommendations: { yes: 2 } }, DEFAULT_RULE).meets, true);
  assert.equal(evaluateCandidate({ count: 0, average: null, recommendations: {} }, DEFAULT_RULE).meets, false);
  assert.equal(evaluateCandidate({ count: 2, average: 3.2, recommendations: { yes: 1, no: 1 } }, DEFAULT_RULE).meets, false);
  const strong = evaluateCandidate({ count: 3, average: 4.5, recommendations: { yes: 2, strong_no: 1 } }, DEFAULT_RULE);
  assert.ok(!strong.meets && strong.reasons[0]!.includes("strong no"));
  assert.equal(validateRule({ minAverage: 9, minScorecards: 1 }).ok, false);
});
test("selection proposal and approval separation of duties", () => {
  assert.equal(validateSelectionInput({ title: "NOC Engineer", salaryAmount: 0, currency: "PKR", startDate: "2027-04-01" }, now).ok, false);
  assert.equal(validateSelectionInput({ title: "NOC Engineer", salaryAmount: 150000, currency: "pkr", startDate: "2027-04-01" }, now).ok, true);
  assert.equal(validateSelectionInput({ title: "NOC Engineer", salaryAmount: 150000, currency: "PKR", startDate: "2020-01-01" }, now).ok, false);
  const a = (byId: number, role: string, decision: "approve" | "reject") => ({ byId, byName: "x", role, decision, note: "", at: "" });
  assert.equal(decideSelection([], 1), "pending");
  assert.equal(decideSelection([a(2, "ceo", "approve")], 1), "approved");
  assert.equal(decideSelection([a(1, "ceo", "approve")], 1), "pending", "requester cannot approve");
  assert.equal(decideSelection([a(2, "ceo", "approve"), a(3, "director", "reject")], 1), "rejected");
  assert.equal(decideSelection([a(5, "hr_manager", "approve")], 1), "pending", "only CEO or Director");
  const sel = { status: "pending" as const, requestedById: 1, approvals: [a(2, "ceo", "approve")] };
  assert.equal(canDecide({ id: 1, role: "ceo" }, sel).ok, false);
  assert.equal(canDecide({ id: 2, role: "ceo" }, sel).ok, false, "already decided");
  assert.equal(canDecide({ id: 3, role: "hr_manager" }, sel).ok, false);
  assert.equal(canDecide({ id: 3, role: "director" }, sel).ok, true);
  assert.equal(canDecide({ id: 3, role: "director" }, { ...sel, status: "approved" }).ok, false);
});
test("templates: placeholders are filled, empty and unknown ones are flagged", () => {
  const r = renderTemplate("Dear {{candidate_name}}, start {{start_date}} {{ job_title }} {{nope}}", { candidate_name: "Ali", start_date: "", job_title: "NOC" });
  assert.equal(r.text, "Dear Ali, start {{start_date}} NOC {{nope}}");
  assert.deepEqual(r.empty, ["start_date"]); assert.deepEqual(r.unknown, ["nope"]);
  assert.deepEqual(unresolved(r.text).sort(), ["nope", "start_date"]);
  for (const t of DEFAULT_TEMPLATES) assert.equal(validateTemplate(t).ok, true, t.name);
  assert.equal(validateTemplate({ kind: "offer_letter", name: "Bad", body: "Hello {{password}} and enough text to pass the length check" }).ok, false);
  assert.equal(money(150000, "PKR", "monthly"), "PKR 150,000 per month");
});
test("tokens and responses: only the hash is stored, expiry is computed, acceptance needs a name", () => {
  const t = newToken(); assert.ok(t.length >= 40); assert.notEqual(t, newToken()); assert.equal(hashToken(t).length, 64); assert.equal(hashToken(t), hashToken(t));
  assert.equal(effectiveStatus({ status: "sent", expiresAt: "2027-02-01T00:00:00Z" }, now), "expired");
  assert.equal(effectiveStatus({ status: "sent", expiresAt: "2027-04-01T00:00:00Z" }, now), "sent");
  assert.equal(effectiveStatus({ status: "accepted", expiresAt: "2027-02-01T00:00:00Z" }, now), "accepted", "a response is final");
  assert.equal(validateResponse({ action: "accept", consent: true }).ok, false);
  assert.equal(validateResponse({ action: "accept", consent: false, typedName: "Ali Khan" }).ok, false);
  assert.equal(validateResponse({ action: "accept", consent: true, typedName: "Ali Khan" }).ok, true);
  assert.equal(validateResponse({ action: "decline", consent: true }).ok, true);
  const m = mailDocumentLink({ name: "Ali", kindLabel: "Offer letter", job: "NOC Engineer", link: "https://x/offer/T", expires: "8 Mar", company: "Digi-Touch" });
  assert.ok(!/salary|PKR|\d{5,}/i.test(m.text), "no pay details in the email"); assert.ok(m.html.includes("https://x/offer/T"));
});
test("PDF has a valid structure (header, xref offsets, page count)", () => {
  const body = DEFAULT_TEMPLATES[0]!.body.repeat(4).replaceAll("{{", "").replaceAll("}}", "");
  const pdf = makePdf("Offer letter for Ali Khan", body + "\nCurly ’quotes’ — and (brackets) \\ é 日本", "Digi-Touch");
  const s = pdf.toString("latin1");
  assert.ok(s.startsWith("%PDF-1.4")); assert.ok(s.trimEnd().endsWith("%%EOF"));
  const start = Number(s.match(/startxref\n(\d+)/)![1]); assert.ok(s.slice(start).startsWith("xref"));
  const n = Number(s.match(/\/Size (\d+)/)![1]);
  const offs = [...s.slice(start).matchAll(/^(\d{10}) 00000 n /gm)].map((m) => Number(m[1]));
  assert.equal(offs.length, n - 1);
  offs.forEach((o, i) => assert.ok(s.slice(o).startsWith(`${i + 1} 0 obj`), `object ${i + 1} offset`));
  assert.ok(Number(s.match(/\/Count (\d+)/)![1]) >= 2, "long text spills to a second page");
});
