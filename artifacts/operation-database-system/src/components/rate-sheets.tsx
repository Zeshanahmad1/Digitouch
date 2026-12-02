import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { ChangeEvent } from "react";
import { ArrowRight, CheckCircle2, Download, FileSpreadsheet, Plus, RefreshCw, Trash2, Upload } from "lucide-react";
import {
  COLUMN_FIELDS, COMPARE_LABEL, FIELD_LABEL, applyAsClientRates, applyAsVendorCosts, buildSheetRows, columnLetter,
  compareRow, currenciesMissingFx, dtDiff, gatewayUsage, summarise, targetOf, toBase,
} from "@/lib/billing-core";
import type { CompareAgainst, CompareStatus, ColumnField, RateSheet, SheetRow, Workspace } from "@/lib/billing-core";
import { billingApi, downloadExport, saveBlob } from "@/lib/billing-api";
import type { ParsedSheet, SheetMeta } from "@/lib/billing-api";
import {
  Field, Pill, SaveBadge, btnCls, cardCls, inputCls, primaryBtnCls, dangerBtnCls, tdCls, thCls, useAutosave,
} from "./billing-ui";
import type { Notice } from "./billing-ui";

interface Props {
  ws: Workspace;
  mutate: (fn: (w: Workspace) => Workspace) => void;
  canManage: boolean;
  notify: (n: Notice | null) => void;
  flushWorkspace: () => Promise<boolean>;
}

const COMPARE_TONE: Record<CompareStatus, string> = {
  new: "cyan",
  cheaper: "emerald",
  same: "slate",
  higher: "amber",
  invalid: "red",
};

const fmtOpt = (n: number | null, digits = 6): string => (n === null ? "—" : n.toFixed(digits));

function fileToBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const res = String(reader.result ?? "");
      const idx = res.indexOf(",");
      resolve(idx >= 0 ? res.slice(idx + 1) : res);
    };
    reader.onerror = () => reject(new Error("Could not read file."));
    reader.readAsDataURL(file);
  });
}

export default function RateSheets({ ws, mutate, canManage, notify, flushWorkspace }: Props) {
  const [sheets, setSheets] = useState<SheetMeta[]>([]);
  const [activeId, setActiveId] = useState<string>("");
  const [loadingList, setLoadingList] = useState(true);
  const [loadingSheet, setLoadingSheet] = useState(false);
  const [compareWith, setCompareWith] = useState<string>("system");
  const [otherSheet, setOtherSheet] = useState<RateSheet | null>(null);
  const [statusFilter, setStatusFilter] = useState<CompareStatus | "all">("all");
  const [search, setSearch] = useState("");
  const [exporting, setExporting] = useState(false);

  // Upload wizard state
  const [parsed, setParsed] = useState<{ filename: string; tabs: ParsedSheet[] } | null>(null);
  const [parsedTabIdx, setParsedTabIdx] = useState(0);
  const [mapping, setMapping] = useState<ColumnField[]>([]);
  const [sheetName, setSheetName] = useState("");
  const [uploading, setUploading] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  // Apply panel state
  const [createMissingVendors, setCreateMissingVendors] = useState(true);
  const [targetClientId, setTargetClientId] = useState("");
  const [clientSource, setClientSource] = useState<"price" | "target">("price");
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  const loadList = useCallback(async () => {
    setLoadingList(true);
    try {
      const res = await billingApi.sheets();
      setSheets(res.sheets);
      setActiveId((prev) => (prev && res.sheets.some((s) => s.id === prev) ? prev : res.sheets[0]?.id ?? ""));
    } catch (err) {
      notify({ tone: "error", text: err instanceof Error ? err.message : "Could not load rate sheets." });
    } finally {
      setLoadingList(false);
    }
  }, [notify]);

  useEffect(() => { void loadList(); }, [loadList]);

  const reloadRef = useRef<() => void>(() => {});
  const auto = useAutosave<RateSheet>({
    save: (s, baseVersion) => billingApi.saveSheet(s.id, { baseVersion, name: s.name, settings: s.settings, rows: s.rows }),
    onConflict: () => reloadRef.current(),
  });
  const sheet = auto.value;

  const loadSheet = useCallback(async (id: string) => {
    if (!id) return;
    setLoadingSheet(true);
    try {
      const res = await billingApi.getSheet(id);
      auto.adopt(res.sheet);
    } catch (err) {
      notify({ tone: "error", text: err instanceof Error ? err.message : "Could not open rate sheet." });
    } finally {
      setLoadingSheet(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [notify]);

  reloadRef.current = () => { if (activeId) void loadSheet(activeId); };

  useEffect(() => {
    if (activeId) void loadSheet(activeId);
  }, [activeId, loadSheet]);

  useEffect(() => {
    if (!compareWith || compareWith === "system" || compareWith === activeId) {
      setOtherSheet(null);
      return;
    }
    let alive = true;
    billingApi.getSheet(compareWith)
      .then((res) => { if (alive) setOtherSheet(res.sheet); })
      .catch(() => { if (alive) setOtherSheet(null); });
    return () => { alive = false; };
  }, [compareWith, activeId]);

  const onFilePick = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    setUploading(true);
    notify(null);
    try {
      const b64 = await fileToBase64(file);
      const res = await billingApi.parse(file.name, b64);
      setParsed({ filename: res.filename, tabs: res.sheets });
      setParsedTabIdx(0);
      setMapping(res.sheets[0].mapping);
      setSheetName(file.name.replace(/\.(xlsx|xls|csv)$/i, "").slice(0, 80) || "Uploaded Sheet");
    } catch (err) {
      notify({ tone: "error", text: err instanceof Error ? err.message : "Could not parse spreadsheet." });
    } finally {
      setUploading(false);
    }
  };

  const saveImport = async () => {
    if (!parsed) return;
    const tab = parsed.tabs[parsedTabIdx];
    if (!tab) return;
    const name = sheetName.trim() || parsed.filename;
    setUploading(true);
    try {
      const built = buildSheetRows(tab.rows, mapping, ws.settings.base_currency);
      const res = await billingApi.createSheet({
        name,
        filename: parsed.filename,
        settings: built.settings,
        rows: built.rows,
      });
      setParsed(null);
      notify({ tone: "ok", text: `Saved "${res.sheet.name}" (${res.sheet.rows.length} rows${built.skipped ? `, ${built.skipped} blank skipped` : ""}).` });
      await loadList();
      setActiveId(res.sheet.id);
    } catch (err) {
      notify({ tone: "error", text: err instanceof Error ? err.message : "Could not save rate sheet." });
    } finally {
      setUploading(false);
    }
  };

  const deleteSheet = async (id: string) => {
    try {
      await billingApi.deleteSheet(id);
      setConfirmDeleteId(null);
      if (compareWith === id) setCompareWith("system");
      notify({ tone: "warn", text: "Rate sheet deleted." });
      await loadList();
    } catch (err) {
      notify({ tone: "error", text: err instanceof Error ? err.message : "Could not delete rate sheet." });
    }
  };

  const exportSheet = async () => {
    if (!sheet) return;
    setExporting(true);
    try {
      const savedSheet = await auto.flush();
      const savedWs = await flushWorkspace();
      if (!savedSheet || !savedWs) {
        notify({ tone: "error", text: "Save pending changes before exporting." });
        return;
      }
      const res = await downloadExport({ kind: "sheet", sheetId: sheet.id, compareWith });
      saveBlob(res.blob, res.filename);
      notify({ tone: "ok", text: `Downloaded ${res.filename}.` });
    } catch (err) {
      notify({ tone: "error", text: err instanceof Error ? err.message : "Export failed." });
    } finally {
      setExporting(false);
    }
  };

  const base = ws.settings.base_currency;
  const against: CompareAgainst = useMemo(
    () => (otherSheet && compareWith !== "system"
      ? { kind: "sheet", name: otherSheet.name, rows: otherSheet.rows, settings: otherSheet.settings }
      : { kind: "system" }),
    [compareWith, otherSheet],
  );

  const comparisons = useMemo(() => {
    if (!sheet) return [];
    const ctx = { base, settings: sheet.settings, workspace: ws, gatewayMap: ws.settings.gateway_map, against };
    return sheet.rows.map((row) => ({ row, cmp: compareRow(row, ctx) }));
  }, [sheet, base, ws, against]);

  const summary = useMemo(() => summarise(comparisons.map((x) => x.cmp)), [comparisons]);
  const missingFx = useMemo(() => (sheet ? currenciesMissingFx(sheet.rows, sheet.settings, base) : []), [sheet, base]);
  const gateways = useMemo(() => (sheet ? gatewayUsage(sheet.rows, ws.profiles, ws.settings.gateway_map) : []), [sheet, ws.profiles, ws.settings.gateway_map]);
  const vendors = useMemo(() => ws.profiles.filter((p) => p.entity_type === "VENDOR"), [ws.profiles]);
  const clients = useMemo(() => ws.profiles.filter((p) => p.entity_type !== "VENDOR"), [ws.profiles]);

  useEffect(() => {
    if (!targetClientId && clients.length > 0) setTargetClientId(clients[0].carrier_id);
  }, [clients, targetClientId]);

  const visibleRows = useMemo(() => {
    const q = search.trim().toLowerCase();
    return comparisons.filter(({ row, cmp }) => {
      if (statusFilter !== "all" && cmp.status !== statusFilter) return false;
      if (!q) return true;
      return `${row.country} ${row.network} ${row.mcc_mnc} ${row.gateway}`.toLowerCase().includes(q);
    });
  }, [comparisons, statusFilter, search]);

  const pushVendorCosts = () => {
    if (!sheet || !canManage) return;
    const res = applyAsVendorCosts(ws, sheet.rows, {
      base,
      settings: sheet.settings,
      gatewayMap: ws.settings.gateway_map,
      createMissingVendors,
      now: new Date().toISOString(),
    });
    mutate((w) => ({
      ...w,
      profiles: res.db.profiles,
      vendor_rates: res.db.vendor_rates,
      client_rates: res.db.client_rates,
      settings: { ...w.settings, gateway_map: res.gatewayMap },
    }));
    const r = res.report;
    notify({
      tone: r.skipped.length ? "warn" : "ok",
      text: `Vendor ingest: +${r.vendor_rates_added} added, ${r.vendor_rates_updated} updated (${r.vendors_created.length} new vendor(s)), LCR repriced ${r.repriced} route(s), ${r.bypassed} locked bypassed${r.skipped.length ? `, ${r.skipped.length} skipped` : ""}.`,
    });
  };

  const pushClientRates = () => {
    if (!sheet || !canManage || !targetClientId) return;
    const res = applyAsClientRates(ws, sheet.rows, targetClientId, clientSource, {
      base,
      settings: sheet.settings,
      gatewayMap: ws.settings.gateway_map,
      createMissingVendors: false,
      now: new Date().toISOString(),
    });
    mutate((w) => ({ ...w, client_rates: res.db.client_rates }));
    const r = res.report;
    notify({
      tone: r.skipped.length ? "warn" : "ok",
      text: `Client rates (${targetClientId}): +${r.client_rates_added} added, ${r.client_rates_updated} updated in Staging${r.skipped.length ? `, ${r.skipped.length} skipped` : ""}.`,
    });
  };

  const updateRow = (rowId: string, patch: Partial<SheetRow>) => {
    auto.change((s) => ({
      ...s,
      rows: s.rows.map((r) => (r.id === rowId ? { ...r, ...patch } : r)),
    }));
  };

  return (
    <div className="space-y-4">
      <div className={cardCls}>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <FileSpreadsheet size={16} className="text-primary" />
            <span className="text-sm font-black">Saved Rate Sheets</span>
            {loadingList && <RefreshCw size={13} className="animate-spin text-muted-foreground" />}
            {sheets.length > 0 && (
              <select
                className={`${inputCls} w-auto min-w-[220px]`}
                value={activeId}
                onChange={(e) => setActiveId(e.target.value)}
                aria-label="Select rate sheet"
              >
                {sheets.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name} ({s.rows} rows · {s.uploaded_by})
                  </option>
                ))}
              </select>
            )}
            <SaveBadge state={auto.state} error={auto.error} onRetry={auto.retry} />
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {canManage && (
              <>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept=".xlsx,.xls,.csv"
                  className="hidden"
                  onChange={onFilePick}
                />
                <button
                  type="button"
                  className={primaryBtnCls}
                  disabled={uploading}
                  onClick={() => fileInputRef.current?.click()}
                >
                  <Upload size={13} /> {uploading ? "Reading…" : "Upload .xlsx / .csv"}
                </button>
              </>
            )}
            {sheet && (
              <>
                <button type="button" className={btnCls} disabled={exporting} onClick={() => void exportSheet()}>
                  <Download size={13} /> {exporting ? "Exporting…" : "Export Excel"}
                </button>
                {canManage && (
                  confirmDeleteId === sheet.id ? (
                    <span className="inline-flex items-center gap-1.5">
                      <button type="button" className={dangerBtnCls} onClick={() => void deleteSheet(sheet.id)}>Confirm delete</button>
                      <button type="button" className={btnCls} onClick={() => setConfirmDeleteId(null)}>Cancel</button>
                    </span>
                  ) : (
                    <button type="button" className={dangerBtnCls} onClick={() => setConfirmDeleteId(sheet.id)}>
                      <Trash2 size={13} /> Delete
                    </button>
                  )
                )}
              </>
            )}
          </div>
        </div>
      </div>

      {parsed && (
        <div className={`${cardCls} space-y-3 border-primary/40`}>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-black">Import preview: {parsed.filename}</h3>
              <p className="text-xs text-muted-foreground">Map spreadsheet columns to rate sheet fields before saving.</p>
            </div>
            <button type="button" className={btnCls} onClick={() => setParsed(null)}>Cancel</button>
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <Field label="Sheet name">
              <input className={inputCls} value={sheetName} onChange={(e) => setSheetName(e.target.value)} />
            </Field>
            <Field label="Workbook tab">
              <select
                className={inputCls}
                value={parsedTabIdx}
                onChange={(e) => {
                  const idx = Number(e.target.value);
                  setParsedTabIdx(idx);
                  setMapping(parsed.tabs[idx]?.mapping ?? []);
                }}
              >
                {parsed.tabs.map((t, idx) => (
                  <option key={t.name + idx} value={idx}>{t.name} ({t.rows.length} rows)</option>
                ))}
              </select>
            </Field>
            <div className="flex items-end">
              <button type="button" className={primaryBtnCls} disabled={uploading} onClick={() => void saveImport()}>
                <Plus size={13} /> Save rate sheet
              </button>
            </div>
          </div>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 lg:grid-cols-6">
            {(parsed.tabs[parsedTabIdx]?.headers ?? []).map((h, i) => (
              <label key={i} className="space-y-1 rounded-lg border border-border bg-muted/30 p-2 text-xs">
                <span className="block truncate font-mono text-[11px] text-muted-foreground">{columnLetter(i)}: {h || "(blank)"}</span>
                <select
                  className={inputCls}
                  value={mapping[i] ?? "ignore"}
                  onChange={(e) => setMapping((prev) => prev.map((v, idx) => (idx === i ? (e.target.value as ColumnField) : v)))}
                >
                  {COLUMN_FIELDS.map((f) => (
                    <option key={f} value={f}>{FIELD_LABEL[f]}</option>
                  ))}
                </select>
              </label>
            ))}
          </div>
        </div>
      )}

      {loadingSheet && (
        <div className={cardCls}>
          <div className="text-xs text-muted-foreground">Loading rate sheet…</div>
        </div>
      )}

      {!loadingList && !sheet && !parsed && (
        <div className={`${cardCls} py-10 text-center text-xs text-muted-foreground`}>
          No rate sheets uploaded yet. {canManage ? "Upload an .xlsx or .csv supplier price sheet to compare against live routes and apply prices." : ""}
        </div>
      )}

      {sheet && !loadingSheet && (
        <>
          <div className={`${cardCls} space-y-4`}>
            <div className="grid grid-cols-1 gap-3 md:grid-cols-4">
              <Field label={`Compare against (${base})`}>
                <select className={inputCls} value={compareWith} onChange={(e) => setCompareWith(e.target.value)}>
                  <option value="system">Current system routes ({base})</option>
                  {sheets.filter((s) => s.id !== sheet.id).map((s) => (
                    <option key={s.id} value={s.id}>Sheet: {s.name}</option>
                  ))}
                </select>
              </Field>
              <Field label="Target discount (%)">
                <input
                  type="number"
                  step="0.5"
                  min={0}
                  max={100}
                  disabled={!canManage}
                  className={inputCls}
                  value={sheet.settings.discount_pct}
                  onChange={(e) => {
                    const val = Number(e.target.value) || 0;
                    auto.change((s) => ({ ...s, settings: { ...s.settings, discount_pct: Math.max(0, Math.min(100, val)) } }));
                  }}
                />
              </Field>
              <Field label="Filter rows">
                <input className={inputCls} placeholder="Search country, MCC-MNC, gateway…" value={search} onChange={(e) => setSearch(e.target.value)} />
              </Field>
              <Field label="Status filter">
                <select className={inputCls} value={statusFilter} onChange={(e) => setStatusFilter(e.target.value as CompareStatus | "all")}>
                  <option value="all">All ({summary.total})</option>
                  {(Object.keys(COMPARE_LABEL) as CompareStatus[]).map((st) => (
                    <option key={st} value={st}>{COMPARE_LABEL[st]} ({summary.counts[st]})</option>
                  ))}
                </select>
              </Field>
            </div>

            {missingFx.length > 0 && (
              <div className="rounded-lg border border-amber-500/40 bg-amber-500/10 p-3 space-y-2">
                <div className="text-xs font-bold text-amber-800 dark:text-amber-200">
                  Set FX multipliers to convert to {base} (1 unit = ? {base}):
                </div>
                <div className="flex flex-wrap gap-3">
                  {missingFx.map((cur) => (
                    <label key={cur} className="inline-flex items-center gap-2 text-xs">
                      <span className="font-mono font-bold">{cur} → {base}</span>
                      <input
                        type="number"
                        step="0.0001"
                        min={0}
                        disabled={!canManage}
                        className={`${inputCls} w-28 font-mono`}
                        placeholder="0.872"
                        value={sheet.settings.fx[cur] ?? ""}
                        onChange={(e) => {
                          const n = Number(e.target.value);
                          auto.change((s) => ({
                            ...s,
                            settings: {
                              ...s.settings,
                              fx: Number.isFinite(n) && n > 0 ? { ...s.settings.fx, [cur]: n } : Object.fromEntries(Object.entries(s.settings.fx).filter(([k]) => k !== cur)),
                            },
                          }));
                        }}
                      />
                    </label>
                  ))}
                </div>
              </div>
            )}

            <div className="flex flex-wrap gap-2">
              {(Object.keys(COMPARE_LABEL) as CompareStatus[]).map((st) => (
                <Pill key={st} tone={COMPARE_TONE[st]}>{COMPARE_LABEL[st]}: {summary.counts[st]}</Pill>
              ))}
            </div>

            {gateways.length > 0 && (
              <div className="space-y-1.5 border-t border-border pt-3">
                <div className="text-[11px] font-bold uppercase tracking-wide text-muted-foreground">Gateway → Vendor profile mapping</div>
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
                  {gateways.map((g) => (
                    <div key={g.key} className="flex items-center justify-between gap-2 rounded-lg border border-border bg-muted/30 px-2.5 py-1.5 text-xs">
                      <span className="truncate font-semibold">{g.gateway} ({g.rows})</span>
                      <select
                        className={`${inputCls} w-44`}
                        disabled={!canManage}
                        value={ws.settings.gateway_map[g.key] ?? g.vendor_id ?? ""}
                        onChange={(e) => {
                          const vid = e.target.value;
                          mutate((w) => {
                            const nextMap = { ...w.settings.gateway_map };
                            if (vid) nextMap[g.key] = vid;
                            else delete nextMap[g.key];
                            return { ...w, settings: { ...w.settings, gateway_map: nextMap } };
                          });
                        }}
                      >
                        <option value="">Auto / create on apply</option>
                        {vendors.map((v) => (
                          <option key={v.carrier_id} value={v.carrier_id}>{v.carrier_id}</option>
                        ))}
                      </select>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {canManage && (
              <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border pt-3">
                <div className="flex flex-wrap items-center gap-3">
                  <label className="inline-flex items-center gap-1.5 text-xs">
                    <input type="checkbox" checked={createMissingVendors} onChange={(e) => setCreateMissingVendors(e.target.checked)} />
                    Create missing VENDOR profiles
                  </label>
                  <button type="button" className={primaryBtnCls} onClick={pushVendorCosts}>
                    <CheckCircle2 size={13} /> Apply as Vendor Costs (Run LCR)
                  </button>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <select className={`${inputCls} w-44`} value={targetClientId} onChange={(e) => setTargetClientId(e.target.value)}>
                    {clients.length === 0 && <option value="">No clients</option>}
                    {clients.map((c) => (
                      <option key={c.carrier_id} value={c.carrier_id}>{c.carrier_id}</option>
                    ))}
                  </select>
                  <select className={`${inputCls} w-28`} value={clientSource} onChange={(e) => setClientSource(e.target.value as "price" | "target")}>
                    <option value="price">Use price</option>
                    <option value="target">Use target</option>
                  </select>
                  <button type="button" className={btnCls} disabled={!targetClientId} onClick={pushClientRates}>
                    <ArrowRight size={13} /> Apply as Client Rates
                  </button>
                </div>
              </div>
            )}
          </div>

          <div className={`${cardCls} overflow-x-auto p-0`}>
            <table className="min-w-full divide-y divide-border">
              <thead className="bg-muted/50">
                <tr>
                  <th className={thCls}>Country / Network</th>
                  <th className={thCls}>MCC-MNC</th>
                  <th className={thCls}>Gateway</th>
                  <th className={`${thCls} text-right`}>Price</th>
                  <th className={`${thCls} text-right`}>{base} price</th>
                  <th className={`${thCls} text-right`}>Target ({base})</th>
                  <th className={thCls}>Compare</th>
                  <th className={`${thCls} text-right`}>Delta</th>
                  <th className={`${thCls} text-right`}>DT diff</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {visibleRows.length === 0 && (
                  <tr>
                    <td colSpan={9} className="px-3 py-8 text-center text-xs text-muted-foreground">No rows match the current filter.</td>
                  </tr>
                )}
                {visibleRows.slice(0, 500).map(({ row, cmp }) => {
                  const basePrice = toBase(row.price, row.currency, sheet.settings, base);
                  const tgt = targetOf(row, sheet.settings, base);
                  const diffDt = dtDiff(row, sheet.settings, base);
                  return (
                    <tr key={row.id} className="hover:bg-muted/40">
                      <td className={tdCls}>
                        <div className="font-semibold">{row.country || "—"}</div>
                        <div className="text-[11px] text-muted-foreground">{row.network || "—"}</div>
                      </td>
                      <td className={tdCls}>
                        {canManage ? (
                          <input
                            className={`${inputCls} w-24 font-mono`}
                            value={row.mcc_mnc}
                            onChange={(e) => updateRow(row.id, { mcc_mnc: e.target.value })}
                          />
                        ) : (
                          <span className="font-mono">{row.mcc_mnc}</span>
                        )}
                      </td>
                      <td className={tdCls}>{row.gateway || "—"}</td>
                      <td className={`${tdCls} text-right font-mono tabular-nums`}>
                        {row.price !== null ? `${row.price.toFixed(6)} ${row.currency || base}` : row.price_note || "—"}
                      </td>
                      <td className={`${tdCls} text-right font-mono tabular-nums`}>{fmtOpt(basePrice)}</td>
                      <td className={`${tdCls} text-right font-mono tabular-nums`}>{fmtOpt(tgt)}</td>
                      <td className={tdCls}>
                        <Pill tone={COMPARE_TONE[cmp.status]}>{COMPARE_LABEL[cmp.status]}</Pill>
                        {cmp.reason && <div className="mt-0.5 text-[10px] text-muted-foreground">{cmp.reason}</div>}
                        {cmp.reference_source && <div className="mt-0.5 text-[10px] text-muted-foreground">vs {cmp.reference_source}</div>}
                      </td>
                      <td className={`${tdCls} text-right font-mono tabular-nums`}>
                        {cmp.delta !== null ? `${cmp.delta > 0 ? "+" : ""}${cmp.delta.toFixed(6)}${cmp.delta_pct !== null ? ` (${cmp.delta_pct}%)` : ""}` : "—"}
                      </td>
                      <td className={`${tdCls} text-right font-mono tabular-nums`}>
                        {diffDt !== null ? `${diffDt > 0 ? "+" : ""}${diffDt.toFixed(6)}` : "—"}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </>
      )}
    </div>
  );
}
