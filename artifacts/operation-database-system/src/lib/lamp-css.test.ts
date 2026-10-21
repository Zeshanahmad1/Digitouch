import assert from "node:assert/strict";
import test from "node:test";
import { LAMP_CSS } from "./lamp-css.ts";

// Guard for "do not touch the existing CSS": every rule here must be scoped to the lamp.
test("every selector is scoped to .dt-lamp (or a keyframes / media block)", () => {
  const blocks = LAMP_CSS.replace(/\/\*[\s\S]*?\*\//g, "").split(/\n(?=\S)/);
  const selectors: string[] = [];
  for (const line of LAMP_CSS.split("\n")) {
    const m = line.match(/^([^@\s{][^{]*)\{/);
    if (m) selectors.push(m[1].trim());
  }
  assert.ok(selectors.length >= 10, "selectors found: " + selectors.length);
  for (const s of selectors) {
    for (const part of s.split(",")) {
      const p = part.trim();
      assert.ok(/^(\.dark )?\.dt-lamp/.test(p) || /^\.dt-lamp/.test(p) || /^(from|to)$/.test(p) , `unscoped selector: ${p}`);
    }
  }
  assert.ok(blocks.length > 0);
});
test("it never styles global elements", () => {
  for (const bad of [/(^|[\s,}])body\b/m, /(^|[\s,}])html\b/m, /(^|[\s,}])h1\b/m, /(^|[\s,}])button\b/m, /(^|[\s,}])input\b/m, /\.cl-/, /\.sb-/, /\.ods-/]) assert.doesNotMatch(LAMP_CSS, bad, String(bad));
});
test("it respects reduced motion and never captures clicks", () => {
  assert.match(LAMP_CSS, /prefers-reduced-motion: reduce/);
  assert.match(LAMP_CSS, /pointer-events: none/);
});
test("it supports light and dark themes", () => {
  assert.match(LAMP_CSS, /\.dark \.dt-lamp/);
});
