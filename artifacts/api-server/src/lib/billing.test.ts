import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { once } from "node:events";
import type { AddressInfo } from "node:net";
import express from "express";
import type { NextFunction, Request, Response } from "express";
import * as C from "./billing-core";
import { readXlsx, readCsv } from "./xlsx-read";
import { buildStyledWorkbook } from "./xlsx-write";
import { matrixWorkbook, rateSheetWorkbook } from "./billing-export";
import { createBillingRouter } from "./billing-router";
import type { BillingStore, StoredLike } from "./billing-router";

/* ------------------------------ fixtures ------------------------------ */
const vendor = (id: string, name: string, status: C.ProfileStatus = "Active"): C.CarrierProfile => ({ carrier_id: id, company_name: name, entity_type: "VENDOR", region: "Global", protocol_preference: "SMPP", wallet_balance: 0, traffic_tier: "Silver", status });
const client = (id: string, tier: C.TrafficTier): C.CarrierProfile => ({ carrier_id: id, company_name: id, entity_type: "CLIENT", region: "UK", protocol_preference: "SMPP", wallet_balance: 0, traffic_tier: tier, status: "Active" });
const vr = (id: string, vendor_id: string, mcc: string, cost: number): C.VendorRate => ({ id, vendor_id, mcc_mnc: mcc, route_cost: cost, ingest_type: "AUTOMATED_INGEST", updated_at: "t" });
const cr = (id: string, client_id: string, mcc: string, rate: number, lock = false, st: C.ApprovalStatus = "Deployed"): C.ClientRate => ({ id, client_id, mcc_mnc: mcc, custom_rate: rate, target_margin_pct: 0, manual_override_lock: lock, approval_status: st });
const row = (o: Partial<C.SheetRow>): C.SheetRow => ({ id: "r1", date_inserted: "", country: "Narnia", network: "Net", mcc_mnc: "412-40", gateway: "GMS", currency: "EUR", price: 0.15, price_note: "", target_override: null, exclusivity: "", features: "", remarks: "", dt_price: null, dt_gateway: "", ...o });
const cell = (value: string | number | null, formula?: string): C.TableCell => (formula === undefined ? { value } : { value, formula });

/* ------------------------------ core ------------------------------ */
test("normalizeMccMnc fixes what is safe and flags the rest", () => {
  assert.deepEqual(C.normalizeMccMnc(41240), { value: "412-40", valid: true, reason: "" });
  assert.equal(C.normalizeMccMnc("\t43705").value, "437-05");
  assert.equal(C.normalizeMccMnc("334150").value, "334-150");
  assert.equal(C.normalizeMccMnc("434-05").value, "434-05");
  assert.equal(C.normalizeMccMnc("425.02").value, "425-02");
  for (const bad of ["4250209", "#N/A", "", null, "370001 & 370003", "1234"]) assert.equal(C.normalizeMccMnc(bad).valid, false, String(bad));
});

test("parsePrice reads numbers and numeric text and keeps notes", () => {
  assert.deepEqual(C.parsePrice("0.1500"), { price: 0.15, note: "" });
  assert.deepEqual(C.parsePrice("0,25"), { price: 0.25, note: "" });
  assert.deepEqual(C.parsePrice(0.016), { price: 0.016, note: "" });
  assert.deepEqual(C.parsePrice("#N/A"), { price: null, note: "#N/A" });
  assert.equal(C.parsePrice("XOX not in Horisen").price, null);
  assert.deepEqual(C.parsePrice(null), { price: null, note: "" });
});

test("LCR daemon matches the SQL triggers: cheapest active vendor, tier margin, locks bypassed, changes go to Staging", () => {
  const db: C.Db = {
    profiles: [vendor("V1", "One"), vendor("V2", "Two"), client("PAY", "Platinum"), client("QC", "Silver")],
    vendor_rates: [vr("a", "V1", "424-02", 0.021), vr("b", "V2", "424-02", 0.018)],
    client_rates: [cr("1", "PAY", "424-02", 0.5), cr("2", "QC", "424-02", 0.5, true)],
  };
  const out = C.runLcrDaemon(db, ["424-02"]);
  assert.equal(out.repriced, 1);
  assert.equal(out.bypassed, 1);
  assert.equal(out.client_rates[0].custom_rate, 0.0189);
  assert.equal(out.client_rates[0].approval_status, "Staging");
  assert.equal(out.client_rates[1].custom_rate, 0.5);
  const suspended = { ...db, profiles: db.profiles.map((p) => (p.carrier_id === "V2" ? { ...p, status: "Suspended" as const } : p)) };
  assert.equal(C.bestRoute(suspended, "424-02")?.route_cost, 0.021);
  assert.equal(C.priceFromCost(0.0195, "Platinum"), 0.020475);
});

test("buildSheetRows: maps columns, infers discount and USD rate from formulas, keeps typed targets, ignores shared-formula followers", () => {
  const body: C.TableCell[][] = [
    [cell("17/11/2025"), cell("Afghanistan"), cell("MTN"), cell(41240), cell("Textbridge"), cell("EUR"), cell("0.1500"), cell(0.135, "G2-G2*0.1"), cell(0.15), cell("GMS")],
    [cell(null), cell("Angola"), cell("Unitel"), cell("63102"), cell("BICS"), cell("USD"), cell(0.016), cell(0.0125568, "((G3*0.872-G3*0.872*0.1))"), cell(null), cell(null)],
    [cell(null), cell("Algeria"), cell("Djezzy"), cell(60302), cell("Tyntec"), cell("EUR"), cell(0.2), cell(0.18, ""), cell(null), cell(null)],
    [cell(null), cell("Nepal"), cell("Natcom"), cell(1234), cell("GMS"), cell("EUR"), cell("#N/A"), cell(0.09), cell(null), cell(null)],
    [cell(null), cell(null), cell(null), cell(null), cell(null), cell(null), cell(null), cell(null), cell(null), cell(null)],
  ];
  const headers = ["Date Inserted", "Country", "Network Name", "MCCMNC", "Exclusive GW", "Currency", "Current Price", "Target Price Eur", "Remarks from DT", ""];
  const mapping = C.suggestMapping(headers, body);
  assert.deepEqual(mapping, ["date_inserted", "country", "network", "mcc_mnc", "gateway", "currency", "price", "target", "dt_price", "dt_gateway"]);
  const built = C.buildSheetRows(body, mapping, "EUR");
  assert.equal(built.rows.length, 4);
  assert.equal(built.skipped, 1);
  assert.deepEqual(built.settings, { fx: { USD: 0.872 }, discount_pct: 10 });
  assert.equal(built.rows[0].mcc_mnc, "412-40");
  assert.equal(built.rows[0].price, 0.15);
  assert.equal(built.rows[0].dt_gateway, "GMS");
  assert.equal(built.rows[2].target_override, null, "shared formula follower is not an override");
  assert.equal(built.rows[3].target_override, 0.09, "plain typed number is an override");
  assert.equal(built.rows[3].price, null);
  assert.equal(built.rows[3].price_note, "#N/A");
  const s = built.settings;
  assert.ok(Math.abs((C.targetOf(built.rows[1], s, "EUR") as number) - 0.0125568) < 1e-12);
  assert.equal(C.targetOf(built.rows[0], s, "EUR"), 0.135);
  assert.equal(C.dtDiff(built.rows[0], s, "EUR") === 0, true);
  assert.deepEqual(C.currenciesMissingFx([row({ currency: "GBP" })], s, "EUR"), ["GBP"]);
});

test("compareRow: new / cheaper / same / higher / invalid, against the system and against another sheet", () => {
  const ws: C.Db = { profiles: [vendor("V-GMS", "GMS"), vendor("V-SINCH", "Sinch")], vendor_rates: [vr("a", "V-GMS", "412-40", 0.16), vr("b", "V-SINCH", "412-40", 0.14), vr("c", "V-GMS", "283-01", 0.05)], client_rates: [cr("1", "X", "412-40", 0.2)] };
  const settings: C.SheetSettings = { fx: { USD: 0.5 }, discount_pct: 10 };
  const ctx: C.CompareContext = { base: "EUR", settings, workspace: ws, gatewayMap: {}, against: { kind: "system" } };
  const same = C.compareRow(row({ mcc_mnc: "283-01", price: 0.05 }), ctx);
  assert.equal(same.status, "same");
  const cheaper = C.compareRow(row({ price: 0.15, gateway: "GMS" }), ctx);
  assert.equal(cheaper.status, "cheaper");
  assert.equal(cheaper.reference, 0.16, "same-gateway vendor cost is the reference");
  assert.equal(cheaper.client_min, 0.2);
  assert.equal(cheaper.margin_pct, 33.33);
  assert.equal(C.compareRow(row({ price: 0.2, gateway: "Unknown Gw" }), ctx).reference, 0.14, "falls back to the cheapest active vendor");
  assert.equal(C.compareRow(row({ price: 0.2, gateway: "Unknown Gw" }), ctx).status, "higher");
  assert.equal(C.compareRow(row({ mcc_mnc: "999-99" }), ctx).status, "new");
  assert.equal(C.compareRow(row({ mcc_mnc: "bad" }), ctx).status, "invalid");
  assert.equal(C.compareRow(row({ price: null, price_note: "#N/A" }), ctx).status, "invalid");
  assert.equal(C.compareRow(row({ currency: "GBP" }), ctx).status, "invalid");
  const usd = C.compareRow(row({ mcc_mnc: "283-01", currency: "USD", price: 0.1 }), ctx);
  assert.equal(usd.price_base, 0.05);
  assert.equal(usd.status, "same");
  const other: C.CompareContext = { ...ctx, against: { kind: "sheet", name: "Nov", rows: [row({ id: "o1", price: 0.3 })], settings } };
  assert.equal(C.compareRow(row({ price: 0.25 }), other).status, "cheaper");
  assert.equal(C.compareRow(row({ price: 0.25 }), other).reference_source, "Nov · GMS");
});

test("applyAsVendorCosts creates vendors, upserts rates and re-prices client routes; locked ones are protected", () => {
  const db: C.Db = { profiles: [client("PAY", "Platinum"), client("QC", "Silver")], vendor_rates: [], client_rates: [cr("1", "PAY", "412-40", 0.5), cr("2", "QC", "412-40", 0.5, true)] };
  const settings: C.SheetSettings = { fx: { USD: 0.5 }, discount_pct: 10 };
  const rows = [row({ id: "a", price: 0.1 }), row({ id: "b", mcc_mnc: "283-01", currency: "USD", price: 0.2, gateway: "Sinch (new)" }), row({ id: "c", mcc_mnc: "bad" }), row({ id: "d", gateway: "" })];
  const opt: C.ApplyOptions = { base: "EUR", settings, gatewayMap: {}, createMissingVendors: true, now: "now" };
  const out = C.applyAsVendorCosts(db, rows, opt);
  assert.deepEqual(out.report.vendors_created.sort(), ["VND-GMS", "VND-SINCH"]);
  assert.equal(out.report.vendor_rates_added, 2);
  assert.equal(out.report.skipped.length, 2);
  assert.equal(out.db.vendor_rates.find((v) => v.mcc_mnc === "283-01")?.route_cost, 0.1, "USD converted to EUR");
  assert.equal(out.report.repriced, 1);
  assert.equal(out.report.bypassed, 1);
  assert.equal(out.db.client_rates[0].custom_rate, 0.105);
  assert.equal(out.db.client_rates[1].custom_rate, 0.5);
  assert.equal(out.gatewayMap[C.gatewayKey("GMS")], "VND-GMS");
  const again = C.applyAsVendorCosts(out.db, rows, { ...opt, gatewayMap: out.gatewayMap });
  assert.equal(again.report.vendor_rates_updated, 2);
  assert.equal(again.report.vendors_created.length, 0);
  const noCreate = C.applyAsVendorCosts(db, [row({})], { ...opt, createMissingVendors: false });
  assert.equal(noCreate.report.skipped[0].reason.includes("No vendor profile"), true);
});

test("applyAsClientRates writes locked staging prices for one client", () => {
  const db: C.Db = { profiles: [vendor("VND", "GMS"), client("PAY", "Gold")], vendor_rates: [vr("a", "VND", "412-40", 0.1)], client_rates: [] };
  const out = C.applyAsClientRates(db, [row({ price: 0.15 })], "PAY", "target", { base: "EUR", settings: { fx: {}, discount_pct: 10 }, gatewayMap: {}, createMissingVendors: false, now: "n" });
  assert.equal(out.report.client_rates_added, 1);
  assert.equal(out.db.client_rates[0].custom_rate, 0.135);
  assert.equal(out.db.client_rates[0].manual_override_lock, true);
  assert.equal(out.db.client_rates[0].approval_status, "Staging");
  assert.equal(out.db.client_rates[0].target_margin_pct, 35);
  assert.equal(C.applyAsClientRates(db, [row({})], "VND", "price", { base: "EUR", settings: { fx: {}, discount_pct: 0 }, gatewayMap: {}, createMissingVendors: false, now: "n" }).report.skipped.length, 1);
});

test("sanitizeWorkspace rejects broken references and bad numbers", () => {
  const good = { profiles: [vendor("VND", "VND")], vendor_rates: [vr("a", "VND", "412-40", 0.1)], client_rates: [] };
  assert.equal(C.sanitizeWorkspace(good).ok, true);
  assert.equal(C.sanitizeWorkspace({ ...good, vendor_rates: [vr("a", "NOPE", "412-40", 0.1)] }).ok, false);
  assert.equal(C.sanitizeWorkspace({ ...good, vendor_rates: [vr("a", "VND", "41240", 0.1)] }).ok, false);
  assert.equal(C.sanitizeWorkspace({ ...good, vendor_rates: [vr("a", "VND", "412-40", -1)] }).ok, false);
  assert.equal(C.sanitizeWorkspace({ ...good, client_rates: [cr("1", "VND", "412-40", 1)] }).ok, false);
  assert.equal(C.sanitizeWorkspace({ ...good, profiles: [vendor("VND", "VND"), vendor("v", "dup")] }).ok, false);
  assert.equal(C.sanitizeWorkspace({ profiles: [{ ...vendor("VND", "VND"), wallet_balance: "1" }] }).ok, false);
});

test("billing-core.ts is identical in api-server and the web app", () => {
  const web = new URL("../../../operation-database-system/src/lib/billing-core.ts", import.meta.url);
  assert.ok(existsSync(web), "the web copy of billing-core.ts is missing");
  assert.equal(readFileSync(web, "utf8"), readFileSync(new URL("./billing-core.ts", import.meta.url), "utf8"));
});

/* --------------------------- xlsx reader / writer --------------------------- */
test("xlsx writer output is read back by the reader (values, formulas, dates are text)", () => {
  const buf = buildStyledWorkbook([{ name: "Data & More", columns: [{ header: "A", width: 10 }, { header: "B", width: 10 }, { header: "C", width: 10 }], rows: [[{ v: "x & <y>", s: "text" }, { v: 1.5, s: "rate" }, { f: "B5*2", v: 3, s: "rate" }], [{ v: "#N/A", s: "text" }, { v: null }, { v: true }]] }]);
  assert.equal(buf.subarray(0, 2).toString(), "PK");
  const book = readXlsx(buf);
  assert.equal(book.sheets[0].name, "Data & More");
  const rows = book.sheets[0].rows;
  assert.deepEqual(rows[0].map((c) => c.value), ["A", "B", "C"]);
  assert.equal(rows[1][0].value, "x & <y>");
  assert.equal(rows[1][2].value, 3);
  assert.equal(rows[1][2].formula, "B5*2");
  assert.equal(rows[2][0].value, "N/A", "error literals typed as text lose the #");
  assert.equal(rows[2][2].value, true);
});

test("readXlsx rejects garbage and readCsv handles quotes and semicolons", () => {
  assert.throws(() => readXlsx(Buffer.from("not a zip at all")), /xlsx/i);
  const csv = readCsv('Country;Price\r\n"Côte d\'Ivoire";0,15\r\n"A ""quoted"" name";2\r\n');
  const rows = csv.sheets[0].rows;
  assert.equal(rows.length, 3);
  assert.equal(rows[1][0].value, "Côte d'Ivoire");
  assert.equal(rows[2][0].value, 'A "quoted" name');
});

test("exports are valid workbooks with live formulas", () => {
  const ws = C.emptyWorkspace();
  ws.profiles = [vendor("VND", "GMS"), client("PAY", "Gold")];
  ws.vendor_rates = [vr("a", "VND", "412-40", 0.16)];
  ws.client_rates = [cr("1", "PAY", "412-40", 0.2)];
  const sheet: C.RateSheet = { id: "1", version: 1, name: "Nov", filename: "n.xlsx", uploaded_by: "t", uploaded_at: "t", settings: { fx: { USD: 0.872 }, discount_pct: 10 }, rows: [row({ id: "a", price: 0.15 }), row({ id: "b", mcc_mnc: "bad" })] };
  const book = readXlsx(rateSheetWorkbook({ sheet, workspace: ws, against: { kind: "system" }, generatedAt: "now", by: "me" }));
  assert.deepEqual(book.sheets.map((s) => s.name), ["Summary", "Rate Sheet", "Settings"]);
  const rs = book.sheets[1].rows;
  assert.equal(rs[4][7].value, "Price in EUR");
  assert.equal(typeof rs[5][7].formula, "string");
  assert.equal(rs[5][7].value, 0.15);
  assert.ok(Math.abs((rs[5][9].value as number) - 0.135) < 1e-12);
  assert.equal(rs[5][19].value, "Cheaper");
  assert.equal(rs[6][19].value, "Needs fixing");
  const mx = readXlsx(matrixWorkbook(ws, "now", "me"));
  assert.deepEqual(mx.sheets.map((s) => s.name), ["Client Rates", "Vendor Rates", "Profiles"]);
  assert.ok(Math.abs((mx.sheets[0].rows[4][7].value as number) - 0.25) < 1e-12);
});

/* --------------------------- router (real express, in-memory store) --------------------------- */
function memoryStore(): BillingStore {
  let next = 1;
  const rows: { entity: string; rec: StoredLike }[] = [];
  return {
    async records(entity) { return rows.filter((r) => r.entity === entity).map((r) => r.rec).reverse(); },
    async one(entity, id) { return rows.find((r) => r.entity === entity && r.rec.id === id)?.rec; },
    async create(entity, payload) { const rec = { id: next++, payload, createdAt: new Date(), updatedAt: new Date() }; rows.push({ entity, rec }); return rec; },
    async update(entity, id, payload) { const r = rows.find((x) => x.entity === entity && x.rec.id === id); if (!r) return undefined; r.rec = { ...r.rec, payload, updatedAt: new Date() }; return r.rec; },
    async remove(entity, id) { const i = rows.findIndex((x) => x.entity === entity && x.rec.id === id); if (i < 0) return false; rows.splice(i, 1); return true; },
  };
}

async function withServer(fn: (call: (method: string, path: string, role: string | null, body?: unknown) => Promise<{ status: number; json: any; bytes: Buffer }>) => Promise<void>) {
  const app = express();
  app.use(express.json({ limit: "20mb" }));
  app.use((req: Request, _res: Response, next: NextFunction) => {
    const role = req.header("x-role");
    if (role) (req as Request & { member?: StoredLike }).member = { id: role === "superadmin" ? 1 : 2, payload: { role, name: `Person ${role}` }, createdAt: new Date(), updatedAt: new Date() };
    next();
  });
  app.use(createBillingRouter(memoryStore()));
  const server = app.listen(0);
  await once(server, "listening");
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const call = async (method: string, path: string, role: string | null, body?: unknown) => {
    const res = await fetch(base + path, { method, headers: { "content-type": "application/json", ...(role ? { "x-role": role } : {}) }, body: body === undefined ? undefined : JSON.stringify(body) });
    const bytes = Buffer.from(await res.arrayBuffer());
    let json: any = null;
    try { json = JSON.parse(bytes.toString("utf8")); } catch { json = null; }
    return { status: res.status, json, bytes };
  };
  try { await fn(call); } finally { server.close(); }
}

test("router: CEO and Director Operations manage billing like the Senior Operations Manager", async () => {
  await withServer(async (call) => {
    const ws = { profiles: [vendor("VND", "GMS"), client("PAY", "Gold")], vendor_rates: [], client_rates: [], settings: { base_currency: "EUR", gateway_map: {} } };
    const first = await call("PUT", "/billing/workspace", "ceo", { baseVersion: 0, workspace: ws });
    assert.equal(first.status, 200);
    assert.equal((await call("PUT", "/billing/workspace", "director", { baseVersion: 1, workspace: ws })).status, 200);
    for (const role of ["ceo", "director", "super_admin", "superadmin"]) assert.equal((await call("GET", "/billing/workspace", role)).json.canManage, true, role);
    for (const role of ["admin", "member"]) assert.equal((await call("GET", "/billing/workspace", role)).json.canManage, false, role);
  });
});

test("router: roles, empty start, optimistic locking and approval stamping", async () => {
  await withServer(async (call) => {
    assert.equal((await call("GET", "/billing/workspace", null)).status, 401);
    assert.equal((await call("GET", "/billing/workspace", "member")).status, 200);
    assert.equal((await call("GET", "/billing/workspace", "member")).json.canManage, false);
    assert.equal((await call("GET", "/billing/workspace", "read_only_member")).status, 403);
    const empty = await call("GET", "/billing/workspace", "admin");
    assert.equal(empty.status, 200);
    assert.equal(empty.json.canManage, false);
    assert.equal(empty.json.workspace.version, 0);
    assert.deepEqual(empty.json.workspace.profiles, [], "no demo data: a fresh install starts empty");
    const ws = { profiles: [vendor("VND", "GMS"), client("PAY", "Gold")], vendor_rates: [vr("a", "VND", "412-40", 0.16)], client_rates: [cr("1", "PAY", "412-40", 0.2, false, "Staging")], settings: { base_currency: "EUR", gateway_map: {} } };
    assert.equal((await call("PUT", "/billing/workspace", "admin", { baseVersion: 0, workspace: ws })).status, 403);
    assert.equal((await call("PUT", "/billing/workspace", "admin", { baseVersion: 0, workspace: ws })).status, 403);
    const saved = await call("PUT", "/billing/workspace", "super_admin", { baseVersion: 0, workspace: ws });
    assert.deepEqual(saved.json, { version: 1 });
    const stale = await call("PUT", "/billing/workspace", "superadmin", { baseVersion: 0, workspace: ws });
    assert.equal(stale.status, 409);
    assert.equal(stale.json.workspace.version, 1);
    const bad = await call("PUT", "/billing/workspace", "superadmin", { baseVersion: 1, workspace: { ...ws, vendor_rates: [vr("a", "GHOST", "412-40", 1)] } });
    assert.equal(bad.status, 400);
    const deployed = { ...ws, client_rates: [{ ...cr("1", "PAY", "412-40", 0.2, false, "Deployed"), approved_by: "Forged Name", approved_at: "1999" }] };
    assert.deepEqual((await call("PUT", "/billing/workspace", "superadmin", { baseVersion: 1, workspace: deployed })).json, { version: 2 });
    const read = await call("GET", "/billing/workspace", "admin");
    assert.equal(read.json.workspace.client_rates[0].approved_by, "Person superadmin", "approver is stamped by the server, not the browser");
    assert.equal(read.json.canManage, false);
    assert.equal((await call("GET", "/billing/workspace?since=2", "admin")).json.unchanged, true);
    // an unrelated save keeps the original approver
    const again = await call("PUT", "/billing/workspace", "super_admin", { baseVersion: 2, workspace: { ...deployed, profiles: [vendor("VND", "GMS renamed"), client("PAY", "Gold")] } });
    assert.equal(again.status, 200);
    assert.equal((await call("GET", "/billing/workspace", "admin")).json.workspace.client_rates[0].approved_by, "Person superadmin");
    // moving back to Staging clears the stamp
    await call("PUT", "/billing/workspace", "super_admin", { baseVersion: 3, workspace: ws });
    assert.equal((await call("GET", "/billing/workspace", "admin")).json.workspace.client_rates[0].approved_by, undefined);
  });
});

test("router: upload parse, sheets CRUD and Excel downloads", async () => {
  await withServer(async (call) => {
    const xlsx = buildStyledWorkbook([{ name: "Destinations", columns: [{ header: "Country", width: 10 }, { header: "Network Name", width: 10 }, { header: "MCCMNC", width: 10 }, { header: "Exclusive GW", width: 10 }, { header: "Currency", width: 10 }, { header: "Current Price", width: 10 }, { header: "Target Price Eur", width: 10 }], rows: [[{ v: "Afghanistan" }, { v: "MTN" }, { v: 41240 }, { v: "Textbridge" }, { v: "EUR" }, { v: "0.1500" }, { f: "F5-F5*0.1", v: 0.135 }]] }]);
    const body = { filename: "list.xlsx", data_base64: xlsx.toString("base64") };
    assert.equal((await call("POST", "/billing/parse", "admin", body)).status, 403);
    const parsed = await call("POST", "/billing/parse", "superadmin", body);
    assert.equal(parsed.status, 200);
    const sh = parsed.json.sheets[0];
    assert.deepEqual(sh.mapping, ["country", "network", "mcc_mnc", "gateway", "currency", "price", "target"]);
    assert.equal(sh.rows.length, 1);
    assert.equal((await call("POST", "/billing/parse", "superadmin", { filename: "x.xlsx", data_base64: Buffer.from("junk").toString("base64") })).status, 400);
    const built = C.buildSheetRows(sh.rows, sh.mapping, "EUR");
    assert.equal(built.settings.discount_pct, 10);
    assert.equal((await call("POST", "/billing/sheets", "admin", { name: "Nov", rows: built.rows })).status, 403);
    assert.equal((await call("POST", "/billing/sheets", "superadmin", { name: "", rows: built.rows })).status, 400);
    const created = await call("POST", "/billing/sheets", "super_admin", { name: "Nov", filename: "list.xlsx", settings: built.settings, rows: built.rows });
    assert.equal(created.status, 201);
    const id = created.json.sheet.id;
    const list = await call("GET", "/billing/sheets", "admin");
    assert.equal(list.json.sheets.length, 1);
    assert.equal(list.json.sheets[0].rows, 1);
    assert.equal(list.json.sheets[0].rows !== undefined && list.json.sheets[0].rows.length === undefined, true, "list has only the row count");
    const one = await call("GET", `/billing/sheets/${id}`, "admin");
    assert.equal(one.json.sheet.rows[0].mcc_mnc, "412-40");
    const edited = one.json.sheet.rows.map((r: C.SheetRow) => ({ ...r, price: 0.12 }));
    assert.deepEqual((await call("PUT", `/billing/sheets/${id}`, "superadmin", { baseVersion: 1, rows: edited })).json, { version: 2 });
    assert.equal((await call("PUT", `/billing/sheets/${id}`, "superadmin", { baseVersion: 1, rows: edited })).status, 409);
    assert.equal((await call("GET", `/billing/sheets/${id}`, "admin")).json.sheet.rows[0].price, 0.12);
    // downloads: everyone who can read may download
    const dl = await call("POST", "/billing/export", "admin", { kind: "sheet", sheetId: id, compareWith: "system" });
    assert.equal(dl.status, 200);
    assert.equal(dl.bytes.subarray(0, 2).toString(), "PK");
    assert.deepEqual(readXlsx(dl.bytes).sheets.map((s) => s.name), ["Summary", "Rate Sheet", "Settings"]);
    const second = await call("POST", "/billing/sheets", "superadmin", { name: "Dec", settings: built.settings, rows: built.rows });
    const vs = await call("POST", "/billing/export", "admin", { kind: "sheet", sheetId: id, compareWith: second.json.sheet.id });
    assert.equal(vs.status, 200);
    assert.equal((await call("POST", "/billing/export", "admin", { kind: "matrix" })).bytes.subarray(0, 2).toString(), "PK");
    assert.equal((await call("POST", "/billing/export", "admin", { kind: "nope" })).status, 400);
    assert.equal((await call("POST", "/billing/export", "admin", { kind: "sheet", sheetId: 999 })).status, 404);
    assert.equal((await call("POST", "/billing/export", "member", { kind: "matrix" })).status, 200);
    assert.equal((await call("PUT", "/billing/workspace", "member", { version: 0 })).status, 403);
    assert.equal((await call("DELETE", `/billing/sheets/${id}`, "admin")).status, 403);
    assert.equal((await call("DELETE", `/billing/sheets/${id}`, "superadmin")).status, 200);
    assert.equal((await call("GET", `/billing/sheets/${id}`, "superadmin")).status, 404);
  });
});
