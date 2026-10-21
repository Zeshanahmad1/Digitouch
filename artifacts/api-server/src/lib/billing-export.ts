/**
 * Excel downloads for Billing & Routing.
 *
 *  - rateSheetWorkbook: Summary + Rate Sheet (with live formulas for price in base currency, target, differences and
 *    margin) + Settings (base currency, discount and exchange rates as blue input cells the formulas read from).
 *  - matrixWorkbook: Client Rates, Vendor Rates and Profiles of the pricing matrix.
 * Everything is built from the stored data, so a download always matches what is saved.
 */
import { COMPARE_LABEL, bestRoute, compareRow, dtDiff, normalizeMccMnc, targetOf } from "./billing-core";
import type { CompareAgainst, CompareResult, CompareStatus, RateSheet, Workspace } from "./billing-core";
import { buildStyledWorkbook } from "./xlsx-write";
import type { StyleName, XCell, XSheet } from "./xlsx-write";

const STATUS_STYLE: Record<CompareStatus, StyleName> = { cheaper: "good", same: "muted", higher: "bad", new: "info", invalid: "warn" };
const FX_ROWS = 10;

export interface RateSheetExportInput {
  sheet: RateSheet;
  workspace: Workspace;
  against: CompareAgainst;
  generatedAt: string;
  by: string;
}

const num = (v: number | null): number | null => (v === null || !Number.isFinite(v) ? null : v);

export function rateSheetWorkbook(input: RateSheetExportInput): Buffer {
  const { sheet, workspace, against } = input;
  const base = workspace.settings.base_currency;
  const ctx = { base, settings: sheet.settings, workspace, gatewayMap: workspace.settings.gateway_map, against };
  const results: CompareResult[] = sheet.rows.map((r) => compareRow(r, ctx));
  const compareLabel = against.kind === "system" ? "your system's vendor rates" : `sheet "${against.name}"`;

  /* ---- Rate Sheet ---- */
  const headerRow = 5; // 3 preamble lines + 1 spacer + header
  const first = headerRow + 1;
  const last = headerRow + sheet.rows.length;
  const tableRows: XCell[][] = sheet.rows.map((row, i) => {
    const r = first + i;
    const res = results[i];
    const priceBase = res.price_base;
    const target = targetOf(row, sheet.settings, base);
    const diffDt = dtDiff(row, sheet.settings, base);
    const ref = res.reference;
    const delta = priceBase !== null && ref !== null ? priceBase - ref : null;
    const deltaPct = delta !== null && ref !== null && ref !== 0 ? delta / ref : null;
    const margin = res.client_min !== null && priceBase !== null && priceBase !== 0 ? (res.client_min - priceBase) / priceBase : null;
    const mcc = normalizeMccMnc(row.mcc_mnc);
    return [
      { v: row.date_inserted, s: "text" },
      { v: row.country, s: "text" },
      { v: row.network, s: "text" },
      { v: mcc.valid ? mcc.value : row.mcc_mnc, s: mcc.valid ? "center" : "warn" },
      { v: row.gateway, s: "text" },
      { v: row.currency, s: "center" },
      { v: row.price, s: row.price !== null ? "inRate" : "warn" },
      { f: `IF(NOT(ISNUMBER(G${r})),"",IF(OR(F${r}="",UPPER(F${r})=Settings!$B$4),G${r},IFERROR(G${r}*INDEX(Settings!$B$7:$B$${6 + FX_ROWS},MATCH(UPPER(F${r}),Settings!$A$7:$A$${6 + FX_ROWS},0)),"")))`, v: num(priceBase) ?? "", s: "rate" },
      { v: row.target_override, s: "inRate" },
      { f: `IF(I${r}<>"",I${r},IF(H${r}="","",H${r}*(1-Settings!$B$5)))`, v: num(target) ?? "", s: "rate" },
      { v: row.dt_price, s: "inRate" },
      { f: `IF(OR(H${r}="",K${r}=""),"",H${r}-K${r})`, v: num(diffDt) ?? "", s: "rate" },
      { v: row.dt_gateway, s: "text" },
      { v: row.exclusivity, s: "text" },
      { v: row.features, s: "wrap" },
      { v: row.remarks, s: "wrap" },
      { v: ref, s: "rate" },
      { f: `IF(OR(H${r}="",Q${r}=""),"",H${r}-Q${r})`, v: num(delta) ?? "", s: "rate" },
      { f: `IF(OR(H${r}="",Q${r}=""),"",IF(Q${r}=0,"",(H${r}-Q${r})/Q${r}))`, v: num(deltaPct) ?? "", s: "pct" },
      { v: COMPARE_LABEL[res.status], s: STATUS_STYLE[res.status] },
      { v: res.reference_source, s: "text" },
      { v: res.client_min, s: "rate" },
      { f: `IF(OR(H${r}="",V${r}=""),"",IF(H${r}=0,"",(V${r}-H${r})/H${r}))`, v: num(margin) ?? "", s: "pct" },
      { v: res.status === "invalid" ? res.reason : "", s: res.status === "invalid" ? "warn" : "text" },
    ];
  });
  const rateSheet: XSheet = {
    name: "Rate Sheet",
    tabColor: "FF1E293B",
    preamble: [
      [`Rate sheet: ${sheet.name}`, "title"],
      [`Source file ${sheet.filename || "(manual)"} · compared with ${compareLabel} · prepared ${input.generatedAt} by ${input.by}`, "subtitle"],
      ["Blue cells are inputs. Black cells are live formulas that read the Settings sheet. Status, compared-with and client-rate columns are a snapshot taken at download time.", "note"],
    ],
    columns: [
      { header: "Date inserted", width: 12 }, { header: "Country", width: 18 }, { header: "Network", width: 24 }, { header: "MCC-MNC", width: 11 },
      { header: "Gateway", width: 16 }, { header: "Cur", width: 6 }, { header: "Current price", width: 12 }, { header: `Price in ${base}`, width: 12 },
      { header: "Target override", width: 12 }, { header: `Target price ${base}`, width: 13 }, { header: "DT price", width: 11 }, { header: "Price minus DT", width: 12 },
      { header: "DT gateway", width: 12 }, { header: "Exclusive / preferred", width: 18 }, { header: "Features", width: 36 }, { header: "Remarks", width: 30 },
      { header: "Compared with", width: 13 }, { header: "Difference", width: 12 }, { header: "Difference %", width: 12 }, { header: "Status", width: 15 },
      { header: "Reference source", width: 24 }, { header: "Lowest client rate", width: 13 }, { header: "Margin at this price", width: 13 }, { header: "Needs fixing", width: 30 },
    ],
    rows: tableRows,
    freezeCols: 4,
    autoFilter: true,
  };

  /* ---- Summary (live COUNTIFs on the status column) ---- */
  const range = `'Rate Sheet'!$T$${first}:$T$${Math.max(last, first)}`;
  const counts: Record<CompareStatus, number> = { new: 0, cheaper: 0, same: 0, higher: 0, invalid: 0 };
  for (const r of results) counts[r.status] += 1;
  const line = (label: string, status: CompareStatus | null, style: StyleName): XCell[] => [
    { v: label, s: "label" },
    status === null
      ? { f: `COUNTA(${range})`, v: results.length, s: "int" }
      : { f: `COUNTIF(${range},"${COMPARE_LABEL[status]}")`, v: counts[status], s: style },
  ];
  const summary: XSheet = {
    name: "Summary",
    tabColor: "FF0EA5E9",
    preamble: [
      [`Rate sheet summary: ${sheet.name}`, "title"],
      [`Compared with ${compareLabel} · base currency ${base} · target discount ${sheet.settings.discount_pct}%`, "subtitle"],
    ],
    columns: [{ header: "Measure", width: 34 }, { header: "Rows", width: 12 }],
    rows: [
      line("Total destinations", null, "int"),
      line("Cheaper than reference", "cheaper", "good"),
      line("Same as reference", "same", "muted"),
      line("Higher than reference", "higher", "bad"),
      line("New destinations (no reference)", "new", "info"),
      line("Rows that need fixing", "invalid", "warn"),
    ],
  };

  /* ---- Settings (blue inputs the formulas read) ---- */
  const fxEntries = Object.entries(sheet.settings.fx).slice(0, FX_ROWS);
  const fxRows: XCell[][] = [];
  for (let i = 0; i < FX_ROWS; i++) {
    const e = fxEntries[i];
    fxRows.push([{ v: e ? e[0] : null, s: "inText" }, { v: e ? e[1] : null, s: "inRate" }, { v: i === 0 ? `How many ${base} one unit of that currency is worth` : null, s: "note" }]);
  }
  const settings: XSheet = {
    name: "Settings",
    tabColor: "FFF59E0B",
    // exactly one preamble line: the header is row 3, so Base currency is B4, Target discount B5 and the exchange rates A7:B16
    preamble: [["Settings used by the formulas in Rate Sheet", "title"]],
    columns: [{ header: "Setting / currency", width: 26 }, { header: "Value", width: 16 }, { header: "Note", width: 52 }],
    rows: [
      [{ v: "Base currency", s: "label" }, { v: base, s: "inText" }, { v: "Change a blue cell and every price, target and margin recalculates", s: "note" }],
      [{ v: "Target discount", s: "label" }, { v: sheet.settings.discount_pct / 100, s: "inPct" }, { v: "Automatic target = price in base currency x (1 - discount)", s: "note" }],
      [{ v: "Exchange rates", s: "label" }, { v: null, s: "label" }, { v: "One currency per row (up to 10)", s: "note" }],
      ...fxRows,
    ],
  };
  return buildStyledWorkbook([summary, rateSheet, settings]);
}

/* ------------------------------------------------------------------ */

export function matrixWorkbook(ws: Workspace, generatedAt: string, by: string): Buffer {
  const nameOf = (id: string): string => ws.profiles.find((p) => p.carrier_id === id)?.company_name ?? id;
  const base = ws.settings.base_currency;
  const approval = (s: string): StyleName => (s === "Deployed" ? "good" : "warn");

  const clientRows: XCell[][] = ws.client_rates.map((c, i) => {
    const r = 5 + i;
    const best = bestRoute(ws, c.mcc_mnc);
    const cost = best ? best.route_cost : null;
    const margin = cost !== null && cost !== 0 ? (c.custom_rate - cost) / cost : null;
    const tier = ws.profiles.find((p) => p.carrier_id === c.client_id)?.traffic_tier ?? "";
    return [
      { v: c.client_id, s: "text" }, { v: nameOf(c.client_id), s: "text" }, { v: tier, s: "center" }, { v: c.mcc_mnc, s: "center" },
      { v: best ? best.vendor_id : "No active vendor", s: best ? "text" : "warn" }, { v: cost, s: "rate" }, { v: c.custom_rate, s: "inRate" },
      { f: `IF(OR(F${r}="",F${r}=0),"",(G${r}-F${r})/F${r})`, v: margin ?? "", s: "pct" },
      { v: c.manual_override_lock ? "Locked override" : "Automatic", s: c.manual_override_lock ? "info" : "muted" },
      { v: c.approval_status, s: approval(c.approval_status) },
    ];
  });
  const clients: XSheet = {
    name: "Client Rates", tabColor: "FF1E293B",
    preamble: [["Client pricing matrix", "title"], [`Prices in ${base} · prepared ${generatedAt} by ${by}`, "subtitle"]],
    columns: [{ header: "Client ID", width: 22 }, { header: "Company", width: 28 }, { header: "Tier", width: 10 }, { header: "MCC-MNC", width: 11 }, { header: "Cheapest active vendor", width: 24 },
      { header: "Vendor cost", width: 12 }, { header: "Client rate", width: 12 }, { header: "Margin", width: 10 }, { header: "Mode", width: 16 }, { header: "Approval", width: 12 }],
    rows: clientRows, freezeCols: 2, autoFilter: true,
  };

  const vendorRows: XCell[][] = ws.vendor_rates.map((v) => {
    const best = bestRoute(ws, v.mcc_mnc);
    const vendor = ws.profiles.find((p) => p.carrier_id === v.vendor_id);
    return [
      { v: v.vendor_id, s: "text" }, { v: nameOf(v.vendor_id), s: "text" }, { v: vendor?.status ?? "", s: vendor?.status === "Active" ? "good" : "warn" },
      { v: v.mcc_mnc, s: "center" }, { v: v.route_cost, s: "inRate" }, { v: v.ingest_type, s: "center" },
      { v: best && best.vendor_id === v.vendor_id ? "Cheapest" : "", s: best && best.vendor_id === v.vendor_id ? "good" : "text" }, { v: v.updated_at, s: "text" },
    ];
  });
  const vendors: XSheet = {
    name: "Vendor Rates", tabColor: "FF0EA5E9",
    preamble: [["Vendor wholesale costs", "title"], [`Costs in ${base}`, "subtitle"]],
    columns: [{ header: "Vendor ID", width: 24 }, { header: "Company", width: 28 }, { header: "Vendor status", width: 13 }, { header: "MCC-MNC", width: 11 }, { header: "Route cost", width: 12 },
      { header: "Ingest type", width: 18 }, { header: "Cheapest active", width: 14 }, { header: "Updated", width: 26 }],
    rows: vendorRows, freezeCols: 2, autoFilter: true,
  };

  const profileRows: XCell[][] = ws.profiles.map((p) => [
    { v: p.carrier_id, s: "text" }, { v: p.company_name, s: "text" }, { v: p.entity_type, s: "center" }, { v: p.region, s: "center" }, { v: p.protocol_preference, s: "center" },
    { v: p.wallet_balance, s: "money" }, { v: p.traffic_tier, s: "center" }, { v: p.status, s: p.status === "Active" ? "good" : p.status === "Staging" ? "warn" : "bad" },
  ]);
  const profiles: XSheet = {
    name: "Profiles", tabColor: "FF22C55E",
    preamble: [["Carrier profiles", "title"], ["Customers, vendors and clients", "subtitle"]],
    columns: [{ header: "Carrier ID", width: 24 }, { header: "Company", width: 30 }, { header: "Type", width: 12 }, { header: "Region", width: 10 }, { header: "Protocol", width: 12 },
      { header: "Wallet balance", width: 16 }, { header: "Tier", width: 10 }, { header: "Status", width: 12 }],
    rows: profileRows, freezeCols: 2, autoFilter: true,
  };
  return buildStyledWorkbook([clients, vendors, profiles]);
}

