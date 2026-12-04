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
import { EmptyState, SectionPanel, StatMetric, StatusTag, type Tone } from "@/design-system/primitives";

const when = (iso?: string) => (iso ? new Date(iso).toLocaleString() : "—");
const num = (n: number) => (n ?? 0).toLocaleString();
const err = (m: any) => (m?.error ? <p className="tk-error" role="alert">{m.error?.message || "That did not work."}</p> : null);

const STATUS_META: Record<string, { label: string; tone: Tone }> = {
  connected: { label: "Connected", tone: "success" },
  degraded: { label: "Degraded", tone: "warning" },
  failed: { label: "Failed", tone: "destructive" },
  unconfigured: { label: "Not connected", tone: "neutral" },
  simulated: { label: "Simulation only", tone: "info" },
};

const Pill = ({ s }: { s: string }) => {
  const m = STATUS_META[s] ?? { label: s, tone: "neutral" as Tone };
  return <StatusTag tone={m.tone} dot>{m.label}</StatusTag>;
};

const Field = ({ label, hint, wide, mono, children }: any) => (
  <label className={`fx-field${wide ? " wide" : ""}${mono ? " mono" : ""}`}>
    <span className="fx-label">{label}</span>
    {children}
    {hint ? <span className="fx-hint">{hint}</span> : null}
  </label>
);

const Msg = ({ m }: any) => (m?.error ? <div className="fx-note err" role="alert">{m.error?.message || "That did not work."}</div> : null);

const LABEL: Record<string, string> = {
  overview: "Overview",
  traffic: "Traffic",
  routes: "Routes & vendors",
  clients: "Clients",
  pricing: "Pricing",
  troubleshoot: "Troubleshoot",
  alarms: "Alarms",
  reports: "Reports",
  setup: "Setup",
};

const LINKS: Record<string, { text: string; to: [string, string][] }> = {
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
  const tabs: string[] = q.data?.tabs ?? ["overview"];
  return (
    <div className="tk-page space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="tk-title m-0">Alaris Labs</h1>
          <p className="tk-muted text-xs">SMS and telecom platform: connection state, traffic and the tools around it. Role scope enforced on server.</p>
        </div>
        <div className="ca-tabs flex-wrap" role="tablist" aria-label="Sections">
          {tabs.map((k: string) => (
            <button key={k} type="button" role="tab" aria-selected={tab === k} className={tab === k ? "is-active" : ""} onClick={() => setTab(k)}>
              {LABEL[k] ?? k}
            </button>
          ))}
        </div>
      </div>
      {q.isLoading && <div className="flex items-center gap-2 py-4 text-xs text-muted-foreground"><Loader2 className="animate-spin" size={16} /> Loading overview…</div>}
      {q.isError && <p className="tk-error" role="alert">The Alaris overview could not be loaded.</p>}
      {q.data && tab === "overview" && <Overview d={q.data} />}
      {q.data && tab === "traffic" && tabs.includes("traffic") && <Traffic />}
      {q.data && tab === "setup" && tabs.includes("setup") && <Setup />}
      {q.data && tab === "routes" && tabs.includes("routes") && <Actions />}
      {q.data && tab === "reports" && tabs.includes("reports") && <Reports />}
      {q.data && LINKS[tab] && tabs.includes(tab) && (
        <SectionPanel>
          <div className="space-y-3 text-sm">
            <p className="m-0">{LINKS[tab].text}</p>
            <div className="flex flex-wrap gap-2">
              {LINKS[tab].to.map(([href, label]: string[]) => (
                <Link key={href} href={href} className="fx-btn">{label} →</Link>
              ))}
            </div>
          </div>
        </SectionPanel>
      )}
    </div>
  );
}

function Overview({ d }: any) {
  const t = d.today;
  return (
    <div className="space-y-4">
      <SectionPanel title="Connection">
        <div className="space-y-2 text-xs">
          {d.connectors.length === 0 && (
            <div className="flex flex-wrap items-center gap-2 text-muted-foreground">
              <Pill s="unconfigured" />
              <span>No Alaris connector is set up yet. A Cloud Administrator adds it in the Integration Center; it shows Connected only after a real authenticated test.</span>
            </div>
          )}
          {d.connectors.map((c: any) => (
            <div key={c.id} className="flex flex-wrap items-center gap-2">
              <Pill s={c.status} />
              <strong>{c.name}</strong>
              <span className="text-muted-foreground tabular-nums">{c.reason}{c.lastTestAt ? ` Last test ${when(c.lastTestAt)}.` : ""}</span>
            </div>
          ))}
          <div className="text-muted-foreground tabular-nums">
            {d.adapter.note}
            {d.adapter.lastRun ? ` Last pull ${when(d.adapter.lastRun.at)}: ${d.adapter.lastRun.ok ? `${d.adapter.lastRun.rows} row(s) added` : `failed (${d.adapter.lastRun.error || "see Setup"})`}.` : ""}
          </div>
        </div>
      </SectionPanel>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6">
        <StatMetric label="Last data received" value={d.lastData ? when(d.lastData.at) : "Nothing yet"} sublabel={d.lastData ? d.lastData.source : "No feed recorded"} />
        <StatMetric label={`Messages today (${d.todayDate}, UTC)`} value={t ? num(t.submitted) : "No data"} sublabel={t ? "message parts submitted" : "Nothing recorded today"} />
        <StatMetric
          label="Delivery rate today"
          value={t && t.dlr_pct !== null ? `${t.dlr_pct}%` : "—"}
          sublabel={t ? `${num(t.delivered)} / ${num(t.resolved)} resolved` : undefined}
          tone={t && t.dlr_pct !== null && t.dlr_pct < 90 ? "warning" : "success"}
        />
        <StatMetric
          label="Alarms firing"
          value={d.alarms.firing}
          sublabel={`${d.alarms.mentioningAlaris} mention Alaris`}
          tone={d.alarms.mentioningAlaris ? "destructive" : "neutral"}
        />
        <StatMetric label="Open Alaris tickets" value={d.tickets.openMentioningAlaris} />
        {d.tabs.includes("routes") && (
          <StatMetric
            label="Route requests waiting"
            value={d.actions.waiting}
            sublabel={d.actions.canApprove ? "you can decide these" : undefined}
            tone={d.actions.waiting ? "warning" : "neutral"}
          />
        )}
      </div>

      <p className="text-xs text-muted-foreground m-0">{d.note}</p>
    </div>
  );
}

function Table({ title, rows }: any) {
  return (
    <SectionPanel title={title} noPadding>
      {rows.length === 0 ? (
        <div className="p-4"><EmptyState title="No data" subtitle="Records appear once traffic arrives for this slice." /></div>
      ) : (
        <div className="overflow-x-auto">
          <table className="tk-table w-full tabular-nums">
            <thead>
              <tr>
                <th>Name</th>
                <th className="text-right">Submitted</th>
                <th className="text-right">Delivered</th>
                <th className="text-right">Failed</th>
                <th className="text-right">Rejected</th>
                <th className="text-right">Delivery rate</th>
                <th className="text-right">Avg latency</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r: any) => (
                <tr key={r.name ?? r.hour}>
                  <td className="font-medium">{r.name ?? r.hour}</td>
                  <td className="text-right">{num(r.submitted)}</td>
                  <td className="text-right">{num(r.delivered)}</td>
                  <td className="text-right">{num(r.failed)}</td>
                  <td className="text-right">{num(r.rejected)}</td>
                  <td className="text-right">{r.dlr_pct === null ? "—" : `${r.dlr_pct}%`}</td>
                  <td className="text-right">{r.avg_latency_ms === null ? "—" : `${r.avg_latency_ms} ms`}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </SectionPanel>
  );
}

function Traffic() {
  const [days, setDays] = useState(1);
  const q = useQuery({ queryKey: ["alaris-traffic", days], queryFn: () => apiFetch<any>(`/alaris/traffic?days=${days}`) });
  const d = q.data;
  return (
    <div className="space-y-3">
      <div className="fx-seg" role="group" aria-label="Period">
        {[1, 3, 7, 14].map((n) => (
          <button key={n} type="button" aria-pressed={days === n} onClick={() => setDays(n)}>
            {n === 1 ? "Today" : `Last ${n} days`}
          </button>
        ))}
      </div>
      {q.isLoading && <div className="flex items-center gap-2 py-4 text-xs text-muted-foreground"><Loader2 className="animate-spin" size={16} /> Loading traffic…</div>}
      {q.isError && <p className="tk-error" role="alert">Traffic could not be loaded.</p>}
      {d && d.empty && <EmptyState title="No traffic recorded for this period" subtitle="Totals appear here when the gateway feed or a file import delivers data." />}
      {d && !d.empty && (
        <>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
            <StatMetric label="Submitted" value={num(d.totals.submitted)} />
            <StatMetric label="Delivered" value={num(d.totals.delivered)} tone="success" />
            <StatMetric label="Failed + rejected" value={num(d.totals.failed + d.totals.rejected)} tone="destructive" />
            <StatMetric label="Delivery rate" value={d.totals.dlr_pct === null ? "—" : `${d.totals.dlr_pct}%`} />
            <StatMetric label="Avg latency" value={d.totals.avg_latency_ms === null ? "—" : `${d.totals.avg_latency_ms} ms`} />
          </div>
          <Table title="By client" rows={d.byClient} />
          <Table title="By vendor" rows={d.byVendor} />
          <Table title="By network (MCC-MNC)" rows={d.byNetwork} />
          <Table title="By hour (UTC)" rows={d.byHour.slice(-72)} />
          <p className="text-xs text-muted-foreground m-0">{d.note}</p>
        </>
      )}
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
    <div className="space-y-3">
      <SectionPanel title="Connector">
        <div className="space-y-2 text-xs">
          {d.connectors.length === 0 && <p className="text-muted-foreground m-0">No Alaris connector yet. Create one of type "Alaris Labs / SMS &amp; telecom platform" in <Link href="/operations-center" className="text-primary underline">Cloud Operations</Link> (Integration Center), name the server secret, and press Test.</p>}
          {d.connectors.map((c: any) => <div key={c.id} className="flex flex-wrap items-center gap-2"><Pill s={c.status} /><strong>{c.name}</strong><span className="text-muted-foreground">{c.reason}</span></div>)}
        </div>
      </SectionPanel>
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
        {prev.data && <div className="fx-note overflow-x-auto"><div className="text-xs text-muted-foreground tabular-nums">Alaris sent {prev.data.received} row(s); {prev.data.mapped.length} mapped, {prev.data.skipped} skipped. {prev.data.note}</div>{prev.data.reasons.map((r: string) => <div key={r} className="tk-error">{r}</div>)}<pre className="m-0 text-[11px]">{JSON.stringify(prev.data.mapped, null, 1)}</pre></div>}
        {run.data && <p className="text-xs text-muted-foreground m-0 tabular-nums">{run.data.ok ? `Sync done: ${run.data.rowsIn} read, ${run.data.rowsOut} added, ${run.data.duplicate} already had, ${run.data.skipped} skipped.` : `Sync failed: ${run.data.error}`}</p>}
        <div className="fx-actions">
          <button type="button" className="fx-btn primary" disabled={save.isPending} onClick={() => save.mutate()}>{save.isPending ? "Saving…" : "Save settings"}</button>
          <button type="button" className="fx-btn" disabled={prev.isPending} onClick={() => prev.mutate()}>{prev.isPending ? "Loading…" : "Preview first 5 rows"}</button>
          <button type="button" className="fx-btn" disabled={run.isPending} onClick={() => run.mutate()}>{run.isPending ? "Syncing…" : "Run sync now"}</button>
        </div>
        <p className="fx-hint m-0">A new version is saved each time; earlier versions stay.{cur ? ` Current version saved by ${cur.savedBy} on ${when(cur.createdAt)}.` : ""}</p>
      </section>
      <SectionPanel title="Sync runs" noPadding>
        {d.runs.length === 0 ? <div className="p-4"><EmptyState title="No sync runs recorded yet" subtitle='Press "Run sync now" after saving the settings and creating the connector.' /></div> : (
          <div className="overflow-x-auto">
            <table className="tk-table w-full tabular-nums">
              <thead><tr><th>Started</th><th>By</th><th className="text-right">Read</th><th className="text-right">Added</th><th className="text-right">Skipped</th><th>Result</th></tr></thead>
              <tbody>{d.runs.map((r: any) => <tr key={r.id}><td>{when(r.startedAt)}</td><td>{r.trigger}</td><td className="text-right">{r.rowsIn}</td><td className="text-right">{r.rowsOut}</td><td className="text-right">{r.skipped}</td><td>{r.ok ? "OK" : r.error || "Failed"}</td></tr>)}</tbody>
            </table>
          </div>
        )}
      </SectionPanel>
    </div>
  );
}

const ACT_LABEL: Record<string, string> = { pending: "Waiting for approval", approved: "Approved", executed: "Done (automation answered OK)", recorded_only: "Approved, not applied on the switch", failed: "Automation failed", applied_manually: "Applied on the switch (confirmed)", rejected: "Rejected", cancelled: "Cancelled" };
const ACT_TONE: Record<string, Tone> = { pending: "warning", executed: "success", applied_manually: "success", recorded_only: "warning", failed: "destructive", rejected: "neutral", cancelled: "neutral", approved: "primary" };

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
    <div className="space-y-3">
      <p className="text-xs text-muted-foreground m-0">{d.note} {d.hook.configured ? "An automation is connected." : "No automation is connected, so approved requests are recorded and must be applied on the switch by hand."}</p>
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
        </section>
      )}
      <Msg m={act} />
      {d.actions.length === 0 && <EmptyState title="No route requests yet" subtitle="Approved isolate or release requests will appear here with their full audit trail." />}
      <div className="space-y-2.5">
        {d.actions.map((x: any) => (
          <div key={x.id} className="tk-card tk-detail space-y-1.5">
            <div className="flex flex-wrap items-center gap-2">
              <strong>{x.action === "isolate" ? "Isolate" : "Release"} {x.route}</strong>
              <StatusTag tone={ACT_TONE[x.status] ?? "neutral"}>{ACT_LABEL[x.status] ?? x.status}</StatusTag>
            </div>
            <div className="text-xs text-muted-foreground tabular-nums">{x.reason} Asked by {x.requestedBy}, {when(x.requestedAt)}.</div>
            {x.events.map((e: any) => (
              <div key={e.id} className="text-xs text-muted-foreground tabular-nums">
                {when(e.at)}: {e.type.replace("_", " ")} {e.by ? `by ${e.by}` : ""}{e.note ? ` (${e.note})` : ""}{e.result ? ` - ${e.result}` : ""}
              </div>
            ))}
            {x.status === "pending" && !x.mine && d.can.approve && (
              <div className="flex flex-wrap items-center gap-2 pt-1">
                <div className="fx-field min-w-[220px]"><input placeholder="Note (needed to reject)" value={notes[x.id] ?? ""} onChange={(e) => setNotes({ ...notes, [x.id]: e.target.value })} /></div>
                <button type="button" className="fx-btn small primary" disabled={act.isPending} onClick={() => act.mutate({ path: `/alaris/actions/${x.id}/decision`, body: { decision: "approve", note: notes[x.id] ?? "" } })}>Approve</button>
                <button type="button" className="fx-btn small danger" disabled={act.isPending} onClick={() => act.mutate({ path: `/alaris/actions/${x.id}/decision`, body: { decision: "reject", note: notes[x.id] ?? "" } })}>Reject</button>
              </div>
            )}
            {x.status === "pending" && x.mine && <div><button type="button" className="fx-btn small" disabled={act.isPending} onClick={() => act.mutate({ path: `/alaris/actions/${x.id}/cancel`, body: {} })}>Cancel my request</button></div>}
            {(x.status === "failed" || x.status === "recorded_only") && !x.mine && d.can.approve && (
              <div className="flex flex-wrap gap-2 pt-1">
                {d.hook.configured && <button type="button" className="fx-btn small" disabled={act.isPending} onClick={() => act.mutate({ path: `/alaris/actions/${x.id}/followup`, body: { mode: "retry" } })}>Try the automation again</button>}
                <button type="button" className="fx-btn small" disabled={act.isPending} onClick={() => act.mutate({ path: `/alaris/actions/${x.id}/followup`, body: { mode: "applied" } })}>I applied it on the switch</button>
              </div>
            )}
          </div>
        ))}
      </div>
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
