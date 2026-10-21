import assert from "node:assert/strict";
import test from "node:test";
import { applyUiPrefs, defaultUiPrefs, FONT_SCALE_PCT, readUiPrefs, sanitizeUiPrefs, saveUiPrefs } from "./ui-prefs.ts";

const root = () => ({ style: { fontSize: "" }, dataset: {} as Record<string, string | undefined> });
const memory = () => {
  const data = new Map<string, string>();
  return { getItem: (k: string) => data.get(k) ?? null, setItem: (k: string, v: string) => void data.set(k, v) };
};

test("defaults leave no trace on the page; other choices are applied", () => {
  const r = root();
  applyUiPrefs(defaultUiPrefs(), r);
  assert.equal(r.style.fontSize, "");
  assert.equal(r.dataset.sidebarAccent, undefined);
  applyUiPrefs({ fontScale: "large", sidebarAccent: "violet" }, r);
  assert.equal(r.style.fontSize, `${FONT_SCALE_PCT.large}%`);
  assert.equal(r.dataset.sidebarAccent, "violet");
  applyUiPrefs({ fontScale: "small", sidebarAccent: "teal" }, r);
  assert.equal(r.style.fontSize, "90%");
  assert.equal(r.dataset.sidebarAccent, undefined);
  applyUiPrefs(defaultUiPrefs(), r);
  assert.equal(r.style.fontSize, "");
});

test("saved values survive a reload; bad or missing values fall back safely", () => {
  const store = memory();
  saveUiPrefs({ fontScale: "large", sidebarAccent: "rose" }, store);
  assert.deepEqual(readUiPrefs(store), { fontScale: "large", sidebarAccent: "rose" });
  assert.deepEqual(readUiPrefs(memory()), defaultUiPrefs());
  assert.deepEqual(sanitizeUiPrefs({ fontScale: "huge", sidebarAccent: "<script>" }), defaultUiPrefs());
  assert.deepEqual(sanitizeUiPrefs(null), defaultUiPrefs());
  const broken = { getItem: () => "{not json" };
  assert.deepEqual(readUiPrefs(broken), defaultUiPrefs());
  assert.doesNotThrow(() => saveUiPrefs(defaultUiPrefs(), { setItem: () => { throw new Error("blocked"); } }));
});
