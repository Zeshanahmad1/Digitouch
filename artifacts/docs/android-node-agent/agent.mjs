#!/usr/bin/env node
/**
 * Digi-Touch SIM test node: reference agent for an AUTHORIZED Android test phone running Termux + Termux:API.
 *
 *   pkg install nodejs termux-api       (and install the "Termux:API" app, allow SMS + Phone permissions)
 *   export DT_URL=https://YOUR-APP.replit.app     # the app address, no trailing slash
 *   export DT_ENROLL_CODE=XXXXX-XXXXX-XXXXX-XXXXX # once, from Messaging Assurance > SIM nodes
 *   node agent.mjs
 *
 * What it does: makes its own Ed25519 key (saved in ~/.dt-node.json, never sent), enrolls with the one-time code, then every cycle
 * sends a signed heartbeat, fetches tasks, forwards ONLY incoming SMS that contain a test reference (DT-XXXXXXXXXX) and sends test SMS it is asked to.
 * It never forwards other messages. Nothing leaves the phone except what is described here.
 */
import { createHash, generateKeyPairSync, randomBytes, sign } from "node:crypto";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { existsSync, readFileSync, writeFileSync, chmodSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

const run = promisify(execFile);
const URL_BASE = (process.env.DT_URL || "").replace(/\/+$/, "");
const STATE = process.env.DT_STATE || join(homedir(), ".dt-node.json");
const REF = /DT-[A-HJ-NP-Z2-9]{10}/;
const VERSION = "1.0";
if (!URL_BASE) { console.error("Set DT_URL to the app address."); process.exit(1); }

const load = () => (existsSync(STATE) ? JSON.parse(readFileSync(STATE, "utf8")) : {});
const save = (s) => { writeFileSync(STATE, JSON.stringify(s)); try { chmodSync(STATE, 0o600); } catch { /* not supported */ } };
let state = load();

if (!state.privateKey) {
  const { publicKey, privateKey } = generateKeyPairSync("ed25519");
  state = { ...state, privateKey: privateKey.export({ type: "pkcs8", format: "pem" }), publicKey: publicKey.export({ type: "spki", format: "der" }).toString("base64"), seen: [] };
  save(state);
}
const sha = (s) => createHash("sha256").update(s).digest("hex");

async function api(method, path, bodyObj) {
  const body = bodyObj ? JSON.stringify(bodyObj) : "";
  const headers = { "content-type": "application/json" };
  if (state.nodeId) {
    const ts = String(Math.floor(Date.now() / 1000)); const nonce = randomBytes(12).toString("hex");
    const text = `${state.nodeId}\n${ts}\n${nonce}\n${sha(body)}`;
    headers["x-node-id"] = String(state.nodeId); headers["x-node-ts"] = ts; headers["x-node-nonce"] = nonce;
    headers["x-node-signature"] = sign(null, Buffer.from(text), state.privateKey).toString("base64");
  }
  const r = await fetch(URL_BASE + path, { method, headers, body: method === "GET" ? undefined : body });
  const t = await r.text(); let j = null; try { j = JSON.parse(t); } catch { /* not JSON */ }
  if (!r.ok) throw new Error(`${path} -> HTTP ${r.status} ${j?.error || t.slice(0, 120)}`);
  return j;
}

const tapi = async (cmd, args = []) => { try { return (await run(cmd, args, { timeout: 20000 })).stdout; } catch (e) { throw new Error(`${cmd} failed: ${e.message.split("\n")[0]}`); } };
const json = (s) => { try { return JSON.parse(s); } catch { return null; } };

async function health() {
  const errors = []; const hb = { appVersion: VERSION, model: "", osVersion: "", errors };
  const bat = json(await tapi("termux-battery-status").catch((e) => { errors.push(e.message); return ""; }));
  if (bat) { hb.battery = bat.percentage; hb.charging = bat.status === "CHARGING" || bat.status === "FULL"; }
  const dev = json(await tapi("termux-telephony-deviceinfo").catch((e) => { errors.push(e.message); return ""; }));
  if (dev) { hb.operator = dev.network_operator_name || ""; hb.network = dev.data_network_type || ""; hb.sims = [{ slot: 1, operator: dev.sim_operator_name || dev.network_operator_name || "", registered: dev.network_operator ? true : false }]; }
  try { hb.model = (await tapi("getprop", ["ro.product.model"])).trim(); hb.osVersion = (await tapi("getprop", ["ro.build.version.release"])).trim(); } catch { /* optional */ }
  return hb;
}

/** Forward only messages that carry OUR test reference. Everything else is ignored on the phone itself. */
async function inbox(expectRefs) {
  const list = json(await tapi("termux-sms-list", ["-l", "40", "-t", "inbox"])) || [];
  const out = [];
  for (const m of list) {
    const ref = String(m.body || "").match(REF)?.[0];
    if (!ref || (expectRefs.size && !expectRefs.has(ref))) continue;
    const eventId = `${m._id || ""}:${m.received || ""}:${ref}`;
    if (state.seen.includes(eventId)) continue;
    out.push({ eventId, type: "sms_in", slot: 1, from: m.number || "", receivedAt: new Date(m.received || Date.now()).toISOString(), text: String(m.body).slice(0, 300) });
  }
  return out;
}

async function cycle() {
  await api("POST", "/api/v1/assurance/node/heartbeat", await health());
  const tasks = await api("GET", "/api/v1/assurance/node/tasks");
  const events = await inbox(new Set((tasks.expect || []).map((x) => x.correlationId)));
  for (const t of tasks.send || []) {
    const id = `result:${t.taskId}`;
    if (state.seen.includes(id)) continue;
    let ok = true, error = "";
    try { await tapi("termux-sms-send", ["-n", t.to, t.text]); } catch (e) { ok = false; error = e.message.slice(0, 180); }
    events.push({ eventId: id, type: "task_result", taskId: t.taskId, ok, error, receivedAt: new Date().toISOString() });
  }
  if (events.length) {
    await api("POST", "/api/v1/assurance/node/events", { events });
    state.seen = [...state.seen, ...events.map((e) => e.eventId)].slice(-500); save(state);
  }
  console.log(new Date().toISOString(), `heartbeat ok, sent ${events.length} event(s)`);
}

async function main() {
  if (!state.nodeId) {
    const code = process.env.DT_ENROLL_CODE;
    if (!code) { console.error("Not enrolled. Set DT_ENROLL_CODE (from Messaging Assurance > SIM nodes) and run again."); process.exit(1); }
    const r = await api("POST", "/api/v1/assurance/node/enroll", { code, publicKey: state.publicKey, device: { appVersion: VERSION, os: "termux" } });
    state.nodeId = r.nodeId; state.interval = r.heartbeatSeconds; save(state);
    console.log("Enrolled as node", r.nodeId);
  }
  for (;;) {
    try { await cycle(); } catch (e) { console.error(new Date().toISOString(), e.message); if (/401/.test(e.message)) console.error("Rejected: the node may be disabled, re-enrolled, or the phone clock is wrong."); }
    await new Promise((r) => setTimeout(r, (state.interval || 60) * 1000));
  }
}
main();
