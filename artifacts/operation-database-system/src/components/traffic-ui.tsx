// @ts-nocheck
/**
 * Shared helpers and the first three tabs of Traffic & Money (route /traffic-money): one place for traffic, invoices, credit, vendor reconciliation, rate changes,
 * route quality, fraud, the A2P wallboard, message trace, on-call paging, approvals and the CEO / Director cockpit.
 * Every number comes from the server (api-server/src/lib/traffic-*.ts). Tabs a person cannot use are not shown;
 * the server enforces the same rules, so a typed URL or a changed browser cannot get around them.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { apiFetch, apiUrl } from "@/lib/api-fetch";
import { billingApi } from "@/lib/billing-api";
import { BulkBar, Field, Pill, UploadButton, btnCls, cardCls, inputCls, primaryBtnCls, dangerBtnCls, tdCls, thCls } from "./billing-ui";

/* ------------------------------ helpers ------------------------------ */
const fmt = (n: unknown, d = 2) => (n === null || n === undefined || n === "" || Number.isNaN(Number(n)) ? "-" : Number(n).toLocaleString("en-GB", { minimumFractionDigits: d, maximumFractionDigits: d }));
const int = (n: unknown) => (n === null || n === undefined ? "-" : Number(n).toLocaleString("en-GB"));
const pct = (n: unknown) => (n === null || n === undefined ? "-" : `${n}%`);
const when = (iso: string) => (iso ? new Date(iso).toLocaleString("en-GB", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" }) : "");
const today = () => new Date().toISOString().slice(0, 10);
const daysAgo = (n: number) => new Date(Date.now() - n * 86400000).toISOString().slice(0, 10);
const tone = (s: string) => (["ok", "paid", "approved", "delivered", "operational", "match", "Active", "A", "B", "sent", "closed", "credited"].includes(s) ? "emerald" : ["warn", "part_paid", "pending", "issued", "medium", "C", "acknowledged", "open", "proposed", "degraded"].includes(s) ? "amber" : ["crit", "overdue", "breach", "rejected", "high", "D", "fake", "over_billed", "rate_mismatch", "Suspended", "void", "negative"].includes(s) ? "red" : "slate");

function useApi(path: string | null, deps: unknown[] = [], every = 0) {
  const [state, set] = useState({ data: null, error: "", loading: !!path });
  const [n, setN] = useState(0);
  useEffect(() => {
    if (!path) return;
    let live = true;
    const run = () => apiFetch(path).then((d) => live && set({ data: d, error: "", loading: false })).catch((e) => live && set((s) => ({ data: s.data, error: e?.message || "Could not load.", loading: false })));
    set((s) => ({ ...s, loading: true }));
    run();
    const t = every ? setInterval(run, every) : null;
    return () => { live = false; if (t) clearInterval(t); };
  }, [path, n, ...deps]);
  return { ...state, reload: () => setN((x) => x + 1) };
}
async function post(path: string, body: unknown = {}, method = "POST") { return apiFetch(path, { method, body: JSON.stringify(body) }); }
async function readFile(file: File): Promise<{ text?: string; data_base64?: string; filename: string }> {
  const isText = /\.(csv|txt|tsv)$/i.test(file.name);
  if (isText) return { text: await file.text(), filename: file.name };
  const buf = new Uint8Array(await file.arrayBuffer());
  let bin = ""; for (let i = 0; i < buf.length; i += 0x8000) bin += String.fromCharCode(...buf.subarray(i, i + 0x8000));
  return { data_base64: btoa(bin), filename: file.name };
}
async function download(path: string, name: string) {
  const r = await fetch(apiUrl(path), { credentials: "include" });
  if (!r.ok) { let m = `Download failed (${r.status}).`; try { m = (await r.json()).error || m; } catch { /* keep */ } throw new Error(m); }
  const url = URL.createObjectURL(await r.blob());
  const a = document.createElement("a"); a.href = url; a.download = name; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 2000);
}

function Msg({ m }: { m: { kind: "ok" | "err"; text: string } | null }) { return m ? <p className={`rounded-lg px-3 py-2 text-sm ${m.kind === "ok" ? "bg-emerald-500/10 text-emerald-600" : "bg-red-500/10 text-red-600"}`} role="status">{m.text}</p> : null; }
function Loading({ s }) { return s.error ? <p className="text-sm text-red-600">{s.error}</p> : s.loading && !s.data ? <p className="text-sm text-muted-foreground">Loading…</p> : null; }
function Table({ cols, rows, empty = "Nothing here yet." }: { cols: Array<[string, (r: any) => any, string?]>; rows: any[]; empty?: string }) {
  if (!rows?.length) return <p className="text-sm text-muted-foreground">{empty}</p>;
  return (
    <div className="overflow-x-auto"><table className="w-full text-sm"><thead><tr>{cols.map(([h, , a]) => <th key={h} className={`${thCls} ${a === "r" ? "text-right" : ""}`}>{h}</th>)}</tr></thead>
      <tbody>{rows.map((r, i) => <tr key={r.id ?? i} className="border-t border-border">{cols.map(([h, f, a]) => <td key={h} className={`${tdCls} ${a === "r" ? "text-right tabular-nums" : ""}`}>{f(r)}</td>)}</tr>)}</tbody></table></div>
  );
}
function Card({ title, right, children }: any) { return <section className={`${cardCls} space-y-3`}><div className="flex flex-wrap items-center justify-between gap-2"><h3 className="text-sm font-bold">{title}</h3>{right}</div>{children}</section>; }
function Kpi({ label, value, sub, bad }: any) { return <div className={`${cardCls} min-w-[150px] flex-1`}><p className="text-[11px] font-bold uppercase tracking-wide text-muted-foreground">{label}</p><p className={`text-2xl font-extrabold tabular-nums ${bad ? "text-red-600" : ""}`}>{value}</p>{sub ? <p className="text-xs text-muted-foreground">{sub}</p> : null}</div>; }
function Bars({ rows, k }: { rows: any[]; k: string }) {
  const max = Math.max(1, ...rows.map((r) => Number(r[k]) || 0));
  return <svg viewBox={`0 0 ${rows.length * 10} 60`} className="h-24 w-full" role="img" aria-label={`Daily ${k}`}>{rows.map((r, i) => <rect key={r.day} x={i * 10 + 1} width="8" y={60 - (Number(r[k]) / max) * 56} height={(Number(r[k]) / max) * 56} rx="1" className="fill-primary/70"><title>{`${r.day}: ${fmt(r[k])}`}</title></rect>)}</svg>;
}

/* ------------------------------ cockpit ------------------------------ */
function Cockpit({ me }) {
  const [from, setFrom] = useState(daysAgo(7)); const [to, setTo] = useState(daysAgo(1)); const [msg, setMsg] = useState(null);
  const s = useApi(`/traffic/cockpit?from=${from}&to=${to}`, []);
  const c = s.data;
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end gap-2">
        <Field label="From"><input type="date" className={inputCls} value={from} onChange={(e) => setFrom(e.target.value)} /></Field>
        <Field label="To"><input type="date" className={inputCls} value={to} onChange={(e) => setTo(e.target.value)} /></Field>
        <button className={btnCls} onClick={() => download(`/traffic/board-pack.pdf?from=${from}&to=${to}`, "board-pack.pdf").catch((e) => setMsg({ kind: "err", text: e.message }))}>Board pack (PDF)</button>
        {me.can_manage_money && <button className={btnCls} onClick={() => post("/traffic/board-pack/send").then(() => setMsg({ kind: "ok", text: "Board pack e-mailed." })).catch((e) => setMsg({ kind: "err", text: e.message }))}>E-mail board pack</button>}
      </div>
      <Msg m={msg} /><Loading s={s} />
      {c && <>
        <div className="flex flex-wrap gap-3">
          <Kpi label={`Revenue (${c.currency})`} value={fmt(c.kpis.revenue)} sub={`${c.kpis.revenue_delta_pct ?? "-"}% vs previous`} />
          <Kpi label="Margin" value={fmt(c.kpis.margin)} sub={`${pct(c.kpis.margin_pct)} of revenue`} bad={c.kpis.margin < 0} />
          <Kpi label="Volume (parts)" value={int(c.kpis.volume)} sub={`${c.kpis.volume_delta_pct ?? "-"}% vs previous`} />
          <Kpi label="Delivery rate" value={pct(c.kpis.dlr_pct)} />
          <Kpi label="Credit exposure" value={fmt(c.credit.exposure_total)} sub={`${c.credit.breaches} over limit, ${c.credit.critical} critical`} bad={c.credit.breaches > 0} />
          <Kpi label="Overdue invoices" value={c.receivables.overdue_invoices} sub={Object.entries(c.receivables.overdue).map(([k, v]) => `${k} ${fmt(v)}`).join(", ") || "none"} bad={c.receivables.overdue_invoices > 0} />
        </div>
        <div className="grid gap-4 lg:grid-cols-2">
          <Card title="Revenue, last 8 weeks"><Bars rows={c.daily} k="revenue" /></Card>
          <Card title="Forecast: next 7 days">{c.forecast ? <><Table cols={[["Day", (r) => r.day], ["Expected", (r) => fmt(r.expected), "r"], ["Range", (r) => `${fmt(r.low, 0)} – ${fmt(r.high, 0)}`, "r"]]} rows={c.forecast.days.slice(0, 7)} /><p className="text-xs text-muted-foreground">{c.forecast.method}. An estimate from past traffic: it cannot know about a client leaving or a price change not yet entered.</p></> : <p className="text-sm text-muted-foreground">Needs 14 days of traffic.</p>}</Card>
        </div>
        <div className="grid gap-4 lg:grid-cols-2">
          <Card title="Clients growing / shrinking"><Table cols={[["Client", (r) => r.name], ["Now", (r) => fmt(r.revenue), "r"], ["Before", (r) => fmt(r.prev_revenue), "r"], ["Change", (r) => <span className={r.delta < 0 ? "text-red-600" : "text-emerald-600"}>{fmt(r.delta)}</span>, "r"]]} rows={[...c.movers.clients_up, ...c.movers.clients_down]} empty="No movement." /></Card>
          <Card title="Destinations growing / shrinking"><Table cols={[["Country", (r) => r.name], ["Now", (r) => fmt(r.revenue), "r"], ["Before", (r) => fmt(r.prev_revenue), "r"], ["Change", (r) => <span className={r.delta < 0 ? "text-red-600" : "text-emerald-600"}>{fmt(r.delta)}</span>, "r"]]} rows={[...c.movers.countries_up, ...c.movers.countries_down]} empty="No movement." /></Card>
        </div>
        <Card title="Margin alerts"><Table cols={[["Client", (r) => r.client_id], ["Network", (r) => `${r.mcc_mnc} ${r.country}`], ["Issue", (r) => <Pill tone={r.kind === "negative" ? "red" : "amber"}>{r.kind === "negative" ? "Below cost" : r.kind === "unrated" ? "No rate" : "Margin fell"}</Pill>], ["Margin", (r) => pct(r.margin_pct), "r"], ["Was", (r) => pct(r.prev_margin_pct), "r"]]} rows={c.margin_alerts} empty="No margin problems." /></Card>
        <Card title="Needs a decision"><div className="flex flex-wrap gap-3 text-sm">
          <Pill tone={c.risk.fraud_high ? "red" : "emerald"}>{c.risk.fraud_high} high fraud alert(s)</Pill>
          <Pill tone={c.risk.vendors_poor ? "red" : "emerald"}>{c.risk.vendors_poor} poor vendor(s)</Pill>
          <Pill tone={c.risk.unrated_parts ? "amber" : "emerald"}>{int(c.risk.unrated_parts)} unrated parts (≈ {fmt(c.risk.missed_revenue)} not billed)</Pill>
          <Pill tone={c.risk.approvals_pending ? "amber" : "emerald"}>{c.risk.approvals_pending} approval(s) waiting</Pill>
        </div></Card>
      </>}
    </div>
  );
}

/* ------------------------------ wallboard ------------------------------ */
function Wallboard({ me }) {
  const s = useApi("/traffic/wallboard", [], 15000);
  const [inc, setInc] = useState(null); const [msg, setMsg] = useState(null);
  const w = s.data;
  return (
    <div className="space-y-4">
      <Loading s={s} />
      {w && <div className="flex flex-wrap gap-3">
        <Kpi label="Routes OK" value={w.counts.ok} /><Kpi label="Warning" value={w.counts.warn} bad={w.counts.warn > 0} /><Kpi label="Critical" value={w.counts.crit} bad={w.counts.crit > 0} /><Kpi label="No data" value={w.counts.unknown} />
        <Kpi label="Last hour (parts)" value={int(w.last_hour.submitted)} sub={`${w.last_hour.submitted ? Math.round((w.last_hour.delivered / w.last_hour.submitted) * 100) : 0}% delivered so far`} /><Kpi label="Open pages" value={w.open_pages} bad={w.open_pages > 0} />
      </div>}
      {w && <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">{w.vendors.map((v) => (
        <div key={v.vendor_id} className={`${cardCls} border-l-4 ${v.status === "crit" ? "border-l-red-500" : v.status === "warn" ? "border-l-amber-500" : v.status === "ok" ? "border-l-emerald-500" : "border-l-slate-400"}`}>
          <div className="flex items-center justify-between"><strong>{v.vendor_id}</strong><Pill tone={tone(v.status)}>{v.status === "unknown" ? "no data" : v.status}</Pill></div>
          <dl className="mt-2 grid grid-cols-2 gap-x-3 gap-y-1 text-xs"><dt className="text-muted-foreground">Bind</dt><dd>{v.bind}{v.heartbeat_age_s !== null ? ` (${v.heartbeat_age_s}s ago)` : ""}</dd><dt className="text-muted-foreground">TPS</dt><dd>{v.tps}/{v.tps_limit || "?"}{v.tps_pct !== null ? ` (${v.tps_pct}%)` : ""}</dd><dt className="text-muted-foreground">Queue</dt><dd>{int(v.queue_depth)}</dd><dt className="text-muted-foreground">Delivery rate</dt><dd>{pct(v.dlr_pct)} <span className="text-muted-foreground">({int(v.resolved)})</span></dd><dt className="text-muted-foreground">Report time</dt><dd>{v.avg_latency_ms === null ? "-" : `${Math.round(v.avg_latency_ms / 1000)} s`}</dd></dl>
          {v.reasons.length > 0 && <ul className="mt-2 list-disc pl-4 text-xs text-red-600">{v.reasons.map((r) => <li key={r}>{r}</li>)}</ul>}
        </div>))}{!w.vendors.length && <p className="text-sm text-muted-foreground">No active vendors. Add vendors in Billing & Routing and send heartbeats from the gateway.</p>}</div>}
      {me.can_manage_noc && <Card title="Route incidents" right={<button className={primaryBtnCls} onClick={() => post("/traffic/incidents/run").then((d) => { setInc(d.incidents); setMsg({ kind: "ok", text: `${d.incidents.length} incident(s) raised or refreshed.` }); s.reload(); }).catch((e) => setMsg({ kind: "err", text: e.message }))}>Check routes now</button>}>
        <p className="text-xs text-muted-foreground">Opens a NOC alarm for each bad route (a P1 also pages the person on call) and prepares the e-mail to the vendor. Repeats are not duplicated.</p><Msg m={msg} />
        {inc && <Table cols={[["Severity", (r) => <Pill tone={r.severity === "P1" ? "red" : "amber"}>{r.severity}</Pill>], ["Route", (r) => r.title], ["Why", (r) => r.summary], ["Failover", (r) => r.failover_to || "-"], ["Vendor e-mail", (r) => <button className={btnCls} onClick={() => navigator.clipboard?.writeText(`${r.vendor_email.subject}\n\n${r.vendor_email.text}`).then(() => setMsg({ kind: "ok", text: "E-mail text copied." }))}>Copy</button>]]} rows={inc} empty="All routes are healthy." />}
      </Card>}
    </div>
  );
}

/* ------------------------------ traffic ------------------------------ */
function Traffic({ me }) {
  const [from, setFrom] = useState(daysAgo(7)); const [to, setTo] = useState(today()); const [group, setGroup] = useState("day");
  const s = useApi(`/traffic/summary?from=${from}&to=${to}&group_by=${group}`, []);
  const imports = useApi("/traffic/imports", []);
  const file = useRef(null);
  const [f, setF] = useState({ default_client: "", default_vendor: "", mode: "add" }); const [res, setRes] = useState(null); const [msg, setMsg] = useState(null); const [busy, setBusy] = useState(false);
  const run = async (dry) => {
    const input = file.current?.files?.[0]; if (!input) { setMsg({ kind: "err", text: "Choose a CDR / DLR file (CSV or Excel)." }); return; }
    setBusy(true); setMsg(null);
    try { const body = { ...(await readFile(input)), ...f, dry_run: dry }; const d = await post("/traffic/import", body); setRes(d); setMsg({ kind: "ok", text: dry ? `Preview: ${d.accepted} rows readable, ${d.rejected} problem row(s). Nothing saved.` : `Imported ${d.accepted} rows into ${d.buckets} hourly totals.` }); if (!dry) { s.reload(); imports.reload(); } }
    catch (e) { setMsg({ kind: "err", text: e.message }); } finally { setBusy(false); }
  };
  return (
    <div className="space-y-4">
      {me.can_manage_noc && <Card title="Import CDR / DLR">
        <p className="text-xs text-muted-foreground">One row per message. Message text is never read or stored; phone numbers are kept only as a protected hash. A file imported twice is refused.</p>
        <div className="flex flex-wrap items-end gap-2">
          <UploadButton inputRef={file} accept=".csv,.txt,.tsv,.xlsx" label="Upload CDR / DLR file" ariaLabel="Upload CDR or DLR file" />
          <Field label="Client (if no column)"><input className={inputCls} value={f.default_client} onChange={(e) => setF({ ...f, default_client: e.target.value })} /></Field>
          <Field label="Vendor (if no column)"><input className={inputCls} value={f.default_vendor} onChange={(e) => setF({ ...f, default_vendor: e.target.value })} /></Field>
          <Field label="If hours already exist"><select className={inputCls} value={f.mode} onChange={(e) => setF({ ...f, mode: e.target.value })}><option value="add">Add to them</option><option value="replace">Replace them (corrected file)</option></select></Field>
          <button disabled={busy} className={btnCls} onClick={() => run(true)}>Preview</button><button disabled={busy} className={primaryBtnCls} onClick={() => run(false)}>Import</button><button disabled={busy} className={btnCls} onClick={() => { if (file.current) file.current.value = ""; setF({ default_client: "", default_vendor: "", mode: "add" }); setRes(null); setMsg(null); }}>✕ Clear all</button>
        </div>
        <Msg m={msg} />
        {res?.headers && <p className="text-xs text-muted-foreground">Columns understood as: {res.headers.map((h, i) => `${h} → ${res.mapping[i] || res.suggested_mapping?.[i] || "ignored"}`).join(" · ")}</p>}
        {res?.errors?.length > 0 && <details className="text-xs"><summary>{res.rejected} row(s) skipped</summary><ul className="list-disc pl-4">{res.errors.map((e) => <li key={e.row}>Row {e.row}: {e.reason}</li>)}</ul></details>}
      </Card>}
      <Card title="Traffic" right={<div className="flex flex-wrap items-end gap-2"><input type="date" className={inputCls} value={from} onChange={(e) => setFrom(e.target.value)} /><input type="date" className={inputCls} value={to} onChange={(e) => setTo(e.target.value)} /><select className={inputCls} value={group} onChange={(e) => setGroup(e.target.value)}>{["day", "client", "vendor", "country", "mcc", "day,client", "client,country", "vendor,country"].map((g) => <option key={g} value={g}>By {g.replace(",", " + ")}</option>)}</select></div>}>
        <Loading s={s} />
        {s.data && <Table cols={[...s.data.group_by.map((k) => [k, (r) => r[k]]), ["Submitted", (r) => int(r.submitted), "r"], ["Delivered", (r) => int(r.delivered), "r"], ["Failed", (r) => int(r.failed + r.rejected + r.expired), "r"], ["Pending", (r) => int(r.pending), "r"], ["Delivery rate", (r) => pct(r.dlr_pct), "r"], ["Report time", (r) => (r.avg_latency_ms === null ? "-" : `${Math.round(r.avg_latency_ms / 1000)} s`), "r"]]} rows={s.data.rows} empty="No traffic in this period. Import a file or connect the gateway feed." />}
      </Card>
      {imports.data && <Card title="Recent imports"><Table cols={[["When", (r) => when(r.at)], ["Source", (r) => r.name || r.source], ["Rows", (r) => int(r.accepted), "r"], ["Days", (r) => `${r.from} – ${r.to}`], ["By", (r) => r.by]]} rows={imports.data.imports.slice(0, 10)} /></Card>}
    </div>
  );
}

export { useApi, post, readFile, download, fmt, int, pct, when, today, daysAgo, tone, Msg, Loading, Table, Card, Kpi, Bars, Cockpit, Wallboard, Traffic };
