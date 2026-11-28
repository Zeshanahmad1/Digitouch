// @ts-nocheck -- loosely typed API payloads (see the note at the top of src/App.tsx)
/**
 * Network Penetration Testing & Messaging Assurance. Foundation: your access, approved test scope, integration status, settings, audit.
 * Later phases add the tabs for campaigns, SIM nodes, analytics, routes, fraud and incidents. The API enforces every rule; this page hides what would be refused.
 */
import { useState, Fragment } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Loader2 } from "lucide-react";
import { apiFetch } from "@/lib/api-fetch";
import ScopeTab from "./assurance-scope";
import ProvidersTab from "./assurance-providers";
import CampaignForm from "./assurance-campaign-form";
import "./assurance-ui.css";

const when = (iso?: string) => (iso ? new Date(iso).toLocaleString() : "-");
const post = (path: string, body: any = {}) => apiFetch<any>(path, { method: "POST", body: JSON.stringify(body) });
const Err = ({ m }: any) => (m?.error ? <p className="tk-error" role="alert">{m.error?.message || "That did not work."}</p> : null);
const Pill = ({ c, children }: any) => <span className="hx-pill" style={{ background: c }}>{children}</span>;
const STATE_COLOR = { connected: "#16a34a", failed: "#dc2626", pending_credentials: "#d97706", configured_untested: "#2563eb", not_applicable: "#64748b" };

export const TABS = [["overview", "Overview"], ["campaigns", "Campaigns"], ["providers", "Providers"], ["nodes", "SIM nodes"], ["integrations", "Integrations"], ["scope", "Test scope"], ["access", "Access"], ["settings", "Settings"], ["audit", "Audit"]];

export default function MessagingAssurancePage() {
  const [tab, setTab] = useState("overview");
  const me = useQuery({ queryKey: ["assurance-me"], queryFn: () => apiFetch<any>("/assurance/me") });
  if (me.isLoading) return <div className="tk-page"><Loader2 className="animate-spin" size={16} /></div>;
  if (me.isError || !me.data) return <div className="tk-page"><p className="tk-error" role="alert">Messaging Assurance could not be loaded.</p></div>;
  const can = (p: string) => me.data.permissions.includes(p);
  const tabs = TABS.filter(([id]) => (id === "access" ? can("users") : id === "settings" ? can("configure") : id === "audit" ? can("investigate") || can("configure") : true));
  return (
    <div className="tk-page" style={{ display: "grid", gap: 14 }}>
      <div>
        <h1 className="tk-title" style={{ margin: 0 }}>Network Testing & Messaging Assurance</h1>
        <div className="tk-muted" style={{ fontSize: 12 }}>Authorized testing only: approved numbers, SIMs, endpoints and senders. Nothing is shown as connected unless it really is.</div>
      </div>
      <div className="as-tabs-wrap"><div className="ca-tabs" role="tablist" aria-label="Messaging Assurance">
        {tabs.map(([id, label]) => <button key={id} role="tab" aria-selected={tab === id} type="button" className={tab === id ? "is-active" : ""} onClick={() => setTab(id)}>{label}</button>)}
      </div></div>
      {tab === "overview" && <Overview me={me.data} />}
      {tab === "campaigns" && <Campaigns goTo={setTab} />}
      {tab === "providers" && <ProvidersTab canManage={can("integrations") || can("configure")} />}
      {tab === "nodes" && <Nodes />}
      {tab === "integrations" && <Integrations canCheck={can("integrations") || can("configure")} />}
      {tab === "scope" && <ScopeTab />}
      {tab === "access" && <Access />}
      {tab === "settings" && <Settings />}
      {tab === "audit" && <Audit />}
    </div>
  );
}

function Overview({ me }: any) {
  const q = useQuery({ queryKey: ["assurance-int"], queryFn: () => apiFetch<any>("/assurance/integrations") });
  const counts = (q.data?.adapters ?? []).reduce((a: any, x: any) => { a[x.state] = (a[x.state] ?? 0) + 1; return a; }, {});
  return (
    <div style={{ display: "grid", gap: 10 }}>
      <div className="tk-card tk-detail" style={{ display: "grid", gap: 6 }}>
        <div><strong>{me.name}</strong> <Pill c="#2563eb">{me.profileLabel}</Pill></div>
        <div className="tk-muted" style={{ fontSize: 12 }}>What you may do:</div>
        <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>{me.all.map((p: string) => <Pill key={p} c={me.permissions.includes(p) ? "#16a34a" : "#94a3b8"}>{p}</Pill>)}</div>
      </div>
      <div className="tk-card tk-detail" style={{ display: "grid", gap: 6 }}>
        <strong>Integrations right now</strong>
        {q.isLoading && <Loader2 className="animate-spin" size={14} />}
        <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
          {Object.entries(counts).map(([s, n]: any) => <Pill key={s} c={STATE_COLOR[s]}>{n} {s.replace(/_/g, " ")}</Pill>)}
        </div>
        <div className="tk-muted" style={{ fontSize: 12 }}>Open the Integrations tab to see what each one needs.</div>
      </div>
    </div>
  );
}

function Integrations({ canCheck }: any) {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ["assurance-int"], queryFn: () => apiFetch<any>("/assurance/integrations") });
  const [msg, setMsg] = useState<Record<string, string>>({});
  const test = useMutation({
    mutationFn: (id: string) => post(`/assurance/integrations/${id}/check`),
    onSuccess: (r: any, id: string) => { setMsg((m) => ({ ...m, [id]: `${r.outcome === "ok" ? "Passed" : r.outcome === "pending_credentials" ? "Not tested" : "Failed"}: ${r.detail}` })); qc.invalidateQueries({ queryKey: ["assurance-int"] }); },
    onError: (e: any, id: string) => setMsg((m) => ({ ...m, [id]: e?.message || "The check could not run." })),
  });
  return (
    <div style={{ display: "grid", gap: 8 }}>
      {q.isLoading && <Loader2 className="animate-spin" size={16} />}
      {q.isError && <p className="tk-error" role="alert">Integrations could not be loaded.</p>}
      {q.data?.adapters.map((a: any) => (
        <div key={a.id} className="tk-card tk-detail" style={{ display: "grid", gap: 4, borderLeft: `4px solid ${STATE_COLOR[a.state]}` }}>
          <div><strong>{a.label}</strong> <Pill c={STATE_COLOR[a.state]}>{a.stateLabel}</Pill> <span className="tk-muted" style={{ fontSize: 12 }}>{a.channel}</span></div>
          <div style={{ fontSize: 12 }}>{a.how}</div>
          {a.env.length > 0 && <div className="tk-muted" style={{ fontSize: 12 }}>Server secrets: {a.env.map((e: any) => <code key={e.name} style={{ marginRight: 8 }}>{e.name} {e.set ? "✓" : "✗"}</code>)}{a.optionalEnv.map((e: any) => <code key={e.name} style={{ marginRight: 8, opacity: .7 }}>{e.name} {e.set ? "✓" : "(optional)"}</code>)}</div>}
          {a.lastCheck && <div className="tk-muted" style={{ fontSize: 12 }}>Last check {when(a.lastCheck.at)}: {a.lastCheck.ok ? "passed" : "failed"} {a.lastCheck.ms != null ? `(${a.lastCheck.ms} ms)` : ""} {a.lastCheck.detail}</div>}
          <div className="tk-muted" style={{ fontSize: 12 }}>{a.note}</div>
          {canCheck && a.live && <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}><button type="button" className="fx-btn small" disabled={test.isPending && test.variables === a.id} onClick={() => test.mutate(a.id)}>{test.isPending && test.variables === a.id ? "Testing…" : "Test connection"}</button>{msg[a.id] && <span style={{ fontSize: 12 }} role="status">{msg[a.id]}</span>}</div>}
        </div>))}
      <p className="tk-muted" style={{ fontSize: 12, margin: 0 }}>Secret values are set in the server secrets (Replit Secrets) and are never shown here.</p>
    </div>
  );
}

function Access() {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ["assurance-grants"], queryFn: () => apiFetch<any>("/assurance/grants") });
  const save = useMutation({ mutationFn: (v: any) => post("/assurance/grants", v), onSuccess: () => qc.invalidateQueries({ queryKey: ["assurance-grants"] }) });
  return (
    <div style={{ display: "grid", gap: 12 }}>
      <div className="fx-note">NOC members get L1, L2 or L3 from their NOC level. Here you can also give a member the Supervisor (can approve) or Security / Fraud Analyst profile. Managers keep their own role.</div>
      {q.isLoading && <Loader2 className="animate-spin" size={16} />}
      {q.isError && <p className="tk-error" role="alert">Access list could not be loaded.</p>}
      {q.data && <div className="tk-card" style={{ overflowX: "auto", padding: 0 }}>
        <table className="tk-table" style={{ width: "100%" }}>
          <thead><tr><th>Member</th><th>Email</th><th>Profile</th></tr></thead>
          <tbody>
            {q.data.members.length === 0 && <tr><td colSpan={3} className="tk-muted">No members.</td></tr>}
            {q.data.members.map((m: any) => (
              <tr key={m.id} style={{ cursor: "default" }}>
                <td><strong>{m.name}</strong></td><td className="tk-muted">{m.email}</td>
                <td><div className="fx-field" style={{ maxWidth: 260 }}><select value={m.granted} onChange={(e) => save.mutate({ memberId: m.id, profile: e.target.value })} aria-label={`Profile for ${m.name}`}>
                  <option value="">NOC level only</option>{q.data.profiles.map((p: any) => <option key={p.id} value={p.id}>{p.label}</option>)}
                </select></div></td>
              </tr>))}
          </tbody>
        </table>
      </div>}
      <Err m={save} />
    </div>
  );
}

function Settings() {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ["assurance-settings"], queryFn: () => apiFetch<any>("/assurance/settings") });
  const [f, setF] = useState<any>(null);
  const cur = f ?? q.data?.settings;
  const save = useMutation({ mutationFn: () => post("/assurance/settings", cur), onSuccess: () => { setF(null); qc.invalidateQueries({ queryKey: ["assurance-settings"] }); qc.invalidateQueries({ queryKey: ["assurance-me"] }); } });
  if (!cur) return <Loader2 className="animate-spin" size={16} />;
  const num = (k: string, label: string) => <label className="fx-field"><span className="fx-label">{label}</span><input type="number" value={cur[k]} onChange={(e) => setF({ ...cur, [k]: Number(e.target.value) })} /></label>;
  return (
    <div className="fx-section">
      <div className="fx-section-head"><div><h3 className="fx-title">Testing rules</h3><p className="fx-sub">Applies to every campaign. Saved changes are written to the audit trail.</p></div></div>
      <label className="fx-check"><input type="checkbox" checked={cur.productionNeedsApproval} onChange={(e) => setF({ ...cur, productionNeedsApproval: e.target.checked })} /> <span>Production tests need a second person's approval</span></label>
      <div className="fx-grid">{num("retryDelayMinutes", "Retry after (min)")}{num("maxRetries", "Max retries")}{num("delayedAfterSeconds", "Delayed after (sec)")}{num("maxBulk", "Max bulk size")}{num("timeoutMinutes", "No receipt after (min)")}{num("retentionDays", "Keep records (days)")}</div>
      <div className="fx-actions"><button type="button" className="fx-btn primary" disabled={save.isPending || !f} onClick={() => save.mutate()}>{save.isPending ? "Saving…" : "Save settings"}</button></div>
      <Err m={save} />
    </div>
  );
}

function Audit() {
  const q = useQuery({ queryKey: ["assurance-audit"], queryFn: () => apiFetch<any>("/assurance/audit") });
  return (
    <div style={{ display: "grid", gap: 12 }}>
      {q.isLoading && <Loader2 className="animate-spin" size={16} />}
      {q.isError && <p className="tk-error" role="alert">The audit trail could not be loaded.</p>}
      {q.data && <div><Pill c={q.data.verify.ok ? "#16a34a" : "#dc2626"}>{q.data.verify.ok ? `Chain intact (${q.data.verify.checked} entries)` : `Chain broken: ${q.data.verify.reason}`}</Pill></div>}
      {q.data && <div className="tk-card" style={{ overflowX: "auto", padding: 0 }}>
        <table className="tk-table" style={{ width: "100%", fontSize: 12.5 }}>
          <thead><tr><th>#</th><th>When</th><th>Action</th><th>By</th><th>Detail</th></tr></thead>
          <tbody>
            {q.data.entries.length === 0 && <tr><td colSpan={5} className="tk-muted">No entries yet.</td></tr>}
            {q.data.entries.map((e: any) => <tr key={e.seq} style={{ cursor: "default" }}><td>{e.seq}</td><td style={{ whiteSpace: "nowrap" }}>{when(e.at)}</td><td><strong>{e.action}</strong></td><td>{e.by}</td><td className="tk-muted" style={{ wordBreak: "break-word", maxWidth: 420 }}>{JSON.stringify(e.detail).slice(0, 300)}</td></tr>)}
          </tbody>
        </table>
      </div>}
    </div>
  );
}

/* ------------------------------ campaigns ------------------------------ */
const ST_COLOR = { pending: "#64748b", scheduled: "#2563eb", running: "#0891b2", successful: "#16a34a", failed: "#dc2626", delayed: "#d97706", inconclusive: "#7c3aed", cancelled: "#94a3b8" };

function Bar({ c }: any) {
  const parts = [["successful", c.successful], ["failed", c.failed], ["delayed", c.delayed], ["inconclusive", c.inconclusive], ["running", c.running + c.pending], ["cancelled", c.cancelled]];
  return (
    <div title={parts.map(([k, n]) => `${n} ${k}`).join(", ")} style={{ display: "flex", height: 8, borderRadius: 4, overflow: "hidden", background: "#e2e8f0", minWidth: 120 }} role="img" aria-label={`${c.successful} of ${c.total} successful`}>
      {c.total > 0 && parts.map(([k, n]: any) => n > 0 && <span key={k} style={{ width: `${(n / c.total) * 100}%`, background: ST_COLOR[k] }} />)}
    </div>
  );
}

function Campaigns({ goTo }: any) {
  const qc = useQueryClient();
  const [open, setOpen] = useState<number | null>(null);
  const [form, setForm] = useState<any>(null);
  const [editId, setEditId] = useState<number | null>(null);
  const q = useQuery({ queryKey: ["assurance-campaigns"], queryFn: () => apiFetch<any>("/assurance/campaigns"), refetchInterval: 5000 });
  const refresh = () => { qc.invalidateQueries({ queryKey: ["assurance-campaigns"] }); qc.invalidateQueries({ queryKey: ["assurance-campaign"] }); };
  const [started, setStarted] = useState<{ id: number; n: number } | null>(null);
  const [sel, setSel] = useState<number[]>([]);
  const del = useMutation({
    mutationFn: (ids: number[]) => post("/assurance/campaigns/delete", { ids }),
    onSuccess: (d: any, ids: number[]) => { setSel((x) => x.filter((i) => !ids.includes(i))); setDelMsg(d.skipped?.length ? `${d.deleted} deleted. Not deleted: ${d.skipped.map((x: any) => `#${x.id} (${x.why})`).join(", ")}` : `${d.deleted} deleted.`); refresh(); },
  });
  const [delMsg, setDelMsg] = useState("");
  const act = useMutation({ mutationFn: ({ path, body }: any) => post(path, body), onSuccess: (d: any, v: any) => { refresh(); const m = /campaigns\/(\d+)\/run$/.exec(v.path); if (m) { setOpen(Number(m[1])); setStarted({ id: Number(m[1]), n: d?.started ?? 0 }); } } });
  if (q.isLoading) return <Loader2 className="animate-spin" size={16} />;
  if (q.isError || !q.data) return <p className="tk-error" role="alert">Campaigns could not be loaded.</p>;
  const RUN_LABEL: Record<string, string> = { sms: "Send SMS now", voice: "Place calls now", whatsapp: "Send now", telegram: "Send now", viber: "Send now", rcs: "Send now" };
  const isEmergencyProfile = (ch: string, pr: string) => (ch === "sms" && (pr === "otp" || pr === "transactional")) || (ch === "voice" && pr === "call");
  return (
    <div style={{ display: "grid", gap: 10 }}>
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
        {q.data.can.create && !form && <button type="button" className="fx-btn primary" onClick={() => { setForm({}); setEditId(null); }}>New campaign</button>}
        {q.data.can.export && <a className="fx-btn" href="/api/assurance/campaigns.csv" download>Export tests (CSV)</a>}
        <span className="tk-muted" style={{ fontSize: 12 }}>Updates every few seconds while tests run.</span>
      </div>
      <details className="fx-note">
        <summary style={{ cursor: "pointer", fontWeight: 700 }}>How to send an SMS or place a call (with and without approval)</summary>
        <ol style={{ margin: "8px 0 0", paddingLeft: 18, display: "grid", gap: 4 }}>
          <li><b>Test scope:</b> the numbers must be approved first (Test scope tab, or "Approve here" while creating the campaign).</li>
          <li><b>Providers:</b> add and test your provider (Providers tab) so it shows Connected. Without it nothing can be sent.</li>
          <li><b>New campaign:</b> What, Who, From, When, Review, then Save. Choose <b>Sandbox</b> or <b>Production</b>.</li>
          <li><b>Sandbox (no approval):</b> press <b>Send SMS now</b> or <b>Place calls now</b> in the campaign row. It starts at once.</li>
          <li><b>Production (needs approval):</b> the row says "needs approval". Another person with approve rights presses <b>Approve</b>; you cannot approve your own. After that the Send/Place button appears. If approval is switched off in Settings, production sends like sandbox.</li>
          <li><b>Results:</b> press <b>Results</b> to see each test: Test ID, Reference (DT code), number, From, Status, Submitted, Delivered. A failed test has <b>Retry</b>; use <b>Select all failed</b> then <b>Retry selected</b> for many.</li>
        </ol>
      </details>
      {form && <CampaignForm key={editId ?? "new"} channels={q.data.channels} initial={form} editId={editId} goTo={goTo} onClose={() => { setForm(null); setEditId(null); }} onSaved={() => { setForm(null); setEditId(null); refresh(); }} />}
      {q.data.campaigns.length === 0 && <p className="tk-muted" style={{ margin: 0 }}>No campaigns yet.</p>}
      <Err m={act} />
      {q.data.campaigns.length > 0 && (q.data.can.execute || q.data.can.create) && (
        <div className="fx-actions" role="group" aria-label="Selection">
          <label className="fx-check"><input type="checkbox" checked={sel.length > 0 && sel.length === q.data.campaigns.length} onChange={(e) => setSel(e.target.checked ? q.data.campaigns.map((c: any) => c.id) : [])} /> <span>Select all ({q.data.campaigns.length})</span></label>
          {sel.length > 0 && <>
            <span className="tk-muted">{sel.length} selected</span>
            <button type="button" className="fx-btn small danger" disabled={del.isPending} onClick={() => { if (window.confirm(`Delete ${sel.length} campaign(s)? They disappear from this list. The history stays in the audit log.`)) del.mutate(sel); }}>{del.isPending ? "Deleting…" : `Delete selected (${sel.length})`}</button>
            <button type="button" className="fx-btn small" onClick={() => setSel([])}>Clear</button>
          </>}
          {delMsg && <span className="fx-hint" role="status">{delMsg}</span>}
        </div>)}
      {q.data.campaigns.length > 0 && (
        <div className="tk-card" style={{ overflowX: "auto", padding: 0 }}>
          <table className="tk-table" style={{ width: "100%", fontSize: 12.5 }}>
            <thead><tr><th style={{ width: 30 }} /><th>#</th><th>Campaign</th><th>Channel</th><th>Sent using</th><th>Targets</th><th style={{ minWidth: 170 }}>Progress</th><th>State</th><th>Schedule</th><th>Last run</th><th>Actions</th></tr></thead>
            <tbody>{q.data.campaigns.map((c: any) => (<Fragment key={c.id}>
              <tr key={c.id} style={{ borderLeft: `4px solid ${ST_COLOR[c.state]}`, background: open === c.id ? "hsl(var(--muted) / .35)" : undefined }}>
                <td><input type="checkbox" aria-label={`Select campaign ${c.id}`} checked={sel.includes(c.id)} onChange={(e) => setSel(e.target.checked ? [...sel, c.id] : sel.filter((i) => i !== c.id))} /></td>
                <td>{c.id}</td>
                <td><strong>{c.name}</strong><div className="tk-muted">by {c.createdBy}{c.country ? ` · ${c.country}` : ""}{c.operator ? ` ${c.operator}` : ""}</div></td>
                <td>{c.channelLabel}<div className="tk-muted">{c.profile}</div><Pill c={c.mode === "production" ? "#dc2626" : "#64748b"}>{c.mode}</Pill></td>
                <td>{c.source && c.source !== "company" ? (c.source.startsWith("node") ? "SIM node" : "My provider") : "Company default"}{c.callerId ? <div className="tk-muted">Caller {c.callerId}</div> : null}{c.senderId ? <div className="tk-muted">Sender {c.senderId}</div> : null}</td>
                <td>{c.targets}</td>
                <td><Bar c={c.counts} /><div className="tk-muted">{c.counts.successful} ok · {c.counts.failed} failed · {c.counts.running + c.counts.pending} in progress{c.counts.delayed ? ` · ${c.counts.delayed} slow` : ""}</div></td>
                <td><Pill c={ST_COLOR[c.state]}>{c.state}</Pill>{c.approval !== "not_needed" && <div style={{ marginTop: 3 }}><Pill c={c.approval === "approved" ? "#16a34a" : c.approval === "rejected" ? "#dc2626" : "#d97706"}>{c.approval === "approved" ? `approved by ${c.approvedBy}` : c.approval === "rejected" ? "rejected" : "needs approval"}</Pill></div>}</td>
                <td>{c.kind}{c.repeatMinutes ? <div className="tk-muted">every {c.repeatMinutes} min</div> : null}{c.scheduleAt ? <div className="tk-muted">{when(c.scheduleAt)}</div> : null}</td>
                <td>{c.runs} run(s)<div className="tk-muted">{c.lastRunAt ? when(c.lastRunAt) : "never"}</div></td>
                <td>
                  <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                    {q.data.can.execute && !c.cancelled && c.approval !== "pending" && c.approval !== "rejected" && <button type="button" className="fx-btn small primary" disabled={act.isPending} onClick={() => act.mutate({ path: `/assurance/campaigns/${c.id}/run` })}>{c.channel === "voice" && c.profile !== "call" ? "Run test" : RUN_LABEL[c.channel] ?? "Run now"}</button>}
                    <button type="button" className="fx-btn small" onClick={() => setOpen(open === c.id ? null : c.id)}>{open === c.id ? "Hide results" : "Results"}</button>
                    {q.data.can.approve && c.approval === "pending" && <><button type="button" className="fx-btn small primary" onClick={() => act.mutate({ path: `/assurance/campaigns/${c.id}/approve` })}>Approve</button><button type="button" className="fx-btn small danger" onClick={() => act.mutate({ path: `/assurance/campaigns/${c.id}/reject` })}>Reject</button></>}
                    {q.data.can.emergency && !c.cancelled && !(q.data.can.execute && c.approval !== "pending" && c.approval !== "rejected") && isEmergencyProfile(c.channel, c.profile) && <button type="button" className="fx-btn small danger" disabled={act.isPending} title="Cloud Admin / CEO only. Still only sends to Test-scope-approved company numbers; skips the second approver for this one OTP/transactional test. Fully logged." onClick={() => { if (window.confirm("Emergency send without a second approver? This is logged against your name and still only uses approved company numbers.")) act.mutate({ path: `/assurance/campaigns/${c.id}/run` }); }}>{RUN_LABEL[c.channel] ?? "Run now"} (emergency)</button>}
                                        {q.data.can.create && !c.cancelled && <button type="button" className="fx-btn small" onClick={async () => { const d = await apiFetch<any>(`/assurance/campaigns/${c.id}`); const i = d.input; setEditId(c.id); setForm({ ...i, source: i.source || (i.nodeId ? `node:${i.nodeId}` : "company"), targets: i.targets.join("\n"), expectStatus: i.expectStatus || "", repeatMinutes: i.repeatMinutes || "", scheduleAt: i.scheduleAt ? i.scheduleAt.slice(0, 16) : "" }); }}>Edit</button>}
                    {q.data.can.create && <button type="button" className="fx-btn small" onClick={() => act.mutate({ path: `/assurance/campaigns/${c.id}/duplicate` })}>Duplicate</button>}
                    {!c.cancelled && (q.data.can.execute || c.createdBy) && <button type="button" className="fx-btn small danger" onClick={() => { if (window.confirm("Cancel this campaign? Unfinished tests stop.")) act.mutate({ path: `/assurance/campaigns/${c.id}/cancel` }); }}>Cancel</button>}
                    {(q.data.can.execute || q.data.can.create) && <button type="button" className="fx-btn small danger" disabled={del.isPending} onClick={() => { if (window.confirm(`Delete campaign "${c.name}"?`)) del.mutate([c.id]); }}>Delete</button>}
                  </div>
                  {!q.data.can.execute && !c.cancelled && <div className="tk-muted" style={{ marginTop: 4 }}>Your role cannot send. A NOC L2 or manager does.</div>}
                  {c.approval === "pending" && <div className="tk-muted" style={{ marginTop: 4 }}>Another person must approve before sending.{q.data.can.emergency && isEmergencyProfile(c.channel, c.profile) ? " Cloud Admin / CEO can use emergency send instead." : ""}</div>}
                  {started?.id === c.id && <div style={{ marginTop: 4 }}><strong>{started.n} test(s) started.</strong></div>}
                </td>
              </tr>
              {open === c.id && <tr key={`t${c.id}`}><td colSpan={11} style={{ background: "hsl(var(--muted) / .2)" }}><Tests id={c.id} canRun={q.data.can.execute} onChange={refresh} goTo={goTo} /></td></tr>}
            </Fragment>))}</tbody>
          </table>
        </div>)}
    </div>
  );
}

function Tests({ id, canRun, onChange, goTo }: any) {
  const q = useQuery({ queryKey: ["assurance-campaign", id], queryFn: () => apiFetch<any>(`/assurance/campaigns/${id}`), refetchInterval: 5000 });
  const retry = useMutation({ mutationFn: (tid: number) => post(`/assurance/tests/${tid}/retry`), onSuccess: onChange });
  const [pick, setPick] = useState<number[]>([]);
  const retryMany = useMutation({ mutationFn: async (ids: number[]) => { let ok = 0; const bad: string[] = []; for (const tid of ids) { try { await post(`/assurance/tests/${tid}/retry`); ok += 1; } catch (e: any) { bad.push(e?.message || "failed"); } } return { ok, bad }; }, onSuccess: () => { setPick([]); onChange(); } });
  if (q.isLoading) return <Loader2 className="animate-spin" size={14} />;
  if (!q.data) return null;
  const tests = q.data.tests;
  const notConnected = tests.some((t: any) => t.status === "failed" && /not connected|provider|pending_credentials|credentials/i.test(t.detail || ""));
  const dur = (ms: number | null) => (ms == null ? "-" : ms >= 1000 ? `${(ms / 1000).toFixed(1)} s` : `${ms} ms`);
  return (
    <div style={{ display: "grid", gap: 8 }}>
      {tests.length === 0 && <div className="fx-note">No tests yet. {q.data.scheduleAt ? `Starts ${when(q.data.scheduleAt)}.` : 'Press the blue "Send now" button above to start.'}</div>}
      {notConnected && <div className="fx-note warn">Nothing could be sent because no working provider is connected for this channel. {goTo && <button type="button" className="fx-btn small" onClick={() => goTo("providers")}>Open Providers</button>} Add and test a provider (or choose "Send using" in the campaign), then press Retry on the failed rows.</div>}
      {canRun && tests.some((t: any) => t.status === "failed") && (
        <div className="fx-actions">
          <label className="fx-check"><input type="checkbox" checked={pick.length > 0 && pick.length === tests.filter((t: any) => t.status === "failed").length} onChange={(e) => setPick(e.target.checked ? tests.filter((t: any) => t.status === "failed").map((t: any) => t.id) : [])} /> <span>Select all failed ({tests.filter((t: any) => t.status === "failed").length})</span></label>
          {pick.length > 0 && <button type="button" className="fx-btn small primary" disabled={retryMany.isPending} onClick={() => retryMany.mutate(pick)}>{retryMany.isPending ? "Retrying…" : `Retry selected (${pick.length})`}</button>}
          {retryMany.data?.bad.length ? <span className="fx-hint">{retryMany.data.bad.length} could not be retried: {retryMany.data.bad[0]}</span> : null}
        </div>)}
      {tests.length > 0 && (
        <div style={{ overflowX: "auto" }}>
          <table className="tk-table" style={{ width: "100%", fontSize: 12 }}>
            <thead><tr><th style={{ width: 30 }} /><th>Test ID</th><th>Reference</th><th>Run</th><th>Number / target</th><th>From</th><th>Status</th><th>Submitted</th><th>Delivered</th><th>Time</th><th>Result</th><th /></tr></thead>
            <tbody>{tests.map((t: any) => (
              <tr key={t.id}>
                <td>{canRun && t.status === "failed" ? <input type="checkbox" aria-label={`Select test ${t.testId}`} checked={pick.includes(t.id)} onChange={(e) => setPick(e.target.checked ? [...pick, t.id] : pick.filter((i) => i !== t.id))} /> : null}</td>
                <td><code>{t.testId}</code></td>
                <td><code title="Match this with the provider's receipt">{t.correlationId}</code></td>
                <td>#{t.runNo} <span className="tk-muted">{t.trigger}</span></td>
                <td>{t.target}</td>
                <td>{t.callerId ? `Caller ${t.callerId}` : t.senderId ? `Sender ${t.senderId}` : "-"}</td>
                <td><Pill c={ST_COLOR[t.status]}>{t.status}</Pill>{t.duplicates > 0 && <> <Pill c="#d97706">{t.duplicates} duplicate</Pill></>}{t.delayed && t.status === "successful" && <> <Pill c="#d97706">slow</Pill></>}</td>
                <td>{t.submittedAt ? when(t.submittedAt) : "-"}</td>
                <td>{t.deliveredAt ? when(t.deliveredAt) : "-"}</td>
                <td>{dur(t.latencyMs)}{t.attempts > 1 ? ` · ${t.attempts} tries` : ""}</td>
                <td className="tk-muted" style={{ minWidth: 180 }}>{t.detail}{t.providerRef ? <div>Provider ref: <code>{t.providerRef}</code></div> : null}</td>
                <td>{canRun && t.status === "failed" && <button type="button" className="fx-btn small" disabled={retry.isPending} onClick={() => retry.mutate(t.id)}>Retry</button>}</td>
              </tr>))}</tbody>
          </table>
        </div>)}
      <Err m={retry} />
    </div>
  );
}

/* ------------------------------ Android SIM nodes ------------------------------ */
const PRESENCE_COLOR = { online: "#16a34a", stale: "#d97706", offline: "#dc2626", disabled: "#94a3b8", never: "#64748b" };
const EMPTY_NODE = { name: "", country: "", operator: "", heartbeatSeconds: 60, sims: [{ msisdn: "", operator: "", iccidLast4: "" }] };

function Nodes() {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ["assurance-nodes"], queryFn: () => apiFetch<any>("/assurance/nodes"), refetchInterval: 15000 });
  const [form, setForm] = useState<any>(null);
  const [editId, setEditId] = useState<number | null>(null);
  const [code, setCode] = useState<any>(null);
  const [open, setOpen] = useState<number | null>(null);
  const refresh = () => qc.invalidateQueries({ queryKey: ["assurance-nodes"] });
  const save = useMutation({
    mutationFn: () => post(editId ? `/assurance/nodes/${editId}/edit` : "/assurance/nodes", { ...form, heartbeatSeconds: Number(form.heartbeatSeconds) || 60 }),
    onSuccess: (r: any) => { if (r?.enrollmentCode) setCode({ code: r.enrollmentCode, expiresAt: r.expiresAt, name: form.name }); setForm(null); setEditId(null); refresh(); },
  });
  const act = useMutation({ mutationFn: ({ path }: any) => post(path), onSuccess: (r: any, v: any) => { if (r?.enrollmentCode) setCode({ code: r.enrollmentCode, expiresAt: r.expiresAt, name: v.name }); refresh(); } });
  if (q.isLoading) return <Loader2 className="animate-spin" size={16} />;
  if (q.isError || !q.data) return <p className="tk-error" role="alert">Nodes could not be loaded.</p>;
  const setSim = (i: number, k: string, v: string) => setForm({ ...form, sims: form.sims.map((s: any, n: number) => (n === i ? { ...s, [k]: v } : s)) });
  const counts = q.data.nodes.reduce((a: any, n: any) => { a[n.presence] = (a[n.presence] ?? 0) + 1; return a; }, {});
  return (
    <div style={{ display: "grid", gap: 12 }}>
      <div className="fx-note">Authorized test phones with their own SIMs. A node only reports messages that carry one of our test reference codes, sent to its own SIM numbers. Nothing else is read or stored.</div>
      <div className="fx-actions">
        {q.data.canManage && !form && <button type="button" className="fx-btn primary" onClick={() => { setForm(JSON.parse(JSON.stringify(EMPTY_NODE))); setEditId(null); }}>Register a node</button>}
        {Object.entries(counts).map(([k, n]: any) => <Pill key={k} c={PRESENCE_COLOR[k]}>{n} {k}</Pill>)}
      </div>
      {code && (
        <div className="fx-note warn" role="status">
          <strong>Enrollment code for {code.name}</strong>
          <code style={{ fontSize: 18, letterSpacing: 1 }}>{code.code}</code>
          <div className="fx-hint">Shown once. Valid until {when(code.expiresAt)} and works one time. Enter it in the node agent (see docs/android-node-agent). If it is lost, make a new code.</div>
          <div><button type="button" className="fx-btn small" onClick={() => setCode(null)}>I have copied it</button></div>
        </div>)}
      {form && (
        <div className="fx-section">
          <div className="fx-section-head"><div><h3 className="fx-title">{editId ? "Edit node" : "Register a node"}</h3><p className="fx-sub">A test phone with up to 4 SIMs. It enrolls with a one-time code.</p></div></div>
          <div className="fx-grid">
            <label className="fx-field"><span className="fx-label">Name</span><input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} maxLength={60} /></label>
            <label className="fx-field"><span className="fx-label">Country</span><input value={form.country} onChange={(e) => setForm({ ...form, country: e.target.value })} maxLength={40} /></label>
            <label className="fx-field"><span className="fx-label">Network</span><input value={form.operator} onChange={(e) => setForm({ ...form, operator: e.target.value })} maxLength={60} /></label>
            <label className="fx-field"><span className="fx-label">Heartbeat (sec)</span><input type="number" value={form.heartbeatSeconds} onChange={(e) => setForm({ ...form, heartbeatSeconds: e.target.value })} /></label>
          </div>
          {form.sims.map((s: any, i: number) => (
            <div key={i} className="fx-grid" style={{ alignItems: "end" }}>
              <label className="fx-field"><span className="fx-label">SIM {i + 1} number</span><input value={s.msisdn} onChange={(e) => setSim(i, "msisdn", e.target.value)} placeholder="447700900123" /></label>
              <label className="fx-field"><span className="fx-label">Operator</span><input value={s.operator} onChange={(e) => setSim(i, "operator", e.target.value)} maxLength={60} /></label>
              <label className="fx-field"><span className="fx-label">ICCID last 4</span><input value={s.iccidLast4} onChange={(e) => setSim(i, "iccidLast4", e.target.value)} maxLength={4} /></label>
              {form.sims.length > 1 && <div><button type="button" className="fx-btn small danger" onClick={() => setForm({ ...form, sims: form.sims.filter((_: any, n: number) => n !== i) })}>Remove</button></div>}
            </div>))}
          <div className="fx-actions">
            {form.sims.length < 4 && <button type="button" className="fx-btn" onClick={() => setForm({ ...form, sims: [...form.sims, { msisdn: "", operator: "", iccidLast4: "" }] })}>Add a SIM</button>}
            <button type="button" className="fx-btn primary" disabled={save.isPending} onClick={() => save.mutate()}>{save.isPending ? "Saving…" : "Save"}</button>
            <button type="button" className="fx-btn" onClick={() => { setForm(null); setEditId(null); }}>Close</button>
          </div>
          <Err m={save} />
        </div>)}
      <Err m={act} />
      {q.data.nodes.length === 0 && <p className="tk-muted" style={{ margin: 0 }}>No nodes yet.</p>}
      {q.data.nodes.length > 0 && (
        <div className="tk-card" style={{ overflowX: "auto", padding: 0 }}>
          <table className="tk-table" style={{ width: "100%", fontSize: 12.5 }}>
            <thead><tr><th>Node</th><th>Status</th><th>SIMs</th><th>Health</th><th>Actions</th></tr></thead>
            <tbody>{q.data.nodes.map((n: any) => (<Fragment key={n.id}>
              <tr style={{ cursor: "default", borderLeft: `4px solid ${PRESENCE_COLOR[n.presence]}` }}>
                <td><strong>{n.name}</strong><div className="tk-muted">{[n.country, n.operator].filter(Boolean).join(" · ") || "-"}</div>{n.device && <div className="tk-muted">{n.device}</div>}</td>
                <td><Pill c={PRESENCE_COLOR[n.presence]}>{n.presence}</Pill>{!n.enrolled && <div style={{ marginTop: 3 }}><Pill c="#d97706">{n.codePending ? "waiting for the device to enroll" : "no enrollment code"}</Pill></div>}<div className="tk-muted">{n.lastSeen ? `seen ${when(n.lastSeen)}` : "never seen"}</div></td>
                <td>{n.sims.map((s: any) => <div key={s.slot}>SIM {s.slot}: {s.msisdn}<span className="tk-muted">{s.operator ? ` · ${s.operator}` : ""}{s.live?.signalDbm != null ? ` · ${s.live.signalDbm} dBm` : ""}{s.live?.registered === false ? " · not registered" : ""}</span></div>)}</td>
                <td>
                  {n.battery != null && <div>Battery {n.battery}%{n.charging ? " (charging)" : ""}</div>}{n.signalDbm != null && <div>Signal {n.signalDbm} dBm</div>}{n.network && <div>{n.network}</div>}
                  {n.flags.length > 0 && <div style={{ display: "flex", gap: 4, flexWrap: "wrap", marginTop: 3 }}>{n.flags.map((x: string) => <Pill key={x} c="#d97706">{x}</Pill>)}</div>}
                  {n.errors.length > 0 && <div className="tk-muted">{n.errors.join(" · ")}</div>}
                  {n.ignored > 0 && <div className="tk-muted">{n.ignored} message(s) ignored because they were not test messages (not stored).</div>}
                </td>
                <td><div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                  {q.data.canManage && <>
                    <button type="button" className="fx-btn small" onClick={() => { setEditId(n.id); setForm({ name: n.name, country: n.country, operator: n.operator, heartbeatSeconds: n.heartbeatSeconds, sims: n.sims.map((s: any) => ({ msisdn: s.msisdn, operator: s.operator, iccidLast4: s.iccidLast4, slot: s.slot })) }); }}>Edit</button>
                    <button type="button" className="fx-btn small" onClick={() => { if (!n.enrolled || window.confirm("Make a new code? The device key stops working and the phone must enroll again.")) act.mutate({ path: `/assurance/nodes/${n.id}/code`, name: n.name }); }}>{n.enrolled ? "Re-enroll (new code)" : "New enrollment code"}</button>
                    <button type="button" className="fx-btn small" onClick={() => act.mutate({ path: `/assurance/nodes/${n.id}/${n.enabled ? "disable" : "enable"}` })}>{n.enabled ? "Disable" : "Enable"}</button>
                  </>}
                  {q.data.canSeeEvidence && <button type="button" className="fx-btn small" onClick={() => setOpen(open === n.id ? null : n.id)}>{open === n.id ? "Hide evidence" : "Evidence"}</button>}
                </div></td>
              </tr>
              {open === n.id && <tr style={{ cursor: "default" }}><td colSpan={5} style={{ background: "hsl(var(--muted) / .2)" }}><Evidence id={n.id} /></td></tr>}
            </Fragment>))}</tbody>
          </table>
        </div>)}
    </div>
  );
}

function Evidence({ id }: any) {
  const q = useQuery({ queryKey: ["assurance-node-evidence", id], queryFn: () => apiFetch<any>(`/assurance/nodes/${id}/evidence`), refetchInterval: 10000 });
  if (q.isLoading) return <Loader2 className="animate-spin" size={14} />;
  if (!q.data?.events.length) return <span className="tk-muted" style={{ fontSize: 12 }}>No evidence yet.</span>;
  return (
    <table className="tk-table" style={{ width: "100%", fontSize: 12 }}>
      <thead><tr><th>Type</th><th>When</th><th>Reference</th><th>From / SIM</th><th>Detail</th></tr></thead>
      <tbody>{q.data.events.map((e: any) => (
        <tr key={e.id} style={{ cursor: "default" }}>
          <td><Pill c={e.kind === "sms_in" ? "#16a34a" : "#2563eb"}>{e.kind === "sms_in" ? "received" : "send result"}</Pill>{e.senderMismatch && <> <Pill c="#d97706">sender differs</Pill></>}</td>
          <td>{when(e.receivedAt)}</td>
          <td>{e.correlationId ? <code>{e.correlationId}</code> : "-"}</td>
          <td>{e.from || "-"}{e.slot ? ` · SIM ${e.slot}` : ""}</td>
          <td className="tk-muted" style={{ wordBreak: "break-word" }}>{e.kind === "task_result" ? (e.ok ? "sent" : `failed: ${e.error}`) : ""}{e.snippet ? ` ${e.snippet}` : ""}</td>
        </tr>))}</tbody>
    </table>
  );
}
