import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { AUTH_LAMP_CSS } from "./auth-lamp-css.ts";

const indexCss = readFileSync(new URL("../index.css", import.meta.url), "utf8");
const block = indexCss.slice(indexCss.indexOf("/* === Digi-Touch brand backdrop"));

test("the sign-in scene and the portals use the same brand backdrop variables", () => {
  assert.match(AUTH_LAMP_CSS, /\.dt-auth \{[^}]*background-image: var\(--dt-brand-image/);
  assert.match(block, /\.pt-screen:not\(\.is-embed\) \{[^}]*background-image: var\(--dt-brand-image\)/);
});

test("an embedded portal keeps its plain background, and the card and footer stay readable", () => {
  assert.doesNotMatch(block, /\.pt-screen\.is-embed/);
  assert.match(block, /\.pt-screen:not\(\.is-embed\) > \.pt-foot \{ color: rgba\(226, 232, 240/);
  assert.match(block, /\.pt-screen:not\(\.is-embed\) > \.pt-card/);
});

test("the artwork is a safe, single-line data URI (no raw # or line breaks, which would break the image)", () => {
  const m = block.match(/--dt-art: url\("(data:image\/svg\+xml,[^"]*)"\);/);
  assert.ok(m, "art variable found");
  const uri = m![1];
  assert.ok(!uri.includes("#") && !/\s/.test(uri), "no raw # or whitespace");
  const svg = decodeURIComponent(uri.replace("data:image/svg+xml,", ""));
  assert.match(svg, /^<svg [^>]*viewBox="0 0 1600 900"/);
  assert.match(svg, /<\/svg>$/);
  assert.match(svg, /gradientUnits="userSpaceOnUse"/); // objectBoundingBox gradients vanish on straight lines
});

test("the optional real picture and its veil are plain variables with safe defaults", () => {
  assert.match(block, /--dt-site-bg: none;/);
  assert.match(block, /--dt-site-veil: linear-gradient\(transparent, transparent\);/);
  const layers = (s: string) => {
    let depth = 0, n = 1;
    for (const ch of s) { if (ch === "(") depth++; else if (ch === ")") depth--; else if (ch === "," && depth === 0) n++; }
    return n;
  };
  const get = (name: string) => block.match(new RegExp(`${name}:([^;]*);`, "s"))![1];
  const n = layers(get("--dt-brand-image"));
  for (const v of ["--dt-brand-size", "--dt-brand-pos", "--dt-brand-repeat"]) assert.equal(layers(get(v)), n, `${v} has one value per layer`);
});
