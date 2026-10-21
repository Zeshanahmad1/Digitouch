/**
 * Styled .xlsx writer (no third-party package; zip comes from office-export.ts).
 *
 * Compared with office-export's buildXlsx this one adds: numbers, formulas with cached results, number formats, status
 * colours, blue input cells, frozen header + columns, auto-filter, tab colours and landscape fit-to-width printing.
 * Cells with a formula carry both the formula and a cached value, so previewers that never recalculate still show numbers,
 * and the workbook is flagged to recalculate fully when Excel opens it.
 */
import { zip } from "./office-export";

export type StyleName =
  | "text" | "wrap" | "center" | "int" | "rate" | "pct" | "bold" | "label"
  | "hdr" | "title" | "subtitle" | "note"
  | "good" | "warn" | "bad" | "info" | "muted"
  | "inText" | "inRate" | "inPct" | "money";

interface StyleDef {
  bold?: boolean;
  italic?: boolean;
  color?: string;
  size?: number;
  fill?: string;
  h?: "left" | "center" | "right";
  v?: "center" | "top";
  wrap?: boolean;
  border?: boolean;
  fmt?: string;
}

const FONT = "Arial";
const BORDER_COLOR = "FFCBD5E1";

const STYLES: Record<StyleName, StyleDef> = {
  text: { border: true, v: "center" },
  wrap: { border: true, v: "top", wrap: true },
  center: { border: true, v: "center", h: "center" },
  int: { border: true, v: "center", fmt: "#,##0", h: "right" },
  rate: { border: true, v: "center", fmt: "0.000000", h: "right" },
  pct: { border: true, v: "center", fmt: "0.00%", h: "right" },
  money: { border: true, v: "center", fmt: "#,##0.00", h: "right" },
  bold: { border: true, v: "center", bold: true },
  label: { border: true, v: "center", bold: true, fill: "FFF1F5F9" },
  hdr: { bold: true, color: "FFFFFFFF", fill: "FF1E293B", h: "center", v: "center", wrap: true, border: true },
  title: { bold: true, size: 16, color: "FF0F172A" },
  subtitle: { italic: true, color: "FF475569" },
  note: { italic: true, color: "FF64748B", size: 9 },
  good: { border: true, v: "center", h: "center", bold: true, color: "FF166534", fill: "FFDCFCE7" },
  warn: { border: true, v: "center", h: "center", bold: true, color: "FF92400E", fill: "FFFEF3C7" },
  bad: { border: true, v: "center", h: "center", bold: true, color: "FF991B1B", fill: "FFFEE2E2" },
  info: { border: true, v: "center", h: "center", bold: true, color: "FF1E40AF", fill: "FFDBEAFE" },
  muted: { border: true, v: "center", h: "center", bold: true, color: "FF475569", fill: "FFF1F5F9" },
  inText: { border: true, v: "center", color: "FF0000FF", fill: "FFFFFBEB" },
  inRate: { border: true, v: "center", color: "FF0000FF", fill: "FFFFFBEB", fmt: "0.000000", h: "right" },
  inPct: { border: true, v: "center", color: "FF0000FF", fill: "FFFFFBEB", fmt: "0.00%", h: "right" },
};

export type XValue = string | number | boolean | null;
export interface XCell {
  v?: XValue;
  /** Formula without the leading "=". v is the cached result. */
  f?: string;
  s?: StyleName;
}
export interface XColumn {
  header: string;
  width: number;
}
export interface XSheet {
  name: string;
  tabColor?: string;
  /** Free-form lines above the table: [text, style]. A blank row follows them. */
  preamble?: [string, StyleName][];
  columns: XColumn[];
  rows: XCell[][];
  freezeCols?: number;
  autoFilter?: boolean;
}

/** Rows above the header row (preamble lines + one spacer), 1-based number of the header row. */
export const headerRowOf = (sh: XSheet): number => (sh.preamble && sh.preamble.length ? sh.preamble.length + 2 : 1);

/** Error literals typed as text ("#N/A") would show up as formula errors in some viewers, so the "#" is dropped. */
const plain = (s: string): string => s.replace(/#(N\/A|VALUE!|REF!|DIV\/0!|NAME\?|NUM!|NULL!)/g, "$1");
const esc = (s: string): string => s.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const HEAD = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';

export function colLetter(i: number): string {
  let n = i + 1;
  let out = "";
  while (n > 0) { const r = (n - 1) % 26; out = String.fromCharCode(65 + r) + out; n = Math.floor((n - 1) / 26); }
  return out;
}

/** Excel sheet names: max 31 chars, none of [ ] : * ? / \ , unique. */
export function safeSheetName(name: string, used: Set<string>): string {
  let base = name.replace(/[[\]:*?/\\]/g, " ").trim().slice(0, 31) || "Sheet";
  let n = 2;
  let out = base;
  while (used.has(out.toLowerCase())) { const suffix = ` (${n++})`; out = base.slice(0, 31 - suffix.length) + suffix; }
  used.add(out.toLowerCase());
  return out;
}

function buildStyles(names: StyleName[]): { xml: string; index: Map<StyleName, number> } {
  const fonts: string[] = [`<font><sz val="10"/><name val="${FONT}"/></font>`];
  const fills: string[] = ['<fill><patternFill patternType="none"/></fill>', '<fill><patternFill patternType="gray125"/></fill>'];
  const borders: string[] = ["<border><left/><right/><top/><bottom/><diagonal/></border>"];
  const fmts = new Map<string, number>();
  const xfs: string[] = ['<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>'];
  const index = new Map<StyleName, number>();
  const slot = (list: string[], item: string): number => { const i = list.indexOf(item); if (i >= 0) return i; list.push(item); return list.length - 1; };
  for (const name of names) {
    const d = STYLES[name];
    const font = `<font>${d.bold ? "<b/>" : ""}${d.italic ? "<i/>" : ""}<sz val="${d.size ?? 10}"/>${d.color ? `<color rgb="${d.color}"/>` : ""}<name val="${FONT}"/></font>`;
    const fontId = slot(fonts, font);
    const fillId = d.fill ? slot(fills, `<fill><patternFill patternType="solid"><fgColor rgb="${d.fill}"/><bgColor indexed="64"/></patternFill></fill>`) : 0;
    const side = (t: string) => `<${t} style="thin"><color rgb="${BORDER_COLOR}"/></${t}>`;
    const borderId = d.border ? slot(borders, `<border>${side("left")}${side("right")}${side("top")}${side("bottom")}<diagonal/></border>`) : 0;
    let fmtId = 0;
    if (d.fmt) {
      if (d.fmt === "#,##0") fmtId = 3;
      else if (d.fmt === "#,##0.00") fmtId = 4;
      else if (d.fmt === "0.00%") fmtId = 10;
      else { if (!fmts.has(d.fmt)) fmts.set(d.fmt, 164 + fmts.size); fmtId = fmts.get(d.fmt) as number; }
    }
    const align = d.h || d.v || d.wrap ? `<alignment${d.h ? ` horizontal="${d.h}"` : ""}${d.v ? ` vertical="${d.v}"` : ""}${d.wrap ? ' wrapText="1"' : ""}/>` : "";
    xfs.push(`<xf numFmtId="${fmtId}" fontId="${fontId}" fillId="${fillId}" borderId="${borderId}" xfId="0" applyFont="1"${fillId ? ' applyFill="1"' : ""}${borderId ? ' applyBorder="1"' : ""}${fmtId ? ' applyNumberFormat="1"' : ""}${align ? ' applyAlignment="1">' + align + "</xf>" : "/>"}`);
    index.set(name, xfs.length - 1);
  }
  const numFmts = fmts.size ? `<numFmts count="${fmts.size}">${[...fmts].map(([code, id]) => `<numFmt numFmtId="${id}" formatCode="${esc(code)}"/>`).join("")}</numFmts>` : "";
  const xml = `${HEAD}<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">${numFmts}<fonts count="${fonts.length}">${fonts.join("")}</fonts><fills count="${fills.length}">${fills.join("")}</fills><borders count="${borders.length}">${borders.join("")}</borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="${xfs.length}">${xfs.join("")}</cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>`;
  return { xml, index };
}

function cellXml(ref: string, cell: XCell, xf: number): string {
  const s = ` s="${xf}"`;
  const v = cell.v;
  if (cell.f !== undefined) {
    const f = `<f>${esc(cell.f)}</f>`;
    if (typeof v === "number" && Number.isFinite(v)) return `<c r="${ref}"${s}>${f}<v>${v}</v></c>`;
    if (typeof v === "string") return `<c r="${ref}"${s} t="str">${f}<v>${esc(v)}</v></c>`;
    return `<c r="${ref}"${s}>${f}</c>`;
  }
  if (v === null || v === undefined || v === "") return `<c r="${ref}"${s}/>`;
  if (typeof v === "number") return Number.isFinite(v) ? `<c r="${ref}"${s}><v>${v}</v></c>` : `<c r="${ref}"${s}/>`;
  if (typeof v === "boolean") return `<c r="${ref}"${s} t="b"><v>${v ? 1 : 0}</v></c>`;
  return `<c r="${ref}"${s} t="inlineStr"><is><t xml:space="preserve">${esc(plain(v))}</t></is></c>`;
}

export function buildStyledWorkbook(sheets: XSheet[]): Buffer {
  if (sheets.length === 0) throw new Error("A workbook needs at least one sheet.");
  const used = new Set<string>();
  const names = sheets.map((s) => safeSheetName(s.name, used));
  const wanted: StyleName[] = ["text", "hdr", "title", "subtitle"];
  for (const sh of sheets) for (const row of sh.rows) for (const c of row) if (c.s && !wanted.includes(c.s)) wanted.push(c.s);
  for (const sh of sheets) for (const [, st] of sh.preamble ?? []) if (!wanted.includes(st)) wanted.push(st);
  const { xml: stylesXml, index } = buildStyles(wanted);
  const xf = (n: StyleName): number => index.get(n) ?? 1;

  const sheetXml = (sh: XSheet): string => {
    const rows: string[] = [];
    let r = 1;
    for (const [text, st] of sh.preamble ?? []) {
      const ht = st === "title" ? ' ht="26" customHeight="1"' : "";
      rows.push(`<row r="${r}"${ht}>${cellXml(`A${r}`, { v: text }, xf(st))}</row>`);
      r++;
    }
    if (sh.preamble && sh.preamble.length) r++;
    const headerRow = r;
    rows.push(`<row r="${r}" ht="32" customHeight="1">${sh.columns.map((c, i) => cellXml(`${colLetter(i)}${r}`, { v: c.header }, xf("hdr"))).join("")}</row>`);
    r++;
    for (const row of sh.rows) {
      rows.push(`<row r="${r}">${row.map((c, i) => cellXml(`${colLetter(i)}${r}`, c, xf(c.s ?? "text"))).join("")}</row>`);
      r++;
    }
    const lastRow = Math.max(headerRow, r - 1);
    const lastCol = colLetter(Math.max(sh.columns.length, 1) - 1);
    const fc = sh.freezeCols ?? 0;
    const pane = `<pane${fc > 0 ? ` xSplit="${fc}"` : ""} ySplit="${headerRow}" topLeftCell="${colLetter(fc)}${headerRow + 1}" activePane="${fc > 0 ? "bottomRight" : "bottomLeft"}" state="frozen"/>${fc > 0 ? `<selection pane="topRight"/><selection pane="bottomLeft"/><selection pane="bottomRight"/>` : ""}`;
    const cols = sh.columns.map((c, i) => `<col min="${i + 1}" max="${i + 1}" width="${c.width}" customWidth="1"/>`).join("");
    const tab = sh.tabColor ? `<tabColor rgb="${sh.tabColor}"/>` : "";
    const filter = sh.autoFilter && sh.rows.length ? `<autoFilter ref="A${headerRow}:${lastCol}${lastRow}"/>` : "";
    return `${HEAD}<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetPr>${tab}<pageSetUpPr fitToPage="1"/></sheetPr><dimension ref="A1:${lastCol}${lastRow}"/><sheetViews><sheetView workbookViewId="0" showGridLines="0">${pane}</sheetView></sheetViews><sheetFormatPr defaultRowHeight="15"/><cols>${cols}</cols><sheetData>${rows.join("")}</sheetData>${filter}<pageMargins left="0.4" right="0.4" top="0.5" bottom="0.5" header="0.3" footer="0.3"/><pageSetup orientation="landscape" fitToWidth="1" fitToHeight="0"/></worksheet>`;
  };

  const quote = (n: string) => `'${n.replace(/'/g, "''")}'`;
  const definedNames = sheets
    .map((sh, i) => (sh.autoFilter && sh.rows.length ? `<definedName name="_xlnm._FilterDatabase" localSheetId="${i}" hidden="1">${esc(quote(names[i]))}!$A$${headerRowOf(sh)}:$${colLetter(Math.max(sh.columns.length, 1) - 1)}$${headerRowOf(sh) + sh.rows.length}</definedName>` : ""))
    .join("");
  const n = sheets.length;
  return zip([
    { name: "[Content_Types].xml", data: `${HEAD}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>${Array.from({ length: n }, (_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join("")}</Types>` },
    { name: "_rels/.rels", data: `${HEAD}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>` },
    { name: "xl/workbook.xml", data: `${HEAD}<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><bookViews><workbookView activeTab="0"/></bookViews><sheets>${names.map((nm, i) => `<sheet name="${esc(nm)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join("")}</sheets>${definedNames ? `<definedNames>${definedNames}</definedNames>` : ""}<calcPr calcId="191029" fullCalcOnLoad="1"/></workbook>` },
    { name: "xl/_rels/workbook.xml.rels", data: `${HEAD}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${names.map((_, i) => `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join("")}<Relationship Id="rId${n + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>` },
    { name: "xl/styles.xml", data: stylesXml },
    ...sheets.map((s, i) => ({ name: `xl/worksheets/sheet${i + 1}.xml`, data: sheetXml(s) })),
  ]);
}
