import assert from "node:assert/strict";
import test from "node:test";
import { validateRunbook, STARTER_RUNBOOKS } from "./runbooks.ts";
import { CARRIER_RUNBOOKS, doneSteps, matchByText, stepMarker } from "./runbooks-carrier.ts";

test("every carrier runbook passes the runbook rules and none repeats a starter title", () => {
  assert.ok(CARRIER_RUNBOOKS.length >= 9);
  const titles = new Set(STARTER_RUNBOOKS.map((r) => r.title.toLowerCase()));
  const seen = new Set<string>();
  for (const r of CARRIER_RUNBOOKS) {
    const v = validateRunbook({ ...r, steps: r.steps.join("\n"), keywords: r.keywords.join(",") });
    assert.equal(v.ok, true, `${r.title}: ${v.ok ? "" : v.error}`);
    if (v.ok) { assert.equal(v.value.steps.length, r.steps.length, r.title); assert.equal(v.value.keywords.length, r.keywords.length, `${r.title}: keywords changed`); }
    assert.ok(!titles.has(r.title.toLowerCase()) && !seen.has(r.title.toLowerCase()), `duplicate: ${r.title}`);
    seen.add(r.title.toLowerCase());
  }
});

test("no prices, hours or guarantees in the carrier runbooks", () => {
  for (const r of CARRIER_RUNBOOKS) assert.doesNotMatch(r.steps.join(" "), /[£$€]\s?\d|24\/7|guarantee/i, r.title);
});

test("incident text finds the right runbook", () => {
  const list = CARRIER_RUNBOOKS.map((r, id) => ({ ...r, id }));
  const top = (t: string) => matchByText(list, t, 1)[0]?.title ?? "";
  assert.match(top("UK vendor SMPP bind down since 09:10"), /SMPP bind down/);
  assert.match(top("DLR rate dropped to 40% on Vodafone route"), /Delivery rate/);
  assert.match(top("Latency spike on OTP route"), /latency/i);
  assert.match(top("Sudden spike, premium destinations, suspected fraud"), /fraud/i);
  assert.match(top("One-way audio on calls for a customer"), /Voice quality/);
  assert.match(top("ASR dropped on UK voice route"), /Voice route failing/);
  assert.deepEqual(matchByText(list, "all quiet today", 3), []);
  assert.deepEqual(matchByText(list, "", 3), []);
});

test("ticked steps are read back from the timeline", () => {
  const t = stepMarker("SMPP bind down or vendor connection lost", 3, "Test reachability of the vendor host");
  assert.ok(t.length <= 1000);
  const done = doneSteps(["hello", t, "Runbook step done: “Other” · step 12: x"]);
  assert.ok(done.has("SMPP bind down or vendor connection lost#3"));
  assert.ok(done.has("Other#12"));
  assert.equal(done.size, 2);
});
