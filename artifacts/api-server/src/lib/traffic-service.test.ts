import { test } from "node:test";
import assert from "node:assert/strict";
import { MoneyService } from "./traffic-service";
import { OpsService } from "./traffic-ops-service";
import type { Deps, Res, StoredLike, TrafficStore, NormalizedAlarmLike } from "./traffic-store";
import { E } from "./traffic-store";
import type { Actor } from "./approvals";
import { emptyWorkspace } from "./billing-core";

const NOW = new Date("2026-10-26T10:00:00Z");
const sr: Actor = { id: 1, name: "Sara", role: "super_admin" };
const director: Actor = { id: 2, name: "Dawood", role: "director" };
const ceo: Actor = { id: 3, name: "Chief", role: "ceo" };
const noc: Actor = { id: 4, name: "Noor", role: "admin" };
const agent: Actor = { id: 5, name: "Ali", role: "member" };

function memoryStore(): TrafficStore & { dump(e: string): StoredLike[] } {
  const tables = new Map<string, StoredLike[]>();
  let next = 1;
  const t = (e: string) => { if (!tables.has(e)) tables.set(e, []); return tables.get(e)!; };
  return {
    async records(e) { return [...t(e)].sort((a, b) => b.id - a.id).map((r) => ({ ...r, payload: JSON.parse(JSON.stringify(r.payload)) })); },
    async one(e, id) { const r = t(e).find((x) => x.id === id); return r ? { ...r, payload: JSON.parse(JSON.stringify(r.payload)) } : undefined; },
    async create(e, payload) { const r: StoredLike = { id: next++, payload: JSON.parse(JSON.stringify(payload)), createdAt: NOW, updatedAt: NOW }; t(e).push(r); return r; },
    async update(e, id, payload) { const r = t(e).find((x) => x.id === id); if (!r) return undefined; r.payload = JSON.parse(JSON.stringify(payload)); return r; },
    async remove(e, id) { const i = t(e).findIndex((x) => x.id === id); if (i < 0) return false; t(e).splice(i, 1); return true; },
    dump(e) { return t(e); },
  };
}

function setup(env: Record<string, string> = { TRAFFIC_HASH_SECRET: "integration-secret-1234567890" }) {
  const store = memoryStore();
  const alarms: NormalizedAlarmLike[] = [];
  const mails: Array<{ to: string[]; subject: string; text: string }> = [];
  const notes: Array<{ id: number; title: string }> = [];
  let n = 0;
  const deps: Deps = {
    store, now: () => NOW, env,
    raiseAlarm: async (a) => { alarms.push(a); return alarms.length; },
    notifyApp: async (id, title) => { notes.push({ id, title }); },
    sendMail: async (to, subject, text) => { mails.push({ to, subject, text }); return { ok: true, message: "sent" }; },
    members: async () => [sr, director, ceo, noc, agent].map((a) => ({ id: a.id, name: a.name, role: a.role, phone: a.id === 4 ? "+92 300 1234567" : null, email: `${a.name}@x.test` })),
    adapters: () => ({}), log: () => undefined, newId: () => `id${++n}x${"0".repeat(8)}`,
  };
  const money = new MoneyService(deps);
  const ops = new OpsService(deps, money);
  return { store, money, ops, deps, alarms, mails, notes };
}

async function seedWorkspace(store: TrafficStore): Promise<void> {
  const ws = emptyWorkspace();
  ws.profiles = [
    { carrier_id: "acme", company_name: "Acme Ltd", entity_type: "CLIENT", region: "UK", protocol_preference: "SMPP", wallet_balance: 0, traffic_tier: "Gold", status: "Active" },
    { carrier_id: "vendA", company_name: "Vendor A", entity_type: "VENDOR", region: "Asia", protocol_preference: "SMPP", wallet_balance: 0, traffic_tier: "Silver", status: "Active" },
    { carrier_id: "vendB", company_name: "Vendor B", entity_type: "VENDOR", region: "Asia", protocol_preference: "SMPP", wallet_balance: 0, traffic_tier: "Silver", status: "Active" },
  ];
  ws.vendor_rates = [
    { id: "va1", vendor_id: "vendA", mcc_mnc: "410-01", route_cost: 0.005, ingest_type: "MANUAL_OVERRIDE", updated_at: "" },
    { id: "vb1", vendor_id: "vendB", mcc_mnc: "410-01", route_cost: 0.007, ingest_type: "MANUAL_OVERRIDE", updated_at: "" },
  ];
  ws.client_rates = [{ id: "cr1", client_id: "acme", mcc_mnc: "410-01", custom_rate: 0.01, target_margin_pct: 10, manual_override_lock: false, approval_status: "Deployed" }];
  await store.create(E.workspace, ws as unknown as Record<string, unknown>);
}

const DAYS = ["2026-10-19", "2026-10-20", "2026-10-21", "2026-10-22", "2026-10-23", "2026-10-24", "2026-10-25"];
function cdrCsv(): string {
  const rows = ["Submit Time,Customer,Route,MCC,MNC,Segments,DLR,Latency,Message ID,Destination,Sender"];
  let i = 0;
  for (const d of DAYS) for (let k = 0; k < 100; k++, i++) rows.push(`${d} 10:${String(k % 60).padStart(2, "0")}:00,acme,vendA,410,1,1,${k < 90 ? "DELIVRD" : "UNDELIV"},3,m${i},+92300${String(1000000 + i * 17)},ACME`);
  return rows.join("\n");
}
const sw = async (r: Promise<Res>, status: number): Promise<any> => { const x = await r; assert.equal(x.status, status, JSON.stringify(x.body)); return x.body; };

test("import: permissions, secret, dry run, duplicate protection, summary", async () => {
  const noSecret = setup({});
  await seedWorkspace(noSecret.store);
  assert.equal((await noSecret.money.importCdr(noc, { text: cdrCsv() })).status, 503);
  const s = setup();
  await seedWorkspace(s.store);
  assert.equal((await s.money.importCdr(agent, { text: cdrCsv() })).status, 403);
  const dry = await sw(s.money.importCdr(noc, { text: cdrCsv(), dry_run: true }), 200);
  assert.equal(dry.accepted, 700);
  assert.equal(s.store.dump(E.day).length, 0, "a dry run saves nothing");
  const done = await sw(s.money.importCdr(noc, { text: cdrCsv(), filename: "oct.csv" }), 201);
  assert.equal(done.days.length, 7);
  assert.equal((await s.money.importCdr(noc, { text: cdrCsv() })).status, 409);
  const sum = await sw(s.money.summary(agent, { from: "2026-10-19", to: "2026-10-25", group_by: "day" }), 200);
  assert.equal(sum.rows.length, 7);
  assert.equal(sum.rows[0].submitted, 100);
  assert.equal(sum.rows[0].dlr_pct, 90);
  const noMapping = await s.money.importCdr(noc, { text: "a,b\n1,2" });
  assert.equal(noMapping.status, 422);
  assert.ok((noMapping.body as any).suggested_mapping);
  const raw = JSON.stringify(s.store.dump(E.day)) + JSON.stringify(s.store.dump(E.trace));
  assert.ok(!raw.includes("923001000000"), "no phone number is stored");
  assert.equal((await s.ops.heartbeat({ vendor_id: "vendA", bind: "up", tps: 1, tps_limit: 10, queue_depth: 0 })).status, 202);
});

test("gateway batch feed: a repeated batch is acknowledged and not counted twice", async () => {
  const s = setup();
  await seedWorkspace(s.store);
  const body = { batch_id: "b-1", records: [{ ts: "2026-10-25T09:00:00Z", client: "acme", vendor: "vendA", mcc_mnc: "410-01", parts: 2, status: "DELIVRD", msg_id: "x1", dest: "+923001111111" }] };
  assert.equal((await s.money.ingestBatch(body)).status, 202);
  assert.deepEqual((await s.money.ingestBatch(body)).body, { duplicate: true, accepted: 0 });
  assert.equal((await s.money.ingestBatch({ records: [] })).status, 400);
  const days = s.store.dump(E.day);
  assert.equal(days.length, 1);
  assert.equal((days[0].payload.buckets as any[])[0].submitted, 2);
});

test("invoices: generate, overlap guard, issue, pay, aging, PDF/CSV, void needs a second person", async () => {
  const s = setup();
  await seedWorkspace(s.store);
  await sw(s.money.importCdr(noc, { text: cdrCsv() }), 201);
  assert.equal((await s.money.invoiceGenerate(noc, { client_id: "acme", from: DAYS[0], to: DAYS[6] })).status, 403);
  const gen = await sw(s.money.invoiceGenerate(sr, { client_id: "acme", from: DAYS[0], to: DAYS[6], vat_pct: 20 }), 201);
  assert.equal(gen.invoice.number, "DT-2026-000001");
  assert.equal(gen.invoice.subtotal, 6.3);
  assert.equal(gen.invoice.total, 7.56);
  assert.equal((await s.money.invoiceGenerate(sr, { client_id: "acme", from: DAYS[3], to: DAYS[6] })).status, 409);
  await sw(s.money.invoiceIssue(sr, gen.id), 200);
  const paid = await sw(s.money.invoicePay(sr, gen.id, { amount: 3, ref: "bank-1" }), 200);
  assert.equal(paid.outstanding, 4.56);
  assert.equal(paid.state, "part_paid");
  assert.equal((await s.money.invoicePay(sr, gen.id, { amount: 99 })).status, 400);
  const list = await sw(s.money.invoiceList(director, {}), 200);
  assert.equal(list.invoices.length, 1);
  assert.equal((await s.money.invoiceList(agent, {})).status, 403);
  const aging = await sw(s.money.invoiceAging(ceo), 200);
  assert.equal(aging.rows[0].total, 4.56);
  const pdf = await s.money.invoiceFile(director, gen.id, "pdf");
  assert.equal(pdf.file!.data.subarray(0, 5).toString(), "%PDF-");
  assert.match((await s.money.invoiceFile(director, gen.id, "csv")).file!.data.toString("utf8"), /Pakistan/);
  const voidReq = await sw(s.money.invoiceVoid(sr, gen.id), 202);
  assert.equal(voidReq.request.kind, "invoice_void");
  const mail = await sw(s.money.invoiceSend(sr, gen.id, { to: ["acct@acme.test"] }), 200);
  assert.deepEqual(mail.to, ["acct@acme.test"]);
  assert.ok(s.mails[0].subject.includes("DT-2026-000001"));
});

test("approvals: second person required, credit limit change applies only after approval, CEO threshold", async () => {
  const s = setup();
  await seedWorkspace(s.store);
  const set = await sw(s.money.clientSet(sr, "acme", { terms: { mode: "postpaid", limit: 20000, auto_suspend: true }, billing: { email: "acct@acme.test", currency: "EUR" } }), 200);
  assert.ok(set.approval);
  assert.equal(set.terms.limit, 0, "higher limit waits");
  assert.equal(set.terms.auto_suspend, true, "other changes apply at once");
  const id = set.approval.id ? 0 : 0;
  void id;
  const approvals = await sw(s.money.approvalList(director, {}), 200);
  const req = approvals.approvals[0];
  assert.equal(req.can_decide, true);
  assert.equal((await s.money.approvalDecide(sr, req.id, { decision: "approved" })).status, 403, "cannot approve own request");
  assert.equal((await s.money.approvalDecide(agent, req.id, { decision: "approved" })).status, 403);
  await sw(s.money.approvalDecide(director, req.id, { decision: "approved", note: "ok" }), 200);
  assert.equal((await sw(s.money.clientGet(director, "acme"), 200)).terms.limit, 20000);
  const big = await sw(s.money.clientSet(sr, "acme", { terms: { limit: 200000 } }), 200);
  const bigReq = (await sw(s.money.approvalList(director, {}), 200)).approvals.find((x: any) => x.status === "pending");
  assert.equal(bigReq.can_decide, false, "director cannot approve a very large increase");
  await sw(s.money.approvalDecide(ceo, bigReq.id, { decision: "approved" }), 200);
  assert.equal((await sw(s.money.clientGet(director, "acme"), 200)).terms.limit, 200000);
  void big;
  assert.ok(s.notes.some((x) => x.id === 2 && /Approval needed/.test(x.title)));
});

test("credit control: position from invoices + unbilled traffic, auto-suspend, block list", async () => {
  const s = setup();
  await seedWorkspace(s.store);
  await sw(s.money.importCdr(noc, { text: cdrCsv() }), 201);
  await s.money.clientSet(sr, "acme", { terms: { mode: "postpaid", limit: 0, auto_suspend: true } });
  let pos = (await sw(s.money.creditList(ceo), 200)).positions[0];
  assert.equal(pos.level, "critical", "no limit set but the client owes unbilled money");
  const gen = await sw(s.money.invoiceGenerate(sr, { client_id: "acme", from: DAYS[0], to: DAYS[6] }), 201);
  await sw(s.money.invoiceIssue(sr, gen.id), 200);
  pos = (await sw(s.money.creditList(ceo), 200)).positions[0];
  assert.equal(pos.exposure, 6.3);
  assert.equal(pos.client_name, "Acme Ltd");
  const none = await sw(s.money.creditEnforce(sr), 200);
  assert.equal(none.suspended.length, 0, "limit 0 means 'not set', not 'must be zero'");
  const req = await sw(s.money.clientSet(sr, "acme", { terms: { limit: 1 } }), 200);
  const approval = (await sw(s.money.approvalList(director, {}), 200)).approvals.find((x: any) => x.status === "pending");
  await sw(s.money.approvalDecide(director, approval.id, { decision: "approved" }), 200);
  void req;
  const done = await sw(s.money.creditEnforce(sr), 200);
  assert.deepEqual(done.suspended.map((x: any) => x.client_id), ["acme"]);
  const block = (await sw(s.ops.blocklist(), 200));
  assert.deepEqual(block.suspended_clients, ["acme"]);
  assert.equal((await sw(s.money.creditEnforce(sr), 200)).suspended.length, 0, "already suspended");
});

test("reconciliation, dispute and e-mail", async () => {
  const s = setup();
  await seedWorkspace(s.store);
  await sw(s.money.importCdr(noc, { text: cdrCsv() }), 201);
  const vendorCsv = "Network,MCC-MNC,Quantity,Rate,Amount\nPK Jazz,410-01,\"700\",0.006,4.20\nUK EE,234-30,100,0.02,2.00";
  const rec = await sw(s.money.reconRun(sr, { vendor_id: "vendA", from: DAYS[0], to: DAYS[6], text: vendorCsv }), 201);
  const rows = rec.report.rows;
  assert.equal(rows.find((r: any) => r.mcc_mnc === "410-01").status, "rate_mismatch");
  assert.equal(rows.find((r: any) => r.mcc_mnc === "234-30").status, "not_in_our_data");
  assert.equal(rec.report.totals.claim, 2.7);
  const d = await sw(s.money.disputeCreate(sr, rec.id), 201);
  assert.equal(d.dispute.claim, 2.7);
  assert.equal((await s.money.disputeCreate(sr, rec.id)).status, 409);
  const mail = await sw(s.money.disputeMail(sr, d.id, { to: ["billing@vendora.test"] }), 200);
  assert.equal(mail.sent, true);
  await sw(s.money.disputeMove(sr, d.id, { status: "sent", note: "emailed" }), 200);
  assert.equal((await s.money.disputeMove(sr, d.id, { status: "credited", credited: 99 })).status, 400);
  const ok = await sw(s.money.disputeMove(sr, d.id, { status: "credited", credited: 2.7, note: "CN-77" }), 200);
  assert.equal(ok.dispute.credited, 2.7);
  assert.equal((await s.money.reconRun(sr, { vendor_id: "ghost", from: DAYS[0], to: DAYS[6], text: vendorCsv })).status, 404);
});

test("rate change: history, notice period, margin guard, approval deploys, invoices follow the effective day", async () => {
  const s = setup();
  await seedWorkspace(s.store);
  await sw(s.money.importCdr(noc, { text: cdrCsv() }), 201); // also records 0.01 as the live rate in the history
  const { ws } = await s.money.kit.workspace();
  await s.money.kit.saveWorkspace({ ...ws, client_rates: [{ ...ws.client_rates[0], custom_rate: 0.012, approval_status: "Staging" }] });
  const pending = await sw(s.money.ratesPending(director), 200);
  assert.equal(pending.changes[0].direction, "increase");
  assert.equal(pending.changes[0].old_rate, 0.01);
  const tooSoon = await s.money.ratesRequestDeploy(sr, { effective_from: "2026-10-27" });
  assert.equal(tooSoon.status, 422);
  assert.match((tooSoon.body as any).error, /2026-11-09/);
  await s.money.kit.saveWorkspace({ ...(await s.money.kit.workspace()).ws, client_rates: [{ ...ws.client_rates[0], custom_rate: 0.004, approval_status: "Staging" }] });
  assert.equal((await s.money.ratesRequestDeploy(sr, { effective_from: "2026-11-20" })).status, 422, "below the cost of the best route");
  await s.money.kit.saveWorkspace({ ...(await s.money.kit.workspace()).ws, client_rates: [{ ...ws.client_rates[0], custom_rate: 0.012, approval_status: "Staging" }] });
  await sw(s.money.ratesRequestDeploy(sr, { effective_from: "2026-11-20" }), 202);
  const req = (await sw(s.money.approvalList(director, {}), 200)).approvals.find((x: any) => x.kind === "rate_deploy");
  const decided = await sw(s.money.approvalDecide(director, req.id, { decision: "approved" }), 200);
  assert.match(decided.result, /1 rate\(s\) deployed from 2026-11-20/);
  assert.equal((await s.money.kit.workspace()).ws.client_rates[0].approval_status, "Deployed");
  const notices = await sw(s.money.noticeList(director), 200);
  assert.equal(notices.notices.length, 1);
  assert.match(notices.notices[0].text, /\+20%/);
  await s.money.clientSet(sr, "acme", { billing: { email: "acct@acme.test" } });
  await sw(s.money.noticeSend(sr, notices.notices[0].id, {}), 200);
  assert.equal((await sw(s.money.noticeList(director), 200)).notices[0].status, "sent");
  const old = await sw(s.money.invoiceGenerate(sr, { client_id: "acme", from: DAYS[0], to: DAYS[6] }), 201);
  assert.equal(old.invoice.lines[0].rate, 0.01, "traffic before the effective day keeps the old price");
});

test("fraud shield: scan, alert, propose a block, second person approves, gateway block list", async () => {
  const s = setup();
  await seedWorkspace(s.store);
  const rows = ["time,client,vendor,mccmnc,parts,status,message_id,destination"];
  for (let i = 0; i < 400; i++) rows.push(`2026-10-26 09:${String(i % 50).padStart(2, "0")}:00,acme,vendA,620-01,1,DELIVRD,f${i},+2348012${String(30000 + i)}`);
  await sw(s.money.importCdr(noc, { text: rows.join("\n") }), 201);
  assert.equal((await s.ops.fraudScan(agent)).status, 403);
  const scan = await sw(s.ops.fraudScan(noc), 200);
  assert.ok(scan.new >= 1);
  assert.ok(s.alarms.some((a) => a.source === "traffic-fraud" && a.severity === "P2"));
  const list = await sw(s.ops.fraudList(agent, {}), 200);
  const pump = list.alerts.find((a: any) => a.type === "pumping_pattern");
  assert.ok(pump);
  assert.equal((await sw(s.ops.fraudScan(noc), 200)).new, 0, "same alert is not raised twice");
  assert.equal((await s.ops.fraudAct(noc, pump.id, { action: "dismiss" })).status, 400);
  await sw(s.ops.fraudAct(noc, pump.id, { action: "propose_block", hours: 12 }), 201);
  assert.equal((await sw(s.ops.blocklist(), 200)).blocks.length, 0, "nothing is blocked before approval");
  const req = (await sw(s.money.approvalList(director, {}), 200)).approvals.find((x: any) => x.kind === "route_block");
  assert.equal((await s.money.approvalDecide(noc, req.id, { decision: "approved" })).status, 403, "requester cannot approve");
  const res = await sw(s.money.approvalDecide(director, req.id, { decision: "approved" }), 200);
  assert.match(res.result, /Blocked 620-01 for acme/);
  const bl = await sw(s.ops.blocklist(), 200);
  assert.deepEqual(bl.blocks.map((b: any) => [b.client_id, b.mcc_mnc]), [["acme", "620-01"]]);
  assert.equal((await sw(s.ops.fraudList(agent, { status: "blocked" }), 200)).alerts.length, 1);
});

test("wallboard, route incident, page to on-call, acknowledgement and MTTA", async () => {
  const s = setup();
  await seedWorkspace(s.store);
  await sw(s.money.importCdr(noc, { text: cdrCsv() }), 201);
  await sw(s.ops.heartbeat({ beats: [{ vendor_id: "vendA", bind: "down", tps: 0, tps_limit: 100, queue_depth: 0, ts: NOW.toISOString() }, { vendor_id: "vendB", bind: "up", tps: 3, tps_limit: 100, queue_depth: 0, ts: NOW.toISOString() }] }), 202);
  const wall = await sw(s.ops.wallboard(agent), 200);
  assert.equal(wall.vendors.find((v: any) => v.vendor_id === "vendA").status, "crit");
  assert.equal(wall.counts.crit, 1);
  await sw(s.money.settingsSet(noc, { rota: { layers: [{ members: [4], period_hours: 24, start: "2026-10-01T00:00:00Z" }] } }), 200);
  const run = await sw(s.ops.incidentsRun(noc), 200);
  assert.ok(run.incidents.some((i: any) => i.key === "route|vendA|bind" && i.severity === "P1"));
  assert.ok(s.alarms.some((a) => a.source === "traffic" && a.severity === "P1" && a.host === "vendA"));
  const pages = await sw(s.ops.pageList(agent), 200);
  assert.equal(pages.pages.length, 1);
  assert.ok(pages.pages[0].log.some((l: any) => l.member_id === 4 && l.channel === "sms" && /dry run/.test(l.result)));
  assert.ok(s.notes.some((x) => x.id === 4 && /page/.test(x.title)));
  await sw(s.ops.incidentsRun(noc), 200);
  assert.equal((await sw(s.ops.pageList(agent), 200)).pages.length, 1, "no second page for the same incident");
  const ack = await sw(s.ops.pageAck(noc, pages.pages[0].id), 200);
  assert.equal(ack.acked_by, 4);
  assert.ok((await sw(s.ops.pageList(agent), 200)).mtta_minutes !== null);
  const now = await sw(s.ops.rotaNow(agent), 200);
  assert.equal(now.primary, 4);
  assert.equal(now.primary_name, "Noor");
});

test("message trace: by number and by message id, explained; audited without the full number", async () => {
  const s = setup();
  await seedWorkspace(s.store);
  await sw(s.money.importCdr(noc, { text: cdrCsv() }), 201);
  const byNumber = await sw(s.ops.trace(agent, { number: "+92300 1000000", from: "2026-10-19", to: "2026-10-26" }), 200);
  assert.equal(byNumber.results.length, 1);
  assert.equal(byNumber.results[0].status, "delivered");
  assert.match(byNumber.results[0].explanation.ur, /delivery/);
  const failed = await sw(s.ops.trace(agent, { msg_id: "m99", from: "2026-10-19", to: "2026-10-26" }), 200);
  assert.equal(failed.results[0].status, "failed", "message 99 is the 100th of the first day");
  assert.equal((await sw(s.ops.trace(agent, { number: "+92300 5555555", from: "2026-10-19", to: "2026-10-26" }), 200)).results.length, 0);
  assert.equal((await s.ops.trace(agent, { number: "12" })).status, 400);
  const audit = JSON.stringify(s.store.dump(E.audit));
  assert.ok(audit.includes("trace.lookup"));
  assert.ok(!audit.includes("923001000000"));
});

test("route quality, scorecards, probes and staging of proposals", async () => {
  const s = setup();
  await seedWorkspace(s.store);
  const rows = ["time,client,vendor,mccmnc,parts,status,message_id"];
  for (let i = 0; i < 600; i++) rows.push(`2026-10-25 1${i % 10}:00:00,acme,vendA,410-01,1,${i % 2 ? "DELIVRD" : "UNDELIV"},q${i}`);
  for (let i = 0; i < 600; i++) rows.push(`2026-10-25 1${i % 10}:30:00,acme,vendB,410-01,1,${i % 20 ? "DELIVRD" : "UNDELIV"},r${i}`);
  await sw(s.money.importCdr(noc, { text: rows.join("\n") }), 201);
  const r = await sw(s.ops.routing(agent, { hours: 24 * 3 }), 200);
  assert.equal(r.stats.find((x: any) => x.vendor_id === "vendA").dlr_pct, 50);
  assert.equal(r.proposals[0].vendor_id, "vendB");
  const probes = Array.from({ length: 30 }, (_, i) => ({ vendor_id: "vendA", mcc_mnc: "410-01", sent_at: "2026-10-25T10:00:00Z", dlr: "DELIVRD", handset_received: i % 3 !== 0, dlr_ms: 800 }));
  const added = await sw(s.ops.probeAdd(noc, { probes }), 201);
  assert.equal(added.fake_dlr[0].verdict, "fake");
  const cards = await sw(s.ops.scorecards(agent, { days: 3 }), 200);
  assert.equal(cards.scorecards.find((c: any) => c.vendor_id === "vendA").fake_dlr, "fake");
  assert.equal((await s.ops.routingStage(noc, { items: [{ client_id: "acme", mcc_mnc: "410-01" }] })).status, 403);
  const staged = await sw(s.ops.routingStage(sr, { items: [{ client_id: "acme", mcc_mnc: "410-01" }] }), 200);
  assert.equal(staged.staged, 1);
  const ws = (await s.money.kit.workspace()).ws;
  assert.equal(ws.client_rates[0].approval_status, "Staging");
  assert.equal(ws.client_rates[0].custom_rate, 0.00784);
});

test("cockpit, board pack, settings and the audit chain", async () => {
  const s = setup();
  await seedWorkspace(s.store);
  await sw(s.money.importCdr(noc, { text: cdrCsv() }), 201);
  const c = await sw(s.ops.cockpit(ceo, { from: "2026-10-19", to: "2026-10-25" }), 200);
  assert.equal(c.kpis.revenue, 6.3);
  assert.equal(c.kpis.volume, 700);
  assert.equal(c.currency, "EUR");
  assert.equal((await s.ops.cockpit(agent, {})).status, 403);
  const pack = await s.ops.boardPack(director, { from: "2026-10-19", to: "2026-10-25" });
  assert.equal(pack.file!.type, "application/pdf");
  assert.ok(pack.file!.data.length > 1000);
  assert.equal((await s.ops.boardPackSend(sr)).status, 400, "no recipients yet");
  await sw(s.money.settingsSet(sr, { board_pack_to: ["ceo@digi-touch.test", "not-an-email"], vat_pct: 5 }), 200);
  assert.equal((await sw(s.ops.boardPackSend(sr), 200)).to.length, 1);
  assert.match(s.mails[s.mails.length - 1].text, /weekly board pack/);
  assert.equal((await s.money.settingsSet(noc, { vat_pct: 99 })).status, 403);
  assert.equal((await s.money.settingsSet(noc, { trace_keep_days: 7 })).status, 200);
  const v = await sw(s.ops.auditVerify(director), 200);
  assert.equal(v.ok, true);
  assert.ok(v.checked >= 4);
  const tampered = s.store.dump(E.audit).find((r) => (r.payload as any).action === "settings.change")!;
  (tampered.payload as any).detail = { keys: ["nothing"] };
  assert.equal((await sw(s.ops.auditVerify(director), 200)).ok, false);
  const portal = await sw(s.ops.portalView(director, "acme"), 200);
  assert.equal(portal.daily.length, 7);
  assert.equal(portal.service_status, "operational");
});

test("CEO, Director Operations and Senior Operations Manager can use the whole module; Admin and NOC agents keep their narrower rights", async () => {
  const s = setup();
  await seedWorkspace(s.store);
  await sw(s.money.importCdr(ceo, { text: cdrCsv(), filename: "ceo-upload.csv" }), 201); // upload rights
  const gen = await sw(s.money.invoiceGenerate(director, { client_id: "acme", from: DAYS[0], to: DAYS[6] }), 201);
  await sw(s.money.invoiceIssue(ceo, gen.id), 200);
  await sw(s.money.invoicePay(sr, gen.id, { amount: 1 }), 200);
  for (const who of [ceo, director, sr]) {
    assert.equal(((await s.money.me(who)).body as any).can_manage_money, true, who.role);
    assert.equal(((await s.money.me(who)).body as any).can_manage_noc, true, who.role);
  }
  assert.equal(((await s.money.me(noc)).body as any).can_manage_money, false);
  assert.equal(((await s.money.me(noc)).body as any).can_manage_noc, true);
  assert.equal(((await s.money.me(agent)).body as any).can_manage_noc, false);
  assert.equal((await s.money.invoiceGenerate(noc, { client_id: "acme", from: DAYS[0], to: DAYS[6], allow_overlap: true })).status, 403);
  // a CEO request is decided by someone else; the Senior Operations Manager may decide a normal credit change
  await sw(s.money.clientSet(ceo, "acme", { terms: { limit: 5000 } }), 200);
  const req = (await sw(s.money.approvalList(sr, {}), 200)).approvals.find((x: any) => x.status === "pending");
  assert.equal((await s.money.approvalDecide(ceo, req.id, { decision: "approved" })).status, 403, "not your own request");
  await sw(s.money.approvalDecide(sr, req.id, { decision: "approved" }), 200);
  assert.equal((await sw(s.money.clientGet(director, "acme"), 200)).terms.limit, 5000);
});
