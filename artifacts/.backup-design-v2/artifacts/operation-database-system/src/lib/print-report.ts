/** Printable reports (open in a new window, the browser's "Save as PDF" does the rest). */
const esc = (v: unknown): string => String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c] as string);
const when = (iso: unknown): string => { const d = new Date(String(iso ?? "")); return Number.isNaN(d.getTime()) ? "" : d.toLocaleString("en-GB", { dateStyle: "medium", timeStyle: "short" }); };

export interface HandoverItem { id?: number; fromName?: string; toName?: string; createdAt?: string; ackAt?: string; status?: string; summary?: string; snapshot?: { openTickets?: number; urgent?: number; overdue?: number } | null }

export function handoverReportHtml(items: HandoverItem[], printedBy: string): string {
  const blocks = items.map((r) => `
    <section>
      <h2>${esc(r.fromName)} &rarr; ${esc(r.toName)}</h2>
      <p class="meta">Handed over ${esc(when(r.createdAt))} &middot; ${r.status === "acknowledged" ? `Acknowledged ${esc(when(r.ackAt))}` : "Not acknowledged yet"}</p>
      ${r.snapshot ? `<p class="meta">At hand-over: ${esc(r.snapshot.openTickets)} open tickets, ${esc(r.snapshot.urgent)} urgent, ${esc(r.snapshot.overdue)} overdue</p>` : ""}
      <pre>${esc(r.summary)}</pre>
    </section>`).join("");
  return `<!doctype html><html><head><meta charset="utf-8"><title>Shift handover report</title>
<style>body{font:14px/1.45 system-ui,Arial,sans-serif;margin:32px;color:#111}h1{font-size:20px;margin:0 0 4px}h2{font-size:15px;margin:0 0 2px}.meta{color:#555;margin:2px 0;font-size:12px}
section{border:1px solid #ccc;border-radius:8px;padding:12px 14px;margin:14px 0;break-inside:avoid}pre{white-space:pre-wrap;word-break:break-word;font:inherit;margin:8px 0 0}footer{color:#777;font-size:11px;margin-top:20px}</style></head>
<body><h1>Shift handover report</h1><p class="meta">${items.length} handover${items.length === 1 ? "" : "s"} &middot; printed by ${esc(printedBy)} on ${esc(when(new Date().toISOString()))}</p>${blocks || "<p>Nothing to print.</p>"}<footer>Digi-Touch</footer></body></html>`;
}

/** Opens the report in a new window and starts printing. Returns false when the browser blocked the pop-up. */
export function openPrintReport(html: string): boolean {
  const w = window.open("", "_blank");
  if (!w) return false;
  w.document.open(); w.document.write(html); w.document.close();
  w.focus();
  setTimeout(() => { try { w.print(); } catch { /* the person can press Ctrl+P */ } }, 300);
  return true;
}
