import test from "node:test";
import assert from "node:assert/strict";
import { CHUNK, chunkLength, chunkSpan, parseRange, typeFor, validateUpload } from "./training";

const MB = 1024 * 1024;

test("accepts viewable types by extension and refuses the rest", () => {
  assert.equal(typeFor("Lesson 1.MP4")?.kind, "video");
  assert.equal(typeFor("guide.pdf")?.kind, "pdf");
  assert.equal(typeFor("slides.pptx"), null);
  assert.equal(typeFor("logo.svg"), null);
  assert.equal(typeFor("run.exe"), null);
  const r = validateUpload({ fileName: "slides.pptx", size: 10 }, 100 * MB);
  assert.equal(r.ok, false);
});

test("validateUpload cleans text, sets defaults and counts chunks", () => {
  const r = validateUpload({ fileName: "intro.mp4", size: CHUNK * 2 + 1, title: "  ", category: "", description: "a\nb" }, 100 * MB);
  assert.ok(r.ok);
  if (r.ok) {
    assert.equal(r.value.title, "intro");
    assert.equal(r.value.category, "General");
    assert.equal(r.value.description, "a b");
    assert.equal(r.value.chunks, 3);
    assert.equal(r.value.mime, "video/mp4");
  }
});

test("validateUpload enforces the size limit and empty files", () => {
  assert.equal(validateUpload({ fileName: "a.mp4", size: 101 * MB }, 100 * MB).ok, false);
  assert.equal(validateUpload({ fileName: "a.mp4", size: 0 }, 100 * MB).ok, false);
  assert.equal(validateUpload({ fileName: "a.mp4", size: 1.5 }, 100 * MB).ok, false);
});

test("chunkLength gives the exact size of each chunk", () => {
  const size = CHUNK * 2 + 10;
  assert.equal(chunkLength(size, 0), CHUNK);
  assert.equal(chunkLength(size, 1), CHUNK);
  assert.equal(chunkLength(size, 2), 10);
  assert.equal(chunkLength(size, 3), 0);
});

test("parseRange handles normal, open, suffix and bad ranges", () => {
  assert.equal(parseRange("", 1000, 500), null);
  assert.deepEqual(parseRange("bytes=0-99", 1000, 500), { start: 0, end: 99 });
  assert.deepEqual(parseRange("bytes=900-", 1000, 500), { start: 900, end: 999 });
  assert.deepEqual(parseRange("bytes=-100", 1000, 500), { start: 900, end: 999 });
  assert.deepEqual(parseRange("bytes=0-", 1000, 200), { start: 0, end: 199 });
  assert.deepEqual(parseRange("bytes=500-5000", 1000, 5000), { start: 500, end: 999 });
  assert.equal(parseRange("bytes=1000-", 1000, 500), "invalid");
  assert.equal(parseRange("bytes=50-10", 1000, 500), "invalid");
  assert.equal(parseRange("bytes=-0", 1000, 500), "invalid");
  assert.equal(parseRange("garbage", 1000, 500), null);
});

test("chunkSpan maps a byte range to chunk numbers", () => {
  assert.deepEqual(chunkSpan({ start: 0, end: 10 }), { first: 0, last: 0 });
  assert.deepEqual(chunkSpan({ start: CHUNK - 1, end: CHUNK }), { first: 0, last: 1 });
  assert.deepEqual(chunkSpan({ start: CHUNK * 3, end: CHUNK * 5 + 4 }), { first: 3, last: 5 });
});

test("a file stored in chunks is read back byte for byte through every kind of Range request", () => {
  const size = CHUNK * 3 + 12345;
  const file = Buffer.alloc(size);
  for (let i = 0; i < size; i++) file[i] = (i * 31 + (i >> 8)) & 255;
  const chunks: Buffer[] = [];
  for (let i = 0; i < Math.ceil(size / CHUNK); i++) {
    const part = file.subarray(i * CHUNK, i * CHUNK + chunkLength(size, i));
    assert.equal(part.length, chunkLength(size, i));
    chunks.push(Buffer.from(part));
  }
  const read = (r: { start: number; end: number }) => {
    const { first, last } = chunkSpan(r);
    const out: Buffer[] = [];
    for (let i = first; i <= last; i++) {
      const buf = chunks[i]!;
      out.push(buf.subarray(i === first ? r.start - i * CHUNK : 0, i === last ? r.end - i * CHUNK + 1 : buf.length));
    }
    return Buffer.concat(out);
  };
  const cases = ["bytes=0-1", "bytes=0-", "bytes=100-200", `bytes=${CHUNK - 1}-${CHUNK}`, `bytes=${CHUNK * 3}-`, "bytes=-500", `bytes=${size - 1}-${size - 1}`];
  for (const h of cases) {
    const r = parseRange(h, size, 4 * 1024 * 1024);
    assert.ok(r && r !== "invalid", h);
    assert.ok(read(r).equals(file.subarray(r.start, r.end + 1)), h);
  }
  // No Range header: the whole file, in order.
  assert.ok(read({ start: 0, end: size - 1 }).equals(file));
});
