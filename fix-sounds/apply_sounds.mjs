// Sound studio: bright alert sounds for alarms / tickets / SLA / escalations / follow-ups, one volume control, and background music
// (built-in melody with 3 moods, or your own files) that lowers itself when an alert plays.
// Run from the project root (the folder that contains "artifacts/"):   node fix-sounds/apply_sounds.mjs
// Safe to run twice. Independent of the other fixes.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const root = process.cwd();
const API = "artifacts/api-server/src";
const WEB = "artifacts/operation-database-system/src";
if (!fs.existsSync(path.join(root, WEB, "lib/notification-sound.ts"))) {
  console.error('Run this from the project root (the folder that contains "artifacts/"). Not found: ' + WEB + "/lib/notification-sound.ts");
  process.exit(1);
}
const done = [], skipped = [], failed = [];
const read = (f) => fs.readFileSync(path.join(root, f), "utf8");
const write = (f, s) => fs.writeFileSync(path.join(root, f), s);
function copyNew(rel) {
  const src = path.join(here, "files", rel), dst = path.join(root, rel);
  fs.mkdirSync(path.dirname(dst), { recursive: true });
  const next = fs.readFileSync(src, "utf8");
  if (fs.existsSync(dst) && fs.readFileSync(dst, "utf8") === next) { skipped.push("same: " + rel); return; }
  fs.writeFileSync(dst, next);
  done.push("new: " + rel);
}
function patch(file, label, marker, find, replace) {
  let s;
  try { s = read(file); } catch { failed.push(`${label}: cannot read ${file}`); return false; }
  if (s.includes(marker)) { skipped.push("already: " + label); return true; }
  if (!s.includes(find)) { failed.push(`${label}: the expected code was not found in ${file} (the file changed after this fix was written). Send me that file and I will adapt it.`); return false; }
  write(file, s.replace(find, () => replace));
  done.push("patched: " + label);
  return true;
}
function addImport(file, line, marker = line) {
  const s = read(file);
  if (s.includes(marker)) return;
  const re = /^(import[\s\S]*?from\s+["'][^"']+["'];|import\s+["'][^"']+["'];)[ \t]*$/gm;
  let last = null, m;
  while ((m = re.exec(s))) last = m;
  if (!last) throw new Error("no import found in " + file);
  const at = last.index + last[0].length;
  write(file, s.slice(0, at) + "\n" + line + s.slice(at));
}

for (const f of ["music-theory.ts", "music-theory.test.ts", "sound-prefs.ts", "alert-sounds.ts", "alert-sounds.test.ts", "music-engine.ts"]) copyNew(`${WEB}/lib/${f}`);
for (const f of ["sound-dock.tsx", "sound-events.tsx"]) copyNew(`${WEB}/components/${f}`);

// ---- the existing alert sounds follow the new volume, share the audio context, and can be tested ----
{
  const f = `${WEB}/lib/notification-sound.ts`;
  patch(f, "notification-sound.ts: volume + duck hooks", 'from "./sound-prefs.ts"',
    "let sharedContext: AudioContext | null = null;",
    'import { alertGain, announceAlert } from "./sound-prefs.ts";\n\nlet sharedContext: AudioContext | null = null;');
  patch(f, "notification-sound.ts: Tone type exported", "export type Tone = {", "type Tone = {", "export type Tone = {");
  patch(f, "notification-sound.ts: playTones exported", "export function playTones(", "function playTones(tones: Tone[]) {", "export function playTones(tones: Tone[]) {");
  patch(f, "notification-sound.ts: alert volume + music ducking", "0.22 * alertGain()",
    "  master.gain.value = 0.22;",
    "  master.gain.value = 0.22 * alertGain();\n  announceAlert();");
  const s = read(f);
  if (!s.includes("export const getSharedAudioContext")) {
    write(f, s.replace(/\s*$/, "\n") + "\n/** For the music player, which shares the same audio context. */\nexport const getSharedAudioContext = (): AudioContext | null => getContext();\n\n/** False when \"Notification sounds\" is switched off in Settings. */\nexport const notificationSoundsOn = (): boolean => notificationSoundsEnabled;\n");
    done.push("patched: notification-sound.ts shared context + on/off getter");
  }
}

// ---- server: tell the browser about alarm severity and personal notifications ----
{
  patch(`${API}/lib/realtime.ts`, "realtime.ts: alarm severity on tickets-changed", "reason: string; severity?: string",
    '  | { type: "tickets-changed"; reason: string }',
    '  | { type: "tickets-changed"; reason: string; severity?: string }');
  patch(`${API}/lib/realtime.ts`, "realtime.ts: private notify event", 'type: "notify"',
    "  // Private events (sent with publishTo, to named people only)",
    '  // Private events (sent with publishTo, to named people only)\n  | { type: "notify"; title: string; link: string }');
  patch(`${API}/routes/nms.ts`, "nms.ts: new alarm announces its severity", 'reason: "alarm", severity: a.severity',
    '  afterAlarmChange(() => openTicketForAlarm(alarmId, a), "ticket-new");\n  publish({ type: "tickets-changed", reason: "alarm" });',
    '  afterAlarmChange(() => openTicketForAlarm(alarmId, a), "ticket-new");\n  publish({ type: "tickets-changed", reason: "alarm", severity: a.severity });');
  const f = `${API}/lib/noc-engine.ts`;
  const ok = patch(f, "noc-engine.ts: notifications also reach the browser live", "publishTo([memberId]",
    '  await insertRow("noc-notification", { memberId, title: title.slice(0, 160), body: body.slice(0, 400), link }).catch(() => undefined);',
    '  await insertRow("noc-notification", { memberId, title: title.slice(0, 160), body: body.slice(0, 400), link }).catch(() => undefined);\n  publishTo([memberId], { type: "notify", title: title.slice(0, 160), link });');
  if (ok) patch(f, "noc-engine.ts: publishTo import", "import { publish, publishTo } from", 'import { publish } from "./realtime";', 'import { publish, publishTo } from "./realtime";');
}

// ---- mount the player and the event listener once for the signed-in app ----
{
  const f = `${WEB}/App.tsx`;
  const ok = patch(f, "App.tsx: sound studio mounted", "<SoundDock />",
    "<ComplaintAlerts role={me?.role} />",
    "<ComplaintAlerts role={me?.role} />\n        <SoundEvents />\n        <SoundDock />");
  if (ok) {
    addImport(f, 'import { SoundDock } from "@/components/sound-dock";');
    addImport(f, 'import { SoundEvents } from "@/components/sound-events";');
  }
}

console.log("\nDONE");
for (const d of done) console.log("  + " + d);
if (skipped.length) { console.log("ALREADY DONE / UNCHANGED"); for (const d of skipped) console.log("  = " + d); }
if (failed.length) { console.log("\nNEEDS ATTENTION"); for (const d of failed) console.log("  ! " + d); process.exit(2); }
console.log("\nNext: pnpm --filter @workspace/api-server run check   and   pnpm --filter @workspace/operation-database-system run typecheck");
