import test from "node:test";
import assert from "node:assert/strict";
import { offlineReport, parseReport, reportToMarkdown } from "./meeting-report";
import { buildDocx, buildPdf, buildXlsx, latin1, reportSheets, textWidth, wrap, zip } from "./office-export";
import { inflateRawSync } from "node:zlib";

const MD = `# Weekly Review

## Overview
We reviewed outages.

## Key Points
- Two P1 incidents
- Rota changes

## Discussion Notes
### Incidents
- Fibre cut
- RCA requested

## Decisions
- Weekly rota

## Action Items
| Task | Owner | Due | Priority |
|---|---|---|---|
| Send RCA | Sara | Tuesday | High |
| Update rota | Hamza | Not set | Low |

## Open Questions
- Who approves changes?

## Risks & Concerns
None
`;

test("parseReport reads every section and the action table", () => {
  const r = parseReport(MD);
  assert.equal(r.title, "Weekly Review");
  assert.equal(r.overview, "We reviewed outages.");
  assert.deepEqual(r.keyPoints, ["Two P1 incidents", "Rota changes"]);
  assert.equal(r.topics[0].heading, "Incidents");
  assert.equal(r.topics[0].points.length, 2);
  assert.deepEqual(r.decisions, ["Weekly rota"]);
  assert.deepEqual(r.actions[0], { task: "Send RCA", owner: "Sara", due: "Tuesday", priority: "High" });
  assert.equal(r.actions.length, 2);
  assert.deepEqual(r.risks, []);
});

test("parseReport survives a half-streamed or messy answer", () => {
  assert.equal(parseReport("").actions.length, 0);
  const r = parseReport("## Action Items\n| Task | Owner |\n|---|---|\n| Do it | Ali |\n## Decisions\n- **Ship** it");
  assert.equal(r.actions[0].owner, "Ali");
  assert.equal(r.actions[0].priority, "Medium");
  assert.deepEqual(r.decisions, ["Ship it"]);
});

test("markdown round trip keeps the data", () => {
  const r = parseReport(MD);
  const again = parseReport(reportToMarkdown(r));
  assert.deepEqual(again.actions, r.actions);
  assert.deepEqual(again.keyPoints, r.keyPoints);
});

test("offline report still produces action items, with the speaker as owner", () => {
  const seg = (seq: number, speaker: string, english: string) => ({ seq, at: "2030-01-01T10:00:00Z", speaker, lang: "en-US", text: english, english, translated: false });
  const r = offlineReport("Test", [seg(1, "Sara", "I will send the report to the customer tomorrow."), seg(2, "Ali", "We should review the rota before Friday."), seg(3, "Ali", "Who owns the Karachi link?")]);
  assert.ok(r.actions.length >= 1);
  assert.equal(r.actions[0].owner, "Sara");
  assert.equal(r.questions.length, 1);
});

const entries = (zipBuf: Buffer) => {
  const out: Record<string, string> = {};
  let i = 0;
  while (zipBuf.readUInt32LE(i) === 0x04034b50) {
    const method = zipBuf.readUInt16LE(i + 8), csize = zipBuf.readUInt32LE(i + 18), nlen = zipBuf.readUInt16LE(i + 26), elen = zipBuf.readUInt16LE(i + 28);
    const name = zipBuf.subarray(i + 30, i + 30 + nlen).toString();
    const data = zipBuf.subarray(i + 30 + nlen + elen, i + 30 + nlen + elen + csize);
    out[name] = (method === 8 ? inflateRawSync(data) : data).toString("utf8");
    i += 30 + nlen + elen + csize;
  }
  return out;
};

test("zip writes readable entries", () => {
  assert.deepEqual(entries(zip([{ name: "a.txt", data: "hello" }, { name: "b/c.txt", data: "world" }])), { "a.txt": "hello", "b/c.txt": "world" });
});

test("xlsx has one sheet per table and escapes markup", () => {
  const r = parseReport(MD); r.actions[0].task = "Send <b>RCA</b> & more";
  const files = entries(buildXlsx(reportSheets(r)));
  assert.ok(files["xl/worksheets/sheet2.xml"].includes("Send &lt;b&gt;RCA&lt;/b&gt; &amp; more"));
  assert.ok(files["xl/workbook.xml"].includes('name="Action Items"'));
});

test("docx contains headings, bullets and the action table", () => {
  const files = entries(buildDocx(parseReport(MD), { date: "Today" }));
  const doc = files["word/document.xml"];
  assert.ok(doc.includes("Weekly Review") && doc.includes("<w:tbl>") && doc.includes("Send RCA") && doc.includes('w:val="Heading1"'));
});

test("pdf is a valid single-document file with every section", () => {
  const pdf = buildPdf(parseReport(MD), { date: "Today" });
  const txt = pdf.toString("latin1");
  assert.ok(txt.startsWith("%PDF-1.4") && txt.trimEnd().endsWith("%%EOF"));
  for (const word of ["Overview", "Key Points", "Action Items", "Send RCA", "Page 1 of 1"]) assert.ok(txt.includes(word), word);
  const startxref = Number(/startxref\n(\d+)/.exec(txt)![1]);
  assert.equal(txt.slice(startxref, startxref + 4), "xref");
});

test("pdf paginates long reports and never loses rows", () => {
  const r = parseReport(MD);
  r.actions = Array.from({ length: 80 }, (_, i) => ({ task: `Task number ${i} with a fairly long description that wraps onto several lines in the table cell`, owner: "Sara", due: "Soon", priority: "Low" }));
  const txt = buildPdf(r, { date: "Today" }).toString("latin1");
  const pages = /Page \d+ of (\d+)/.exec(txt)![1];
  assert.ok(Number(pages) > 2);
  assert.ok(txt.includes("Task number 79"));
});

test("text helpers: latin1 replaces unsupported scripts, wrap respects the width", () => {
  assert.equal(latin1("a — b “q” اردو"), 'a - b "q" ????');
  for (const l of wrap("word ".repeat(60), 200, 10, false)) assert.ok(textWidth(l, 10, false) <= 200.5);
  assert.ok(wrap("x".repeat(300), 100, 10, false).length > 1);
});

import { makeSseParser } from "./sse-parse";
test("sse parser handles events split across chunks and ignores noise", () => {
  const got: unknown[] = [];
  const feed = makeSseParser((j) => got.push(j));
  const text = 'event: ping\ndata: {"type":"ping"}\n\nevent: content_block_delta\ndata: {"type":"content_block_delta","delta":{"type":"text_delta","text":"Hel"}}\n\ndata: not json\n\ndata: {"a":2}\n\n';
  for (let i = 0; i < text.length; i += 7) feed(text.slice(i, i + 7));
  assert.equal(got.length, 3);
  assert.deepEqual(got[2], { a: 2 });
  assert.equal((got[1] as any).delta.text, "Hel");
});

test("the free engine finds topics, decisions, actions with owner and due date, and risks", async () => {
  const { offlineReport } = await import("./meeting-report");
  const seg = (seq: number, speaker: string, english: string) => ({ seq, at: new Date(Date.UTC(2026, 0, 1, 10, seq)).toISOString(), speaker, lang: "en", text: english, english, translated: false });
  const r = offlineReport("Sync", [
    seg(1, "Ayesha Khan", "The Alaris route to Vodafone shows high latency since morning."),
    seg(2, "Bilal Raza", "We agreed to move the Vodafone traffic to the backup route today."),
    seg(3, "Bilal Raza", "Bilal will update the Alaris route priority by tomorrow, it is urgent."),
    seg(4, "Ayesha Khan", "There is a risk of delayed delivery reports for the Vodafone customer."),
    seg(5, "Ayesha Khan", "Who will inform the customer about the Alaris latency?"),
  ] as any);
  assert.ok(r.decisions.length >= 1);
  assert.ok(r.risks.length >= 1);
  const a = r.actions.find((x) => /priority/i.test(x.task));
  assert.ok(a && a.owner === "Bilal" && /tomorrow/i.test(a.due) && a.priority === "High");
  assert.ok(r.topics.length >= 1);
  assert.equal(r.questions.length, 1);
  assert.ok(!/AI key/i.test(r.overview));
});
