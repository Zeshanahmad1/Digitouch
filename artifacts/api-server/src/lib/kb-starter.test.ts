import assert from "node:assert/strict";
import test from "node:test";
import { validateArticle } from "./kb.ts";
import { STARTER_ARTICLES } from "./kb-starter.ts";
import { TRIAGE_CATEGORIES } from "./ai-triage.ts";

test("every starter article passes the knowledge-base rules", () => {
  assert.ok(STARTER_ARTICLES.length >= 30);
  for (const s of STARTER_ARTICLES) {
    const v = validateArticle({ ...s, published: true }, true);
    assert.equal(v.ok, true, `${s.title}: ${v.ok ? "" : v.error}`);
    if (v.ok) assert.equal(v.value.keywords.length, s.keywords.length, `${s.title}: keywords were changed (limit 15, 2 to 40 characters, unique)`);
  }
});

test("titles are unique and categories are real ones", () => {
  const titles = STARTER_ARTICLES.map((s) => s.title.toLowerCase());
  assert.equal(new Set(titles).size, titles.length);
  const known = new Set<string>([...TRIAGE_CATEGORIES, "General"]);
  for (const s of STARTER_ARTICLES) assert.ok(known.has(s.category), `${s.title}: ${s.category}`);
});

test("no company promises: no prices, hours, response times or guarantees", () => {
  for (const s of STARTER_ARTICLES) {
    assert.doesNotMatch(s.body, /[£$€]\s?\d|\b\d+\s?(hours?|hrs?|minutes?|days?)\b(?!.*UTC)|24\/7|guarantee/i, s.title);
  }
});
