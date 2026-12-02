import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = (p: string) => readFileSync(new URL(p, import.meta.url), "utf8");

test("search mode priority: Gemini Google Search Grounding is preferred when GEMINI_API_KEY is configured, otherwise falls back to free mode", () => {
  const s = read("./web-search.ts");
  assert.match(s, /geminiSearchEnabled = \(\): boolean => Boolean\(process\.env\.GEMINI_API_KEY\?\.trim\(\)\)/);
  assert.match(s, /webSearchMode = \(\): "gemini" \| "free" => \(geminiSearchEnabled\(\) \? "gemini" : "free"\)/);
  assert.match(s, /tools: \[\{ googleSearch: \{\} \}\]/);
  assert.match(s, /if \(!geminiSearchEnabled\(\)\) return askFree\(query\)/);
});

test("the /web-search route passes a bounded offset through for pagination", () => {
  const s = readFileSync(new URL("../routes/web-search.ts", import.meta.url), "utf8");
  assert.match(s, /askWeb\(query, offset\)/);
  assert.match(s, /Math\.min\(9, Number/);
});
