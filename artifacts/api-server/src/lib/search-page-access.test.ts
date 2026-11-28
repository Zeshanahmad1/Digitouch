import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const search = readFileSync(new URL("../routes/search.ts", import.meta.url), "utf8");
const ac = readFileSync(new URL("./access-control.ts", import.meta.url), "utf8");

test("search hides records of pages that are hidden, disabled or locked for the person", () => {
  assert.match(ac, /export async function canOpenPage\(pageId: string, args: \{ isCloudAdmin: boolean; memberId\?: number \}\)/);
  assert.match(ac, /userPageDecision\(snap\.users\.get\(userControlKey\(args\.memberId, pageId\)\)\)\) return false/);
  assert.match(ac, /return !control \|\| \(control\.enabled && !control\.locked\)/);
  assert.match(search, /canOpenPage\(page, \{ isCloudAdmin, memberId: me\.id \}\)/);
  // the filter runs after every group (including the extra NOC groups) has been added
  assert.ok(search.indexOf("canOpenPage(page") > search.indexOf("searchMore(q, me)"));
});
