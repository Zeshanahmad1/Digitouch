// @ts-nocheck
/** Traffic & Money: route quality, fraud, message trace, on-call, and the page shell (route /traffic-money). */
import { useState } from "react";
import { BulkBar, Field, Pill, btnCls, cardCls, inputCls, primaryBtnCls, dangerBtnCls } from "./billing-ui";
import { Card, Cockpit, Loading, Msg, Table, Traffic, Wallboard, daysAgo, fmt, int, pct, post, today, tone, useApi, when } from "./traffic-ui";
import { Approvals, Credit, Invoices, Rates, Recon, SettingsAudit } from "./traffic-finance";

const errText = (e) => ({ kind: "err", text: e?.message || "Something went wrong." });

/* ------------------------------ routes and vendors ------------------------------ */
function Routes({ me }) {
  const [days, setDays] = useState(7);
  const r = useApi(`/traffic/routing?hours=${days * 24}`, []); const cards = useApi(`/traffic/scorecards?days=${days}`, []); const probes = useApi("/traffic/probes", []);
  const [sel, setSel] = useState({}); const [msg, setMsg] = useState(null); const [paste, setPaste] = useState("");
  const addProbes = () => {
    const lines = paste.split("\n").map((l) => l.trim()).filter(Boolean).map((l) => l.split(/[,;\t]/).map((x) => x.trim()));
    const rows = lines.map(([vendor_id, mcc_mnc, sent_at, dlr, got, ms]) => ({ vendor_id, mcc_mnc, sent_at, dlr, handset_received: /^(y|yes|true|1)$/i.test(got) ? true : /^(n|no|false|0)$/i.test(got) ? false : null, dlr_ms: ms ? Number(ms) : null }));
    post("/traffic/probes", { probes: rows }).then((d) => { setMsg({ kind: "ok", text: `${d.added} test result(s) added.` }); setPaste(""); probes.reload(); cards.reload(); }).catch((e) => setMsg(errText(e)));
  };
  const stage = () => post("/traffic/routing/stage", { items: Object.keys(sel).filter((k) => sel[k]).map((k) => { const [client_id, mcc_mnc] = k.split("|"); return { client_id, mcc_mnc }; }) }).then((d) => { setMsg({ kind: "ok", text: `${d.staged} price(s) moved to Staging. Review and send them for approval in the Rates tab.` }); setSel({}); r.reload(); }).catch((e) => setMsg(errText(e)));
  return (
    <div className="space-y-4">
      <div className="flex items-end gap-2"><Field label="Look back"><select className={inputCls} value={days} onChange={(e) => setDays(Number(e.target.value))}>{[1, 3, 7, 14, 30].map((d) => <option key={d} value={d}>{d} day(s)</option>)}</select></Field></div>
      <Msg m={msg} /><Loading s={r} />
      <Card title="Vendor scorecards">{cards.data && <Table cols={[["Vendor", (c) => <strong>{c.vendor_id}</strong>], ["Grade", (c) => <Pill tone={tone(c.grade)}>{c.grade}</Pill>], ["Score", (c) => c.score ?? "-", "r"], ["Volume", (c) => `${int(c.volume)} (${c.share_pct}%)`, "r"], ["Delivery rate", (c) => pct(c.dlr_pct), "r"], ["Report time", (c) => (c.avg_latency_ms === null ? "-" : `${Math.round(c.avg_latency_ms / 1000)} s`), "r"], ["Price index", (c) => c.cost_index ?? "-", "r"], ["Fake-report test", (c) => <Pill tone={tone(c.fake_dlr)}>{c.fake_dlr.replace(/_/g, " ")}</Pill>], ["Flags", (c) => <span className="text-xs text-red-600">{c.flags.join(" · ")}</span>]]} rows={cards.data.scorecards} empty="No traffic yet." />}<p className="text-xs text-muted-foreground">Price index 100 = the middle price for the same networks. Lower is cheaper.</p></Card>
      <Card title="Quality-aware price proposals" right={null}>
        {r.data && me.can_manage_money && (() => { const keys = r.data.proposals.map((p) => `${p.client_id}|${p.mcc_mnc}`); const n = keys.filter((k) => sel[k]).length; return <BulkBar noun="proposal(s)" total={keys.length} count={n} onSelectAll={() => setSel(Object.fromEntries(keys.map((k) => [k, true])))} onClear={() => setSel({})}><button className={primaryBtnCls} disabled={n === 0} onClick={stage}>Move selected to Staging ({n})</button></BulkBar>; })()}
        {r.data && <Table cols={[["", (p) => me.can_manage_money && <input type="checkbox" checked={!!sel[`${p.client_id}|${p.mcc_mnc}`]} onChange={(e) => setSel({ ...sel, [`${p.client_id}|${p.mcc_mnc}`]: e.target.checked })} aria-label="select" />], ["Client", (p) => p.client_id], ["Network", (p) => `${p.mcc_mnc} ${p.country}`], ["Now", (p) => p.current_rate.toFixed(6), "r"], ["Proposed", (p) => p.proposed_rate.toFixed(6), "r"], ["Vendor", (p) => <>{p.vendor_id}{p.unproven && <span className="ml-1 text-xs text-amber-600">(little data)</span>}</>], ["Then", (p) => p.failover.join(", ") || "-"], ["Price of quality", (p) => pct(p.price_of_quality_pct), "r"], ["Why", (p) => <span className="text-xs">{p.reason}</span>]]} rows={r.data.proposals} empty="Every route already uses the cheapest vendor that meets its tier's quality bar." />}
        {r.data?.at_risk?.length > 0 && <div className="rounded-lg bg-red-500/10 p-3 text-sm text-red-700"><strong>Below the quality bar right now:</strong> {r.data.at_risk.map((a) => `${a.client_id} ${a.mcc_mnc} via ${a.vendor_id} (${a.dlr_pct}% < ${a.min}%)`).join("; ")}</div>}
      </Card>
      <Card title="Test-SMS results (catch fake delivery reports)">
        {probes.data && <Table cols={[["Vendor", (p) => p.vendor_id], ["Tests", (p) => p.probes, "r"], ["Said delivered", (p) => p.dlr_delivered, "r"], ["Phone got it", (p) => p.confirmed, "r"], ["Never arrived", (p) => p.unconfirmed, "r"], ["Not checked yet", (p) => p.pending_check, "r"], ["False reports", (p) => pct(p.false_dlr_pct), "r"], ["Verdict", (p) => <Pill tone={tone(p.verdict)}>{p.verdict.replace(/_/g, " ")}</Pill>]]} rows={probes.data.fake_dlr} empty="No test results yet." />}
        {me.can_manage_noc && <><Field label="Add results: vendor, MCC-MNC, sent time, DLR, phone received (yes/no/blank), DLR ms"><textarea className={`${inputCls} h-20 font-mono text-xs`} value={paste} onChange={(e) => setPaste(e.target.value)} placeholder="vendA, 410-01, 2026-10-25T10:00:00Z, DELIVRD, yes, 4200" /></Field><button className={btnCls} onClick={addProbes}>Add</button><button className={btnCls} disabled={!paste} onClick={() => setPaste("")}>✕ Clear all</button></>}
        <p className="text-xs text-muted-foreground">Send a few messages to your own phones through each vendor and record whether the phone really got the message. A vendor whose "delivered" reports are often wrong is flagged with statistical care: small samples are never accused.</p>
      </Card>
    </div>
  );
}

/* ------------------------------ fraud ------------------------------ */
function Fraud({ me }) {
  const [status, setStatus] = useState("open"); const s = useApi(`/traffic/fraud?status=${status}`, []); const [msg, setMsg] = useState(null);
  const [dismissId, setDismissId] = useState<number | null>(null);
  const [dismissNote, setDismissNote] = useState("");
  const act = (id, action, note = "") => {
    if (action === "dismiss" && !note.trim()) return;
    post(`/traffic/fraud/${id}/act`, { action, note, hours: 24 }).then(() => {
      setDismissId(null);
      setDismissNote("");
      setMsg({ kind: "ok", text: action === "dismiss" ? "Dismissed." : "Block proposed. A second person must approve it (Approvals tab)." });
      s.reload();
    }).catch((e) => setMsg(errText(e)));
  };
  return (
    <div className="space-y-4"><Msg m={msg} /><Loading s={s} />
      <Card title="Fraud shield: SMS pumping, spikes, new destinations" right={<div className="flex flex-wrap gap-2"><select className={inputCls} value={status} onChange={(e) => setStatus(e.target.value)}>{["open", "proposed", "blocked", "dismissed"].map((x) => <option key={x}>{x}</option>)}</select>{me.can_manage_noc && <button className={btnCls} onClick={() => post("/traffic/fraud/scan").then((d) => { setMsg({ kind: "ok", text: `${d.found} pattern(s) found, ${d.new} new.` }); s.reload(); }).catch((e) => setMsg(errText(e)))}>Scan now</button>}</div>}>
        {s.data && <Table cols={[["Seen", (a) => when(a.detected_at)], ["Severity", (a) => <Pill tone={tone(a.severity)}>{a.severity} · {a.score}</Pill>], ["Pattern", (a) => a.type.replace(/_/g, " ")], ["Client", (a) => a.client_id], ["Network", (a) => `${a.mcc_mnc} ${a.country}`], ["Parts/h", (a) => int(a.parts), "r"], ["Evidence", (a) => <ul className="list-disc pl-4 text-xs">{a.evidence.map((e) => <li key={e}>{e}</li>)}</ul>], ["", (a) => me.can_manage_noc && a.status === "open" && (dismissId === a.id ? (
          <div className="flex flex-wrap items-center gap-1">
            <input className={inputCls} placeholder="Reason not fraud…" value={dismissNote} onChange={(e) => setDismissNote(e.target.value)} />
            <button className={primaryBtnCls} disabled={!dismissNote.trim()} onClick={() => act(a.id, "dismiss", dismissNote)}>Confirm</button>
            <button className={btnCls} onClick={() => { setDismissId(null); setDismissNote(""); }}>Cancel</button>
          </div>
        ) : (
          <div className="flex gap-1">{a.action === "block_proposal" && <button className={dangerBtnCls} onClick={() => act(a.id, "propose_block")}>Propose block</button>}{a.action !== "block_proposal" && <button className={btnCls} onClick={() => act(a.id, "propose_block")}>Block…</button>}<button className={btnCls} onClick={() => { setDismissId(a.id); setDismissNote(""); }}>Not fraud</button></div>
        ))]]} rows={s.data.alerts} empty="Nothing in this list." />}
        {s.data?.blocks?.length > 0 && <p className="text-sm tabular-nums"><strong>Blocked now:</strong> {s.data.blocks.map((b) => `${b.client_id} → ${b.mcc_mnc} until ${when(b.until)}`).join("; ")}</p>}
        <p className="text-xs text-muted-foreground">These are warning signs, not proof. Nothing is blocked until a second person approves. The gateway reads the list from GET /api/v1/traffic/blocklist.</p>
      </Card>
    </div>
  );
}

/* ------------------------------ trace ------------------------------ */
function Trace() {
  const [q, setQ] = useState({ number: "", msg_id: "", from: daysAgo(7), to: today() }); const [res, setRes] = useState(null); const [msg, setMsg] = useState(null);
  const go = () => { const p = new URLSearchParams(); Object.entries(q).forEach(([k, v]) => v && p.set(k, v)); import("@/lib/api-fetch").then(({ apiFetch }) => apiFetch(`/traffic/trace?${p}`)).then((d) => { setRes(d); setMsg(d.results.length ? null : { kind: "err", text: d.note }); }).catch((e) => { setRes(null); setMsg(errText(e)); }); };
  return (
    <div className="space-y-4">
      <Card title="Why did this SMS not arrive?">
        <div className="flex flex-wrap items-end gap-2"><Field label="Phone number (+country code)"><input className={inputCls} value={q.number} onChange={(e) => setQ({ ...q, number: e.target.value })} placeholder="+923001234567" /></Field><Field label="or message ID"><input className={inputCls} value={q.msg_id} onChange={(e) => setQ({ ...q, msg_id: e.target.value })} /></Field><Field label="From"><input type="date" className={inputCls} value={q.from} onChange={(e) => setQ({ ...q, from: e.target.value })} /></Field><Field label="To"><input type="date" className={inputCls} value={q.to} onChange={(e) => setQ({ ...q, to: e.target.value })} /></Field><button className={primaryBtnCls} onClick={go}>Search</button></div>
        <p className="text-xs text-muted-foreground">Numbers are never stored in the clear: your search is matched against protected hashes, and the lookup is written to the audit trail without the full number.</p>
      </Card>
      <Msg m={msg} />
      {res?.results.map((r) => (
        <div key={r.ref + r.ts} className={`${cardCls} space-y-1 tabular-nums`}>
          <div className="flex flex-wrap items-center gap-2"><Pill tone={tone(r.status)}>{r.explanation.headline}</Pill><span className="text-sm">{when(r.ts)} · {r.client_id} → {r.mcc_mnc} via {r.vendor_id} · sender {r.sender || "-"}{r.number_hint ? ` · ${r.number_hint}` : ""}</span></div>
          <p className="text-sm">{r.explanation.en}</p><p className="text-sm text-muted-foreground" lang="ur-Latn">{r.explanation.ur}</p><p className="text-sm"><strong>Next step:</strong> {r.explanation.next_step}</p>
        </div>))}
    </div>
  );
}

/* ------------------------------ on call ------------------------------ */
function OnCall({ me }) {
  const now = useApi("/traffic/oncall", [], 30000); const pages = useApi("/traffic/pages", [], 15000); const [msg, setMsg] = useState(null); const [text, setText] = useState(null);
  const [paging, setPaging] = useState(false);
  const [pageText, setPageText] = useState("");
  const rota = now.data?.rota;
  const saveRota = () => { let parsed; try { parsed = JSON.parse(text); } catch { setMsg({ kind: "err", text: "That is not valid JSON." }); return; } post("/traffic/settings", { rota: parsed }, "PUT").then(() => { setMsg({ kind: "ok", text: "Rota saved." }); setText(null); now.reload(); }).catch((e) => setMsg(errText(e))); };
  const sendPage = () => {
    if (!pageText.trim()) return;
    post("/traffic/pages", { message: pageText.trim(), severity: "P1" }).then(() => {
      setMsg({ kind: "ok", text: "Page sent." });
      setPageText("");
      setPaging(false);
      pages.reload();
    }).catch((e) => setMsg(errText(e)));
  };
  return (
    <div className="space-y-4"><Msg m={msg} />
      <Card title="On call now">{now.data && <div className="flex flex-wrap gap-3 tabular-nums"><div className={cardCls}><p className="text-[11px] font-bold uppercase text-muted-foreground">Primary</p><p className="text-lg font-bold">{now.data.primary_name || "nobody set"}</p></div><div className={cardCls}><p className="text-[11px] font-bold uppercase text-muted-foreground">Secondary</p><p className="text-lg font-bold">{now.data.secondary_name || "none"}</p></div>{now.data.override && <Pill tone="amber">override active</Pill>}{pages.data?.mtta_minutes !== null && pages.data && <div className={cardCls}><p className="text-[11px] font-bold uppercase text-muted-foreground">Average time to acknowledge</p><p className="text-lg font-bold">{pages.data.mtta_minutes} min</p></div>}</div>}
        <p className="text-xs text-muted-foreground">Chain: {now.data?.chain.map((s) => `${s.after_min} min → ${s.target} (${s.channels.join("+")})`).join("  ·  ")}. Messages go through your own SMS / voice gateway (PAGER_SMS_URL / PAGER_VOICE_URL); without it paging is a recorded dry run. Only a person's verified mobile number is used.</p>
      </Card>
      <Card title="Pages" right={me.can_manage_noc && (!paging ? <button className={dangerBtnCls} onClick={() => setPaging(true)}>Page on-call now</button> : null)}>
        {paging && (
          <div className="mb-3 flex flex-wrap items-center gap-2 rounded-lg border border-destructive/30 bg-destructive/5 p-3">
            <input className={`${inputCls} flex-1 min-w-[220px]`} value={pageText} onChange={(e) => setPageText(e.target.value)} placeholder="Describe P1 incident for on-call engineer…" />
            <button className={dangerBtnCls} disabled={!pageText.trim()} onClick={sendPage}>Send P1 Page</button>
            <button className={btnCls} onClick={() => { setPaging(false); setPageText(""); }}>Cancel</button>
          </div>
        )}
        {pages.data && <Table cols={[["Opened", (p) => when(p.created_at)], ["Sev.", (p) => <Pill tone={p.severity === "P1" ? "red" : "amber"}>{p.severity}</Pill>], ["Message", (p) => p.message], ["State", (p) => (p.acked_by !== null ? <Pill tone="emerald">acknowledged in {p.ack_minutes} min</Pill> : p.resolved ? <Pill tone="slate">resolved</Pill> : <Pill tone="red">waiting</Pill>)], ["Steps sent", (p) => <span className="text-xs">{p.log.slice(-4).map((l) => `${l.channel}: ${l.result}`).join(" | ")}</span>], ["", (p) => p.acked_by === null && !p.resolved && <button className={primaryBtnCls} onClick={() => post(`/traffic/pages/${p.id}/ack`).then(() => { pages.reload(); }).catch((e) => setMsg(errText(e)))}>I have it</button>]]} rows={pages.data.pages} empty="No pages." />}
      </Card>
      {me.can_manage_noc && <Card title="Rota">
        <p className="text-xs text-muted-foreground">Layer 1 is the primary, layer 2 the secondary. <code>members</code> are team member IDs; <code>period_hours</code> is how long each person holds the phone (24 = daily, 168 = weekly); <code>start</code> is when the first person's turn began. Overrides replace a layer between two times.</p>
        <textarea className={`${inputCls} h-48 font-mono text-xs`} value={text ?? JSON.stringify(rota || { layers: [], overrides: [] }, null, 2)} onChange={(e) => setText(e.target.value)} /><div><button className={primaryBtnCls} onClick={saveRota} disabled={text === null}>Save rota</button></div>
      </Card>}
    </div>
  );
}

/* ------------------------------ shell ------------------------------ */
const TABS = [
  ["cockpit", "Cockpit", Cockpit, (m) => m.can_view_money], ["wallboard", "Wallboard", Wallboard, (m) => m.can_view_noc], ["traffic", "Traffic", Traffic, (m) => m.can_view_noc],
  ["invoices", "Invoices", Invoices, (m) => m.can_view_money], ["credit", "Credit & aging", Credit, (m) => m.can_view_money], ["recon", "Vendor bills", Recon, (m) => m.can_view_money],
  ["rates", "Rates & notices", Rates, (m) => m.can_view_money], ["routes", "Routes & vendors", Routes, (m) => m.can_view_noc], ["fraud", "Fraud shield", Fraud, (m) => m.can_view_noc],
  ["trace", "Message trace", Trace, (m) => m.can_view_noc], ["oncall", "On-call", OnCall, (m) => m.can_view_noc], ["approvals", "Approvals", Approvals, (m) => m.can_view_noc], ["settings", "Settings & audit", SettingsAudit, (m) => m.can_view_money],
];

export default function TrafficMoney() {
  const me = useApi("/traffic/me", []);
  const [tab, setTab] = useState(() => (typeof location !== "undefined" && location.hash ? location.hash.slice(1) : ""));
  if (me.error) return <p className="p-6 text-sm text-red-600">{me.error}</p>;
  if (!me.data) return <p className="p-6 text-sm text-muted-foreground">Loading…</p>;
  const tabs = TABS.filter(([, , , can]) => can(me.data));
  if (!tabs.length) return <p className="p-6 text-sm">This page is not available for your role.</p>;
  const cur = tabs.find(([id]) => id === tab) || tabs[0];
  const Body = cur[2];
  return (
    <div className="space-y-4 p-4 md:p-6">
      <header><h1 className="text-xl font-extrabold">Live Traffic Billing</h1><p className="text-sm text-muted-foreground">Traffic, invoices, credit, routes, fraud and the NOC wallboard in one place. Changes to money and routing need a second person's approval.</p></header>
      <nav className="flex flex-wrap gap-1 border-b border-border pb-2" aria-label="Sections">{tabs.map(([id, label]) => <button key={id} onClick={() => { setTab(id); try { history.replaceState(null, "", `#${id}`); } catch { /* ignore */ } }} className={`rounded-lg px-3 py-1.5 text-sm font-semibold ${cur[0] === id ? "bg-primary text-primary-foreground" : "hover:bg-muted"}`} aria-current={cur[0] === id ? "page" : undefined}>{label}</button>)}</nav>
      <Body me={me.data} key={cur[0]} />
    </div>
  );
}
