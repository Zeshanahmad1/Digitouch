import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, existsSync, readdirSync } from "node:fs";

const root = new URL("../../", import.meta.url).pathname;
const read = (p: string) => readFileSync(root + p, "utf8");

test("music library: guitar + pressure-relief folders exist, drum folder gone", () => {
  const dir = root + "src/assets/music/";
  assert.ok(!existsSync(dir + "dopamine"));
  assert.ok(readdirSync(dir + "pressure-relief").filter((f) => f.endsWith(".mp3")).length >= 3);
  assert.ok(readdirSync(dir + "vita-mahjong").filter((f) => f.endsWith(".mp3")).length >= 4);
  const eng = read("src/lib/music-engine.ts");
  assert.match(eng, /"pressure-relief":/);
  assert.ok(!/dopamine/i.test(eng));
});

test("search page is wired: route, nav, API call, safe links", () => {
  const app = read("src/App.tsx");
  assert.match(app, /path="\/web-search"/);
  assert.match(app, /href: "\/web-search"/);
  const page = read("src/components/web-search.tsx");
  assert.match(page, /noopener noreferrer/);
  assert.match(page, /web-search/);
});

test("utility center + operations panel: new design kit exists and bug fixes stay", () => {
  const css = read("src/index.css");
  for (const c of [".ut-card", ".ut-grid", ".ut-hero", ".ut-pill", ".gop-tabs", ".gop-tab", ".gop-pk"]) assert.ok(css.includes(c), c);
  const uc = read("src/components/utility-center.tsx");
  assert.match(uc, /className="ut-grid"/);
  assert.match(uc, /aria-label="Search tools"/);
  const gp = read("src/components/global-operations-panel.tsx");
  assert.ok(!gp.includes("toISOString().slice(0, 10)"), "meeting date must use the local date");
  assert.match(gp, /closeRef\.current\(\)/);
  assert.match(gp, /\}, \[open\]\);/);
});

test("utility-center: the lazy Clock panel does not collide with the lucide Clock icon", () => {
  const s = read("src/components/utility-center.tsx");
  assert.match(s, /\bClock\b.*from "lucide-react"/);
  assert.doesNotMatch(s, /\nconst Clock = fromLive/);
  assert.match(s, /const ClockPanel = fromLive\(\(m\) => m\.ClockTool\)/);
  assert.match(s, /case "clock": return <ClockPanel \/>/);
});

test("music-engine: the selected library track is pre-fetched before Play is pressed, so playback starts without delay", () => {
  const s = read("src/lib/music-engine.ts");
  assert.match(s, /export function prewarmLibrary/);
  assert.match(s, /if \(source === "library" && !state\.playing\) prewarmLibrary\(\)/);
  assert.match(s, /if \(getPrefs\(\)\.source === "library"\) prewarmLibrary\(\)/);
});

test("search page shows Google-style ranked results (title, domain, snippet) with pagination, not just a link list", () => {
  const page = read("src/components/web-search.tsx");
  assert.match(page, /ws-result-title/);
  assert.match(page, /ws-result-snippet/);
  assert.match(page, /ws-result-domain/);
  assert.match(page, /Load more results/);
  assert.match(page, /BRAVE_SEARCH_API_KEY/);
  assert.match(page, /offset: 0/);
});
