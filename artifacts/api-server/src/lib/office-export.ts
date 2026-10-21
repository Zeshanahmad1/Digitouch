/**
 * Builds real .pdf, .docx and .xlsx files with no third-party packages (so nothing new to install and the esbuild bundle
 * stays small). The inputs are plain data; the outputs are Buffers.
 *
 *  - PDF  : A4, Helvetica, coloured headings, bullet lists and bordered tables, page numbers. Latin-1 text only
 *           (other scripts are replaced with "?"), which suits the English report the AI writes.
 *  - DOCX : headings, bullets and shaded tables; opens in Word, Google Docs and LibreOffice.
 *  - XLSX : one styled sheet per table (header colour, borders, wrapped cells, column widths, frozen header row).
 */
import { deflateRawSync } from "node:zlib";
import type { Report } from "./meeting-report";

/* --------------------------------- zip --------------------------------- */
const CRC = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
const crc32 = (b: Buffer) => { let c = 0xffffffff; for (let i = 0; i < b.length; i++) c = CRC[(c ^ b[i]) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };

export function zip(files: { name: string; data: string | Buffer }[]): Buffer {
  const parts: Buffer[] = [], central: Buffer[] = [];
  let offset = 0;
  for (const f of files) {
    const name = Buffer.from(f.name, "utf8"), raw = Buffer.isBuffer(f.data) ? f.data : Buffer.from(f.data, "utf8");
    const comp = deflateRawSync(raw), crc = crc32(raw);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0); local.writeUInt16LE(20, 4); local.writeUInt16LE(0x0800, 6); local.writeUInt16LE(8, 8);
    local.writeUInt16LE(0, 10); local.writeUInt16LE(0x21, 12); local.writeUInt32LE(crc, 14); local.writeUInt32LE(comp.length, 18); local.writeUInt32LE(raw.length, 22); local.writeUInt16LE(name.length, 26);
    parts.push(local, name, comp);
    const c = Buffer.alloc(46);
    c.writeUInt32LE(0x02014b50, 0); c.writeUInt16LE(20, 4); c.writeUInt16LE(20, 6); c.writeUInt16LE(0x0800, 8); c.writeUInt16LE(8, 10);
    c.writeUInt16LE(0, 12); c.writeUInt16LE(0x21, 14); c.writeUInt32LE(crc, 16); c.writeUInt32LE(comp.length, 20); c.writeUInt32LE(raw.length, 24); c.writeUInt16LE(name.length, 28); c.writeUInt32LE(offset, 42);
    central.push(c, name);
    offset += local.length + name.length + comp.length;
  }
  const cd = Buffer.concat(central), end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(files.length, 8); end.writeUInt16LE(files.length, 10); end.writeUInt32LE(cd.length, 12); end.writeUInt32LE(offset, 16);
  return Buffer.concat([...parts, cd, end]);
}

const xml = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, "");
const HEAD = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';

/* --------------------------------- xlsx --------------------------------- */
export type Sheet = { name: string; widths: number[]; header: string[]; rows: string[][]; title?: string };

/** Sheets for the report: Summary, Action Items, Decisions, Discussion, Open Questions & Risks, Transcript. */
export function reportSheets(r: Report, transcript: { time: string; speaker: string; text: string }[] = []): Sheet[] {
  const sheets: Sheet[] = [
    { name: "Summary", title: r.title, widths: [24, 100], header: ["Section", "Content"], rows: [["Overview", r.overview || "-"], ...r.keyPoints.map((k, i) => [i === 0 ? "Key points" : "", k])] },
    { name: "Action Items", widths: [6, 60, 22, 16, 12], header: ["#", "Task", "Owner", "Due", "Priority"], rows: r.actions.map((a, i) => [String(i + 1), a.task, a.owner, a.due, a.priority]) },
    { name: "Decisions", widths: [6, 100], header: ["#", "Decision"], rows: r.decisions.map((d, i) => [String(i + 1), d]) },
    { name: "Discussion", widths: [30, 100], header: ["Topic", "Notes"], rows: r.topics.flatMap((t) => t.points.map((p, i) => [i === 0 ? t.heading : "", p])) },
    { name: "Questions & Risks", widths: [16, 100], header: ["Type", "Item"], rows: [...r.questions.map((q) => ["Open question", q]), ...r.risks.map((q) => ["Risk / concern", q])] },
  ];
  if (transcript.length) sheets.push({ name: "Transcript", widths: [12, 22, 100], header: ["Time", "Speaker", "Said"], rows: transcript.map((t) => [t.time, t.speaker, t.text]) });
  return sheets.filter((s) => s.rows.length || s.name === "Summary");
}

const colName = (i: number) => String.fromCharCode(65 + i);
export function buildXlsx(sheets: Sheet[]): Buffer {
  const cell = (ref: string, v: string, s: number) => `<c r="${ref}" s="${s}" t="inlineStr"><is><t xml:space="preserve">${xml(v)}</t></is></c>`;
  const sheetXml = (sh: Sheet) => {
    let r = 1; const rows: string[] = [];
    if (sh.title) { rows.push(`<row r="${r}" ht="26" customHeight="1">${cell(`A${r}`, sh.title, 3)}</row>`); r += 2; }
    const headerRow = r;
    rows.push(`<row r="${r}" ht="22" customHeight="1">${sh.header.map((h, i) => cell(`${colName(i)}${r}`, h, 1)).join("")}</row>`); r++;
    for (const row of sh.rows) { rows.push(`<row r="${r}">${row.map((v, i) => cell(`${colName(i)}${r}`, v, 2)).join("")}</row>`); r++; }
    return `${HEAD}<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetViews><sheetView workbookViewId="0" showGridLines="0"><pane ySplit="${headerRow}" topLeftCell="A${headerRow + 1}" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews><sheetFormatPr defaultRowHeight="18"/><cols>${sh.widths.map((w, i) => `<col min="${i + 1}" max="${i + 1}" width="${w}" customWidth="1"/>`).join("")}</cols><sheetData>${rows.join("")}</sheetData></worksheet>`;
  };
  const styles = `${HEAD}<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><fonts count="4"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><color rgb="FFFFFFFF"/><name val="Calibri"/></font><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="16"/><color rgb="FF1D4ED8"/><name val="Calibri"/></font></fonts><fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FF1D4ED8"/><bgColor indexed="64"/></patternFill></fill></fills><borders count="2"><border><left/><right/><top/><bottom/><diagonal/></border><border><left style="thin"><color rgb="FFCBD5E1"/></left><right style="thin"><color rgb="FFCBD5E1"/></right><top style="thin"><color rgb="FFCBD5E1"/></top><bottom style="thin"><color rgb="FFCBD5E1"/></bottom><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="4"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="0" fontId="1" fillId="2" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment vertical="center" wrapText="1"/></xf><xf numFmtId="0" fontId="2" fillId="0" borderId="1" xfId="0" applyBorder="1" applyAlignment="1"><alignment vertical="top" wrapText="1"/></xf><xf numFmtId="0" fontId="3" fillId="0" borderId="0" xfId="0" applyFont="1"/></cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>`;
  const n = sheets.length;
  return zip([
    { name: "[Content_Types].xml", data: `${HEAD}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>${sheets.map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join("")}</Types>` },
    { name: "_rels/.rels", data: `${HEAD}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>` },
    { name: "xl/workbook.xml", data: `${HEAD}<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>${sheets.map((s, i) => `<sheet name="${xml(s.name.slice(0, 31))}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join("")}</sheets></workbook>` },
    { name: "xl/_rels/workbook.xml.rels", data: `${HEAD}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${sheets.map((_, i) => `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join("")}<Relationship Id="rId${n + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>` },
    { name: "xl/styles.xml", data: styles },
    ...sheets.map((s, i) => ({ name: `xl/worksheets/sheet${i + 1}.xml`, data: sheetXml(s) })),
  ]);
}

/* --------------------------------- docx --------------------------------- */
export function buildDocx(r: Report, meta: { date: string }): Buffer {
  const run = (t: string, o: { b?: boolean; color?: string; sz?: number } = {}) => `<w:r><w:rPr>${o.b ? "<w:b/>" : ""}${o.color ? `<w:color w:val="${o.color}"/>` : ""}${o.sz ? `<w:sz w:val="${o.sz}"/>` : ""}</w:rPr><w:t xml:space="preserve">${xml(t)}</w:t></w:r>`;
  const p = (inner: string, style = "", extra = "") => `<w:p><w:pPr>${style ? `<w:pStyle w:val="${style}"/>` : ""}${extra}</w:pPr>${inner}</w:p>`;
  const h = (t: string, lvl: 1 | 2 | 3) => p(run(t), `Heading${lvl}`);
  const bullet = (t: string) => p(run("•  ") + run(t), "", '<w:ind w:left="360" w:hanging="260"/><w:spacing w:after="60"/>');
  const body = (t: string) => p(run(t), "", '<w:spacing w:after="120"/>');
  const tc = (t: string, w: number, head: boolean) => `<w:tc><w:tcPr><w:tcW w:w="${w}" w:type="dxa"/>${head ? '<w:shd w:val="clear" w:color="auto" w:fill="1D4ED8"/>' : ""}</w:tcPr>${p(run(t, head ? { b: true, color: "FFFFFF" } : {}), "", '<w:spacing w:before="40" w:after="40"/>')}</w:tc>`;
  const table = (head: string[], widths: number[], rows: string[][]) => `<w:tbl><w:tblPr><w:tblW w:w="${widths.reduce((a, b) => a + b, 0)}" w:type="dxa"/><w:tblBorders>${["top", "left", "bottom", "right", "insideH", "insideV"].map((s) => `<w:${s} w:val="single" w:sz="4" w:space="0" w:color="CBD5E1"/>`).join("")}</w:tblBorders><w:tblLayout w:type="fixed"/></w:tblPr><w:tblGrid>${widths.map((w) => `<w:gridCol w:w="${w}"/>`).join("")}</w:tblGrid><w:tr><w:trPr><w:tblHeader/></w:trPr>${head.map((x, i) => tc(x, widths[i], true)).join("")}</w:tr>${rows.map((row) => `<w:tr><w:trPr><w:cantSplit/></w:trPr>${row.map((x, i) => tc(x, widths[i], false)).join("")}</w:tr>`).join("")}</w:tbl>${body("")}`;
  const parts: string[] = [p(run(r.title, { b: true, color: "1D4ED8", sz: 40 }), "Title"), p(run(meta.date, { color: "64748B" }), "", '<w:spacing w:after="240"/>')];
  const sect = (title: string, items: string[]) => { if (items.length) parts.push(h(title, 1), ...items.map(bullet)); };
  if (r.overview) parts.push(h("Overview", 1), body(r.overview));
  sect("Key Points", r.keyPoints);
  if (r.topics.length) { parts.push(h("Discussion Notes", 1)); for (const t of r.topics) parts.push(h(t.heading, 2), ...t.points.map(bullet)); }
  sect("Decisions", r.decisions);
  if (r.actions.length) parts.push(h("Action Items", 1), table(["Task", "Owner", "Due", "Priority"], [4300, 2000, 1700, 1360], r.actions.map((a) => [a.task, a.owner, a.due, a.priority])));
  sect("Open Questions", r.questions);
  sect("Risks & Concerns", r.risks);
  const styles = `${HEAD}<w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="Calibri" w:hAnsi="Calibri" w:cs="Calibri"/><w:sz w:val="22"/></w:rPr></w:rPrDefault><w:pPrDefault><w:pPr><w:spacing w:after="80" w:line="264" w:lineRule="auto"/></w:pPr></w:pPrDefault></w:docDefaults><w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/></w:style><w:style w:type="paragraph" w:styleId="Title"><w:name w:val="Title"/><w:basedOn w:val="Normal"/><w:pPr><w:spacing w:after="60"/></w:pPr></w:style><w:style w:type="paragraph" w:styleId="Heading1"><w:name w:val="heading 1"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:pPr><w:keepNext/><w:pBdr><w:bottom w:val="single" w:sz="6" w:space="2" w:color="1D4ED8"/></w:pBdr><w:spacing w:before="320" w:after="120"/><w:outlineLvl w:val="0"/></w:pPr><w:rPr><w:b/><w:color w:val="1D4ED8"/><w:sz w:val="30"/></w:rPr></w:style><w:style w:type="paragraph" w:styleId="Heading2"><w:name w:val="heading 2"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:pPr><w:keepNext/><w:spacing w:before="200" w:after="80"/><w:outlineLvl w:val="1"/></w:pPr><w:rPr><w:b/><w:color w:val="0F172A"/><w:sz w:val="25"/></w:rPr></w:style></w:styles>`;
  return zip([
    { name: "[Content_Types].xml", data: `${HEAD}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/><Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/></Types>` },
    { name: "_rels/.rels", data: `${HEAD}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>` },
    { name: "word/_rels/document.xml.rels", data: `${HEAD}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>` },
    { name: "word/styles.xml", data: styles },
    { name: "word/document.xml", data: `${HEAD}<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>${parts.join("")}<w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1134" w:right="1134" w:bottom="1134" w:left="1134" w:header="567" w:footer="567" w:gutter="0"/></w:sectPr></w:body></w:document>` },
  ]);
}

/* ---------------------------------- pdf ---------------------------------- */
// Helvetica / Helvetica-Bold advance widths (per 1000 em) for ASCII 32..126.
const W_REG = [278, 278, 355, 556, 556, 889, 667, 191, 333, 333, 389, 584, 278, 333, 278, 278, 556, 556, 556, 556, 556, 556, 556, 556, 556, 556, 278, 278, 584, 584, 584, 556, 1015, 667, 667, 722, 722, 667, 611, 778, 722, 278, 500, 667, 556, 833, 722, 778, 667, 778, 722, 667, 611, 722, 667, 944, 667, 667, 611, 278, 278, 278, 469, 556, 333, 556, 556, 500, 556, 556, 278, 556, 556, 222, 222, 500, 222, 833, 556, 556, 556, 556, 333, 500, 278, 556, 500, 722, 500, 500, 500, 334, 260, 334, 584];
const W_BOLD = [278, 333, 474, 556, 556, 889, 722, 238, 333, 333, 389, 584, 278, 333, 278, 278, 556, 556, 556, 556, 556, 556, 556, 556, 556, 556, 333, 333, 584, 584, 584, 611, 975, 722, 722, 722, 722, 667, 611, 778, 722, 278, 556, 722, 611, 833, 722, 778, 667, 778, 722, 667, 611, 722, 667, 944, 667, 667, 611, 333, 278, 333, 584, 556, 333, 556, 611, 556, 611, 556, 333, 611, 611, 278, 278, 556, 278, 889, 611, 611, 611, 611, 389, 556, 333, 611, 556, 778, 556, 556, 500, 389, 280, 389, 584];

const MAP: Record<string, string> = { "–": "-", "—": "-", "‘": "'", "’": "'", "“": '"', "”": '"', "…": "...", "•": "-", "→": "->", " ": " " };
/** Latin-1 safe text. Anything the standard PDF fonts cannot draw becomes "?". */
export const latin1 = (s: string) => Array.from(s.replace(/[\r\n\t]+/g, " ")).map((c) => MAP[c] ?? (c.charCodeAt(0) < 256 && c.charCodeAt(0) >= 32 ? c : "?")).join("");
const cw = (c: string, bold: boolean) => { const code = c.charCodeAt(0); return ((bold ? W_BOLD : W_REG)[code - 32] ?? 556); };
export const textWidth = (s: string, size: number, bold: boolean) => (Array.from(s).reduce((a, c) => a + cw(c, bold), 0) * size) / 1000;

export function wrap(text: string, width: number, size: number, bold: boolean): string[] {
  const out: string[] = []; let line = "";
  for (const word of latin1(text).split(" ").filter(Boolean)) {
    let w = word;
    while (textWidth(w, size, bold) > width) { // a single very long word: hard-split it
      let k = w.length; while (k > 1 && textWidth(w.slice(0, k), size, bold) > width) k--;
      if (line) { out.push(line); line = ""; }
      out.push(w.slice(0, k)); w = w.slice(k);
    }
    const next = line ? `${line} ${w}` : w;
    if (textWidth(next, size, bold) <= width) line = next; else { if (line) out.push(line); line = w; }
  }
  if (line) out.push(line);
  return out.length ? out : [""];
}

const BLUE = [0.114, 0.306, 0.847], INK = [0.059, 0.09, 0.165], MUTED = [0.392, 0.455, 0.545], RULE = [0.796, 0.835, 0.882], ZEBRA = [0.945, 0.961, 0.98];

export function buildPdf(r: Report, meta: { date: string }): Buffer {
  const PW = 595.28, PH = 841.89, M = 48, CW = PW - M * 2;
  const pages: string[][] = [];
  let ops: string[] = [], y = 0;
  const f = (n: number) => n.toFixed(2);
  const col = (c: number[], stroke = false) => `${c.map((v) => f(v)).join(" ")} ${stroke ? "RG" : "rg"}`;
  const esc = (s: string) => latin1(s).replace(/([\\()])/g, "\\$1");
  const text = (x: number, yy: number, s: string, size: number, bold: boolean, c: number[]) => ops.push(`BT ${col(c)} /${bold ? "F2" : "F1"} ${size} Tf ${f(x)} ${f(PH - yy)} Td (${esc(s)}) Tj ET`);
  const rect = (x: number, yy: number, w: number, h: number, c: number[]) => ops.push(`${col(c)} ${f(x)} ${f(PH - yy - h)} ${f(w)} ${f(h)} re f`);
  const box = (x: number, yy: number, w: number, h: number) => ops.push(`${col(RULE, true)} 0.6 w ${f(x)} ${f(PH - yy - h)} ${f(w)} ${f(h)} re S`);
  const page = () => { if (ops.length || pages.length === 0) pages.push(ops); ops = []; y = M; };
  const need = (h: number) => { if (y + h > PH - M - 18) { pages.push(ops); ops = []; y = M; } };

  ops = []; y = M;
  // title banner
  rect(0, 0, PW, 92, BLUE);
  const tl = wrap(r.title, CW, 20, true).slice(0, 2);
  tl.forEach((l, i) => text(M, 44 + i * 24, l, 20, true, [1, 1, 1]));
  text(M, 44 + tl.length * 24 - 2 + (tl.length === 1 ? 6 : 0), meta.date, 10, false, [0.86, 0.91, 1]);
  y = 92 + 22;

  const heading = (t: string) => { need(44); y += 8; text(M, y + 12, t, 13, true, BLUE); y += 18; ops.push(`${col(BLUE, true)} 1 w ${f(M)} ${f(PH - y)} m ${f(M + CW)} ${f(PH - y)} l S`); y += 10; };
  const sub = (t: string) => { need(30); y += 4; text(M, y + 10, t, 11, true, INK); y += 18; };
  const para = (t: string) => { for (const l of wrap(t, CW, 10.5, false)) { need(15); text(M, y + 10, l, 10.5, false, INK); y += 15; } y += 4; };
  const bullet = (t: string) => { const lines = wrap(t, CW - 16, 10.5, false); lines.forEach((l, i) => { need(15); if (i === 0) rect(M + 3, y + 5, 3.2, 3.2, BLUE); text(M + 14, y + 10, l, 10.5, false, INK); y += 15; }); y += 2; };
  const table = (head: string[], widths: number[], rows: string[][]) => {
    const total = widths.reduce((a, b) => a + b, 0), ws = widths.map((w) => (w / total) * CW), pad = 5, size = 9.5, lh = 12.5;
    const drawHead = () => { need(26); rect(M, y, CW, 22, BLUE); let x = M; head.forEach((h, i) => { text(x + pad, y + 14.5, h, size, true, [1, 1, 1]); x += ws[i]; }); y += 22; };
    drawHead();
    rows.forEach((row, ri) => {
      const cells = row.map((c, i) => wrap(c, ws[i] - pad * 2, size, false));
      const h = Math.max(...cells.map((c) => c.length)) * lh + pad * 2 - 2;
      if (y + h > PH - M - 18) { pages.push(ops); ops = []; y = M; drawHead(); }
      if (ri % 2) rect(M, y, CW, h, ZEBRA);
      let x = M; cells.forEach((c, i) => { c.forEach((l, k) => text(x + pad, y + pad + 9 + k * lh, l, size, false, INK)); box(x, y, ws[i], h); x += ws[i]; });
      y += h;
    });
    y += 10;
  };

  if (r.overview) { heading("Overview"); para(r.overview); }
  if (r.keyPoints.length) { heading("Key Points"); r.keyPoints.forEach(bullet); }
  if (r.topics.length) { heading("Discussion Notes"); for (const t of r.topics) { sub(t.heading); t.points.forEach(bullet); } }
  if (r.decisions.length) { heading("Decisions"); r.decisions.forEach(bullet); }
  if (r.actions.length) { heading("Action Items"); table(["Task", "Owner", "Due", "Priority"], [43, 20, 20, 17], r.actions.map((a) => [a.task, a.owner, a.due, a.priority])); }
  if (r.questions.length) { heading("Open Questions"); r.questions.forEach(bullet); }
  if (r.risks.length) { heading("Risks & Concerns"); r.risks.forEach(bullet); }
  if (!r.overview && !r.keyPoints.length && !r.topics.length && !r.actions.length) para("There was not enough discussion to summarise yet.");
  page();

  // assemble objects
  const objs: string[] = [];
  const N = pages.length;
  objs[1] = "<< /Type /Catalog /Pages 2 0 R >>";
  objs[2] = `<< /Type /Pages /Kids [${pages.map((_, i) => `${5 + i * 2} 0 R`).join(" ")}] /Count ${N} >>`;
  objs[3] = "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>";
  objs[4] = "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>";
  const footerTitle = latin1(r.title).slice(0, 70);
  pages.forEach((p, i) => {
    const foot = `BT ${col(MUTED)} /F1 8.5 Tf ${f(M)} ${f(28)} Td (${esc(footerTitle)}) Tj ET BT ${col(MUTED)} /F1 8.5 Tf ${f(PW - M - 60)} ${f(28)} Td (Page ${i + 1} of ${N}) Tj ET`;
    const stream = `${p.join("\n")}\n${foot}`;
    objs[5 + i * 2] = `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${f(PW)} ${f(PH)}] /Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> /Contents ${6 + i * 2} 0 R >>`;
    objs[6 + i * 2] = `<< /Length ${Buffer.byteLength(stream, "latin1")} >>\nstream\n${stream}\nendstream`;
  });
  let out = "%PDF-1.4\n"; const offsets: number[] = [];
  for (let i = 1; i < objs.length; i++) { offsets[i] = Buffer.byteLength(out, "latin1"); out += `${i} 0 obj\n${objs[i]}\nendobj\n`; }
  const xrefAt = Buffer.byteLength(out, "latin1");
  out += `xref\n0 ${objs.length}\n0000000000 65535 f \n${offsets.slice(1).map((o) => `${String(o).padStart(10, "0")} 00000 n \n`).join("")}trailer\n<< /Size ${objs.length} /Root 1 0 R >>\nstartxref\n${xrefAt}\n%%EOF`;
  return Buffer.from(out, "latin1");
}
