import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
const rd = (p: string) => readFileSync(new URL(`../components/${p}`, import.meta.url), "utf8");

test("Messaging Assurance tabs use the same bar as Alaris Labs", () => {
  const m = rd("messaging-assurance.tsx"), a = rd("alaris-hub.tsx");
  assert.match(m, /className="ca-tabs"/); assert.match(a, /className="ca-tabs"/);
  assert.match(m, /"is-active"/);
});
test("Test scope table uses the shared tk-table structure", () => {
  assert.match(rd("assurance-scope.tsx"), /as-table tk-table/);
});
test("campaign form checks scope live and can approve the missing targets in place", () => {
  const f = rd("assurance-campaign-form.tsx");
  assert.match(f, /\/assurance\/scope\/check/); assert.match(f, /\/assurance\/assets\/bulk/);
  assert.match(f, /attested: attest/); assert.match(f, /not approved/);
});
test("Nodes, Access, Settings and Audit use tables and the fx form kit", () => {
  const m = rd("messaging-assurance.tsx");
  assert.ok((m.match(/className="tk-table"/g) ?? []).length >= 6);
  assert.doesNotMatch(m, /className="tk-btn"/);
  assert.match(m, /How to send an SMS or place a call/);
});
test("campaign row buttons are in a sensible order", () => {
  const m = rd("messaging-assurance.tsx"); const at = (x: string) => m.indexOf(x);
  assert.ok(at("Hide results") < at(">Approve</button>") && at(">Approve</button>") < at(">Edit</button>") && at(">Edit</button>") < at(">Duplicate</button>") && at(">Duplicate</button>") < at(">Cancel</button>") && at(">Cancel</button>") < at(">Delete</button>"));
});
test("Cloud Admin / CEO get a labeled emergency-send button, restricted to OTP/transactional/call and always logged", () => {
  const m = rd("messaging-assurance.tsx");
  assert.match(m, /can\.emergency/);
  assert.match(m, /isEmergencyProfile/);
  assert.match(m, /\(emergency\)/);
  assert.match(m, /Fully logged/);
});
