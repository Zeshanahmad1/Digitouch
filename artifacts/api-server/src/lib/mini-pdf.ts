/**
 * A tiny PDF writer with no dependencies (the project has no PDF library and no network at build time).
 * Supports A4 pages, Helvetica / Helvetica-Bold, text, lines, filled rectangles and a flowing layout (headings, key/value, tables)
 * with automatic page breaks and page numbers. Text is WinAnsi (Western European + euro); other characters print as "?".
 */
const A4 = { w: 595.28, h: 841.89 };
const W = [278, 278, 355, 556, 556, 889, 667, 191, 333, 333, 389, 584, 278, 333, 278, 278, 556, 556, 556, 556, 556, 556, 556, 556, 556, 556, 278, 278, 584, 584, 584, 556,
  1015, 667, 667, 722, 722, 667, 611, 778, 722, 278, 500, 667, 556, 833, 722, 778, 667, 778, 722, 667, 611, 722, 667, 944, 667, 667, 611, 278, 278, 278, 469, 556, 333,
  556, 556, 500, 556, 556, 278, 556, 556, 222, 222, 500, 222, 833, 556, 556, 556, 556, 333, 500, 278, 556, 500, 722, 500, 500, 500, 334, 260, 334, 584];

export function textWidth(s: string, size: number, bold = false): number {
  let w = 0;
  for (const ch of s) { const c = ch.charCodeAt(0); w += c >= 32 && c <= 126 ? W[c - 32] : c === 0x20ac ? 556 : 556; }
  return (w / 1000) * size * (bold ? 1.06 : 1);
}

function encode(s: string): string {
  let out = "";
  for (const ch of s) {
    const c = ch.charCodeAt(0);
    let code: number;
    if (ch === "\u20ac") code = 0x80;
    else if (ch === "\u2013" || ch === "\u2014") code = 0x2d;
    else if (ch === "\u2018" || ch === "\u2019") code = 0x27;
    else if (ch === "\u201c" || ch === "\u201d") code = 0x22;
    else if (c === 0x09) code = 0x20;
    else if (c >= 32 && c <= 126) code = c;
    else if (c >= 0xa0 && c <= 0xff) code = c;
    else code = 0x3f;
    if (code === 0x28 || code === 0x29 || code === 0x5c) out += "\\" + String.fromCharCode(code);
    else if (code > 126) out += "\\" + code.toString(8).padStart(3, "0");
    else out += String.fromCharCode(code);
  }
  return out;
}

const num = (n: number): string => (Math.round(n * 100) / 100).toString();
const gray = (g: number): string => `${num(g)} g`;

export interface TextOpts { size?: number; bold?: boolean; align?: "left" | "right" | "center"; gray?: number; width?: number }
export interface Col { header: string; width: number; align?: "left" | "right" }

export class PdfDoc {
  private pages: string[][] = [[]];
  title: string;
  constructor(title = "Document") { this.title = title; }
  streams(): string[][] { return this.pages; }
  get pageCount(): number { return this.pages.length; }
  addPage(): void { this.pages.push([]); }
  private cur(): string[] { return this.pages[this.pages.length - 1]; }
  pageAt(i: number): string[] { return this.pages[i]; }

  text(x: number, y: number, s: string, o: TextOpts = {}): void {
    const size = o.size ?? 10;
    let tx = x;
    const w = textWidth(s, size, o.bold);
    if (o.align === "right") tx = x - w;
    else if (o.align === "center") tx = x - w / 2;
    this.cur().push(`BT /${o.bold ? "F2" : "F1"} ${num(size)} Tf ${gray(o.gray ?? 0)} ${num(tx)} ${num(y)} Td (${encode(s)}) Tj ET`);
  }
  line(x1: number, y1: number, x2: number, y2: number, width = 0.5, g = 0.6): void {
    this.cur().push(`${num(width)} w ${num(g)} G ${num(x1)} ${num(y1)} m ${num(x2)} ${num(y2)} l S`);
  }
  rect(x: number, y: number, w: number, h: number, fillGray: number): void {
    this.cur().push(`${gray(fillGray)} ${num(x)} ${num(y)} ${num(w)} ${num(h)} re f 0 g`);
  }

  build(): Buffer {
    const n = this.pages.length;
    const objs: string[] = [];
    const pageObjIds: number[] = [];
    // 1 catalog, 2 pages, 3 F1, 4 F2, then (page, content) pairs
    objs[1] = "<< /Type /Catalog /Pages 2 0 R >>";
    objs[3] = "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>";
    objs[4] = "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>";
    for (let i = 0; i < n; i++) {
      const pageId = 5 + i * 2;
      const contentId = pageId + 1;
      pageObjIds.push(pageId);
      const stream = this.pages[i].join("\n");
      objs[pageId] = `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${A4.w} ${A4.h}] /Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> /Contents ${contentId} 0 R >>`;
      objs[contentId] = `<< /Length ${Buffer.byteLength(stream, "latin1")} >>\nstream\n${stream}\nendstream`;
    }
    objs[2] = `<< /Type /Pages /Kids [${pageObjIds.map((id) => `${id} 0 R`).join(" ")}] /Count ${n} >>`;
    const info = 5 + n * 2;
    objs[info] = `<< /Title (${encode(this.title)}) /Producer (Digi-Touch) >>`;
    let out = "%PDF-1.4\n";
    const offsets: number[] = [];
    for (let id = 1; id <= info; id++) {
      offsets[id] = Buffer.byteLength(out, "latin1");
      out += `${id} 0 obj\n${objs[id]}\nendobj\n`;
    }
    const xref = Buffer.byteLength(out, "latin1");
    out += `xref\n0 ${info + 1}\n0000000000 65535 f \n`;
    for (let id = 1; id <= info; id++) out += `${String(offsets[id]).padStart(10, "0")} 00000 n \n`;
    out += `trailer\n<< /Size ${info + 1} /Root 1 0 R /Info ${info} 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
    return Buffer.from(out, "latin1");
  }
}

/** Flowing layout on top of PdfDoc: keeps a cursor, breaks pages, numbers pages. */
export class PdfFlow {
  readonly doc: PdfDoc;
  readonly margin = 40;
  y: number;
  private footer: string;
  constructor(title: string, footer = "") {
    this.footer = footer;
    this.doc = new PdfDoc(title);
    this.y = A4.h - this.margin;
  }
  get left(): number { return this.margin; }
  get right(): number { return A4.w - this.margin; }
  get width(): number { return A4.w - this.margin * 2; }
  private ensure(h: number): void {
    if (this.y - h < this.margin + 20) { this.doc.addPage(); this.y = A4.h - this.margin; }
  }
  space(h = 8): void { this.y -= h; }
  heading(s: string, size = 16): void { this.ensure(size + 10); this.y -= size; this.doc.text(this.left, this.y, s, { size, bold: true }); this.y -= 6; }
  sub(s: string): void { this.ensure(16); this.y -= 11; this.doc.text(this.left, this.y, s, { size: 11, bold: true, gray: 0.15 }); this.y -= 4; }
  para(s: string, size = 9.5, g = 0.1): void {
    const words = s.split(/\s+/);
    let line = "";
    const lines: string[] = [];
    for (const w of words) {
      const t = line ? `${line} ${w}` : w;
      if (textWidth(t, size) > this.width && line) { lines.push(line); line = w; } else line = t;
    }
    if (line) lines.push(line);
    for (const l of lines) { this.ensure(size + 4); this.y -= size + 2; this.doc.text(this.left, this.y, l, { size, gray: g }); }
  }
  /** Label on the left, value on the right of a half-width block. */
  kv(pairs: Array<[string, string]>, labelW = 110): void {
    for (const [k, v] of pairs) {
      this.ensure(14); this.y -= 13;
      this.doc.text(this.left, this.y, k, { size: 9, gray: 0.4 });
      this.doc.text(this.left + labelW, this.y, v, { size: 9.5 });
    }
  }
  table(cols: Col[], rows: string[][], opts: { totals?: string[][]; zebra?: boolean } = {}): void {
    const total = cols.reduce((a, c) => a + c.width, 0);
    const scale = this.width / total;
    const xs: number[] = [];
    let x = this.left;
    for (const c of cols) { xs.push(x); x += c.width * scale; }
    const cell = (i: number, s: string, y: number, bold = false, g = 0.1) => {
      const c = cols[i];
      const w = c.width * scale - 6;
      let t = s;
      while (t.length > 1 && textWidth(t, 8.5, bold) > w) t = t.slice(0, -1);
      if (t !== s && t.length > 1) t = t.slice(0, -1) + "...";
      if (c.align === "right") this.doc.text(xs[i] + c.width * scale - 4, y, t, { size: 8.5, bold, align: "right", gray: g });
      else this.doc.text(xs[i] + 3, y, t, { size: 8.5, bold, gray: g });
    };
    const head = () => {
      this.ensure(22); this.y -= 15;
      this.doc.rect(this.left, this.y - 4, this.width, 16, 0.92);
      cols.forEach((c, i) => cell(i, c.header, this.y, true, 0.1));
      this.y -= 4;
    };
    head();
    const before = this.doc.pageCount;
    let n = 0;
    for (const r of rows) {
      if (this.y - 14 < this.margin + 20) { this.ensure(1000); head(); }
      this.y -= 13;
      if (opts.zebra !== false && n % 2 === 1) { /* zebra drawn under text: skip to keep the stream simple */ }
      r.forEach((s, i) => cell(i, s, this.y));
      this.doc.line(this.left, this.y - 3, this.right, this.y - 3, 0.25, 0.85);
      n++;
    }
    void before;
    for (const r of opts.totals ?? []) {
      this.ensure(16); this.y -= 14;
      r.forEach((s, i) => { if (s) cell(i, s, this.y, true, 0); });
    }
    this.y -= 4;
  }
  build(): Buffer {
    const n = this.doc.pageCount;
    for (let i = 0; i < n; i++) {
      // page numbers are added after layout, so they can say "page i of n"
      const stream = this.doc.streams()[i];
      const w = textWidth(`Page ${i + 1} of ${n}`, 8);
      stream.push(`BT /F1 8 Tf 0.45 g ${num(this.right - w)} 24 Td (Page ${i + 1} of ${n}) Tj ET`);
      if (this.footer) stream.push(`BT /F1 8 Tf 0.45 g ${num(this.left)} 24 Td (${encode(this.footer)}) Tj ET`);
    }
    return this.doc.build();
  }
}
