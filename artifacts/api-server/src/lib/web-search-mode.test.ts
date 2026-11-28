import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = (p: string) => readFileSync(new URL(p, import.meta.url), "utf8");

test("search mode priority: AI key beats Brave key beats the narrow free mode; brave mode never calls the network without its own key", () => {
  const s = read("./web-search.ts");
  assert.match(s, /braveSearchEnabled = \(\): boolean => Boolean\(process\.env\.BRAVE_SEARCH_API_KEY\?\.trim\(\)\)/);
  assert.match(s, /webSearchMode = \(\).*=> \(aiSearchEnabled\(\) \? "ai" : braveSearchEnabled\(\) \? "brave" : "free"\)/);
  assert.match(s, /if \(!key\) return \{ error: "Brave Search is not set up\.", status: 503 \};/);
  assert.match(s, /return braveSearchEnabled\(\) \? askBrave\(query, offset\) : askFree\(query\)/);
});

test("askBrave sends the subscription token header and a bounded offset, and never shows raw markup from Brave as the answer", () => {
  const s = read("./web-search.ts");
  assert.match(s, /x-subscription-token.*key/);
  assert.match(s, /Math\.max\(0, Math\.min\(9, offset\)\)/);
  assert.match(s, /return \{ answer: "", sources \};/);
});

test("the /web-search route passes a bounded offset through for pagination", () => {
  const s = readFileSync(new URL("../routes/web-search.ts", import.meta.url), "utf8");
  assert.match(s, /askWeb\(query, offset\)/);
  assert.match(s, /Math\.min\(9, Number/);
});
