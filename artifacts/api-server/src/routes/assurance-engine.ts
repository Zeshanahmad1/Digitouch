/**
 * Messaging Assurance: the campaign engine (server side). Loads campaigns and tests from the record store, runs them through the channel adapters,
 * records every step as an append-only event, applies provider receipts, and sweeps for due schedules, timeouts and retries.
 * Nothing is edited or deleted: a revision, a status, a receipt, a retry are all new rows.
 */
import { lookup } from "node:dns/promises";
import { createSocket } from "node:dgram";
import { create, records } from "./operation";
import { AS, assets, audit, clean, settings } from "./assurance-core";
import { inScope, poolOf, type Settings } from "../lib/assurance";
import { getConnectionForUse } from "./assurance-conn-store";
import { RateWindow } from "../lib/assurance-node";
import { buildMessage, campaignState, deriveStatus, kindOf, mayRetry, newCorrelationId, newTestId, retryDue, summarize, scopeKind, pickFromPool, parseSource, type CampaignInput, type Derived, type Ev, type Receipt, type Status } from "../lib/assurance-run";
import { send, type Deps } from "../lib/assurance-adapters";
import { logger } from "../lib/logger";
import { newTaskId } from "../lib/assurance-node";

export function realDeps(): Deps {
  return {
    env: process.env,
    fetch: (url, init) => fetch(url, init as RequestInit) as never,
    lookup: async (host) => (await lookup(host, { all: true })).map((a) => a.address),
    udp: (host, port, message, timeoutMs) => new Promise((resolve) => {
      const sock = createSocket(host.includes(":") ? "udp6" : "udp4");
      const done = (v: string | null) => { try { sock.close(); } catch { /* closed */ } resolve(v); };
      const timer = setTimeout(() => done(null), timeoutMs);
      sock.once("message", (m) => { clearTimeout(timer); done(m.toString("utf8")); });
      sock.once("error", () => { clearTimeout(timer); done(null); });
      sock.send(message, port, host, (err) => { if (err) { clearTimeout(timer); done(null); } });
    }),
  };
}

type Row = { id: number; payload: Record<string, unknown> };
const num = (v: unknown) => Number(v) || 0;
const by = (a: Row, b: Row) => a.id - b.id;

export type CampaignView = {
  id: number; revision: number; input: CampaignInput; kind: "manual" | "scheduled" | "automated"; createdBy: string; createdById: number; editedBy: string; at: string;
  approval: "not_needed" | "pending" | "approved" | "rejected"; approvedBy: string; cancelled: boolean; state: Status; counts: ReturnType<typeof summarize>; runs: number; lastRunAt: string;
};
export type TestView = { id: number; campaignId: number; testId: string; correlationId: string; channel: string; target: string; trigger: string; runNo: number; createdAt: string; callerId: string; senderId: string; connectionId: number; d: Derived; events: Ev[] };

export type Snapshot = { campaigns: CampaignView[]; tests: TestView[]; settings: Settings };

/** Everything the page and the sweep need, computed from the rows. */
export async function snapshot(now = new Date()): Promise<Snapshot> {
  const [camp, tests, events, st] = await Promise.all([records(AS.campaign), records(AS.test), records(AS.event), settings()]);
  const evByTest = new Map<number, Ev[]>(); const campEv = new Map<number, Row[]>();
  for (const e of [...events].sort(by)) {
    const p = e.payload;
    if (p.scope === "test") { const k = num(p.testRowId); (evByTest.get(k) ?? evByTest.set(k, []).get(k)!).push(p as unknown as Ev); }
    else if (p.scope === "campaign") { const k = num(p.campaignId); (campEv.get(k) ?? campEv.set(k, []).get(k)!).push(e); }
  }
  // A deleted campaign (and its tests) leaves every list and the scheduler. The rows and their events stay in the store, so the audit trail is complete.
  const deleted = new Set([...campEv.entries()].filter(([, evs]) => evs.some((e) => e.payload.type === "deleted")).map(([k]) => k));
  const roots = camp.filter((r) => !r.payload.revisionOf && !deleted.has(r.id)).sort(by);
  const latest = new Map<number, Row>();
  for (const r of [...camp].sort(by)) latest.set(num(r.payload.revisionOf) || r.id, r);
  const testViews: TestView[] = [...tests].filter((t) => !deleted.has(num(t.payload.campaignId))).sort(by).map((t) => ({
    id: t.id, campaignId: num(t.payload.campaignId), testId: clean(t.payload.testId), correlationId: clean(t.payload.correlationId), channel: clean(t.payload.channel), target: clean(t.payload.target, 300),
    trigger: clean(t.payload.trigger), runNo: num(t.payload.runNo), createdAt: clean(t.payload.createdAt), callerId: clean(t.payload.callerId, 20), senderId: clean(t.payload.senderId, 20), connectionId: num(t.payload.connectionId), d: deriveStatus(evByTest.get(t.id) ?? [], now, st), events: evByTest.get(t.id) ?? [],
  }));
  const campaigns: CampaignView[] = roots.map((root) => {
    const cur = latest.get(root.id)!; const input = cur.payload as unknown as CampaignInput;
    const ev = campEv.get(root.id) ?? [];
    const needs = input.mode === "production" && st.productionNeedsApproval;
    const decision = [...ev].reverse().find((e) => (e.payload.type === "approved" || e.payload.type === "rejected") && num(e.payload.revision) === cur.id);
    const approval = !needs ? "not_needed" : decision ? (decision.payload.type as "approved" | "rejected") : "pending";
    const mine = testViews.filter((t) => t.campaignId === root.id);
    const cancelled = ev.some((e) => e.payload.type === "cancelled");
    const runs = new Set(mine.map((t) => t.runNo)).size;
    return {
      id: root.id, revision: cur.id, input, kind: kindOf(input), createdBy: clean(root.payload.createdBy), createdById: num(root.payload.createdById), editedBy: clean(cur.payload.by ?? root.payload.createdBy), at: clean(root.payload.at),
      approval, approvedBy: clean(decision?.payload.by), cancelled, state: campaignState(mine.map((t) => t.d), cancelled, Boolean(input.scheduleAt)), counts: summarize(mine.map((t) => t.d)), runs,
      lastRunAt: mine.reduce((m, t) => (t.createdAt > m ? t.createdAt : m), ""),
    };
  });
  return { campaigns, tests: testViews, settings: st };
}

export const writeTestEvent = (testRowId: number, e: Omit<Ev, "at"> & { at?: string }) => create(AS.event, { scope: "test", testRowId, at: new Date().toISOString(), ...e } as never);
export const writeCampaignEvent = (campaignId: number, type: string, by: string, byId: number, extra: Record<string, unknown> = {}) =>
  create(AS.event, { scope: "campaign", campaignId, type, by, byId, at: new Date().toISOString(), ...extra });

const inflight = new Set<number>();

/** One attempt for one test: record the start, call the adapter, record what the provider really answered. */
/** One provider can only be driven so fast: a wrong or leaked token cannot flood anything. */
const connLimit = new RateWindow(60, 60_000);

async function attempt(t: TestView, c: CampaignView, deps: Deps, st: Settings): Promise<void> {
  const kind = scopeKind(c.input.channel, c.input.profile);
  const approved = await assets();
  if (!inScope(approved, kind, t.target)) { await writeTestEvent(t.id, { type: "status", status: "failed", detail: "Not run: this target is not in the approved Test scope.", submission: false }); return; }
  const isCall = c.input.channel === "voice" && c.input.profile === "call";
  // The caller ID of a call is always one of OUR approved numbers (checked again here, at the moment of sending).
  const callerId = isCall ? t.callerId : "";
  if (isCall && !poolOf(approved, "callerid").includes(callerId)) { await writeTestEvent(t.id, { type: "status", status: "failed", detail: "Not run: the caller ID is not in the approved pool (it may have been withdrawn).", submission: false }); return; }
  const senderId = t.senderId || c.input.senderId;
  if (c.input.channel === "sms" && c.input.senderMode === "rotate" && !t.senderId) { await writeTestEvent(t.id, { type: "status", status: "failed", detail: "Not run: no approved sender ID is available in the pool.", submission: false }); return; }
  // A saved provider replaces the server secrets for this send. It must belong to the person who chose it (or the company), be switched on, and fit the channel.
  const src = parseSource(c.input.source);
  let sendDeps = deps;
  if (src?.type === "conn") {
    const cu = await getConnectionForUse(src.id);
    const why = !cu ? "Not run: the chosen provider no longer exists, or secure storage is unavailable."
      : !cu.view.enabled ? "Not run: the chosen provider is switched off."
      : cu.view.ownerType === "user" && cu.view.ownerId !== num(c.input.sourceOwnerId) ? "Not run: this provider belongs to someone else."
      : cu.view.channel !== (c.input.channel === "sms" ? "sms" : "voice") ? "Not run: the provider does not match this channel." : "";
    if (why || !cu) { await writeTestEvent(t.id, { type: "status", status: "failed", detail: why, submission: false }); return; }
    if (!connLimit.hit(`conn:${src.id}`)) { await writeTestEvent(t.id, { type: "status", status: "failed", detail: "Not run: too many sends on this provider in the last minute. It can be retried.", submission: true }); return; }
    sendDeps = { ...deps, env: cu.env };
  }
  await writeTestEvent(t.id, { type: "status", status: "running", detail: isCall ? `Calling from ${callerId}` : "Sending" });
  const text = buildMessage(c.input, t.correlationId);
  if (c.input.channel === "sms" && c.input.nodeId) {
    // Sent by an Android node: queue the task; the node picks it up, sends from its own SIM and reports the result.
    const taskId = newTaskId(); const now = Date.now();
    await create("assurance-node-task", { nodeId: c.input.nodeId, taskId, type: "send_sms", to: t.target, text, correlationId: t.correlationId, testRowId: t.id, createdAt: new Date(now).toISOString(), expiresAt: new Date(now + 10 * 60_000).toISOString() });
    await writeTestEvent(t.id, { type: "status", status: "running", detail: `Queued for node #${c.input.nodeId}. Waiting for it to send.`, providerRef: taskId });
    return;
  }
  const r = await send({ channel: c.input.channel, profile: c.input.profile, callerId, target: t.target, text, correlationId: t.correlationId, senderId, templateName: c.input.templateName, templateLanguage: c.input.templateLanguage, expectStatus: c.input.expectStatus }, sendDeps);
  if (r.outcome === "pending_credentials") await writeTestEvent(t.id, { type: "status", status: "failed", detail: `Not run: integration not connected. ${r.detail}`, submission: false });
  else if (r.outcome === "failed") await writeTestEvent(t.id, { type: "status", status: "failed", detail: r.detail, ms: r.ms, submission: true });
  else if (r.outcome === "accepted") await writeTestEvent(t.id, { type: "status", status: "running", detail: r.detail, providerRef: r.providerRef, ms: r.ms });
  else await writeTestEvent(t.id, { type: "status", status: "successful", detail: r.detail, providerRef: r.providerRef, ms: r.ms });
  void st;
}

async function pool<T>(items: T[], size: number, fn: (x: T) => Promise<void>): Promise<void> {
  let i = 0;
  await Promise.all(Array.from({ length: Math.min(size, items.length) }, async () => { while (i < items.length) { const x = items[i++]; try { await fn(x); } catch (err) { logger.error({ err }, "Assurance test attempt failed"); } } }));
}

/** Creates one test per target and runs them. Returns the number of tests started. */
export async function startRun(campaignId: number, trigger: "manual" | "schedule" | "auto" | "emergency", actor: string, deps: Deps = realDeps()): Promise<number> {
  if (inflight.has(campaignId)) return 0;
  inflight.add(campaignId);
  try {
    const snap = await snapshot();
    const c = snap.campaigns.find((x) => x.id === campaignId);
    if (!c || c.cancelled) return 0;
    const runNo = c.runs + 1; const now = new Date();
    const made: TestView[] = [];
    const approved = await assets();
    const isCall = c.input.channel === "voice" && c.input.profile === "call";
    const callerPool = poolOf(approved, "callerid"), senderPool = poolOf(approved, "sender");
    let pos = 0; const srcNow = parseSource(c.input.source);
    for (const target of c.input.targets) {
      // Round-robin through the approved pool; the choice is stored on the test so it is visible and reproducible.
      const cp = isCall ? pickFromPool(callerPool, c.input.callerMode, c.input.callerId, pos + runNo) : { value: "", error: "" };
      const sp = c.input.channel === "sms" && c.input.senderMode === "rotate" ? pickFromPool(senderPool, "rotate", "", pos + runNo) : { value: "", error: "" };
      pos += 1;
      const row = await create(AS.test, { campaignId, revision: c.revision, runNo, testId: newTestId(now), correlationId: newCorrelationId(), channel: c.input.channel, target, trigger, createdAt: now.toISOString(), by: actor, callerId: cp.value, senderId: sp.value, connectionId: srcNow?.type === "conn" ? srcNow.id : 0 });
      made.push({ id: row.id, campaignId, testId: clean(row.payload.testId), correlationId: clean(row.payload.correlationId), channel: c.input.channel, target, trigger, runNo, createdAt: now.toISOString(), callerId: cp.value, senderId: sp.value, connectionId: srcNow?.type === "conn" ? srcNow.id : 0, d: deriveStatus([], now, snap.settings), events: [] });
    }
    await writeCampaignEvent(campaignId, "run", actor, 0, { runNo, trigger, tests: made.length });
    await audit(actor, "campaign.run", { campaignId, runNo, trigger, tests: made.length, mode: c.input.mode, channel: c.input.channel });
    await pool(made, 5, (t) => attempt(t, c, deps, snap.settings));
    return made.length;
  } finally { inflight.delete(campaignId); }
}

/** Matches provider receipts to tests. Same receipt twice (same test, kind, time) is stored once. Returns how many were new and how many matched nothing. */
/** `onlyConnectionId`: a receipt that arrives on one provider's own webhook can only touch tests sent through that provider. */
export async function applyReceipts(list: Receipt[], onlyConnectionId = 0): Promise<{ stored: number; unmatched: number; duplicates: number }> {
  if (!list.length) return { stored: 0, unmatched: 0, duplicates: 0 };
  const [tests, events] = await Promise.all([records(AS.test), records(AS.event)]);
  const mine = onlyConnectionId ? tests.filter((t) => num(t.payload.connectionId) === onlyConnectionId) : tests; const allowed = new Set(mine.map((t) => t.id));
  const byCorr = new Map(mine.map((t) => [clean(t.payload.correlationId), t.id])); const byRef = new Map<string, number>(); const seen = new Set<string>();
  for (const e of events) {
    const p = e.payload; if (p.scope !== "test") continue;
    if (p.providerRef && allowed.has(num(p.testRowId))) byRef.set(String(p.providerRef), num(p.testRowId));
    if (p.type === "receipt") seen.add(`${num(p.testRowId)}|${clean(p.receipt)}|${clean(p.at)}|${clean(p.dedupe)}`);
  }
  let stored = 0, unmatched = 0, duplicates = 0;
  for (const r of list) {
    const id = r.keyKind === "correlationId" ? byCorr.get(r.key) : byRef.get(r.key);
    if (!id) { unmatched += 1; continue; }
    const key = `${id}|${r.receipt}|${r.at}|${r.key}`;
    if (seen.has(key)) { duplicates += 1; continue; }
    seen.add(key);
    await writeTestEvent(id, { type: "receipt", receipt: r.receipt, at: r.at, detail: r.detail, dedupe: r.key } as never);
    stored += 1;
  }
  return { stored, unmatched, duplicates };
}

/** Periodic work: due schedules, repeating campaigns, delayed / inconclusive marks, retries of failed submissions. */
export async function sweep(deps: Deps = realDeps(), now = new Date()): Promise<{ started: number; marked: number; retried: number }> {
  const snap = await snapshot(now); let started = 0, marked = 0, retried = 0;
  for (const c of snap.campaigns) {
    if (c.cancelled || inflight.has(c.id)) continue;
    const okToRun = c.approval === "not_needed" || c.approval === "approved";
    if (!okToRun) continue;
    const i = c.input;
    if (i.repeatMinutes) {
      const first = i.scheduleAt ? Date.parse(i.scheduleAt) : Date.parse(c.at);
      const due = c.runs === 0 ? first <= now.getTime() : Date.parse(c.lastRunAt) + i.repeatMinutes * 60_000 <= now.getTime();
      if (due && c.runs < i.maxRuns) started += await startRun(c.id, "auto", "Scheduler", deps);
    } else if (i.scheduleAt && c.runs === 0 && Date.parse(i.scheduleAt) <= now.getTime()) started += await startRun(c.id, "schedule", "Scheduler", deps);
  }
  const fresh = started ? await snapshot(now) : snap;
  const byCamp = new Map(fresh.campaigns.map((c) => [c.id, c]));
  for (const t of fresh.tests) {
    const last = [...t.events].reverse().find((e) => e.type === "status");
    if ((t.d.status === "delayed" || t.d.status === "inconclusive") && last?.status !== t.d.status) { await writeTestEvent(t.id, { type: "status", status: t.d.status, detail: t.d.detail }); marked += 1; continue; }
    const c = byCamp.get(t.campaignId);
    // A test that was created or retried but never attempted (the server restarted mid-run) is resumed after two minutes.
    const lastEv = t.events[t.events.length - 1];
    const stuck = t.d.status === "pending" && (!lastEv || lastEv.type === "retry");
    if (c && !c.cancelled && stuck && !inflight.has(c.id) && now.getTime() - Date.parse(lastEv?.at ?? t.createdAt) > 120_000) { await attempt({ ...t }, c, deps, fresh.settings); retried += 1; continue; }
    if (c && !c.cancelled && mayRetry(t.d, fresh.settings) && retryDue(t.d.failedAt, now, fresh.settings)) {
      await writeTestEvent(t.id, { type: "retry", detail: `Retry ${t.d.attempts} of ${fresh.settings.maxRetries}` });
      await attempt({ ...t }, c, deps, fresh.settings); retried += 1;
    }
  }
  return { started, marked, retried };
}

let timer: ReturnType<typeof setInterval> | null = null;
export function startAssuranceSweep(everyMs = 30_000): void {
  if (timer || process.env.ASSURANCE_SWEEP === "off") return;
  timer = setInterval(() => { sweep().catch((err) => logger.error({ err }, "Assurance sweep failed")); }, everyMs);
  timer.unref?.();
}

/** Runs one test again right now (used by the manual retry button). */
export async function runTestNow(testRowId: number, deps: Deps = realDeps()): Promise<boolean> {
  const snap = await snapshot();
  const t = snap.tests.find((x) => x.id === testRowId); const c = t && snap.campaigns.find((x) => x.id === t.campaignId);
  if (!t || !c || c.cancelled) return false;
  await attempt({ ...t }, c, deps, snap.settings);
  return true;
}
