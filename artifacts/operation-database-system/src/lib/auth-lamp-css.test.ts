import assert from "node:assert/strict";
import test from "node:test";
import { AUTH_LAMP_CSS } from "./auth-lamp-css.ts";

const selectors = (): string[] => {
  const out: string[] = [];
  for (const line of AUTH_LAMP_CSS.split("\n")) {
    const m = line.match(/^\s*([^@\s{}%][^{]*)\{/);
    if (m && !/^(from|to|\d)/.test(m[1].trim())) out.push(m[1].trim());
  }
  return out;
};

test("every selector is scoped to .dt-auth", () => {
  const sel = selectors();
  assert.ok(sel.length >= 20, "selectors found: " + sel.length);
  for (const s of sel) for (const part of s.split(",")) assert.match(part.trim(), /^\.dt-auth/, `unscoped selector: ${part.trim()}`);
});
test("it never styles global elements", () => {
  for (const bad of [/(^|[\s,}])body\b/m, /(^|[\s,}])html\b/m, /(^|[\s,}])h1\b/m, /(^|[\s,}])button\b/m, /(^|[\s,}])input\b/m, /\.ods-/, /\.sb-/]) assert.doesNotMatch(AUTH_LAMP_CSS, bad, String(bad));
});
test("Clerk classes are only touched inside .dt-auth", () => {
  for (const line of AUTH_LAMP_CSS.split("\n")) if (/\.cl-/.test(line.split("{")[0])) assert.match(line.trim(), /^\.dt-auth/);
});
test("reduced motion and fireflies exist", () => {
  assert.match(AUTH_LAMP_CSS, /prefers-reduced-motion: reduce/);
  assert.match(AUTH_LAMP_CSS, /@keyframes dt-auth-drift/);
  assert.match(AUTH_LAMP_CSS, /@keyframes dt-auth-blink/);
});
test("on/off switch and off-state rules exist, and the form column scrolls", () => {
  assert.match(AUTH_LAMP_CSS, /\.dt-auth\.is-off \.dt-auth-flies/);
  assert.match(AUTH_LAMP_CSS, /\.dt-auth-switch\[aria-checked="true"\]/);
  assert.match(AUTH_LAMP_CSS, /\.dt-auth-scroll \{[^}]*overflow-y: auto/);
});
test("autofill keeps the dark input background", () => {
  assert.match(AUTH_LAMP_CSS, /:-webkit-autofill/);
});
test("the switch button itself is never transformed (the app has a global button:active transform)", () => {
  for (const line of AUTH_LAMP_CSS.split("\n")) {
    const sel = line.split("{")[0].trim();
    if (/^\.dt-auth-switch(:|\s|$|\[)/.test(sel) && !/-wrap|-track|-knob/.test(sel)) assert.doesNotMatch(line, /transform:/, `button must not be transformed: ${sel}`);
  }
  assert.match(AUTH_LAMP_CSS, /\.dt-auth-switch-wrap \{[^}]*translateX\(-50%\)/);
});
test("every Clerk layer is made transparent so the form is not cream inside a dark card", () => {
  for (const c of ["cl-main", "cl-card", "cl-footer", "cl-form"]) assert.match(AUTH_LAMP_CSS, new RegExp(`\\.dt-auth-card \\.${c}[,\\s{]`));
});
