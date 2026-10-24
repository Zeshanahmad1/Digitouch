// Fix 1-4: startup config warnings, telemetry kept across restarts, small JSON body limit, less polling.
// Run from the project root (the folder that contains "artifacts/"):   node fix-1-4/apply_fix_1_4.mjs
// Safe to run twice: every step checks whether it is already applied and stops with a clear message if a
// file does not look the way this script expects (nothing is half-written in that case for that file).
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const root = process.cwd();
const API = "artifacts/api-server/src";
const WEB = "artifacts/operation-database-system/src";
if (!fs.existsSync(path.join(root, API, "app.ts"))) {
  console.error('Run this from the project root (the folder that contains "artifacts/"). Not found: ' + API + "/app.ts");
  process.exit(1);
}

const done = [], skipped = [], failed = [];
const read = (f) => fs.readFileSync(path.join(root, f), "utf8");
const write = (f, s) => fs.writeFileSync(path.join(root, f), s);

function copyNew(rel) {
  const src = path.join(here, "files", rel);
  const dst = path.join(root, rel);
  fs.mkdirSync(path.dirname(dst), { recursive: true });
  const next = fs.readFileSync(src, "utf8");
  if (fs.existsSync(dst) && fs.readFileSync(dst, "utf8") === next) { skipped.push("same: " + rel); return; }
  fs.writeFileSync(dst, next);
  done.push("new: " + rel);
}

/** Replace `find` (string or RegExp) by `replace`. `marker` says "already applied". */
function patch(file, label, marker, find, replace) {
  let s;
  try { s = read(file); } catch { failed.push(`${label}: cannot read ${file}`); return false; }
  if (s.includes(marker)) { skipped.push("already: " + label); return true; }
  const hit = typeof find === "string" ? s.includes(find) : find.test(s);
  if (!hit) { failed.push(`${label}: the expected code was not found in ${file} (the file was changed after this fix was written). Send me that file and I will adapt it.`); return false; }
  write(file, s.replace(find, typeof replace === "function" ? replace : () => replace));
  done.push("patched: " + label);
  return true;
}

/** Add an import line after the last top-level import. */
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

// ---- new files ---------------------------------------------------------------------------------
for (const rel of [
  `${API}/lib/body-limits.ts`, `${API}/lib/body-limits.test.ts`,
  `${API}/lib/startup-checks.ts`, `${API}/lib/startup-checks.test.ts`,
  `${API}/lib/telemetry-snapshot.test.ts`,
  `${WEB}/lib/poll.ts`, `${WEB}/hooks/use-live-sync.ts`,
]) copyNew(rel);

// ---- Fix 1: start-up configuration warnings ----------------------------------------------------
{
  const f = `${API}/index.ts`;
  const ok = patch(f, "index.ts logs config warnings", "configWarnings(process.env)",
    'logger.info({ port }, "API server listening");',
    'logger.info({ port }, "API server listening");\n  for (const w of configWarnings(process.env)) logger.warn(w);');
  if (ok) addImport(f, 'import { configWarnings } from "./lib/startup-checks";');
}

// ---- Fix 3: small JSON bodies by default, large only for file routes ----------------------------
{
  const f = `${API}/app.ts`;
  const re = /app\.use\(\s*express\.json\(\{[\s\S]*?\}\),?\s*\);\s*app\.use\(express\.urlencoded\(\{ extended: true, limit: "20mb" \}\)\);/;
  const block = `// Small JSON bodies by default (1 MB). Only file-carrying routes (lib/body-limits.ts) may send up to 20 MB:
// chat pictures and voice notes (base64 data URLs), group icons, complaint / ticket attachments, profile photos, billing uploads.
const bodyLimits = bodyLimitsFromEnv(process.env);
const bigPrefixes = bigBodyPrefixes(process.env);
// Keep the exact bytes of alarm webhooks so their HMAC signature (x-signature) can be verified.
const keepRawBody = (req: unknown, _res: unknown, buf: Buffer): void => {
  if (isIngestPath(String((req as Request).originalUrl ?? ""))) {
    (req as Request & { rawBody?: string }).rawBody = buf.toString("utf8");
  }
};
const jsonSmall = express.json({ limit: bodyLimits.small, verify: keepRawBody });
const jsonBig = express.json({ limit: bodyLimits.big, verify: keepRawBody });
const formSmall = express.urlencoded({ extended: true, limit: bodyLimits.small });
const formBig = express.urlencoded({ extended: true, limit: bodyLimits.big });
app.use((req: Request, res: Response, next: NextFunction): void => {
  const big = wantsBigBody(req.originalUrl ?? req.url, bigPrefixes);
  (big ? jsonBig : jsonSmall)(req, res, (err?: unknown) => (err ? next(err) : (big ? formBig : formSmall)(req, res, next)));
});`;
  const ok = patch(f, "app.ts tiered body limits", "bodyLimitsFromEnv(process.env)", re, block);
  if (ok) addImport(f, 'import { bigBodyPrefixes, bodyLimitsFromEnv, wantsBigBody } from "./lib/body-limits";');
}

// ---- Fix 2: keep telemetry across restarts -------------------------------------------------------
{
  const f = `${API}/lib/telemetry.ts`;
  patch(f, "telemetry.ts snapshot / restore", "restore(snap: unknown",
    "  dbSeries(minutes: number, now = Date.now())",
`  /** Compact copy for saving: at most \`samplesPerBucket\` latency samples per minute, spread over the sorted list so percentiles survive. */
  snapshot(now = Date.now(), samplesPerBucket = 24): Snapshot {
    const cutoff = Math.floor(now / MIN) - this.retentionMinutes;
    const thin = (xs: number[]): number[] => {
      const s = [...xs].sort((a, b) => a - b);
      if (s.length <= samplesPerBucket) return s;
      return Array.from({ length: samplesPerBucket }, (_, i) => s[Math.round((i * (s.length - 1)) / (samplesPerBucket - 1))]);
    };
    const buckets = [...this.buckets.values()]
      .filter((b) => b.minute >= cutoff)
      .sort((a, b) => a.minute - b.minute)
      .map((b) => ({ minute: b.minute, count: b.count, errors: b.errors, max: b.max, samples: thin(b.samples) }));
    return { v: 1, savedAt: now, buckets, db: this.db.slice(-this.retentionMinutes) };
  }

  /** Loads a saved snapshot. Minutes already measured in this process are kept; expired or malformed entries are skipped. Returns the number of minutes restored. */
  restore(snap: unknown, now = Date.now()): number {
    const s = snap as Partial<Snapshot> | null;
    if (!s || s.v !== 1 || !Array.isArray(s.buckets)) return 0;
    const num = (x: unknown): x is number => typeof x === "number" && Number.isFinite(x);
    const current = Math.floor(now / MIN);
    let restored = 0;
    for (const b of s.buckets) {
      if (!b || !num(b.minute) || !num(b.count) || !num(b.errors) || !num(b.max) || !Array.isArray(b.samples)) continue;
      if (b.count < 0 || b.errors < 0 || b.minute < current - this.retentionMinutes || b.minute > current || this.buckets.has(b.minute)) continue;
      this.buckets.set(b.minute, { minute: b.minute, count: b.count, errors: b.errors, max: b.max, samples: b.samples.filter(num).slice(0, SAMPLE_CAP) });
      restored += 1;
    }
    if (Array.isArray(s.db)) {
      const cutoff = now - this.retentionMinutes * MIN;
      const have = new Set(this.db.map((d) => d.t));
      for (const d of s.db) {
        if (d && num(d.t) && num(d.ms) && typeof d.ok === "boolean" && d.t >= cutoff && d.t <= now && !have.has(d.t)) this.db.push({ t: d.t, ms: d.ms, ok: d.ok });
      }
      this.db.sort((a, b) => a.t - b.t);
    }
    return restored;
  }

  dbSeries(minutes: number, now = Date.now())`);
  patch(f, "telemetry.ts Snapshot type", "export type Snapshot =",
    "export type State = ",
    "export type Snapshot = { v: 1; savedAt: number; buckets: Array<{ minute: number; count: number; errors: number; max: number; samples: number[] }>; db: Array<{ t: number; ms: number; ok: boolean }> };\nexport type State = ");

  const r = `${API}/routes/telemetry.ts`;
  patch(r, "routes/telemetry.ts save + restore", "telemetry-snapshot",
    `if (process.env.NODE_ENV !== "test") {
  const timer = setInterval(() => void sample(), 60_000);
  timer.unref?.();
}`,
`// ---- keep the numbers across restarts: saved once a minute, loaded at start-up ----
const SNAPSHOT = "telemetry-snapshot";

async function saveSnapshot() {
  try {
    const snap = store.snapshot();
    const row = (await records(SNAPSHOT))[0];
    if (row) await update(SNAPSHOT, row.id, snap as never); else await create(SNAPSHOT, snap as never);
  } catch { /* losing one save is harmless */ }
}

async function restoreSnapshot() {
  try {
    const row = (await records(SNAPSHOT))[0];
    if (row) store.restore(row.payload);
  } catch { /* start empty */ }
}

if (process.env.NODE_ENV !== "test") {
  const restored = restoreSnapshot(); // must finish before the first save, or an empty store would overwrite the saved one
  const timer = setInterval(() => void restored.then(sample).then(saveSnapshot), 60_000);
  timer.unref?.();
}`);
  patch(r, "routes/telemetry.ts header comment", "saved once a minute and restored",
    "Data lives in memory (6 h) and resets when the app restarts; thresholds are persisted.",
    "Data lives in memory (6 h), is saved once a minute and restored when the app restarts; thresholds are persisted too.");
}

// ---- Fix 4: live connection state, instant refresh on events, slower polling while live ----------
{
  const f = `${WEB}/lib/live-events.ts`;
  patch(f, "live-events.ts connection state", "export function isLive",
    /let subscribers = 0;/,
    "let subscribers = 0;\nlet connected = false;");
  patch(f, "live-events.ts track open/error", "connected = es.readyState",
    '  source = new EventSource("/api/realtime/stream", { withCredentials: true });\n  bound.clear();',
    '  source = new EventSource("/api/realtime/stream", { withCredentials: true });\n  const es = source;\n  es.addEventListener("open", () => { connected = true; });\n  es.addEventListener("error", () => { connected = es.readyState === 1; });\n  bound.clear();');
  patch(f, "live-events.ts reset on close", "connected = false;\n      bound.clear();",
    "      source?.close();\n      source = null;\n      bound.clear();",
    "      source?.close();\n      source = null;\n      connected = false;\n      bound.clear();");
  const s = read(f);
  if (!s.includes("export function isLive")) {
    write(f, s.replace(/\s*$/, "\n") + "\n/** True while the shared live stream is connected (screens may then poll less often). */\nexport function isLive(): boolean {\n  return connected;\n}\n");
    done.push("patched: live-events.ts isLive()");
  }

  // Shell mounts the live refresh once for the whole signed-in app.
  const app = `${WEB}/App.tsx`;
  const ok = patch(app, "App.tsx mounts useLiveSync", "useLiveSync();",
    "function Shell({ children }: { children: React.ReactNode }) {\n",
    "function Shell({ children }: { children: React.ReactNode }) {\n  useLiveSync();\n");
  if (ok) addImport(app, 'import { useLiveSync } from "@/hooks/use-live-sync";');

  // Poll slower while live: refetchInterval: 15000  ->  refetchInterval: poll(15000)
  // Left alone on purpose: alarms, monitoring, telemetry, network, health, inbox, chat and call screens, and anything under 3 s.
  const KEEP = /alarm|monitor|telemetry|network|healthz|inbox|call|chat|typing|presence/i;
  const files = [];
  (function walk(d) {
    for (const e of fs.readdirSync(path.join(root, d), { withFileTypes: true })) {
      const rel = d + "/" + e.name;
      if (e.isDirectory()) { if (e.name !== "ui" && e.name !== "node_modules") walk(rel); }
      else if (/\.(ts|tsx)$/.test(e.name) && !/(^|\/)(poll|use-live-sync)\.ts$/.test(rel) && !/\.test\./.test(e.name)) files.push(rel);
    }
  })(WEB);
  let changed = 0, left = 0, touched = 0;
  const RE = /refetchInterval:\s*(\d[\d_]*)(?=\s*[,}\s)]|$)/;
  for (const rel of files) {
    const lines = read(rel).split("\n");
    let did = 0;
    for (let i = 0; i < lines.length; i++) {
      const m = RE.exec(lines[i]);
      if (!m) continue;
      const ms = Number(m[1].replace(/_/g, ""));
      const around = lines.slice(Math.max(0, i - 4), i + 1).join("\n");
      if (ms < 3000 || KEEP.test(around)) { left += 1; continue; }
      lines[i] = lines[i].replace(RE, `refetchInterval: poll(${m[1]})`);
      did += 1;
    }
    if (did) { write(rel, lines.join("\n")); addImport(rel, 'import { poll } from "@/lib/poll";'); changed += did; touched += 1; }
  }
  if (changed) done.push(`polling: ${changed} refetchInterval values now use poll() in ${touched} files (${left} left unchanged on purpose)`);
  else skipped.push("polling: nothing left to change");
}

console.log("\nDONE");
for (const d of done) console.log("  + " + d);
if (skipped.length) { console.log("ALREADY DONE / UNCHANGED"); for (const d of skipped) console.log("  = " + d); }
if (failed.length) { console.log("\nNEEDS ATTENTION"); for (const d of failed) console.log("  ! " + d); process.exit(2); }
console.log("\nNext: pnpm --filter @workspace/api-server run check   and   pnpm --filter @workspace/operation-database-system run typecheck");
