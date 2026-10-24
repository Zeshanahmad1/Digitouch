import test from "node:test";
import assert from "node:assert/strict";
import { belongsTo, domainOfEmail, normalizeDomain, parseOrgInput, suggestOrganizations } from "./organizations.ts";

test("domains are cleaned and validated", () => {
  assert.equal(normalizeDomain("https://www.Digi-Touch.com/about?x=1"), "digi-touch.com");
  assert.equal(normalizeDomain("mail.example.co.uk:8080"), "mail.example.co.uk");
  assert.equal(normalizeDomain("not a domain"), "");
  assert.equal(normalizeDomain("localhost"), "");
  assert.equal(domainOfEmail("Ali@Acme.COM"), "acme.com");
  assert.equal(domainOfEmail("nobody"), "");
});

test("membership: e-mail domain (and sub-domains) or company name", () => {
  const org = { id: 1, name: "Acme Telecom", domain: "acme.com" };
  assert.equal(belongsTo(org, { email: "ali@acme.com" }), true);
  assert.equal(belongsTo(org, { email: "ali@noc.acme.com" }), true);
  assert.equal(belongsTo(org, { email: "ali@notacme.com" }), false);
  assert.equal(belongsTo(org, { email: "x@gmail.com", company: "ACME telecom" }), true);
  assert.equal(belongsTo({ id: 2, name: "Solo", domain: "" }, { email: "a@solo.com" }), false);
  assert.equal(belongsTo({ id: 3, name: "", domain: "" }, { email: "a@b.com", company: "" }), false);
});

test("suggestions skip free mail and people who already have an organization", () => {
  const orgs = [{ id: 1, name: "Acme", domain: "acme.com" }];
  const people = [
    { email: "a@acme.com", company: "Acme" },
    { email: "b@beta.io", company: "Beta Ltd" },
    { email: "c@beta.io", company: "" },
    { email: "d@gmail.com", company: "Gamma" },
    { email: "e@gmail.com", company: "gamma" },
    { email: "f@gmail.com", company: "" },
  ];
  const out = suggestOrganizations(people, orgs);
  assert.deepEqual(out.map((s) => [s.name, s.domain, s.customerCount]), [["Beta Ltd", "beta.io", 2], ["Gamma", "", 2]]);
});

test("form input is validated", () => {
  assert.equal(parseOrgInput({ name: "A" }).ok, false);
  assert.equal(parseOrgInput({ name: "Acme", domain: "gmail.com" }).ok, false);
  assert.equal(parseOrgInput({ name: "Acme", domain: "bad domain" }).ok, false);
  const ok = parseOrgInput({ name: " Acme ", domain: "https://www.acme.com/", notes: "VIP" });
  assert.deepEqual(ok.ok && ok.value, { name: "Acme", domain: "acme.com", notes: "VIP" });
  const partial = parseOrgInput({ notes: "x" }, true);
  assert.deepEqual(partial.ok && partial.value, { notes: "x" });
  assert.equal(parseOrgInput({ domain: "" }, true).ok, true);
});
