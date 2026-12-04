import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const read = (rel: string) => readFileSync(new URL(rel, import.meta.url), "utf8");
const AC = read("./access-control.ts");
const CLOUD = read("../routes/cloud.ts");
const OP = read("../routes/operation.ts");
const APP = read("../../../operation-database-system/src/App.tsx");
const CSS = read("../../../operation-database-system/src/index.css");

test("everything cloud.ts imports from access-control really is exported (a missing export breaks the build)", () => {
  const block = CLOUD.match(/import \{([^}]+)\} from "\.\.\/lib\/access-control";/)![1];
  for (const name of block.split(",").map((s) => s.trim()).filter(Boolean)) {
    assert.match(AC, new RegExp(`export (async )?(function|const) ${name}\\b|export \\{[^}]*\\b${name}\\b`), name);
  }
});

test("the per-user rule reaches the API gate and the browser view", () => {
  assert.match(OP, /memberId: member\.id/);
  assert.match(AC, /memberId\?: number;/);
  assert.match(AC, /userPageDecision\(snap\.users\.get/);
  assert.match(AC, /userPages: userFlags\(/);
  assert.match(AC, /"\/hr": \["\/hr"\]/);
  assert.match(AC, /startsWithPath\(path, "\/hr\/my"\)\) return null/);
});

test("Finance and HR menu and pages: Finance for the Finance Manager, CEO and Cloud Administrator; HR for the HR Manager, CEO and Cloud Administrator", () => {
  assert.equal((APP.match(/\(!item\.financeOnly \|\| \["ceo", "superadmin", "finance_manager"\]\.includes\(me\?\.role\)\)/g) ?? []).length, 2);
  assert.equal((APP.match(/\(!item\.hrOnly \|\| \["ceo", "superadmin", "hr_manager"\]\.includes\(me\?\.role\)\)/g) ?? []).length, 2);
  assert.doesNotMatch(APP, /member\?\.role === "(finance|hr)_manager" \|\| isExecViewer/);
});

test("the notice-board banner has styles and is used by every module page", () => {
  assert.match(CSS, /\.nb-card\b/); assert.match(CSS, /\.nb-title\b/);
  assert.match(APP, /return <NoticeBanner level=\{1\} eyebrow=\{eyebrow\}/);
  assert.doesNotMatch(APP, /premium-page-intro animate-rise/);
});

test("meetings use the grace window", () => {
  assert.match(APP, /meetingInView\(meeting\.scheduledAt, meetingView\)/);
  assert.match(APP, /setMeetingView\(viewForNewMeeting\(scheduledAt\)\)/);
});
