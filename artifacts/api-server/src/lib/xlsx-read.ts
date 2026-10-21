/**
 * Reads .xlsx (and .csv) uploads with no third-party package, the same policy as office-export.ts.
 *
 *  - .xlsx: a zip of XML parts. We read the central directory, inflate the parts we need (workbook, relationships,
 *    shared strings, styles, worksheets) and return every cell as { value, formula }.
 *  - Cached formula results are used as the value (shared formulas are supported: only the first cell of a shared
 *    group carries the formula text, the others keep their cached value).
 *  - Date-formatted numbers come back as ISO "YYYY-MM-DD" (or "YYYY-MM-DD HH:MM") text.
 *  - Defensive limits: file size, zip entry size, rows and columns, so a hostile upload cannot exhaust memory.
 */
import { inflateRawSync } from "node:zlib";

export type CellValue = string | number | boolean | null;
export type ReadCell = { value: CellValue; formula?: string; error?: string };
export type ReadSheet = { name: string; rows: ReadCell[][] };
export type ReadWorkbook = { sheets: ReadSheet[] };

export const LIMITS = {
  fileBytes: 15 * 1024 * 1024,
  entryBytes: 60 * 1024 * 1024,
  rows: 50_000,
  cols: 200,
};

const EMPTY: ReadCell = { value: null };

/* --------------------------------- zip --------------------------------- */
type ZipEntry = { name: string; method: number; compSize: number; size: number; offset: number };

function listEntries(buf: Buffer): ZipEntry[] {
  let eocd = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 22 - 65535); i--) {
    if (buf.readUInt32LE(i) === 0x06054b50) { eocd = i; break; }
  }
  if (eocd < 0) throw new Error("This is not a valid .xlsx file (zip directory not found).");
  const count = buf.readUInt16LE(eocd + 10);
  let p = buf.readUInt32LE(eocd + 16);
  const out: ZipEntry[] = [];
  for (let i = 0; i < count; i++) {
    if (p + 46 > buf.length || buf.readUInt32LE(p) !== 0x02014b50) throw new Error("The .xlsx file is damaged (bad zip directory).");
    const method = buf.readUInt16LE(p + 10);
    const compSize = buf.readUInt32LE(p + 20);
    const size = buf.readUInt32LE(p + 24);
    const nameLen = buf.readUInt16LE(p + 28);
    const extraLen = buf.readUInt16LE(p + 30);
    const commentLen = buf.readUInt16LE(p + 32);
    const offset = buf.readUInt32LE(p + 42);
    out.push({ name: buf.toString("utf8", p + 46, p + 46 + nameLen), method, compSize, size, offset });
    p += 46 + nameLen + extraLen + commentLen;
  }
  return out;
}

function readEntry(buf: Buffer, e: ZipEntry): Buffer {
  if (e.size > LIMITS.entryBytes) throw new Error(`The part "${e.name}" is too large to read.`);
  const p = e.offset;
  if (p + 30 > buf.length || buf.readUInt32LE(p) !== 0x04034b50) throw new Error("The .xlsx file is damaged (bad zip entry).");
  const start = p + 30 + buf.readUInt16LE(p + 26) + buf.readUInt16LE(p + 28);
  const raw = buf.subarray(start, start + e.compSize);
  if (e.method === 0) return Buffer.from(raw);
  if (e.method === 8) return inflateRawSync(raw, { maxOutputLength: LIMITS.entryBytes });
  throw new Error(`Unsupported zip compression (${e.method}).`);
}

/* --------------------------------- xml --------------------------------- */
function decode(s: string): string {
  return s.replace(/&(#x[0-9a-fA-F]+|#\d+|amp|lt|gt|quot|apos);/g, (_m, g: string) => {
    if (g === "amp") return "&";
    if (g === "lt") return "<";
    if (g === "gt") return ">";
    if (g === "quot") return '"';
    if (g === "apos") return "'";
    const code = g[1] === "x" ? parseInt(g.slice(2), 16) : parseInt(g.slice(1), 10);
    return Number.isFinite(code) && code > 0 && code < 0x110000 ? String.fromCodePoint(code) : "";
  });
}

function attr(tag: string, name: string): string | undefined {
  const m = new RegExp(`(?:^|\\s)${name}\\s*=\\s*("([^"]*)"|'([^']*)')`).exec(tag);
  return m ? decode(m[2] ?? m[3] ?? "") : undefined;
}

/** Text of every <t> inside an <si> / <is>, skipping phonetic runs. */
function textOf(xml: string): string {
  const clean = xml.replace(/<rPh\b[\s\S]*?<\/rPh>/g, "");
  const parts: string[] = [];
  const re = /<t\b[^>]*?(?:\/>|>([\s\S]*?)<\/t>)/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(clean))) parts.push(decode(m[1] ?? ""));
  return parts.join("");
}

function sharedStrings(xml: string | undefined): string[] {
  if (!xml) return [];
  const out: string[] = [];
  const re = /<si\b[^>]*?(?:\/>|>([\s\S]*?)<\/si>)/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(xml))) out.push(textOf(m[1] ?? ""));
  return out;
}

/* ------------------------------ date styles ------------------------------ */
const BUILTIN_DATE_IDS = new Set([14, 15, 16, 17, 18, 19, 20, 21, 22, 45, 46, 47]);

function isDateFormat(code: string): boolean {
  const stripped = code.replace(/"[^"]*"/g, "").replace(/\[[^\]]*\]/g, "").replace(/\\./g, "");
  return /[dmyhs]/i.test(stripped) && !/^general$/i.test(stripped.trim());
}

/** Indexes of cellXfs whose number format is a date/time. */
function dateStyleIndexes(xml: string | undefined): Set<number> {
  const out = new Set<number>();
  if (!xml) return out;
  const custom = new Map<number, string>();
  const nf = /<numFmt\b([^>]*?)\/?>/g;
  let m: RegExpExecArray | null;
  while ((m = nf.exec(xml))) {
    const id = Number(attr(m[1], "numFmtId"));
    const code = attr(m[1], "formatCode");
    if (Number.isFinite(id) && code !== undefined) custom.set(id, code);
  }
  const block = /<cellXfs\b[^>]*>([\s\S]*?)<\/cellXfs>/.exec(xml);
  if (!block) return out;
  const xf = /<xf\b([^>]*?)(?:\/>|>[\s\S]*?<\/xf>)/g;
  let i = 0;
  while ((m = xf.exec(block[1]))) {
    const id = Number(attr(m[1], "numFmtId") ?? 0);
    const code = custom.get(id);
    if (BUILTIN_DATE_IDS.has(id) || (code !== undefined && isDateFormat(code))) out.add(i);
    i++;
  }
  return out;
}

function serialToText(serial: number, date1904: boolean): string {
  const epoch = Date.UTC(date1904 ? 1904 : 1899, date1904 ? 0 : 11, date1904 ? 1 : 30);
  const d = new Date(epoch + Math.round(serial * 86400000));
  const iso = d.toISOString();
  return Math.abs(serial - Math.floor(serial)) < 1e-9 ? iso.slice(0, 10) : iso.slice(0, 16).replace("T", " ");
}

/* --------------------------------- cells --------------------------------- */
function colIndex(ref: string): number {
  let n = 0;
  for (const ch of ref) {
    const c = ch.charCodeAt(0);
    if (c < 65 || c > 90) break;
    n = n * 26 + (c - 64);
  }
  return n - 1;
}

function parseSheet(xml: string, strings: string[], dateStyles: Set<number>, date1904: boolean): ReadCell[][] {
  const rows: ReadCell[][] = [];
  const re = /<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(xml))) {
    const head = m[1];
    const body = m[2] ?? "";
    const ref = attr(head, "r");
    if (!ref) continue;
    const rowNo = Number(/\d+/.exec(ref)?.[0]);
    const col = colIndex(ref);
    if (!Number.isFinite(rowNo) || rowNo < 1 || col < 0) continue;
    if (rowNo > LIMITS.rows || col >= LIMITS.cols) throw new Error(`The sheet is larger than ${LIMITS.rows} rows or ${LIMITS.cols} columns.`);
    const t = attr(head, "t") ?? "n";
    const style = Number(attr(head, "s") ?? 0);
    const fMatch = /<f\b[^>]*?(?:\/>|>([\s\S]*?)<\/f>)/.exec(body);
    // A shared-formula follower is <f t="shared" si="0"/> with no text: formula is "" (it has a formula, text unknown).
    const formula = fMatch ? (fMatch[1] ? decode(fMatch[1]) : "") : undefined;
    const v = /<v\b[^>]*?>([\s\S]*?)<\/v>/.exec(body)?.[1];
    let cell: ReadCell = { value: null };
    if (t === "s") {
      const idx = Number(v);
      cell = { value: Number.isInteger(idx) && strings[idx] !== undefined ? strings[idx] : null };
    } else if (t === "inlineStr") {
      cell = { value: textOf(/<is\b[^>]*>([\s\S]*?)<\/is>/.exec(body)?.[1] ?? "") };
    } else if (t === "str") {
      cell = { value: v === undefined ? null : decode(v) };
    } else if (t === "b") {
      cell = { value: v === "1" };
    } else if (t === "e") {
      const e = v === undefined ? "#ERROR" : decode(v);
      cell = { value: e, error: e };
    } else if (t === "d") {
      cell = { value: v === undefined ? null : decode(v) };
    } else if (v !== undefined && v.trim() !== "") {
      const n = Number(v);
      cell = Number.isFinite(n) ? { value: dateStyles.has(style) ? serialToText(n, date1904) : n } : { value: decode(v) };
    }
    if (formula !== undefined) cell.formula = formula;
    while (rows.length < rowNo) rows.push([]);
    const line = rows[rowNo - 1];
    while (line.length < col) line.push(EMPTY);
    line[col] = cell;
  }
  return rows.map((line) => {
    let end = line.length;
    while (end > 0 && line[end - 1].value === null && line[end - 1].formula === undefined) end--;
    return line.slice(0, end).map((c) => c ?? EMPTY);
  });
}

function resolveTarget(target: string): string {
  const t = target.replace(/^\/+/, "");
  return t.startsWith("xl/") ? t : `xl/${t}`;
}

/* ------------------------------- public API ------------------------------- */
export function readXlsx(buf: Buffer): ReadWorkbook {
  if (buf.length > LIMITS.fileBytes) throw new Error("The file is larger than 15 MB.");
  if (buf.length < 4 || buf.readUInt32LE(0) !== 0x04034b50) throw new Error("This does not look like an .xlsx file. Save it as .xlsx (or .csv) and try again.");
  const entries = new Map(listEntries(buf).map((e) => [e.name, e]));
  const text = (name: string): string | undefined => {
    const e = entries.get(name);
    return e ? readEntry(buf, e).toString("utf8") : undefined;
  };
  const workbook = text("xl/workbook.xml");
  if (!workbook) throw new Error("This .xlsx has no workbook part (is it a password-protected or non-Excel file?).");
  const rels = text("xl/_rels/workbook.xml.rels") ?? "";
  const relTarget = new Map<string, string>();
  const rr = /<Relationship\b([^>]*?)\/?>/g;
  let m: RegExpExecArray | null;
  while ((m = rr.exec(rels))) {
    const id = attr(m[1], "Id");
    const target = attr(m[1], "Target");
    if (id && target) relTarget.set(id, resolveTarget(target));
  }
  const strings = sharedStrings(text("xl/sharedStrings.xml"));
  const dateStyles = dateStyleIndexes(text("xl/styles.xml"));
  const date1904 = /<workbookPr\b[^>]*date1904\s*=\s*"(1|true)"/i.test(workbook);
  const sheets: ReadSheet[] = [];
  const sr = /<sheet\b([^>]*?)\/?>/g;
  while ((m = sr.exec(workbook))) {
    const name = attr(m[1], "name") ?? `Sheet${sheets.length + 1}`;
    const rid = attr(m[1], "r:id") ?? attr(m[1], "id");
    const part = rid ? relTarget.get(rid) : undefined;
    const xml = part ? text(part) : undefined;
    if (xml === undefined) continue;
    sheets.push({ name, rows: parseSheet(xml, strings, dateStyles, date1904) });
  }
  if (sheets.length === 0) throw new Error("No readable sheets were found in this workbook.");
  return { sheets };
}

/* --------------------------------- csv --------------------------------- */
export function readCsv(input: string): ReadWorkbook {
  const text = input.replace(/^\uFEFF/, "");
  const firstLine = text.split(/\r?\n/, 1)[0] ?? "";
  const counts: [string, number][] = [[",", 0], [";", 0], ["\t", 0]];
  for (const c of firstLine) for (const d of counts) if (d[0] === c) d[1]++;
  const delimiter = counts.sort((a, b) => b[1] - a[1])[0][1] > 0 ? counts[0][0] : ",";
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quoted) {
      if (ch === '"') {
        if (text[i + 1] === '"') { field += '"'; i++; } else quoted = false;
      } else field += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === delimiter) { row.push(field); field = ""; }
    else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && text[i + 1] === "\n") i++;
      row.push(field); field = "";
      rows.push(row); row = [];
      if (rows.length > LIMITS.rows) throw new Error(`The file has more than ${LIMITS.rows} rows.`);
    } else field += ch;
  }
  if (field !== "" || row.length > 0) { row.push(field); rows.push(row); }
  const cells = rows
    .filter((r) => r.some((c) => c.trim() !== ""))
    .map((r) => r.slice(0, LIMITS.cols).map((c): ReadCell => ({ value: c === "" ? null : c })));
  return { sheets: [{ name: "CSV", rows: cells }] };
}

/** Reads an upload by file name: .csv as text, everything else as .xlsx. */
export function readUpload(filename: string, data: Buffer): ReadWorkbook {
  return /\.(csv|tsv|txt)$/i.test(filename) ? readCsv(data.toString("utf8")) : readXlsx(data);
}
