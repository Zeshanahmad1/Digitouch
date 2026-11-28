import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
const read = (f: string) => readFileSync(new URL(f, import.meta.url), "utf8");
const css = read("../index.css");

test("every fx- class used by the Messaging Assurance and Alaris pages is defined in the shared form CSS", () => {
  const used = new Set([...(read("../components/messaging-assurance.tsx") + read("../components/alaris-hub.tsx")).matchAll(/fx-[a-z-]+/g)].map((m) => m[0]));
  for (const c of used) assert.ok(css.includes(`.${c}`), `missing CSS for ${c}`);
});
test("the Test scope form offers every kind the campaigns need, including the Telegram chat", () => {
  const ui = read("../components/assurance-scope.tsx");
  for (const k of ["msisdn", "chat", "callerid", "sender", "sim", "endpoint", "environment"]) assert.ok(ui.includes(`id: "${k}"`), k);
});
test("a campaign can be sent from its card and the results table shows test id, reference, number, status and provider ref", () => {
  const ui = read("../components/messaging-assurance.tsx");
  assert.match(ui, /Send SMS now/); assert.match(ui, /Place calls now/);
  for (const col of ["Test ID", "Reference", "Number / target", "Submitted", "Delivered", "Result"]) assert.ok(ui.includes(`<th>${col}</th>`), col);
  assert.ok(ui.includes("t.correlationId") && ui.includes("t.providerRef"));
  assert.match(ui, /goTo\("providers"\)/);
});
test("campaigns are listed in a table with progress, schedule and a Send button per row", () => {
  const ui = read("../components/messaging-assurance.tsx");
  for (const col of ["Campaign", "Sent using", "Targets", "Progress", "Schedule", "Last run"]) assert.ok(ui.includes(`<th>${col}</th>`) || ui.includes(`<th style={{ minWidth: 170 }}>${col}</th>`), col);
  assert.match(ui, /<Fragment key=\{c\.id\}>/);
});
test("campaigns have select-all + delete, and failed tests have select-all + retry", () => {
  const ui = read("../components/messaging-assurance.tsx");
  assert.match(ui, /Select all \(\$\{?|Select all \(\{q\.data\.campaigns\.length\}\)/);
  assert.match(ui, /\/assurance\/campaigns\/delete/);
  assert.match(ui, /Delete selected/);
  assert.match(ui, /Select all failed/);
  assert.match(ui, /Retry selected/);
});
