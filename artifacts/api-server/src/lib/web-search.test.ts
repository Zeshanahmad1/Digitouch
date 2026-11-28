import test from "node:test";
import assert from "node:assert/strict";
import { cleanQuery, safeUrl, parseWebAnswer, parseWikipedia, parseDuckDuckGo, parseBrave, mergeFree } from "./web-search-core.ts";

test("the question is tidied and capped", () => {
  assert.equal(cleanQuery("  what  is\n\tBGP?\u0007 "), "what is BGP?");
  assert.equal(cleanQuery("x".repeat(500)).length, 300);
  assert.equal(cleanQuery(undefined), "");
});
test("only http(s) pages can become links", () => {
  assert.equal(safeUrl("https://example.com/a?b=1"), "https://example.com/a?b=1");
  assert.equal(safeUrl("javascript:alert(1)"), null);
  assert.equal(safeUrl("data:text/html,x"), null);
  assert.equal(safeUrl("not a url"), null);
});
test("the answer text and the pages used are pulled out of the API reply, without duplicates", () => {
  const out = parseWebAnswer({ content: [
    { type: "server_tool_use", name: "web_search" },
    { type: "web_search_tool_result", content: [{ url: "https://www.rfc-editor.org/rfc/rfc4271", title: "RFC 4271" }, { url: "javascript:x", title: "bad" }] },
    { type: "text", text: "BGP is the routing protocol of the internet.", citations: [{ url: "https://www.rfc-editor.org/rfc/rfc4271", title: "RFC 4271" }, { url: "https://example.org/bgp" }] },
    { type: "text", text: "\n\n\n\nIt exchanges routes between networks." },
  ] });
  assert.match(out.answer, /^BGP is the routing protocol of the internet\.\n\nIt exchanges routes/);
  assert.deepEqual(out.sources.map((s) => s.url), ["https://www.rfc-editor.org/rfc/rfc4271", "https://example.org/bgp"]);
  assert.equal(out.sources[0].domain, "rfc-editor.org");
  assert.equal(out.sources[1].title, "example.org");
});
test("garbage replies give an empty answer instead of crashing", () => {
  assert.deepEqual(parseWebAnswer(null), { answer: "", sources: [] });
  assert.deepEqual(parseWebAnswer({ content: "x" }), { answer: "", sources: [] });
});

test("free mode: Wikipedia + DuckDuckGo are merged, ordered, and only safe links kept", () => {
  const wiki = parseWikipedia({ query: { pages: {
    "2": { title: "B", fullurl: "https://en.wikipedia.org/wiki/B", extract: "Second.", index: 2 },
    "1": { title: "A", fullurl: "https://en.wikipedia.org/wiki/A", extract: "First thing.", index: 1 },
    "3": { title: "Bad", fullurl: "javascript:alert(1)", extract: "x", index: 3 } } } });
  assert.deepEqual(wiki.map((w) => w.title), ["A", "B"]);
  const ddg = parseDuckDuckGo({ AbstractText: "About A", AbstractURL: "https://example.com/a", Heading: "A",
    RelatedTopics: [{ Text: "Rel", FirstURL: "https://example.org/r" }, { Topics: [{ Text: "Nested", FirstURL: "data:x" }] }] });
  const out = mergeFree(ddg, wiki);
  assert.match(out.answer, /^About A/);
  assert.ok(out.sources.every((s) => /^https?:/.test(s.url)));
  assert.equal(out.sources.length, 4);
  assert.deepEqual(mergeFree(parseDuckDuckGo(null), parseWikipedia(null)), { answer: "", sources: [] });
});

test("Brave Search reply becomes a ranked Google-style result list: deduped, safe links only, tags stripped from snippets", () => {
  const out = parseBrave({ web: { results: [
    { title: "Border Gateway <strong>Protocol</strong>", url: "https://www.rfc-editor.org/rfc/rfc4271", description: "BGP is the &quot;routing protocol&quot; of the internet." },
    { title: "dup", url: "https://www.rfc-editor.org/rfc/rfc4271", description: "x" },
    { title: "bad", url: "javascript:alert(1)", description: "x" },
  ] } });
  assert.equal(out.length, 1);
  assert.equal(out[0].title, "Border Gateway Protocol");
  assert.equal(out[0].snippet, 'BGP is the "routing protocol" of the internet.');
  assert.equal(out[0].domain, "rfc-editor.org");
});
test("garbage Brave replies give no results instead of crashing", () => {
  assert.deepEqual(parseBrave(null), []);
  assert.deepEqual(parseBrave({ web: {} }), []);
});
