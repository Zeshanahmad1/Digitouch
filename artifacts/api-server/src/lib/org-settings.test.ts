import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { DEFAULT_ORG_SETTINGS, isHslTriplet, normalizeTicketPrefix, parseOrgSettings, withDefaults } from "./org-settings.ts";

test("defaults: an empty or missing deployment looks exactly like Digi-Touch does today", () => {
  assert.deepEqual(withDefaults(undefined), DEFAULT_ORG_SETTINGS);
  assert.deepEqual(withDefaults(null), DEFAULT_ORG_SETTINGS);
  assert.deepEqual(withDefaults({}), DEFAULT_ORG_SETTINGS);
  assert.equal(withDefaults({ companyName: "" }).companyName, "Digi-Touch");
  assert.equal(withDefaults({ ticketPrefix: "" }).ticketPrefix, "DTT");
  assert.equal(withDefaults({ primaryColor: "" }).primaryColor, "174 70% 32%");
});

test("withDefaults: a saved value always wins over the default, and is normalized", () => {
  const s = withDefaults({ companyName: "Acme Telecom", ticketPrefix: "acme-1!", primaryColor: "210 80% 50%", supportEmail: "help@acme.io", logoUrl: "https://acme.io/logo.png", emailSignature: "Thanks,\nAcme Team" });
  assert.equal(s.companyName, "Acme Telecom");
  assert.equal(s.ticketPrefix, "ACME1"); // stripped of punctuation, upper-cased
  assert.equal(s.primaryColor, "210 80% 50%");
  assert.equal(s.supportEmail, "help@acme.io");
  assert.equal(s.logoUrl, "https://acme.io/logo.png");
  assert.equal(s.emailSignature, "Thanks,\nAcme Team");
  // a bogus stored color never leaks through — falls back to the default instead
  assert.equal(withDefaults({ primaryColor: "not-a-color" }).primaryColor, "174 70% 32%");
});

test("normalizeTicketPrefix / isHslTriplet", () => {
  assert.equal(normalizeTicketPrefix(" dtt "), "DTT");
  assert.equal(normalizeTicketPrefix("A-C-M-E!!"), "ACME");
  assert.equal(normalizeTicketPrefix("toolongprefix"), "TOOLONGP"); // capped at 8
  assert.equal(isHslTriplet("174 70% 32%"), true);
  assert.equal(isHslTriplet("#336699"), false);
  assert.equal(isHslTriplet(""), false);
  assert.equal(isHslTriplet(174), false);
});

test("parseOrgSettings: validates every field, rejects junk, blank optional fields are fine", () => {
  const ok = parseOrgSettings({ companyName: "Acme", supportEmail: "help@acme.io", ticketPrefix: "ACME", emailSignature: "Thanks", primaryColor: "210 80% 50%", logoUrl: "https://acme.io/logo.png" });
  assert.equal(ok.ok, true);
  const blank = parseOrgSettings({ companyName: "Acme", supportEmail: "", ticketPrefix: "ACME", emailSignature: "", primaryColor: "", logoUrl: "" });
  assert.equal(blank.ok, true); // optional fields may be blank

  assert.equal(parseOrgSettings({ companyName: "A" }).ok, false); // too short
  assert.equal(parseOrgSettings({ companyName: "Acme", supportEmail: "not-an-email" }).ok, false);
  assert.equal(parseOrgSettings({ companyName: "Acme", ticketPrefix: "A" }).ok, false); // too short after normalizing
  assert.equal(parseOrgSettings({ companyName: "Acme", emailSignature: "x".repeat(2001) }).ok, false);
  assert.equal(parseOrgSettings({ companyName: "Acme", primaryColor: "not-a-color" }).ok, false);
  assert.equal(parseOrgSettings({ companyName: "Acme", logoUrl: "http://insecure.example.com/logo.png" }).ok, false); // https only
  assert.equal(parseOrgSettings({ companyName: "Acme", logoUrl: "not a url" }).ok, false);
});

test("the Settings route: GET is public (no sign-in gate), only the Cloud Administrator can PUT", () => {
  const src = readFileSync(new URL("../routes/org-settings.ts", import.meta.url), "utf8");
  assert.match(src, /router\.get\("\/org-settings"/);
  assert.match(src, /router\.put\("\/org-settings"/);
  assert.match(src, /if \(a\.role !== "superadmin"\)/);
  // GET must stay public: the sign-in/sign-up screen and other public pages read it before
  // anyone has a session. Guard against a future edit accidentally re-adding a sign-in check.
  const getHandler = src.slice(src.indexOf('router.get("/org-settings"'), src.indexOf('router.put("/org-settings"'));
  assert.ok(!/401/.test(getHandler), "GET /org-settings must not require sign-in");
});
