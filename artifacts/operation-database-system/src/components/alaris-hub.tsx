// @ts-nocheck -- loosely typed API payloads (see the note at the top of src/App.tsx)
/**
 * Alaris Labs hub (Phase 9, steps A and B). One entry for everyone; the tabs shown follow the role (the API decides, not this page).
 * Overview and Traffic show real recorded data with honest empty states. The other tabs lead to the existing pages that already do the work
 * (Traffic & Money, Network Guard, Alarms, Support Hub, Billing & Routing, Executive). Setup (Cloud Administrator) saves connector settings.
 * Nothing here is sample data. Alaris data arrives by the scheduled pull (Setup), the gateway feed or a file import; the pull needs the Alaris field names filled in under Setup.
 */
import { useState } from "react";
import { Link } from "wouter";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Loader2 } from "lucide-react";
import { apiFetch, apiUrl, deviceId } from "@/lib/api-fetch";

const when = (iso?: string) => (iso ? new Date(iso).toLocaleString() : "—");
const num = (n: number) => (n ?? 0).toLocaleString();
const err = (m: any) => (m?.error ? <p className="tk-error" role="alert">{m.error?.message || "That did not work."}</p> : null);
const STATUS = { connected: ["Connected", "#16a34a"], degraded: ["Degraded", "#d97706"], failed: ["Failed", "#dc2626"], unconfigured: ["Not connected", "#6b7280"], simulated: ["Simulation only", "#9333ea"] };
const Pill = ({ s }: any) => <span className="hx-pill" style={{ background: (STATUS[s] ?? ["", "#6b7280"])[1] }}>{(STATUS[s] ?? [s])[0]}</span>;
const Stat = ({ l, v, note, color }: any) => <div className="tk-card tk-detail" style={{ minWidth: 150, borderLeft: color ? `4px solid ${color}` : undefined }}><div className="tk-muted" style={{ fontSize: 11 }}>{l}</div><div style={{ fontSize: 20, fontWeight: 700 }}>{v}</div>{note ? <div className="tk-muted" style={{ fontSize: 11 }}>{note}</div> : null}</div>;
const Field = ({ label, hint, wide, mono, children }: any) => <label className={`fx-field${wide ? " wide" : ""}${mono ? " mono" : ""}`}><span className="fx-label">{label}</span>{children}{hint ? <span className="fx-hint">{hint}</span> : null}</label>;
const Msg = ({ m }: any) => (m?.error ? <div className="fx-note err" role="alert">{m.error?.message || "That did not work."}</div> : null);
const LABEL = { overview: "Overview", traffic: "Traffic", routes: "Routes & vendors", clients: "Clients", pricing: "Pricing", troubleshoot: "Troubleshoot", alarms: "Alarms", reports: "Reports", setup: "Setup" };
const LINKS = {
  routes: { text: "Route quality, vendor scorecards and route blocks are in Traffic & Money and Network Guard.", to: [["/traffic-money", "Traffic & Money"], ["/network-guard", "Network Guard"]] },
  clients: { text: "Per-client traffic, credit limits, invoices and receivables are in Traffic & Money.", to: [["/traffic-money", "Traffic & Money"], ["/billing-routing", "Billing & Routing"]] },
  pricing: { text: "Rate cards, margin and rate changes are in Billing & Routing and Traffic & Money. Comparing against Alaris prices comes with the pull adapter.", to: [["/billing-routing", "Billing & Routing"], ["/traffic-money", "Traffic & Money"]] },
  troubleshoot: { text: "\"Why did this SMS not arrive?\" is the message trace in Traffic & Money (numbers are shown as hashes only; message text is never read). Link it from the ticket.", to: [["/traffic-money", "Message trace"], ["/support-hub", "Support Hub"]] },
  alarms: { text: "Alarms and route incidents come through the existing alarm pipeline.", to: [["/alarms", "Alarms"], ["/noc-playbook", "NOC Playbook"]] },
  reports: { text: "The weekly board pack and the CEO cockpit are made from the recorded traffic and finance data.", to: [["/traffic-money", "Board pack"], ["/executive", "Executive dashboard"]] },
};

export default function AlarisHubPage() {
  const [tab, setTab] = useState("overview");
  const q = useQuery({ queryKey: ["alaris-overview"], queryFn: () => apiFetch<any>("/alaris/overview"), refetchInterval: 60_000 });
  const tabs = q.data?.tabs ?? ["overview"];
  return (
    <div className="tk-page" style={{ display: "grid", gap: 12 }}>
      <div style={{ display: "flex", flexWrap: "wrap", justifyContent: "space-between", gap: 8, alignItems: "center" }}>
        <div><h1 className="tk-title" style={{ margin: 0 }}>Alaris Labs</h1>
          <div className="tk-muted" style={{ fontSize: 12 }}>SMS and telecom platform: connection state, traffic and the tools around it. What you see depends on your role.</div></div>
        <div className="ca-tabs" role="tablist" aria-label="Sections">{tabs.map((k: string) => <button key={k} type="button" role="tab" aria-selected={tab === k} className={tab === k ? "is-active" : ""} onClick={() => setTab(k)}>{LABEL[k] ?? k}</button>)}</div>
      </div>
      {q.isLoading && <Loader2 className="animate-spin" size={16} />}
      {q.isError && <p className="tk-error" role="alert">The Alaris overview could not be loaded.</p>}
      {q.data && tab === "overview" && <Overview d={q.data} />}
      {q.data && tab === "traffic" && tabs.includes("traffic") && <Traffic />}
      {q.data && tab === "setup" && tabs.includes("setup") && <Setup />}
      {q.data && tab === "routes" && tabs.includes("routes") && <Actions />}
      {q.data && tab === "reports" && tabs.includes("reports") && <Reports />}
      {q.data && LINKS[tab] && tabs.includes(tab) && (
        <div className="tk-card tk-detail" style={{ display: "grid", gap: 8 }}>
          <div>{LINKS[tab].text}</div>
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>{LINKS[tab].to.map(([href, label]: string[]) => <Link key={href} href={href} className="fx-btn">{label} →</Link>)}</div>
        </div>)}
    </div>
  );
}

function Overview({ d }: any) {
  const t = d.today;
  return (
    <div style={{ display: "grid", gap: 12 }}>
      <div className="tk-card tk-detail" style={{ display: "grid", gap: 8 }}>
        <h3 style={{ margin: 0, fontSize: 15 }}>Connection</h3>
        {d.connectors.length === 0 && <p className="tk-muted" style={{ margin: 0 }}><Pill s="unconfigured" /> No Alaris connector is set up yet. A Cloud Administrator adds it in the Integration Center; it shows Connected only after a real authenticated test.</p>}
        {d.connectors.map((c: any) => <div key={c.id} style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}><Pill s={c.status} /><strong>{c.name}</strong><span className="tk-muted" style={{ fontSize: 12 }}>{c.reason}{c.lastTestAt ? ` Last test ${when(c.lastTestAt)}.` : ""}</span></div>)}
        <div className="tk-muted" style={{ fontSize: 12 }}>{d.adapter.note}{d.adapter.lastRun ? ` Last pull ${when(d.adapter.lastRun.at)}: ${d.adapter.lastRun.ok ? `${d.adapter.lastRun.rows} row(s) added` : `failed (${d.adapter.lastRun.error || "see Setup"})`}.` : ""}</div>
      </div>
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
        <Stat l="Last data received" v={d.lastData ? when(d.lastData.at) : "Nothing yet"} note={d.lastData ? d.lastData.source : "No gateway feed, import or traffic totals recorded"} />
        <Stat l={`Messages today (${d.todayDate}, UTC)`} v={t ? num(t.submitted) : "No data"} note={t ? "message parts submitted" : "Nothing recorded for today"} />
        <Stat l="Delivery rate today" v={t && t.dlr_pct !== null ? `${t.dlr_pct}%` : "—"} note={t ? `${num(t.delivered)} delivered of ${num(t.resolved)} resolved` : ""} color={t && t.dlr_pct !== null && t.dlr_pct < 90 ? "#d97706" : undefined} />
        <Stat l="Alarms firing" v={d.alarms.firing} note={`${d.alarms.mentioningAlaris} mention Alaris`} color={d.alarms.mentioningAlaris ? "#dc2626" : undefined} />
        <Stat l="Open tickets about Alaris" v={d.tickets.openMentioningAlaris} />
        {d.tabs.includes("routes") && <Stat l="Route requests waiting" v={d.actions.waiting} note={d.actions.canApprove ? "you can decide these" : ""} color={d.actions.waiting ? "#d97706" : undefined} />}
      </div>
      <p className="tk-muted" style={{ fontSize: 12, margin: 0 }}>{d.note}</p>
    </div>
  );
}

function Table({ title, rows }: any) {
  return (
    <div className="tk-card tk-detail" style={{ overflowX: "auto" }}>
      <h3 style={{ margin: "0 0 6px", fontSize: 15 }}>{title}</h3>
      {rows.length === 0 ? <p className="tk-muted" style={{ margin: 0 }}>No data.</p> : (
        <table className="tk-table" style={{ width: "100%" }}>
          <thead><tr><th>Name</th><th>Submitted</th><th>Delivered</th><th>Failed</th><th>Rejected</th><th>Delivery rate</th><th>Avg latency</th></tr></thead>
          <tbody>{rows.map((r: any) => <tr key={r.name ?? r.hour}><td>{r.name ?? r.hour}</td><td>{num(r.submitted)}</td><td>{num(r.delivered)}</td><td>{num(r.failed)}</td><td>{num(r.rejected)}</td><td>{r.dlr_pct === null ? "—" : `${r.dlr_pct}%`}</td><td>{r.avg_latency_ms === null ? "—" : `${r.avg_latency_ms} ms`}</td></tr>)}</tbody>
        </table>)}
    </div>
  );
}
function Traffic() {
  const [days, setDays] = useState(1);
  const q = useQuery({ queryKey: ["alaris-traffic", days], queryFn: () => apiFetch<any>(`/alaris/traffic?days=${days}`) });
  const d = q.data;
  return (
    <div style={{ display: "grid", gap: 10 }}>
      <div className="fx-seg" role="group" aria-label="Period">{[1, 3, 7, 14].map((n) => <button key={n} type="button" aria-pressed={days === n} onClick={() => setDays(n)}>{n === 1 ? "Today" : `Last ${n} days`}</button>)}</div>
      {q.isLoading && <Loader2 className="animate-spin" size={16} />}
      {q.isError && <p className="tk-error" role="alert">Traffic could not be loaded.</p>}
      {d && d.empty && <p className="tk-muted" style={{ margin: 0 }}>No traffic is recorded for this period. It appears here when the gateway feed or a file import delivers data.</p>}
      {d && !d.empty && (<>
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
          <Stat l="Submitted" v={num(d.totals.submitted)} /><Stat l="Delivered" v={num(d.totals.delivered)} /><Stat l="Failed + rejected" v={num(d.totals.failed + d.totals.rejected)} />
          <Stat l="Delivery rate" v={d.totals.dlr_pct === null ? "—" : `${d.totals.dlr_pct}%`} /><Stat l="Avg latency" v={d.totals.avg_latency_ms === null ? "—" : `${d.totals.avg_latency_ms} ms`} />
        </div>
        <Table title="By client" rows={d.byClient} /><Table title="By vendor" rows={d.byVendor} /><Table title="By network (MCC-MNC)" rows={d.byNetwork} /><Table title="By hour (UTC)" rows={d.byHour.slice(-72)} />
        <p className="tk-muted" style={{ fontSize: 12, margin: 0 }}>{d.note}</p>
      </>)}
    </div>
  );
}

function Setup() {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ["alaris-setup"], queryFn: () => apiFetch<any>("/alaris/setup") });
  const [f, setF] = useState(null);
  const d = q.data;
  const cur = d?.current;
  const form = f ?? { traffic: cur?.endpoints?.traffic ?? "", dlr: cur?.endpoints?.dlr ?? "", rates: cur?.endpoints?.rates ?? "", accounts: cur?.endpoints?.accounts ?? "", pollEveryMin: cur?.pollEveryMin ?? 15, enabled: cur?.enabled ?? false, note: cur?.note ?? "", map: Object.entries(cur?.fieldMap ?? {}).map(([k, v]) => `${k}=${v}`).join("\n") };
  const set = (k: string) => (e: any) => setF({ ...form, [k]: e.target.type === "checkbox" ? e.target.checked : e.target.value });
  const save = useMutation({
    mutationFn: () => {
      const fieldMap = {};
      for (const line of form.map.split("\n").map((x: string) => x.trim()).filter(Boolean)) { const i = line.indexOf("="); fieldMap[line.slice(0, i).trim()] = line.slice(i + 1).trim(); }
      return apiFetch("/alaris/setup", { method: "POST", body: JSON.stringify({ endpoints: { traffic: form.traffic, dlr: form.dlr, rates: form.rates, accounts: form.accounts }, fieldMap, pollEveryMin: Number(form.pollEveryMin), enabled: form.enabled, note: form.note }) });
    },
    onSuccess: () => { setF(null); qc.invalidateQueries({ queryKey: ["alaris-setup"] }); },
  });
  const prev = useMutation({ mutationFn: () => apiFetch<any>("/alaris/setup/preview", { method: "POST", body: "{}" }) });
  const run = useMutation({ mutationFn: () => apiFetch<any>("/alaris/setup/sync-now", { method: "POST", body: "{}" }), onSettled: () => { qc.invalidateQueries({ queryKey: ["alaris-setup"] }); qc.invalidateQueries({ queryKey: ["alaris-overview"] }); } });
  if (q.isLoading) return <Loader2 className="animate-spin" size={16} />;
  if (q.isError) return <p className="tk-error" role="alert">Setup could not be loaded.</p>;
  return (
    <div style={{ display: "grid", gap: 10 }}>
      <div className="tk-card tk-detail" style={{ display: "grid", gap: 6 }}>
        <h3 style={{ margin: 0, fontSize: 15 }}>Connector</h3>
        {d.connectors.length === 0 && <p className="tk-muted" style={{ margin: 0 }}>No Alaris connector yet. Create one of type "Alaris Labs / SMS & telecom platform" in <Link href="/operations-center">Cloud Operations</Link> (Integration Center), name the server secret, and press Test.</p>}
        {d.connectors.map((c: any) => <div key={c.id} style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}><Pill s={c.status} /><strong>{c.name}</strong><span className="tk-muted" style={{ fontSize: 12 }}>{c.reason}</span></div>)}
      </div>
      <section className="fx-section">
        <div className="fx-section-head"><span className="fx-step" aria-hidden="true">1</span><div><h3 className="fx-title">Data mapping and schedule</h3><p className="fx-sub">{d.adapter.note} Paths are relative to the connector's address; a full address is refused.</p></div></div>
        <div className="fx-grid">
          {["traffic", "dlr", "rates", "accounts"].map((k) => <Field key={k} label={`${k[0].toUpperCase() + k.slice(1)} path`} hint={k === "traffic" ? "Pulled on every sync." : "Saved only for now."}><input value={form[k]} onChange={set(k)} placeholder="/api/..." maxLength={200} /></Field>)}
          <Field label="Poll every (minutes)" hint="5 to 1440."><input type="number" min={5} max={1440} value={form.pollEveryMin} onChange={set("pollEveryMin")} /></Field>
        </div>
        <label className="fx-check"><input type="checkbox" checked={form.enabled} onChange={set("enabled")} /> <span><strong>Sync on</strong> (scheduled pull). Needs ALARIS_SYNC=on on the server.</span></label>
        <Field label="Field map" hint="One per line: our_field=alaris_field" mono wide><textarea rows={6} value={form.map} onChange={set("map")} placeholder={"submitted=sent_parts\ndelivered=delivered_parts"} /></Field>
        <Field label="Note (optional)" wide><input value={form.note} onChange={set("note")} maxLength={300} /></Field>
        <Msg m={save} /><Msg m={prev} /><Msg m={run} />
        {prev.data && <div className="fx-note" style={{ overflowX: "auto" }}><div className="tk-muted" style={{ fontSize: 12 }}>Alaris sent {prev.data.received} row(s); {prev.data.mapped.length} mapped, {prev.data.skipped} skipped. {prev.data.note}</div>{prev.data.reasons.map((r: string) => <div key={r} className="tk-error">{r}</div>)}<pre style={{ margin: 0, fontSize: 11 }}>{JSON.stringify(prev.data.mapped, null, 1)}</pre></div>}
        {run.data && <p className="tk-muted" style={{ margin: 0 }}>{run.data.ok ? `Sync done: ${run.data.rowsIn} read, ${run.data.rowsOut} added, ${run.data.duplicate} already had, ${run.data.skipped} skipped.` : `Sync failed: ${run.data.error}`}</p>}
        <div className="fx-actions">
          <button type="button" className="fx-btn primary" disabled={save.isPending} onClick={() => save.mutate()}>{save.isPending ? "Saving…" : "Save settings"}</button>
          <button type="button" className="fx-btn" disabled={prev.isPending} onClick={() => prev.mutate()}>{prev.isPending ? "Loading…" : "Preview first 5 rows"}</button>
          <button type="button" className="fx-btn" disabled={run.isPending} onClick={() => run.mutate()}>{run.isPending ? "Syncing…" : "Run sync now"}</button>
        </div>
        <p className="fx-hint" style={{ margin: 0 }}>A new version is saved each time; earlier versions stay.{cur ? ` Current version saved by ${cur.savedBy} on ${when(cur.createdAt)}.` : ""}</p>
      </section>
      <div className="tk-card tk-detail" style={{ overflowX: "auto" }}>
        <h3 style={{ margin: "0 0 6px", fontSize: 15 }}>Sync runs</h3>
        {d.runs.length === 0 ? <p className="tk-muted" style={{ margin: 0 }}>No sync runs recorded yet. Press "Run sync now" after saving the settings and creating the connector.</p> : (
          <table className="tk-table" style={{ width: "100%" }}><thead><tr><th>Started</th><th>By</th><th>Read</th><th>Added</th><th>Skipped</th><th>Result</th></tr></thead>
            <tbody>{d.runs.map((r: any) => <tr key={r.id}><td>{when(r.startedAt)}</td><td>{r.trigger}</td><td>{r.rowsIn}</td><td>{r.rowsOut}</td><td>{r.skipped}</td><td>{r.ok ? "OK" : r.error || "Failed"}</td></tr>)}</tbody></table>)}
      </div>
    </div>
  );
}

const ACT_LABEL = { pending: "Waiting for approval", approved: "Approved", executed: "Done (automation answered OK)", recorded_only: "Approved, not applied on the switch", failed: "Automation failed", applied_manually: "Applied on the switch (confirmed)", rejected: "Rejected", cancelled: "Cancelled" };
const ACT_COLOR = { pending: "#d97706", executed: "#16a34a", applied_manually: "#16a34a", recorded_only: "#d97706", failed: "#dc2626", rejected: "#6b7280", cancelled: "#6b7280", approved: "#2563eb" };

function Actions() {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ["alaris-actions"], queryFn: () => apiFetch<any>("/alaris/actions"), refetchInterval: 30_000 });
  const [f, setF] = useState({ route: "", action: "isolate", reason: "" });
  const [notes, setNotes] = useState({});
  const done = () => { qc.invalidateQueries({ queryKey: ["alaris-actions"] }); qc.invalidateQueries({ queryKey: ["alaris-overview"] }); };
  const post = (path: string, body: any) => apiFetch<any>(path, { method: "POST", body: JSON.stringify(body) });
  const create = useMutation({ mutationFn: () => post("/alaris/actions", f), onSuccess: () => { setF({ route: "", action: "isolate", reason: "" }); done(); } });
  const act = useMutation({ mutationFn: (x: any) => post(x.path, x.body), onSuccess: done });
  const d = q.data;
  if (q.isLoading) return <Loader2 className="animate-spin" size={16} />;
  if (q.isError) return <p className="tk-error" role="alert">Route requests could not be loaded.</p>;
  return (
    <div style={{ display: "grid", gap: 10 }}>
      <p className="tk-muted" style={{ margin: 0, fontSize: 12 }}>{d.note} {d.hook.configured ? "An automation is connected." : "No automation is connected, so approved requests are recorded and must be applied on the switch by hand."}</p>
      {d.can.request && (
        <section className="fx-section">
          <div className="fx-section-head"><span className="fx-step" aria-hidden="true">+</span><div><h3 className="fx-title">Ask to isolate or release a route</h3><p className="fx-sub">A second person must approve before anything is applied.</p></div></div>
          <div className="fx-grid">
            <Field label="Route"><input value={f.route} maxLength={80} onChange={(e) => setF({ ...f, route: e.target.value })} placeholder="Route or vendor name" /></Field>
            <Field label="Action"><div className="fx-seg" role="group" aria-label="Action">{[["isolate", "Isolate"], ["release", "Release"]].map(([v, l]) => <button key={v} type="button" aria-pressed={f.action === v} onClick={() => setF({ ...f, action: v })}>{l}</button>)}</div></Field>
          </div>
          <Field label="Reason" hint={`${f.reason.trim().length}/10 characters minimum`} wide><input value={f.reason} maxLength={300} onChange={(e) => setF({ ...f, reason: e.target.value })} placeholder="What you saw" /></Field>
          <Msg m={create} />
          <div className="fx-actions"><button type="button" className="fx-btn primary" disabled={create.isPending || !f.route.trim() || f.reason.trim().length < 10} onClick={() => create.mutate()}>{create.isPending ? "Sending…" : "Send for approval"}</button></div>
        </section>)}
      <Msg m={act} />
      {d.actions.length === 0 && <p className="tk-muted" style={{ margin: 0 }}>No route requests yet.</p>}
      {d.actions.map((x: any) => (
        <div key={x.id} className="tk-card tk-detail" style={{ display: "grid", gap: 4, borderLeft: `4px solid ${ACT_COLOR[x.status] ?? "#6b7280"}` }}>
          <div><strong>{x.action === "isolate" ? "Isolate" : "Release"} {x.route}</strong> <span className="hx-pill" style={{ background: ACT_COLOR[x.status] ?? "#6b7280" }}>{ACT_LABEL[x.status] ?? x.status}</span></div>
          <div className="tk-muted" style={{ fontSize: 12 }}>{x.reason} Asked by {x.requestedBy}, {when(x.requestedAt)}.</div>
          {x.events.map((e: any) => <div key={e.id} className="tk-muted" style={{ fontSize: 12 }}>{when(e.at)}: {e.type.replace("_", " ")} {e.by ? `by ${e.by}` : ""}{e.note ? ` (${e.note})` : ""}{e.result ? ` - ${e.result}` : ""}</div>)}
          {x.status === "pending" && !x.mine && d.can.approve && (
            <div style={{ display: "flex", gap: 6, flexWrap: "wrap", alignItems: "center" }}>
              <div className="fx-field" style={{ minWidth: 220 }}><input placeholder="Note (needed to reject)" value={notes[x.id] ?? ""} onChange={(e) => setNotes({ ...notes, [x.id]: e.target.value })} /></div>
              <button type="button" className="fx-btn small primary" disabled={act.isPending} onClick={() => act.mutate({ path: `/alaris/actions/${x.id}/decision`, body: { decision: "approve", note: notes[x.id] ?? "" } })}>Approve</button>
              <button type="button" className="fx-btn small danger" disabled={act.isPending} onClick={() => act.mutate({ path: `/alaris/actions/${x.id}/decision`, body: { decision: "reject", note: notes[x.id] ?? "" } })}>Reject</button>
            </div>)}
          {x.status === "pending" && x.mine && <div><button type="button" className="fx-btn small" disabled={act.isPending} onClick={() => act.mutate({ path: `/alaris/actions/${x.id}/cancel`, body: {} })}>Cancel my request</button></div>}
          {(x.status === "failed" || x.status === "recorded_only") && !x.mine && d.can.approve && (
            <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
              {d.hook.configured && <button type="button" className="fx-btn small" disabled={act.isPending} onClick={() => act.mutate({ path: `/alaris/actions/${x.id}/followup`, body: { mode: "retry" } })}>Try the automation again</button>}
              <button type="button" className="fx-btn small" disabled={act.isPending} onClick={() => act.mutate({ path: `/alaris/actions/${x.id}/followup`, body: { mode: "applied" } })}>I applied it on the switch</button>
            </div>)}
        </div>))}
    </div>
  );
}

async function download(path: string, filename: string, setMsg: (m: string) => void) {
  setMsg("");
  try {
    const res = await fetch(apiUrl(path), { credentials: "include", headers: { "X-Device-Id": deviceId() } });
    if (!res.ok) throw new Error(`The download failed (${res.status}).`);
    const url = URL.createObjectURL(await res.blob());
    const a = document.createElement("a"); a.href = url; a.download = filename; a.click(); URL.revokeObjectURL(url);
  } catch (e: any) { setMsg(e?.message || "The download failed."); }
}
function Reports() {
  const [days, setDays] = useState(7);
  const [msg, setMsg] = useState("");
  return (
    <section className="fx-section">
      <div className="fx-section-head"><span className="fx-step" aria-hidden="true">↓</span><div><h3 className="fx-title">Alaris traffic report</h3><p className="fx-sub">Totals, and by client, vendor and network, from the recorded hourly totals (UTC). No phone numbers.</p></div></div>
      <div className="fx-seg" role="group" aria-label="Period">{[1, 3, 7, 14].map((n) => <button key={n} type="button" aria-pressed={days === n} onClick={() => setDays(n)}>{n === 1 ? "Today" : `Last ${n} days`}</button>)}</div>
      <div className="fx-actions">
        <button type="button" className="fx-btn primary" onClick={() => download(`/alaris/report.pdf?days=${days}`, `alaris-traffic-${days}d.pdf`, setMsg)}>Download PDF</button>
        <button type="button" className="fx-btn" onClick={() => download(`/alaris/report.csv?days=${days}`, `alaris-traffic-${days}d.csv`, setMsg)}>Download CSV (Excel)</button>
      </div>
      {msg && <div className="fx-note err" role="alert">{msg}</div>}
    </section>
  );
}
