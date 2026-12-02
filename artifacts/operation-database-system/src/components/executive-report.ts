// @ts-nocheck -- loosely typed API payloads (see the note at the top of src/App.tsx)
import { resolveBrandLogo } from "@/lib/org-branding";
import { COPYRIGHT_YEAR, OWNER_NAME } from "@/components/legal";

/**
 * Styled, easy-to-explain executive brief. Opens a print-ready A4 page (Save as PDF from the print dialog).
 * Everything comes from the same /executive/summary data as the dashboard, so the numbers always match.
 */
const esc = (v) => String(v ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

function verdict(q) {
  const t = q.dash.totals;
  const pct = q.sla.compliancePct;
  if (t.slaBreached > 0 || q.network.down > 0) return { key: "act", label: "Action needed", note: "Some tickets are past their deadline or a device is down." };
  if (t.slaRisk > 0 || q.network.alarmsFiring > 0 || (pct != null && pct < 90)) return { key: "watch", label: "Keep an eye on it", note: "Nothing is overdue, but a few items could slip soon." };
  return { key: "ok", label: "All on track", note: "Tickets are being handled within their deadlines." };
}

function plainWords(q, days) {
  const t = q.dash.totals, out = [];
  out.push(`${plural(t.open, "ticket")} ${t.open === 1 ? "is" : "are"} open right now, and ${q.last7Days?.raised ?? 0} new ${q.last7Days?.raised === 1 ? "one was" : "ones were"} raised in the last ${days} days.`);
  if (q.sla.compliancePct != null) out.push(`${q.sla.compliancePct} out of every 100 resolved tickets were closed within their deadline.`);
  if (t.slaBreached > 0) out.push(`${plural(t.slaBreached, "ticket")} ${t.slaBreached === 1 ? "is" : "are"} already past the deadline and need${t.slaBreached === 1 ? "s" : ""} pushing.`);
  else out.push("No open ticket is past its deadline.");
  if (t.managementEscalations > 0) out.push(`${plural(t.managementEscalations, "ticket")} ${t.managementEscalations === 1 ? "is" : "are"} escalated to management.`);
  if (q.network.down > 0 || q.network.alarmsFiring > 0) out.push(`Network: ${plural(q.network.down, "device")} down and ${plural(q.network.alarmsFiring, "alarm")} firing.`);
  else out.push("Network: no device is down and no alarm is firing.");
  const wait = (q.appRequests?.pending ?? 0) + (q.appRequests?.needs_info ?? 0);
  if (wait > 0) out.push(`${plural(wait, "app request")} ${wait === 1 ? "is" : "are"} waiting for a decision.`);
  return out;
}

function trendSvg(data) {
  const W = 700, H = 150, pad = 22;
  const max = Math.max(1, ...data.map((d) => Math.max(d.raised, d.resolved)));
  const bw = (W - pad * 2) / Math.max(1, data.length);
  const y = (n) => H - pad - (n / max) * (H - pad * 2);
  const bars = data.map((d, i) => `<rect x="${(pad + i * bw + bw * 0.15).toFixed(1)}" y="${y(d.raised).toFixed(1)}" width="${(bw * 0.7).toFixed(1)}" height="${(H - pad - y(d.raised)).toFixed(1)}" rx="2" fill="#f59e0b"/>`).join("");
  const line = data.map((d, i) => `${i ? "L" : "M"}${(pad + i * bw + bw / 2).toFixed(1)},${y(d.resolved).toFixed(1)}`).join(" ");
  const base = `<line x1="${pad}" y1="${H - pad}" x2="${W - pad}" y2="${H - pad}" stroke="#cbd5e1"/>`;
  return `<svg viewBox="0 0 ${W} ${H}" width="100%" role="img" aria-label="Tickets raised and resolved per day">${base}${bars}<path d="${line}" fill="none" stroke="#059669" stroke-width="2.5"/><text x="${pad}" y="${H - 6}" font-size="10" fill="#64748b">${esc(data[0]?.day?.slice(5))}</text><text x="${W - pad}" y="${H - 6}" font-size="10" text-anchor="end" fill="#64748b">${esc(data[data.length - 1]?.day?.slice(5))}</text></svg>`;
}

const table = (head, rows, empty) => rows.length
  ? `<table><thead><tr>${head.map((h) => `<th>${esc(h)}</th>`).join("")}</tr></thead><tbody>${rows.map((r) => `<tr>${r.map((c) => `<td>${c}</td>`).join("")}</tr>`).join("")}</tbody></table>`
  : `<p class="empty">${esc(empty)}</p>`;

export function printExecutiveReport(q, days, org?: { companyName?: string | null; logoUrl?: string | null }) {
  const w = window.open("", "_blank", "width=900,height=1100");
  if (!w) return;
  const v = verdict(q), t = q.dash.totals, sla = q.sla;
  const rawLogo = resolveBrandLogo(org?.logoUrl);
  const logo = rawLogo.startsWith("/") ? `${window.location.origin}${rawLogo}` : rawLogo;
  const companyName = String(org?.companyName ?? "").trim() || "Digi-Touch";
  const when = new Date().toLocaleString([], { dateStyle: "long", timeStyle: "short" });
  const kpi = (label, value, sub, tone = "") => `<div class="kpi ${tone}"><span>${esc(label)}</span><b>${esc(value)}</b><small>${esc(sub)}</small></div>`;
  const kpis = [
    kpi("Open tickets", t.open, `${q.last7Days?.raised ?? 0} raised in ${days} days`),
    kpi("Closed on time", sla.compliancePct == null ? "—" : `${sla.compliancePct}%`, `${sla.withinSla} in time · ${sla.late} late`, sla.compliancePct == null ? "" : sla.compliancePct >= 90 ? "good" : sla.compliancePct >= 75 ? "warn" : "bad"),
    kpi("Average time to fix", q.avgHours == null ? "—" : `${q.avgHours} h`, `${sla.resolved} resolved`),
    kpi("Past deadline now", t.slaBreached, `${t.slaRisk} more due within 1 hour`, t.slaBreached > 0 ? "bad" : "good"),
    kpi("With management", t.managementEscalations, `${t.escalated} escalated in total`, t.managementEscalations > 0 ? "warn" : ""),
    kpi("Devices down", q.network.down, `${q.network.alarmsFiring} alarms firing`, q.network.down > 0 ? "bad" : "good"),
  ].join("");
  const attention = table(
    ["Ticket", "Customer", "Priority", "Owner"],
    (q.attention ?? []).slice(0, 8).map((x) => [`<b>${esc(x.ref)}</b>${x.breached ? ' <span class="tag">Past deadline</span>' : ""}<br><span class="muted">${esc(x.subject)}</span>`, esc(x.company || x.requesterName), `<span class="cap">${esc(x.priority)}</span>`, esc(x.assigneeName ?? "Unassigned")]),
    "Nothing urgent right now.",
  );
  const customers = table(["Customer", "Open", "Past due"], (q.customers ?? []).slice(0, 6).map((c) => [`<b>${esc(c.name)}</b>`, c.open, c.breached ? `<b class="red">${c.breached}</b>` : 0]), "No customer has open tickets.");
  const people = table(["Person", "Open", "Resolved"], (q.people ?? []).slice(0, 6).map((p) => [`<b>${esc(p.name)}</b>`, p.open, p.resolved]), "No assigned tickets yet.");
  const wait = (q.appRequests?.pending ?? 0) + (q.appRequests?.needs_info ?? 0);

  w.document.write(`<!doctype html><html><head><meta charset="utf-8"><title>Executive brief · ${esc(when)}</title><style>
  @page{size:A4;margin:14mm 12mm 16mm}
  *{box-sizing:border-box}
  html{-webkit-print-color-adjust:exact;print-color-adjust:exact}
  body{margin:0;font:13px/1.5 "Segoe UI",Roboto,Arial,sans-serif;color:#0f172a;background:#fff}
  .head{display:flex;align-items:center;gap:14px;background:#0f172a;color:#fff;border-radius:12px;padding:16px 18px;border-bottom:4px solid #facc15}
  .head img{width:48px;height:48px;border-radius:10px;object-fit:cover;background:#fff}
  .head h1{margin:0;font-size:20px;letter-spacing:.2px}.head p{margin:2px 0 0;color:#cbd5e1;font-size:12px}
  .status{margin:14px 0;padding:12px 16px;border-radius:12px;display:flex;align-items:center;gap:12px;border:2px solid}
  .status b{font-size:16px}.status.ok{background:#ecfdf5;border-color:#6ee7b7;color:#065f46}.status.watch{background:#fffbeb;border-color:#fcd34d;color:#92400e}.status.act{background:#fef2f2;border-color:#fca5a5;color:#991b1b}
  .dot{width:14px;height:14px;border-radius:50%;background:currentColor;flex:none}
  h2{break-after:avoid-page;page-break-after:avoid;font-size:13px;text-transform:uppercase;letter-spacing:.6px;color:#475569;margin:18px 0 8px}
  .box{border:2px solid #e2e8f0;border-radius:12px;padding:12px 14px;break-inside:avoid}
  ul.words{margin:0;padding-left:18px}ul.words li{margin:3px 0}
  .kpis{display:grid;grid-template-columns:repeat(3,1fr);gap:10px}
  .kpi{border:2px solid #e2e8f0;border-radius:12px;padding:10px 12px;break-inside:avoid;border-top:4px solid #94a3b8}
  .kpi span{display:block;font-size:11px;color:#64748b;font-weight:600}.kpi b{display:block;font-size:26px;line-height:1.15}.kpi small{color:#64748b;font-size:11px}
  .kpi.good{border-top-color:#10b981}.kpi.warn{border-top-color:#f59e0b}.kpi.bad{border-top-color:#ef4444}.kpi.bad b{color:#b91c1c}
  .cols{display:grid;grid-template-columns:1fr 1fr;gap:12px}
  table{width:100%;border-collapse:collapse;font-size:12px}th{text-align:left;font-size:10px;text-transform:uppercase;color:#64748b;border-bottom:2px solid #e2e8f0;padding:5px 6px}
  td{padding:6px;border-bottom:2px solid #f1f5f9;vertical-align:top}.muted{color:#64748b}.red{color:#b91c1c}.cap{text-transform:capitalize}
  .tag{background:#fee2e2;color:#991b1b;border-radius:99px;padding:1px 7px;font-size:10px;font-weight:700;white-space:nowrap}
  .empty{margin:0;color:#64748b}.legend{font-size:11px;color:#64748b;margin:4px 0 0}
  .decide{background:#fffbeb;border:2px solid #fcd34d;border-radius:12px;padding:10px 14px}
  .foot{margin-top:18px;padding-top:8px;border-top:2px solid #e2e8f0;color:#64748b;font-size:10.5px;display:flex;justify-content:space-between;gap:10px}
  .bar{position:sticky;top:0;background:#fef3c7;color:#78350f;padding:8px 14px;font-size:12px;text-align:center}
  @media print{.bar{display:none}}
  </style></head><body>
  <div class="bar">Choose <b>Save as PDF</b> as the destination in the print window. This bar is not printed.</div>
  <div style="padding:6px 2px">
  <div class="head"><img src="${esc(logo)}" alt="" onerror="this.style.display='none'"><div><h1>Executive Brief</h1><p>${esc(companyName)} Operations · last ${days} days · prepared ${esc(when)}</p></div></div>
  <div class="status ${v.key}"><span class="dot"></span><div><b>${esc(v.label)}</b><br>${esc(v.note)}</div></div>
  <h2>In plain words</h2><div class="box"><ul class="words">${plainWords(q, days).map((s) => `<li>${esc(s)}</li>`).join("")}</ul></div>
  <h2>The numbers that matter</h2><div class="kpis">${kpis}</div>
  <h2>Tickets raised and resolved each day</h2><div class="box">${trendSvg(q.trend ?? [])}<p class="legend"><b style="color:#f59e0b">■</b> Raised &nbsp; <b style="color:#059669">━</b> Resolved</p></div>
  <h2>Needs attention first</h2><div class="box">${attention}</div>
  <div class="cols"><div><h2>Customers affected</h2><div class="box">${customers}</div></div><div><h2>Team workload</h2><div class="box">${people}</div></div></div>
  ${wait > 0 ? `<h2>Waiting for your decision</h2><div class="decide"><b>${plural(wait, "app request")}</b> ${wait === 1 ? "is" : "are"} waiting for approval or more details.</div>` : ""}
  <div class="foot"><span>© ${COPYRIGHT_YEAR} ${esc(OWNER_NAME)}. All rights reserved.</span><span>Developed by ${esc(OWNER_NAME)} · Confidential, for internal use</span></div>
  </div>
  <script>window.addEventListener("load",function(){setTimeout(function(){window.print()},400)})</script>
  </body></html>`);
  w.document.close();
}
