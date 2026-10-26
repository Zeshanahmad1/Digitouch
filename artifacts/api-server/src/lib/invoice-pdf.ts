import { PdfFlow, textWidth } from "./mini-pdf";
import { outstanding, paidOf, creditedOf, stateOf } from "./traffic-billing";
import type { Invoice } from "./traffic-billing";

export interface Seller { name: string; address: string[]; vat_no: string; email: string; bank: string[] }
export const DEFAULT_SELLER: Seller = { name: "Digi-Touch", address: [], vat_no: "", email: "", bank: [] };

const money = (n: number, cur: string): string => `${cur} ${n.toLocaleString("en-GB", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const qty = (n: number): string => n.toLocaleString("en-GB");

/** Seller details come from settings (INVOICE_* in the service); nothing about the company is hard-coded here. */
export function invoicePdf(inv: Invoice, seller: Seller, buyer: { address?: string[]; vat_no?: string } = {}, now = new Date()): Buffer {
  const f = new PdfFlow(`Invoice ${inv.number}`, `${seller.name} | ${inv.number}`);
  const d = f.doc;
  f.heading(inv.status === "draft" ? "DRAFT INVOICE" : inv.status === "void" ? "INVOICE (VOID)" : "INVOICE", 20);
  f.para(`${seller.name}${seller.vat_no ? `   VAT: ${seller.vat_no}` : ""}`, 10, 0.1);
  for (const l of seller.address) f.para(l, 9, 0.3);
  if (seller.email) f.para(seller.email, 9, 0.3);
  f.space(10);
  const topY = f.y;
  f.kv([["Invoice no.", inv.number], ["Issue date", inv.issued_at ? inv.issued_at.slice(0, 10) : "(not issued)"], ["Due date", inv.due_at], ["Period", `${inv.period_from} to ${inv.period_to}`], ["Billed on", inv.bill_on === "delivered" ? "Delivered messages" : "Submitted messages"], ["Status", stateOf(inv, now).replace("_", " ")]]);
  const afterLeft = f.y;
  f.y = topY;
  d.text(f.left + 300, f.y - 13, "Bill to", { size: 9, gray: 0.4 });
  d.text(f.left + 300, f.y - 26, inv.client_name, { size: 11, bold: true });
  let by = f.y - 39;
  for (const l of buyer.address ?? []) { d.text(f.left + 300, by, l, { size: 9, gray: 0.3 }); by -= 11; }
  if (buyer.vat_no) d.text(f.left + 300, by, `VAT: ${buyer.vat_no}`, { size: 9, gray: 0.3 });
  f.y = Math.min(afterLeft, by) - 10;

  f.table(
    [{ header: "Destination", width: 150 }, { header: "MCC-MNC", width: 70 }, { header: "Quantity", width: 80, align: "right" }, { header: `Rate (${inv.currency})`, width: 90, align: "right" }, { header: `Amount (${inv.currency})`, width: 100, align: "right" }],
    inv.lines.map((l) => [l.country, l.mcc_mnc, qty(l.qty), l.unrated ? "no rate" : l.rate.toFixed(6), l.unrated ? "-" : l.amount.toFixed(2)]),
  );
  f.space(6);
  const rx = f.right;
  const row = (label: string, value: string, bold = false) => {
    f.y -= 14;
    d.text(rx - 120, f.y, label, { size: 9.5, bold, align: "right" });
    d.text(rx, f.y, value, { size: 9.5, bold, align: "right" });
  };
  row("Subtotal", money(inv.subtotal, inv.currency));
  row(inv.reverse_charge ? "VAT (reverse charge)" : `VAT ${inv.vat_pct}%`, money(inv.vat, inv.currency));
  d.line(rx - 230, f.y - 4, rx, f.y - 4, 0.6, 0.3);
  f.y -= 4;
  row("Total", money(inv.total, inv.currency), true);
  if (paidOf(inv) > 0) row("Paid", `- ${money(paidOf(inv), inv.currency)}`);
  if (creditedOf(inv) > 0) row("Credit notes", `- ${money(creditedOf(inv), inv.currency)}`);
  if (inv.status === "issued") row("Amount due", money(outstanding(inv), inv.currency), true);
  f.space(14);
  if (inv.currency !== inv.base_currency) f.para(`Exchange rate used: 1 ${inv.base_currency} = ${inv.fx} ${inv.currency}.`, 8.5, 0.35);
  if (inv.reverse_charge) f.para("Reverse charge: the recipient accounts for VAT.", 8.5, 0.35);
  if (seller.bank.length) { f.sub("Payment details"); for (const l of seller.bank) f.para(l, 9); }
  if (inv.warnings.length) { f.sub("Notes"); for (const w of inv.warnings) f.para(w, 8.5, 0.35); }
  void textWidth;
  return f.build();
}
