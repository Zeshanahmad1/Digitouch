/**
 * Rate Sheets tab of Billing & Routing.
 *
 * Upload a destinations list (.xlsx / .csv), check the column mapping, then edit it like a spreadsheet. Prices are converted to
 * the base currency and the target price is calculated automatically (price x (1 - discount)). Every row is compared with your
 * system's vendor rates (or with another saved sheet), and selected rows can be applied as vendor costs (LCR then re-prices the
 * client routes into Staging) or as one client's prices. A styled Excel copy with live formulas can be downloaded at any time.
 * Sheets are saved on the server and reload every time; nothing is hard-coded.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { ChangeEvent } from "react";
import { Download, FileSpreadsheet, Plus, Trash2, Upload, X } from "lucide-react";
import {
  COLUMN_FIELDS, COMPARE_LABEL, FIELD_LABEL, applyAsClientRates, applyAsVendorCosts, buildSheetRows, columnLetter, compareRow, currenciesMissingFx, dtDiff,
  gatewayUsage, normalizeMccMnc, parseDecimal, pickOne, round2, summarise, targetOf, uid,
} from "@/lib/billing-core";
import type { ApplyReport, ColumnField, CompareAgainst, CompareResult, CompareStatus, RateSheet, SheetRow, SheetSettings, Workspace } from "@/lib/billing-core";
import { billingApi, downloadExport, fileToBase64, saveBlob } from "@/lib/billing-api";
import type { ParsedSheet, SheetMeta } from "@/lib/billing-api";
import {
  Field, Pill, SaveBadge, SelectAllBox, SelectionBar, btnCls, cardCls, cellInputCls, checkCls, dangerBtnCls, inputCls, primaryBtnCls, tdCls, thCls, useAutosave, useSelection,
} from "./billing-ui";
import type { Notice, Tone } from "./billing-ui";

const PAGE_SIZE = 50;
const STATUSES: CompareStatus[] = ["cheaper", "same", "higher", "new", "invalid"];
const STATUS_TONE: Record<CompareStatus, Tone> = { cheaper: "emerald", same: "slate", higher: "red", new: "cyan", invalid: "amber" };

interface Props {
  ws: Workspace;
  mutate: (fn: (w: Workspace) => Workspace) => void;
  canManage: boolean;
  notify: (notice: Notice) => void;
  flushWorkspace: () => Promise<boolean>;
}

interface Wizard {
  filename: string;
  sheets: ParsedSheet[];
  index: number;
  mapping: ColumnField[];
  name: string;
}

const fmt = (n: number | null, digits = 6): string => (n === null ? "—" : n.toFixed(digits));
const fmtPct = (n: number | null): string => (n === null ? "—" : `${n > 0 ? "+" : ""}${n.toFixed(2)}%`);

/** Number input that keeps what is being typed and commits on blur / Enter. */
function NumCell({ value, onCommit, label, placeholder, disabled }: { value: number | null; onCommit: (n: number | null) => void; label: string; placeholder?: string; disabled?: boolean }) {
  const [text, setText] = useState(value === null ? "" : String(value));
  const focused = useRef(false);
  useEffect(() => { if (!focused.current) setText(value === null ? "" : String(value)); }, [value]);
  if (disabled) return <span className="block px-1.5 py-1 text-right font-mono text-xs tabular-nums">{value === null ? "" : value}</span>;
  return (
    <input
      className={`${cellInputCls} text-right font-mono tabular-nums`} inputMode="decimal" aria-label={label} placeholder={placeholder} value={text}
      onFocus={() => { focused.current = true; }}
      onChange={(e: ChangeEvent<HTMLInputElement>) => setText(e.target.value)}
      onBlur={() => {
        focused.current = false;
        const t = text.trim();
        if (t === "") { onCommit(null); return; }
        const n = parseDecimal(t.replace(",", "."));
        if (n === null || n < 0) { setText(value === null ? "" : String(value)); return; }
        onCommit(n);
      }}
      onKeyDown={(e) => { if (e.key === "Enter") e.currentTarget.blur(); if (e.key === "Escape") { setText(value === null ? "" : String(value)); e.currentTarget.blur(); } }}
    />
  );
}

function TextCell({ value, onChange, label, disabled, width }: { value: string; onChange: (v: string) => void; label: string; disabled?: boolean; width?: string }) {
  if (disabled) return <span className={`block truncate px-1.5 py-1 text-xs ${width ?? ""}`} title={value}>{value}</span>;
  return <input className={`${cellInputCls} ${width ?? ""}`} aria-label={label} value={value} onChange={(e: ChangeEvent<HTMLInputElement>) => onChange(e.target.value)} />;
}

export default function RateSheets({ ws, mutate, canManage, notify, flushWorkspace }: Props) {
  const base = ws.settings.base_currency;
  const [metas, setMetas] = useState<SheetMeta[]>([]);
  const [listState, setListState] = useState<"loading" | "ready" | "error">("loading");
  const [selectedId, setSelectedId] = useState<string>("");
  const [sheetState, setSheetState] = useState<"idle" | "loading" | "error">("idle");
  const [wizard, setWizard] = useState<Wizard | null>(null);
  const [uploading, setUploading] = useState(false);
  const [importing, setImporting] = useState(false);
  const [compareWith, setCompareWith] = useState<string>("system");
  const [other, setOther] = useState<RateSheet | null>(null);
  const [filter, setFilter] = useState<CompareStatus | "all">("all");
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(0);
  const [createVendors, setCreateVendors] = useState(true);
  const [clientId, setClientId] = useState("");
  const [clientSource, setClientSource] = useState<"price" | "target">("price");
  const [report, setReport] = useState<ApplyReport | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [downloading, setDownloading] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);

  const reloadRef = useRef<() => void>(() => {});
  const auto = useAutosave<RateSheet>({
    save: (s, baseVersion) => billingApi.saveSheet(s.id, baseVersion, { name: s.name, settings: s.settings, rows: s.rows }),
    onConflict: () => reloadRef.current(),
  });
  const sheet = auto.value;

  /* ---------------- loading ---------------- */
  const loadSheet = useCallback(async (id: string) => {
    if (id === "") { auto.adopt(null); setSheetState("idle"); return; }
    setSheetState("loading");
    try {
      const reply = await billingApi.sheet(id);
      auto.adopt(reply.sheet);
      setSheetState("idle");
    } catch (err) {
      auto.adopt(null);
      setSheetState("error");
      notify({ tone: "error", text: err instanceof Error ? err.message : "Could not open the sheet." });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  reloadRef.current = () => { if (selectedId) void loadSheet(selectedId); };

  const loadList = useCallback(async (pick?: string) => {
    try {
      const reply = await billingApi.sheets();
      setMetas(reply.sheets);
      setListState("ready");
      setSelectedId((current) => {
        const wanted = pick ?? current;
        return reply.sheets.some((s) => s.id === wanted) ? wanted : reply.sheets[0]?.id ?? "";
      });
    } catch (err) {
      setListState("error");
      notify({ tone: "error", text: err instanceof Error ? err.message : "Could not load the rate sheets." });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => { void loadList(); }, [loadList]);
  useEffect(() => { setPage(0); setFilter("all"); setSearch(""); setReport(null); setConfirmDelete(false); setCompareWith("system"); void loadSheet(selectedId); }, [selectedId, loadSheet]);

  useEffect(() => {
    if (compareWith === "system") { setOther(null); return; }
    let cancelled = false;
    billingApi.sheet(compareWith).then((r) => { if (!cancelled) setOther(r.sheet); }).catch(() => { if (!cancelled) { setOther(null); setCompareWith("system"); } });
    return () => { cancelled = true; };
  }, [compareWith]);

  /* ---------------- computed ---------------- */
  const rows = sheet ? sheet.rows : [];
  const settings: SheetSettings = sheet ? sheet.settings : { fx: {}, discount_pct: 0 };
  const against: CompareAgainst = compareWith !== "system" && other ? { kind: "sheet", name: other.name, rows: other.rows, settings: other.settings } : { kind: "system" };

  const results: CompareResult[] = useMemo(
    () => rows.map((r) => compareRow(r, { base, settings, workspace: ws, gatewayMap: ws.settings.gateway_map, against })),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [rows, settings, ws, base, against.kind, other],
  );
  const summary = useMemo(() => summarise(results), [results]);
  const view = useMemo(() => {
    const q = search.trim().toLowerCase();
    return rows
      .map((row, i) => ({ row, res: results[i] }))
      .filter(({ row, res }) => (filter === "all" || res.status === filter) && (q === "" || [row.country, row.network, row.mcc_mnc, row.gateway, row.dt_gateway].some((t) => t.toLowerCase().includes(q))));
  }, [rows, results, filter, search]);
  const viewIds = useMemo(() => view.map((v) => v.row.id), [view]);
  const rowIds = useMemo(() => rows.map((r) => r.id), [rows]);
  const selection = useSelection(rowIds);
  const pages = Math.max(1, Math.ceil(view.length / PAGE_SIZE));
  const pageNow = Math.min(page, pages - 1);
  const pageRows = view.slice(pageNow * PAGE_SIZE, pageNow * PAGE_SIZE + PAGE_SIZE);
  const missingFx = useMemo(() => currenciesMissingFx(rows, settings, base), [rows, settings, base]);
  const currencies = useMemo(() => {
    const set = new Set<string>(Object.keys(settings.fx));
    for (const r of rows) { const c = r.currency.trim().toUpperCase(); if (c !== "" && c !== base.toUpperCase()) set.add(c); }
    return [...set].sort();
  }, [rows, settings, base]);
  const gateways = useMemo(() => gatewayUsage(rows, ws.profiles, ws.settings.gateway_map), [rows, ws.profiles, ws.settings.gateway_map]);
  const vendors = useMemo(() => ws.profiles.filter((p) => p.entity_type === "VENDOR"), [ws.profiles]);
  const clients = useMemo(() => ws.profiles.filter((p) => p.entity_type !== "VENDOR"), [ws.profiles]);
  const chosenClient = clientId !== "" && clients.some((c) => c.carrier_id === clientId) ? clientId : clients[0]?.carrier_id ?? "";

  /* ---------------- editing ---------------- */
  const editRow = (id: string, patch: Partial<SheetRow>): void => {
    if (!canManage) return;
    auto.change((s) => ({ ...s, rows: s.rows.map((r) => (r.id === id ? { ...r, ...patch } : r)) }));
  };
  const addRow = (): void => {
    const row: SheetRow = { id: uid("r"), date_inserted: "", country: "", network: "", mcc_mnc: "", gateway: "", currency: base, price: null, price_note: "", target_override: null, exclusivity: "", features: "", remarks: "", dt_price: null, dt_gateway: "" };
    auto.change((s) => ({ ...s, rows: [row, ...s.rows] }));
    setFilter("all"); setSearch(""); setPage(0);
  };
  const deleteRows = (ids: string[]): void => {
    const gone = new Set(ids);
    auto.change((s) => ({ ...s, rows: s.rows.filter((r) => !gone.has(r.id)) }));
    selection.clear();
    notify({ tone: "warn", text: `Deleted ${ids.length} row(s) from the sheet.` });
  };
  const setDiscount = (value: number | null): void => { if (canManage && value !== null && value <= 100) auto.change((s) => ({ ...s, settings: { ...s.settings, discount_pct: round2(value) } })); };
  const setFx = (code: string, value: number | null): void => {
    if (!canManage) return;
    auto.change((s) => {
      const fx = { ...s.settings.fx };
      if (value === null || value <= 0) delete fx[code]; else fx[code] = value;
      return { ...s, settings: { ...s.settings, fx } };
    });
  };
  const setBase = (raw: string): void => {
    const code = raw.trim().toUpperCase();
    if (!canManage || !/^[A-Z]{3}$/.test(code)) return;
    mutate((w) => ({ ...w, settings: { ...w.settings, base_currency: code } }));
  };
  const mapGateway = (key: string, vendorId: string): void => {
    if (!canManage) return;
    mutate((w) => {
      const gateway_map = { ...w.settings.gateway_map };
      if (vendorId === "") delete gateway_map[key]; else gateway_map[key] = vendorId;
      return { ...w, settings: { ...w.settings, gateway_map } };
    });
  };

  /* ---------------- upload wizard ---------------- */
  const onFile = async (event: ChangeEvent<HTMLInputElement>): Promise<void> => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file || !canManage) return;
    if (file.size > 15 * 1024 * 1024) { notify({ tone: "error", text: "The file is larger than 15 MB." }); return; }
    setUploading(true);
    try {
      const reply = await billingApi.parse(file.name, await fileToBase64(file));
      const best = reply.sheets.reduce((a, b, i) => (b.rows.length > reply.sheets[a].rows.length ? i : a), 0);
      setWizard({ filename: file.name, sheets: reply.sheets, index: best, mapping: reply.sheets[best].mapping, name: file.name.replace(/\.[^.]+$/, "") });
      notify({ tone: "ok", text: `Read ${file.name}. Check the column mapping below, then import.` });
    } catch (err) {
      notify({ tone: "error", text: err instanceof Error ? err.message : "The file could not be read." });
    } finally {
      setUploading(false);
    }
  };

  const wizardSheet = wizard ? wizard.sheets[wizard.index] : null;
  const built = useMemo(() => (wizardSheet && wizard ? buildSheetRows(wizardSheet.rows, wizard.mapping, base) : null), [wizardSheet, wizard, base]);
  const builtProblems = useMemo(() => (built ? built.rows.filter((r) => normalizeMccMnc(r.mcc_mnc).valid === false || r.price === null).length : 0), [built]);
  const mappingOk = wizard ? wizard.mapping.includes("mcc_mnc") && wizard.mapping.includes("price") : false;

  const runImport = async (): Promise<void> => {
    if (!wizard || !built || !canManage) return;
    if (built.rows.length === 0) { notify({ tone: "error", text: "No usable rows were found with this mapping." }); return; }
    setImporting(true);
    try {
      const reply = await billingApi.createSheet({ name: wizard.name.trim() || wizard.filename, filename: wizard.filename, settings: built.settings, rows: built.rows });
      setWizard(null);
      await loadList(reply.sheet.id);
      const missing = currenciesMissingFx(built.rows, built.settings, base);
      notify({ tone: missing.length ? "warn" : "ok", text: `Imported ${built.rows.length} rows into "${reply.sheet.name}". Target discount ${built.settings.discount_pct}%${Object.keys(built.settings.fx).length ? `, exchange rates ${Object.entries(built.settings.fx).map(([k, v]) => `${k} ${v}`).join(", ")}` : ""} were read from your formulas.${missing.length ? ` Set the exchange rate for ${missing.join(", ")} below.` : ""}` });
    } catch (err) {
      notify({ tone: "error", text: err instanceof Error ? err.message : "Import failed." });
    } finally {
      setImporting(false);
    }
  };

  /* ---------------- apply to the system ---------------- */
  const selectedRows = (): SheetRow[] => rows.filter((r) => selection.has(r.id));
  const describe = (r: ApplyReport): string => {
    const parts: string[] = [];
    if (r.vendor_rates_added + r.vendor_rates_updated > 0) parts.push(`${r.vendor_rates_added} vendor rate(s) added, ${r.vendor_rates_updated} updated`);
    if (r.vendors_created.length) parts.push(`${r.vendors_created.length} vendor profile(s) created (${r.vendors_created.slice(0, 4).join(", ")}${r.vendors_created.length > 4 ? ", …" : ""})`);
    if (r.client_rates_added + r.client_rates_updated > 0) parts.push(`${r.client_rates_added} client route(s) added, ${r.client_rates_updated} updated`);
    if (r.repriced > 0 || r.bypassed > 0) parts.push(`LCR: ${r.repriced} client route(s) re-priced into Staging, ${r.bypassed} locked route(s) protected`);
    if (r.skipped.length) parts.push(`${r.skipped.length} row(s) skipped`);
    return parts.length ? parts.join(". ") + "." : "Nothing changed.";
  };
  const applyVendor = (): void => {
    if (!canManage || !sheet) return;
    const chosen = selectedRows();
    if (chosen.length === 0) { notify({ tone: "error", text: "Select the rows to apply first." }); return; }
    const out = applyAsVendorCosts(ws, chosen, { base, settings, gatewayMap: ws.settings.gateway_map, createMissingVendors: createVendors, now: new Date().toISOString() });
    mutate((w) => ({ ...w, profiles: out.db.profiles, vendor_rates: out.db.vendor_rates, client_rates: out.db.client_rates, settings: { ...w.settings, gateway_map: out.gatewayMap } }));
    setReport(out.report);
    notify({ tone: out.report.skipped.length ? "warn" : "ok", text: `Applied ${chosen.length - out.report.skipped.length} of ${chosen.length} row(s) as vendor costs in ${base}. ${describe(out.report)} Review and approve the price changes in the Pricing Matrix tab.` });
  };
  const applyClient = (): void => {
    if (!canManage || !sheet) return;
    const chosen = selectedRows();
    if (chosen.length === 0) { notify({ tone: "error", text: "Select the rows to apply first." }); return; }
    if (chosenClient === "") { notify({ tone: "error", text: "Add a client or customer profile first." }); return; }
    const out = applyAsClientRates(ws, chosen, chosenClient, clientSource, { base, settings, gatewayMap: ws.settings.gateway_map, createMissingVendors: false, now: new Date().toISOString() });
    mutate((w) => ({ ...w, client_rates: out.db.client_rates }));
    setReport(out.report);
    notify({ tone: out.report.skipped.length ? "warn" : "ok", text: `Applied ${chosen.length - out.report.skipped.length} of ${chosen.length} row(s) as ${chosenClient} prices (${clientSource === "target" ? "target" : "current"} price, locked, in Staging). ${describe(out.report)}` });
  };

  /* ---------------- sheet actions ---------------- */
  const removeSheet = async (): Promise<void> => {
    if (!sheet || !canManage) return;
    try {
      await billingApi.deleteSheet(sheet.id);
      notify({ tone: "warn", text: `Deleted rate sheet "${sheet.name}".` });
      setConfirmDelete(false);
      await loadList("");
    } catch (err) {
      notify({ tone: "error", text: err instanceof Error ? err.message : "Could not delete the sheet." });
    }
  };

  const download = async (): Promise<void> => {
    if (!sheet) return;
    setDownloading(true);
    try {
      const okSheet = await auto.flush();
      const okWs = await flushWorkspace();
      if (!okSheet || !okWs) { notify({ tone: "error", text: "Your latest changes are not saved yet, so the download was cancelled. Use Retry, then download again." }); return; }
      const file = await downloadExport({ kind: "sheet", sheetId: sheet.id, compareWith });
      saveBlob(file.blob, file.filename);
      notify({ tone: "ok", text: `Downloaded ${file.filename}.` });
    } catch (err) {
      notify({ tone: "error", text: err instanceof Error ? err.message : "Download failed." });
    } finally {
      setDownloading(false);
    }
  };

  /* keep the list's row count and name fresh while editing */
  useEffect(() => {
    if (!sheet) return;
    setMetas((prev) => prev.map((m) => (m.id === sheet.id ? { ...m, name: sheet.name, rows: sheet.rows.length } : m)));
  }, [sheet?.id, sheet?.name, sheet?.rows.length]); // eslint-disable-line react-hooks/exhaustive-deps

  /* ---------------- render ---------------- */
  const uploadInput = (
    <input ref={fileInput} type="file" accept=".xlsx,.xlsm,.csv,.tsv,.txt" className="hidden" aria-label="Upload rate sheet file" onChange={(e) => { void onFile(e); }} />
  );
  const uploadButton = canManage ? (
    <button type="button" className={primaryBtnCls} disabled={uploading} onClick={() => fileInput.current?.click()}>
      <Upload size={14} aria-hidden="true" /> {uploading ? "Reading file…" : "Upload file"}
    </button>
  ) : null;

  if (listState === "loading") return <div className={`${cardCls} text-center text-sm text-muted-foreground`} role="status">Loading rate sheets…</div>;

  return (
    <div className="space-y-4">
      {uploadInput}
      <section className={cardCls} aria-label="Rate sheets">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-sm font-black">Rate sheets</h2>
            <p className="text-xs text-muted-foreground">Upload a destinations list (.xlsx or .csv), edit it, compare it with your system and push it into vendor costs or client prices.</p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {sheet && <SaveBadge state={auto.state} error={auto.error} onRetry={auto.retry} />}
            {metas.length > 0 && (
              <select className={`${inputCls} w-auto max-w-[16rem]`} aria-label="Choose rate sheet" value={selectedId} onChange={(e: ChangeEvent<HTMLSelectElement>) => setSelectedId(e.target.value)}>
                {metas.map((m) => <option key={m.id} value={m.id}>{m.name} ({m.rows} rows)</option>)}
              </select>
            )}
            {uploadButton}
          </div>
        </div>
      </section>

      {wizard && wizardSheet && built && (
        <section className={cardCls} aria-label="Import wizard">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-sm font-black">Import {wizard.filename}</h3>
            <button type="button" className={btnCls} onClick={() => setWizard(null)}><X size={13} aria-hidden="true" /> Cancel</button>
          </div>
          <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-3">
            <Field label="Sheet name"><input className={inputCls} value={wizard.name} onChange={(e: ChangeEvent<HTMLInputElement>) => setWizard({ ...wizard, name: e.target.value })} /></Field>
            {wizard.sheets.length > 1 && (
              <Field label="Workbook tab">
                <select className={inputCls} value={wizard.index} onChange={(e: ChangeEvent<HTMLSelectElement>) => { const i = Number(e.target.value); setWizard({ ...wizard, index: i, mapping: wizard.sheets[i].mapping }); }}>
                  {wizard.sheets.map((s, i) => <option key={s.name} value={i}>{s.name} ({s.rows.length} rows)</option>)}
                </select>
              </Field>
            )}
          </div>
          <div className="-mx-4 mt-3 overflow-x-auto">
            <table className="min-w-full divide-y divide-border text-xs">
              <thead className="bg-muted/50"><tr><th className={thCls}>Column</th><th className={thCls}>Header in file</th><th className={thCls}>First values</th><th className={thCls}>Use as</th></tr></thead>
              <tbody className="divide-y divide-border">
                {wizardSheet.headers.map((h, i) => {
                  const samples = wizardSheet.rows.map((r) => r[i]?.value).filter((v) => v !== null && v !== undefined && String(v).trim() !== "").slice(0, 2).map((v) => String(v)).join(" | ");
                  return (
                    <tr key={i}>
                      <td className={`${tdCls} font-mono`}>{columnLetter(i)}</td>
                      <td className={tdCls}>{h || <span className="text-muted-foreground">(no header)</span>}</td>
                      <td className={`${tdCls} max-w-[18rem] truncate text-muted-foreground`} title={samples}>{samples}</td>
                      <td className={tdCls}>
                        <select className={`${inputCls} w-56`} aria-label={`Use column ${columnLetter(i)} as`} value={wizard.mapping[i] ?? "ignore"}
                          onChange={(e: ChangeEvent<HTMLSelectElement>) => { const mapping = [...wizard.mapping]; mapping[i] = pickOne(COLUMN_FIELDS, e.target.value, "ignore"); setWizard({ ...wizard, mapping }); }}>
                          {COLUMN_FIELDS.map((f) => <option key={f} value={f}>{FIELD_LABEL[f]}</option>)}
                        </select>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <div className="mt-3 flex flex-wrap items-center gap-3 text-xs text-muted-foreground">
            <span>{built.rows.length} rows ready{built.skipped > 0 ? `, ${built.skipped} empty rows skipped` : ""}.</span>
            <span>Discount found in formulas: <b>{built.settings.discount_pct}%</b>.</span>
            <span>Exchange rates found: <b>{Object.keys(built.settings.fx).length ? Object.entries(built.settings.fx).map(([k, v]) => `${k} ${v}`).join(", ") : "none"}</b>.</span>
            <span className={builtProblems ? "text-amber-700 dark:text-amber-300" : "text-emerald-700 dark:text-emerald-300"}>{builtProblems} row(s) will need fixing after import (bad MCC-MNC or no numeric price).</span>
          </div>
          {!mappingOk && <p className="mt-2 text-xs font-semibold text-amber-700 dark:text-amber-300" role="alert">Map one column to "MCC-MNC" and one to "Current price" before importing.</p>}
          <div className="mt-3"><button type="button" className={primaryBtnCls} disabled={!mappingOk || importing} onClick={() => { void runImport(); }}><FileSpreadsheet size={14} aria-hidden="true" /> {importing ? "Importing…" : `Import ${built.rows.length} rows`}</button></div>
        </section>
      )}

      {listState === "ready" && metas.length === 0 && !wizard && (
        <section className={`${cardCls} text-center`}>
          <FileSpreadsheet className="mx-auto mb-2 text-muted-foreground" size={28} aria-hidden="true" />
          <p className="text-sm font-semibold text-foreground">No rate sheets yet</p>
          <p className="mt-1 text-xs text-muted-foreground">{canManage ? "Upload your destinations list to start. Columns are matched automatically and you can fix the mapping before importing." : "The Senior Operations Manager or Cloud Administrator uploads rate sheets."}</p>
          {canManage && <div className="mt-3">{uploadButton}</div>}
        </section>
      )}

      {sheetState === "loading" && <div className={`${cardCls} text-center text-sm text-muted-foreground`} role="status">Opening sheet…</div>}

      {sheet && (
        <>
          <section className={cardCls} aria-label="Sheet settings">
            <div className="flex flex-wrap items-end gap-4">
              <Field label="Sheet name"><input className={`${inputCls} w-56`} value={sheet.name} disabled={!canManage} onChange={(e: ChangeEvent<HTMLInputElement>) => auto.change((s) => ({ ...s, name: e.target.value }))} /></Field>
              <Field label="Base currency"><input className={`${inputCls} w-20 uppercase`} defaultValue={base} key={base} maxLength={3} disabled={!canManage} aria-label="Base currency" onBlur={(e) => setBase(e.target.value)} /></Field>
              <Field label="Target discount %"><div className="w-24"><NumCell value={settings.discount_pct} onCommit={setDiscount} label="Target discount percent" disabled={!canManage} /></div></Field>
              {currencies.map((c) => (
                <Field key={c} label={`1 ${c} = ? ${base}`}><div className={`w-28 rounded-md ${settings.fx[c] === undefined ? "ring-1 ring-amber-500" : ""}`}><NumCell value={settings.fx[c] ?? null} onCommit={(n) => setFx(c, n)} label={`Exchange rate ${c} to ${base}`} placeholder="rate" disabled={!canManage} /></div></Field>
              ))}
              <Field label="Compare with">
                <select className={`${inputCls} w-auto`} aria-label="Compare with" value={compareWith} onChange={(e: ChangeEvent<HTMLSelectElement>) => setCompareWith(e.target.value)}>
                  <option value="system">Our vendor rates (system)</option>
                  {metas.filter((m) => m.id !== sheet.id).map((m) => <option key={m.id} value={m.id}>Sheet: {m.name}</option>)}
                </select>
              </Field>
              <div className="flex gap-2">
                <button type="button" className={btnCls} disabled={downloading} onClick={() => { void download(); }}><Download size={13} aria-hidden="true" /> {downloading ? "Preparing…" : "Download Excel"}</button>
                {canManage && !confirmDelete && <button type="button" className={dangerBtnCls} onClick={() => setConfirmDelete(true)}><Trash2 size={13} aria-hidden="true" /> Delete sheet</button>}
                {canManage && confirmDelete && (<><button type="button" className={dangerBtnCls} onClick={() => { void removeSheet(); }}>Yes, delete this sheet</button><button type="button" className={btnCls} onClick={() => setConfirmDelete(false)}>Cancel</button></>)}
              </div>
            </div>
            {missingFx.length > 0 && <p className="mt-2 text-xs font-semibold text-amber-700 dark:text-amber-300" role="alert">No exchange rate for {missingFx.join(", ")}: those rows cannot be converted to {base} until you enter it above.</p>}
            <p className="mt-2 text-[11px] text-muted-foreground">Target price = price in {base} x (1 - discount). Type a value in the Target column to override a single row; clear it to go back to automatic. Uploaded by {sheet.uploaded_by || "unknown"}{sheet.filename ? ` from ${sheet.filename}` : ""}.</p>
          </section>

          <section className="grid grid-cols-2 gap-3 sm:grid-cols-6" aria-label="Comparison summary">
            <button type="button" onClick={() => { setFilter("all"); setPage(0); }} aria-pressed={filter === "all"} className={`rounded-xl border px-4 py-3 text-left ${filter === "all" ? "border-primary bg-primary/10" : "border-border bg-card"}`}>
              <div className="text-[11px] font-bold uppercase tracking-wide text-muted-foreground">All rows</div><div className="mt-1 text-2xl font-black">{summary.total}</div>
            </button>
            {STATUSES.map((s) => (
              <button key={s} type="button" onClick={() => { setFilter(s); setPage(0); }} aria-pressed={filter === s} className={`rounded-xl border px-4 py-3 text-left ${filter === s ? "border-primary bg-primary/10" : "border-border bg-card"}`}>
                <div className="text-[11px] font-bold uppercase tracking-wide text-muted-foreground">{COMPARE_LABEL[s]}</div><div className="mt-1 text-2xl font-black">{summary.counts[s]}</div>
              </button>
            ))}
          </section>

          {canManage && (
            <section className={cardCls} aria-label="Apply to the system">
              <h3 className="text-sm font-black">Apply selected rows</h3>
              <p className="mb-3 text-xs text-muted-foreground">Select rows in the table first. Vendor costs go through the LCR daemon: unlocked client routes are re-priced into Staging and still need Approve &amp; Deploy.</p>
              <div className="flex flex-wrap items-end gap-6">
                <div className="flex flex-wrap items-center gap-3">
                  <button type="button" className={primaryBtnCls} disabled={selection.count === 0} onClick={applyVendor}>Use as vendor costs ({selection.count})</button>
                  <label className="flex items-center gap-1.5 text-xs text-muted-foreground"><input type="checkbox" className={checkCls} checked={createVendors} onChange={(e) => setCreateVendors(e.target.checked)} /> Create missing vendor profiles</label>
                </div>
                <div className="flex flex-wrap items-end gap-3">
                  <Field label="Client / customer">
                    <select className={`${inputCls} w-52`} aria-label="Client for prices" value={chosenClient} disabled={clients.length === 0} onChange={(e: ChangeEvent<HTMLSelectElement>) => setClientId(e.target.value)}>
                      {clients.length === 0 && <option value="">No clients yet</option>}
                      {clients.map((c) => <option key={c.carrier_id} value={c.carrier_id}>{c.company_name}</option>)}
                    </select>
                  </Field>
                  <Field label="Price to use">
                    <select className={`${inputCls} w-36`} aria-label="Price to use" value={clientSource} onChange={(e: ChangeEvent<HTMLSelectElement>) => setClientSource(e.target.value === "target" ? "target" : "price")}>
                      <option value="price">Current price</option><option value="target">Target price</option>
                    </select>
                  </Field>
                  <button type="button" className={btnCls} disabled={selection.count === 0 || clients.length === 0} onClick={applyClient}>Use as client prices ({selection.count})</button>
                </div>
              </div>
              {report && report.skipped.length > 0 && (
                <details className="mt-3 text-xs text-amber-700 dark:text-amber-200">
                  <summary className="cursor-pointer font-semibold">{report.skipped.length} row(s) were skipped</summary>
                  <ul className="mt-1 max-h-40 list-disc space-y-0.5 overflow-auto pl-5">{report.skipped.slice(0, 50).map((s, i) => <li key={`${s.id}-${i}`}>{s.label}: {s.reason}</li>)}</ul>
                </details>
              )}
              <details className="mt-3 text-xs text-muted-foreground">
                <summary className="cursor-pointer font-semibold">Gateway to vendor mapping ({gateways.length} gateways)</summary>
                <div className="mt-2 grid max-h-56 grid-cols-1 gap-2 overflow-auto sm:grid-cols-2 lg:grid-cols-3">
                  {gateways.map((g) => (
                    <label key={g.key} className="flex items-center justify-between gap-2 rounded border border-border px-2 py-1">
                      <span className="truncate" title={g.gateway}>{g.gateway} <span className="text-muted-foreground">({g.rows})</span></span>
                      <select className={`${inputCls} w-40`} aria-label={`Vendor for ${g.gateway}`} value={ws.settings.gateway_map[g.key] ?? ""} onChange={(e: ChangeEvent<HTMLSelectElement>) => mapGateway(g.key, e.target.value)}>
                        <option value="">{g.vendor_id ? `Auto: ${g.vendor_id}` : "No vendor (create on apply)"}</option>
                        {vendors.map((v) => <option key={v.carrier_id} value={v.carrier_id}>{v.company_name}</option>)}
                      </select>
                    </label>
                  ))}
                </div>
              </details>
            </section>
          )}

          <div className="flex flex-wrap items-center gap-3">
            <input className={`${inputCls} w-64`} placeholder="Search country, network, MCC-MNC, gateway" aria-label="Search rows" value={search} onChange={(e: ChangeEvent<HTMLInputElement>) => { setSearch(e.target.value); setPage(0); }} />
            {canManage && <button type="button" className={btnCls} onClick={addRow}><Plus size={13} aria-hidden="true" /> Add row</button>}
            <span className="text-xs text-muted-foreground">{view.length} of {rows.length} rows{filter !== "all" ? ` · ${COMPARE_LABEL[filter]}` : ""}</span>
          </div>

          {canManage && <SelectionBar selection={selection} ids={viewIds} noun="row(s) in this view" canDelete={canManage} onDelete={(ids) => deleteRows(ids)} upload={uploadButton} />}

          <section className={`${cardCls} overflow-x-auto p-0`} aria-label="Rate sheet rows">
            <table className="min-w-[2100px] divide-y divide-border">
              <thead className="bg-muted/50">
                <tr>
                  {canManage && <th className={`${thCls} w-10`}><SelectAllBox ids={viewIds} selection={selection} label="Select all rows in this view" /></th>}
                  <th className={thCls}>Country</th><th className={thCls}>Network</th><th className={thCls}>MCC-MNC</th><th className={thCls}>Gateway</th><th className={thCls}>Cur</th>
                  <th className={`${thCls} text-right`}>Price</th><th className={`${thCls} text-right`}>Price ({base})</th><th className={`${thCls} text-right`}>Target ({base})</th>
                  <th className={`${thCls} text-right`}>DT price</th><th className={`${thCls} text-right`}>Price − DT</th><th className={thCls}>DT gateway</th>
                  <th className={thCls}>Exclusive</th><th className={thCls}>Features</th><th className={thCls}>Remarks</th>
                  <th className={`${thCls} text-right`}>Compared with</th><th className={`${thCls} text-right`}>Difference</th><th className={thCls}>Status</th>
                  <th className={`${thCls} text-right`}>Lowest client rate</th><th className={`${thCls} text-right`}>Margin</th>
                  {canManage && <th className={thCls} />}
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {pageRows.length === 0 && <tr><td colSpan={canManage ? 20 : 18} className="px-3 py-8 text-center text-sm text-muted-foreground">{rows.length === 0 ? "This sheet has no rows. Add one, or upload another file." : "No rows match this filter."}</td></tr>}
                {pageRows.map(({ row, res }) => {
                  const mccOk = normalizeMccMnc(row.mcc_mnc).valid;
                  const target = targetOf(row, settings, base);
                  const diffDt = dtDiff(row, settings, base);
                  return (
                    <tr key={row.id} className={selection.has(row.id) ? "bg-primary/5" : "hover:bg-muted/50"}>
                      {canManage && <td className={tdCls}><input type="checkbox" className={checkCls} aria-label={`Select row ${row.country} ${row.network} ${row.mcc_mnc}`} checked={selection.has(row.id)} onChange={() => selection.toggle(row.id)} /></td>}
                      <td className="px-1 py-1"><TextCell width="w-28" value={row.country} label={`Country ${row.id}`} disabled={!canManage} onChange={(v) => editRow(row.id, { country: v })} /></td>
                      <td className="px-1 py-1"><TextCell width="w-36" value={row.network} label={`Network ${row.id}`} disabled={!canManage} onChange={(v) => editRow(row.id, { network: v })} /></td>
                      <td className="px-1 py-1"><div className={mccOk ? "" : "rounded ring-1 ring-amber-500"} title={mccOk ? "" : res.reason}><TextCell width="w-24" value={row.mcc_mnc} label={`MCC-MNC ${row.id}`} disabled={!canManage} onChange={(v) => editRow(row.id, { mcc_mnc: v })} /></div></td>
                      <td className="px-1 py-1"><TextCell width="w-28" value={row.gateway} label={`Gateway ${row.id}`} disabled={!canManage} onChange={(v) => editRow(row.id, { gateway: v })} /></td>
                      <td className="px-1 py-1"><TextCell width="w-14" value={row.currency} label={`Currency ${row.id}`} disabled={!canManage} onChange={(v) => editRow(row.id, { currency: v.toUpperCase().slice(0, 8) })} /></td>
                      <td className="px-1 py-1" title={row.price === null && row.price_note ? `File had: ${row.price_note}` : ""}><div className={row.price === null ? "rounded ring-1 ring-amber-500" : ""}><NumCell value={row.price} label={`Price ${row.id}`} disabled={!canManage} onCommit={(n) => editRow(row.id, { price: n, price_note: n === null ? row.price_note : "" })} /></div></td>
                      <td className={`${tdCls} text-right font-mono text-xs tabular-nums`}>{fmt(res.price_base)}</td>
                      <td className="px-1 py-1">
                        {canManage
                          ? <NumCell value={row.target_override} label={`Target ${row.id}`} placeholder={target === null ? "" : fmt(target)} onCommit={(n) => editRow(row.id, { target_override: n })} />
                          : <span className="block px-1.5 py-1 text-right font-mono text-xs tabular-nums">{fmt(target)}{row.target_override !== null ? "*" : ""}</span>}
                      </td>
                      <td className="px-1 py-1"><NumCell value={row.dt_price} label={`DT price ${row.id}`} disabled={!canManage} onCommit={(n) => editRow(row.id, { dt_price: n })} /></td>
                      <td className={`${tdCls} text-right font-mono text-xs tabular-nums ${diffDt !== null && diffDt < 0 ? "text-emerald-700 dark:text-emerald-300" : diffDt !== null && diffDt > 0 ? "text-red-700 dark:text-red-300" : ""}`}>{fmt(diffDt)}</td>
                      <td className="px-1 py-1"><TextCell width="w-24" value={row.dt_gateway} label={`DT gateway ${row.id}`} disabled={!canManage} onChange={(v) => editRow(row.id, { dt_gateway: v })} /></td>
                      <td className="px-1 py-1"><TextCell width="w-28" value={row.exclusivity} label={`Exclusive ${row.id}`} disabled={!canManage} onChange={(v) => editRow(row.id, { exclusivity: v })} /></td>
                      <td className="px-1 py-1"><TextCell width="w-56" value={row.features} label={`Features ${row.id}`} disabled={!canManage} onChange={(v) => editRow(row.id, { features: v })} /></td>
                      <td className="px-1 py-1"><TextCell width="w-44" value={row.remarks} label={`Remarks ${row.id}`} disabled={!canManage} onChange={(v) => editRow(row.id, { remarks: v })} /></td>
                      <td className={`${tdCls} text-right font-mono text-xs tabular-nums`} title={res.reference_source}>{fmt(res.reference)}</td>
                      <td className={`${tdCls} text-right font-mono text-xs tabular-nums ${res.delta !== null && res.delta < 0 ? "text-emerald-700 dark:text-emerald-300" : res.delta !== null && res.delta > 0 ? "text-red-700 dark:text-red-300" : ""}`}>{res.delta === null ? "—" : `${fmt(res.delta)} (${fmtPct(res.delta_pct)})`}</td>
                      <td className={tdCls}><span title={res.reason || res.reference_source}><Pill tone={STATUS_TONE[res.status]}>{COMPARE_LABEL[res.status]}</Pill></span>{res.status === "invalid" && <div className="mt-0.5 max-w-[11rem] text-[10px] text-amber-700 dark:text-amber-300">{res.reason}</div>}</td>
                      <td className={`${tdCls} text-right font-mono text-xs tabular-nums`}>{fmt(res.client_min)}</td>
                      <td className={`${tdCls} text-right font-mono text-xs tabular-nums ${res.margin_pct !== null && res.margin_pct < 0 ? "text-red-700 dark:text-red-300" : "text-emerald-700 dark:text-emerald-300"}`}>{res.margin_pct === null ? "—" : fmtPct(res.margin_pct)}</td>
                      {canManage && <td className={tdCls}><button type="button" className="rounded p-1 text-muted-foreground hover:bg-destructive/10 hover:text-destructive" aria-label={`Delete row ${row.country} ${row.network} ${row.mcc_mnc}`} onClick={() => deleteRows([row.id])}><Trash2 size={13} aria-hidden="true" /></button></td>}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </section>

          {pages > 1 && (
            <div className="flex items-center justify-center gap-3 text-xs text-muted-foreground">
              <button type="button" className={btnCls} disabled={pageNow === 0} onClick={() => setPage(pageNow - 1)}>Previous</button>
              <span>Page {pageNow + 1} of {pages}</span>
              <button type="button" className={btnCls} disabled={pageNow >= pages - 1} onClick={() => setPage(pageNow + 1)}>Next</button>
            </div>
          )}
        </>
      )}
    </div>
  );
}
