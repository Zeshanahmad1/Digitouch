import { COPYRIGHT_YEAR, OWNER_NAME } from "@/components/legal";

/**
 * One look for every Excel download in the app: title + "generated" line, a dark header band,
 * zebra rows, thin borders, frozen header, filter buttons, sensible column widths, numbers stored as
 * numbers, and a landscape fit-to-width print layout. Built in the browser; no extra package needed.
 */
export type ExportSheet = {
  name: string;
  /** Large heading above the table (defaults to the sheet name). */
  title?: string;
  header: string[];
  rows: unknown[][];
  /** Optional explicit column widths (characters). Otherwise measured from the content. */
  widths?: number[];
};

const enc = new TextEncoder();
const xml = (s: unknown) => String(s ?? "").replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

let crcTable: Uint32Array | null = null;
function crc32(buf: Uint8Array) {
  if (!crcTable) {
    crcTable = new Uint32Array(256);
    for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; crcTable[n] = c >>> 0; }
  }
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = crcTable[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

/** Minimal ZIP writer (stored, no compression), enough for an .xlsx package. */
function zip(files: { name: string; data: string }[]): Uint8Array {
  const parts: Uint8Array[] = [], central: Uint8Array[] = [];
  let offset = 0;
  const u16 = (v: number) => [v & 255, (v >>> 8) & 255];
  const u32 = (v: number) => [v & 255, (v >>> 8) & 255, (v >>> 16) & 255, (v >>> 24) & 255];
  for (const f of files) {
    const name = enc.encode(f.name), data = enc.encode(f.data), crc = crc32(data);
    const local = new Uint8Array([...u32(0x04034b50), ...u16(20), ...u16(0x0800), ...u16(0), ...u16(0), ...u16(0x21), ...u32(crc), ...u32(data.length), ...u32(data.length), ...u16(name.length), ...u16(0), ...name]);
    parts.push(local, data);
    central.push(new Uint8Array([...u32(0x02014b50), ...u16(20), ...u16(20), ...u16(0x0800), ...u16(0), ...u16(0), ...u16(0x21), ...u32(crc), ...u32(data.length), ...u32(data.length), ...u16(name.length), ...u16(0), ...u16(0), ...u16(0), ...u16(0), ...u32(0), ...u32(offset), ...name]));
    offset += local.length + data.length;
  }
  const cdSize = central.reduce((a, c) => a + c.length, 0);
  const end = new Uint8Array([...u32(0x06054b50), ...u16(0), ...u16(0), ...u16(files.length), ...u16(files.length), ...u32(cdSize), ...u32(offset), ...u16(0)]);
  const all = [...parts, ...central, end];
  const out = new Uint8Array(all.reduce((a, p) => a + p.length, 0));
  let pos = 0; for (const p of all) { out.set(p, pos); pos += p.length; }
  return out;
}

const colName = (i: number) => { let n = i + 1, s = ""; while (n > 0) { const m = (n - 1) % 26; s = String.fromCharCode(65 + m) + s; n = Math.floor((n - 1) / 26); } return s; };
const isNumeric = (s: string) => /^-?(0|[1-9]\d{0,14})(\.\d+)?$/.test(s);
const ISO = /^\d{4}-\d\d-\d\dT\d\d:\d\d(:\d\d(\.\d+)?)?(Z|[+-]\d\d:?\d\d)$/;
/** Cell text: timestamps become readable local date/time instead of raw ISO strings. */
const text = (v: unknown) => {
  if (v == null) return "";
  if (v instanceof Date) return v.toLocaleString();
  if (typeof v === "object") return JSON.stringify(v);
  const s = String(v);
  if (ISO.test(s)) { const d = new Date(s); if (!Number.isNaN(d.getTime())) return d.toLocaleString([], { dateStyle: "medium", timeStyle: "short" }); }
  return s;
};

function safeName(name: string, used: Set<string>) {
  let base = (name || "Sheet").replace(/[:\\/?*[\]]/g, " ").trim().slice(0, 31) || "Sheet";
  let n = base, i = 2;
  while (used.has(n.toLowerCase())) n = `${base.slice(0, 28)} ${i++}`;
  used.add(n.toLowerCase());
  return n;
}

const HEAD = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
// Style ids: 0 default | 1 header | 2 text | 3 text zebra | 4 title | 5 subtitle | 6 number | 7 number zebra
const STYLES = `${HEAD}<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><fonts count="5"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><color rgb="FFFFFFFF"/><name val="Calibri"/></font><font><sz val="11"/><color rgb="FF0F172A"/><name val="Calibri"/></font><font><b/><sz val="18"/><color rgb="FF0F172A"/><name val="Calibri"/></font><font><i/><sz val="10"/><color rgb="FF64748B"/><name val="Calibri"/></font></fonts><fills count="4"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FF0F172A"/><bgColor indexed="64"/></patternFill></fill><fill><patternFill patternType="solid"><fgColor rgb="FFF1F5F9"/><bgColor indexed="64"/></patternFill></fill></fills><borders count="3"><border><left/><right/><top/><bottom/><diagonal/></border><border><left style="thin"><color rgb="FFE2E8F0"/></left><right style="thin"><color rgb="FFE2E8F0"/></right><top style="thin"><color rgb="FFE2E8F0"/></top><bottom style="thin"><color rgb="FFE2E8F0"/></bottom><diagonal/></border><border><left/><right/><top/><bottom style="thick"><color rgb="FFFACC15"/></bottom><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="8"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="0" fontId="1" fillId="2" borderId="2" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment vertical="center" wrapText="1"/></xf><xf numFmtId="0" fontId="2" fillId="0" borderId="1" xfId="0" applyFont="1" applyBorder="1" applyAlignment="1"><alignment vertical="top" wrapText="1"/></xf><xf numFmtId="0" fontId="2" fillId="3" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment vertical="top" wrapText="1"/></xf><xf numFmtId="0" fontId="3" fillId="0" borderId="0" xfId="0" applyFont="1" applyAlignment="1"><alignment vertical="center"/></xf><xf numFmtId="0" fontId="4" fillId="0" borderId="0" xfId="0" applyFont="1"/><xf numFmtId="0" fontId="2" fillId="0" borderId="1" xfId="0" applyFont="1" applyBorder="1" applyAlignment="1"><alignment horizontal="right" vertical="top"/></xf><xf numFmtId="0" fontId="2" fillId="3" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="right" vertical="top"/></xf></cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>`;

function sheetXml(sh: ExportSheet, generated: string) {
  const cols = Math.max(sh.header.length, ...sh.rows.map((r) => r.length), 1);
  const lastCol = colName(cols - 1);
  const cell = (ref: string, v: unknown, s: number) => {
    const t = text(v);
    return isNumeric(t) && (s === 2 || s === 3) ? `<c r="${ref}" s="${s + 4}"><v>${t}</v></c>` : `<c r="${ref}" s="${s}" t="inlineStr"><is><t xml:space="preserve">${xml(t)}</t></is></c>`;
  };
  const rows: string[] = [];
  rows.push(`<row r="1" ht="30" customHeight="1"><c r="A1" s="4" t="inlineStr"><is><t xml:space="preserve">${xml(sh.title || sh.name)}</t></is></c></row>`);
  rows.push(`<row r="2"><c r="A2" s="5" t="inlineStr"><is><t xml:space="preserve">${xml(`Digi-Touch Operations · generated ${generated} · ${sh.rows.length} row${sh.rows.length === 1 ? "" : "s"}`)}</t></is></c></row>`);
  const hr = 4;
  rows.push(`<row r="${hr}" ht="24" customHeight="1">${Array.from({ length: cols }, (_, i) => cell(`${colName(i)}${hr}`, sh.header[i] ?? "", 1).replace(/s="[45]"/, 's="1"')).join("")}</row>`);
  sh.rows.forEach((row, ri) => {
    const r = hr + 1 + ri, s = ri % 2 ? 3 : 2;
    rows.push(`<row r="${r}">${Array.from({ length: cols }, (_, i) => cell(`${colName(i)}${r}`, row[i], s)).join("")}</row>`);
  });
  // Column widths: measured from the longest line, kept readable (10 - 60 characters).
  const widths = Array.from({ length: cols }, (_, i) => {
    if (sh.widths?.[i]) return sh.widths[i];
    const longest = Math.max(text(sh.header[i]).length + 2, ...sh.rows.slice(0, 300).map((r) => Math.max(...text(r[i]).split("\n").map((l) => l.length), 0)));
    return Math.min(60, Math.max(10, Math.ceil(longest * 1.1) + 2));
  });
  const lastRow = hr + Math.max(sh.rows.length, 1);
  return `${HEAD}<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetPr><pageSetUpPr fitToPage="1"/></sheetPr><sheetViews><sheetView workbookViewId="0" showGridLines="0"><pane ySplit="${hr}" topLeftCell="A${hr + 1}" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews><sheetFormatPr defaultRowHeight="18"/><cols>${widths.map((w, i) => `<col min="${i + 1}" max="${i + 1}" width="${w}" customWidth="1"/>`).join("")}</cols><sheetData>${rows.join("")}</sheetData><autoFilter ref="A${hr}:${lastCol}${lastRow}"/><mergeCells count="2"><mergeCell ref="A1:${lastCol}1"/><mergeCell ref="A2:${lastCol}2"/></mergeCells><pageMargins left="0.5" right="0.5" top="0.6" bottom="0.7" header="0.3" footer="0.3"/><pageSetup orientation="landscape" paperSize="9" fitToWidth="1" fitToHeight="0"/><headerFooter><oddFooter>&amp;L© ${COPYRIGHT_YEAR} ${xml(OWNER_NAME)}&amp;RPage &amp;P of &amp;N</oddFooter></headerFooter></worksheet>`;
}

export function buildStyledXlsx(sheets: ExportSheet[]): Uint8Array {
  const generated = new Date().toLocaleString([], { dateStyle: "medium", timeStyle: "short" });
  const used = new Set<string>();
  const list = (sheets.length ? sheets : [{ name: "Report", header: [], rows: [] }]).map((s) => ({ ...s, name: safeName(s.name, used) }));
  const n = list.length;
  return zip([
    { name: "[Content_Types].xml", data: `${HEAD}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>${list.map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join("")}</Types>` },
    { name: "_rels/.rels", data: `${HEAD}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>` },
    { name: "xl/workbook.xml", data: `${HEAD}<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>${list.map((s, i) => `<sheet name="${xml(s.name)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join("")}</sheets></workbook>` },
    { name: "xl/_rels/workbook.xml.rels", data: `${HEAD}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${list.map((_, i) => `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join("")}<Relationship Id="rId${n + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>` },
    { name: "xl/styles.xml", data: STYLES },
    ...list.map((s, i) => ({ name: `xl/worksheets/sheet${i + 1}.xml`, data: sheetXml(s, generated) })),
  ]);
}

function save(filename: string, bytes: Uint8Array) {
  const blob = new Blob([bytes as BlobPart], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename.replace(/\.(csv|xlsx?)$/i, "") + ".xlsx";
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** Several sheets in one styled workbook. */
export function downloadStyledWorkbook(filename: string, sheets: ExportSheet[]) {
  save(filename, buildStyledXlsx(sheets));
}

/** One sheet from rows where the FIRST row is the header (the shape the old CSV buttons already build). */
export function downloadStyledRows(filename: string, rows: unknown[][], title?: string) {
  const [header = [], ...body] = rows;
  downloadStyledWorkbook(filename, [{ name: title || "Report", title, header: header.map(text), rows: body }]);
}

/** One sheet from an array of objects (the shape the shared downloadCsv helper takes). */
export function downloadStyledObjects(filename: string, rows: Array<Record<string, unknown>>, title?: string) {
  if (!rows.length) return;
  const header = [...new Set(rows.flatMap((r) => Object.keys(r)))];
  downloadStyledWorkbook(filename, [{ name: title || "Report", title, header, rows: rows.map((r) => header.map((h) => r[h])) }]);
}
