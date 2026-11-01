// @ts-nocheck
/** Traffic & Money: the money tabs (invoices, credit, reconciliation, rates, approvals, settings, audit). The server enforces every rule shown here. */
import { useRef, useState } from "react";
import { billingApi } from "@/lib/billing-api";
import { Field, Pill, UploadButton, btnCls, cardCls, inputCls, primaryBtnCls, dangerBtnCls } from "./billing-ui";
import { Card, Loading, Msg, Table, download, fmt, int, pct, post, readFile, today, daysAgo, tone, useApi, when } from "./traffic-ui";

const errText = (e) => ({ kind: "err", text: e?.message || "Something went wrong." });

function useClients() {
  const s = useApi("/traffic/credit", []);
  return { clients: (s.data?.positions || []).map((p) => ({ id: p.client_id, name: p.client_name })), s };
}
function useProfiles() {
  const [list, setList] = useState(null);
  if (list === null) { setList([]); billingApi.workspace().then((r) => setList(r.workspace?.profiles || [])).catch(() => setList([])); }
  return list || [];
}

/* ------------------------------ invoices ------------------------------ */
export function Invoices({ me }) {
  const profiles = useProfiles();
  const clients = profiles.filter((p) => p.entity_type !== "VENDOR");
  const list = useApi("/traffic/invoices", []); const aging = useApi("/traffic/aging", []);
  const [f, setF] = useState({ client_id: "", from: daysAgo(30), to: daysAgo(1), vat_pct: "", currency: "", fx: "", bill_on: "" });
  const [msg, setMsg] = useState(null); const [pay, setPay] = useState({ id: 0, amount: "", ref: "" });
  const act = (p, body, ok) => post(p, body).then(() => { setMsg({ kind: "ok", text: ok }); list.reload(); aging.reload(); }).catch((e) => setMsg(errText(e)));
  return (
    <div className="space-y-4">
      {me.can_manage_money && <Card title="New invoice">
        <div className="flex flex-wrap items-end gap-2">
          <Field label="Client"><select className={inputCls} value={f.client_id} onChange={(e) => setF({ ...f, client_id: e.target.value })}><option value="">Choose…</option>{clients.map((c) => <option key={c.carrier_id} value={c.carrier_id}>{c.company_name}</option>)}</select></Field>
          <Field label="From"><input type="date" className={inputCls} value={f.from} onChange={(e) => setF({ ...f, from: e.target.value })} /></Field>
          <Field label="To"><input type="date" className={inputCls} value={f.to} onChange={(e) => setF({ ...f, to: e.target.value })} /></Field>
          <Field label="VAT % (blank = default)"><input className={`${inputCls} w-24`} value={f.vat_pct} onChange={(e) => setF({ ...f, vat_pct: e.target.value })} /></Field>
          <Field label="Currency (blank = client's)"><input className={`${inputCls} w-24`} maxLength={3} value={f.currency} onChange={(e) => setF({ ...f, currency: e.target.value })} /></Field>
          <Field label="1 base = ? (if other currency)"><input className={`${inputCls} w-24`} value={f.fx} onChange={(e) => setF({ ...f, fx: e.target.value })} /></Field>
          <Field label="Bill on"><select className={inputCls} value={f.bill_on} onChange={(e) => setF({ ...f, bill_on: e.target.value })}><option value="">Default</option><option value="delivered">Delivered</option><option value="submitted">Submitted</option></select></Field>
          <button className={primaryBtnCls} onClick={() => act("/traffic/invoices", { ...f, vat_pct: f.vat_pct === "" ? undefined : Number(f.vat_pct), fx: f.fx === "" ? undefined : Number(f.fx), currency: f.currency || undefined, bill_on: f.bill_on || undefined }, "Draft invoice created. Check it, then issue it.")}>Create draft</button>
        </div>
      </Card>}
      <Msg m={msg} />
      <Card title="Invoices"><Loading s={list} />
        {list.data && <Table cols={[["Number", (r) => r.number], ["Client", (r) => r.client_name], ["Period", (r) => `${r.period_from} – ${r.period_to}`], ["Total", (r) => `${r.currency} ${fmt(r.total)}`, "r"], ["Due now", (r) => fmt(r.outstanding), "r"], ["Due date", (r) => r.due_at], ["State", (r) => <><Pill tone={tone(r.state)}>{r.state.replace("_", " ")}</Pill>{r.warnings ? <span className="ml-1 text-xs text-amber-600" title="Unrated traffic">⚠ {r.warnings}</span> : null}</>],
          ["", (r) => <div className="flex flex-wrap gap-1">
            <button className={btnCls} onClick={() => download(`/traffic/invoices/${r.id}/pdf`, `${r.number}.pdf`).catch((e) => setMsg(errText(e)))}>PDF</button>
            <button className={btnCls} onClick={() => download(`/traffic/invoices/${r.id}/csv`, `${r.number}.csv`).catch((e) => setMsg(errText(e)))}>CSV</button>
            {me.can_manage_money && r.state === "draft" && <button className={primaryBtnCls} onClick={() => act(`/traffic/invoices/${r.id}/issue`, {}, "Invoice issued.")}>Issue</button>}
            {me.can_manage_money && ["issued", "part_paid", "overdue"].includes(r.state) && <><button className={btnCls} onClick={() => setPay({ id: r.id, amount: String(r.outstanding), ref: "" })}>Payment</button><button className={btnCls} onClick={() => act(`/traffic/invoices/${r.id}/send`, {}, "Invoice e-mailed.")}>E-mail</button></>}
            {me.can_manage_money && r.state !== "void" && r.state !== "paid" && <button className={dangerBtnCls} onClick={() => window.confirm(r.state === "draft" ? "Void this draft?" : "Ask for approval to void this issued invoice?") && act(`/traffic/invoices/${r.id}/void`, {}, r.state === "draft" ? "Draft voided." : "Void request sent for approval.")}>Void</button>}</div>]]} rows={list.data.invoices} empty="No invoices yet." />}
        {pay.id > 0 && <div className="flex flex-wrap items-end gap-2 rounded-lg border border-border p-3"><Field label="Amount received"><input className={inputCls} value={pay.amount} onChange={(e) => setPay({ ...pay, amount: e.target.value })} /></Field><Field label="Reference"><input className={inputCls} value={pay.ref} onChange={(e) => setPay({ ...pay, ref: e.target.value })} /></Field><button className={primaryBtnCls} onClick={() => { act(`/traffic/invoices/${pay.id}/pay`, { amount: Number(pay.amount), ref: pay.ref }, "Payment recorded."); setPay({ id: 0, amount: "", ref: "" }); }}>Save payment</button><button className={btnCls} onClick={() => setPay({ id: 0, amount: "", ref: "" })}>Cancel</button></div>}
      </Card>
      <Card title="Who owes what (aging)"><Loading s={aging} />{aging.data && <Table cols={[["Client", (r) => r.client_name], ["Cur.", (r) => r.currency], ...["current", "1-30", "31-60", "61-90", "90+"].map((b) => [b === "current" ? "Not due" : `${b} days`, (r) => fmt(r.buckets[b]), "r"]), ["Total", (r) => <strong>{fmt(r.total)}</strong>, "r"]]} rows={aging.data.rows} empty="Nothing is owed." />}</Card>
    </div>
  );
}

/* ------------------------------ credit ------------------------------ */
export function Credit({ me }) {
  const s = useApi("/traffic/credit", []); const [msg, setMsg] = useState(null); const [edit, setEdit] = useState(null);
  const open = async (id) => { try { const d = await useApiOnce(`/traffic/clients/${id}`); setEdit({ id, ...d }); } catch (e) { setMsg(errText(e)); } };
  const save = () => post(`/traffic/clients/${edit.id}`, { terms: { ...edit.terms, limit: Number(edit.terms.limit), overdue_suspend_days: Number(edit.terms.overdue_suspend_days) }, billing: { ...edit.billing, address: String(edit.addr ?? edit.billing.address.join("\n")).split("\n").filter(Boolean) } }, "PUT")
    .then((d) => { setMsg({ kind: "ok", text: d.approval ? "Saved. The higher credit limit is waiting for a second person to approve it." : "Saved." }); setEdit(null); s.reload(); }).catch((e) => setMsg(errText(e)));
  return (
    <div className="space-y-4">
      <Msg m={msg} /><Loading s={s} />
      <Card title="Credit position" right={me.can_manage_money && <button className={dangerBtnCls} onClick={() => window.confirm("Suspend every client that is over its limit and has auto-suspend ON?") && post("/traffic/credit/enforce").then((d) => { setMsg({ kind: "ok", text: d.suspended.length ? `Suspended: ${d.suspended.map((x) => x.client_id).join(", ")}` : "Nobody needed suspending." }); s.reload(); }).catch((e) => setMsg(errText(e)))}>Suspend over-limit clients</button>}>
        {s.data && <Table cols={[["Client", (r) => r.client_name], ["Status", (r) => <Pill tone={tone(r.status)}>{r.status}</Pill>], ["Mode", (r) => r.mode], ["Exposure", (r) => fmt(r.exposure), "r"], ["Limit", (r) => (r.limit ? fmt(r.limit) : "not set"), "r"], ["Used", (r) => pct(r.utilization_pct), "r"], ["Days of cover", (r) => (r.days_of_cover ?? "-"), "r"], ["Level", (r) => <Pill tone={tone(r.level)}>{r.level}</Pill>], ["Why", (r) => <span className="text-xs">{r.reasons.join(" ")}</span>], ["", (r) => me.can_manage_money && <button className={btnCls} onClick={() => open(r.client_id)}>Terms</button>]]} rows={s.data.positions} empty="No clients yet." />}
        <p className="text-xs text-muted-foreground">Exposure = unpaid invoices + traffic not yet invoiced − wallet credit. Letting a suspended client back in is always a person's decision on the Billing screen.</p>
      </Card>
      {edit && <Card title={`Terms and billing details: ${edit.id}`} right={<button className={btnCls} onClick={() => setEdit(null)}>Close</button>}>
        <div className="flex flex-wrap items-end gap-2">
          <Field label="Mode"><select className={inputCls} value={edit.terms.mode} onChange={(e) => setEdit({ ...edit, terms: { ...edit.terms, mode: e.target.value } })}><option value="postpaid">Postpaid (credit limit)</option><option value="prepaid">Prepaid (wallet)</option></select></Field>
          <Field label="Credit limit"><input className={inputCls} value={edit.terms.limit} onChange={(e) => setEdit({ ...edit, terms: { ...edit.terms, limit: e.target.value } })} /></Field>
          <Field label="Suspend if invoice overdue (days, 0 = off)"><input className={`${inputCls} w-24`} value={edit.terms.overdue_suspend_days} onChange={(e) => setEdit({ ...edit, terms: { ...edit.terms, overdue_suspend_days: e.target.value } })} /></Field>
          <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={edit.terms.auto_suspend} onChange={(e) => setEdit({ ...edit, terms: { ...edit.terms, auto_suspend: e.target.checked } })} />Auto-suspend at 100%</label>
        </div>
        <div className="flex flex-wrap items-end gap-2">
          <Field label="Invoice e-mail"><input className={inputCls} value={edit.billing.email} onChange={(e) => setEdit({ ...edit, billing: { ...edit.billing, email: e.target.value } })} /></Field>
          <Field label="VAT number"><input className={inputCls} value={edit.billing.vat_no} onChange={(e) => setEdit({ ...edit, billing: { ...edit.billing, vat_no: e.target.value } })} /></Field>
          <Field label="Invoice currency"><input className={`${inputCls} w-24`} maxLength={3} value={edit.billing.currency} onChange={(e) => setEdit({ ...edit, billing: { ...edit.billing, currency: e.target.value } })} /></Field>
          <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={edit.billing.reverse_charge} onChange={(e) => setEdit({ ...edit, billing: { ...edit.billing, reverse_charge: e.target.checked } })} />Reverse charge (no VAT)</label>
        </div>
        <Field label="Address (one line each)"><textarea className={`${inputCls} h-20`} value={edit.addr ?? edit.billing.address.join("\n")} onChange={(e) => setEdit({ ...edit, addr: e.target.value })} /></Field>
        <button className={primaryBtnCls} onClick={save}>Save</button>
      </Card>}
    </div>
  );
}
async function useApiOnce(path) { const { apiFetch } = await import("@/lib/api-fetch"); return apiFetch(path); }

/* ------------------------------ reconciliation ------------------------------ */
export function Recon({ me }) {
  const profiles = useProfiles(); const vendors = profiles.filter((p) => p.entity_type === "VENDOR");
  const list = useApi("/traffic/recon", []); const disputes = useApi("/traffic/disputes", []);
  const file = useRef(null); const [f, setF] = useState({ vendor_id: "", from: daysAgo(30), to: daysAgo(1), basis: "" });
  const [rep, setRep] = useState(null); const [msg, setMsg] = useState(null);
  const run = async () => { const x = file.current?.files?.[0]; if (!x) { setMsg({ kind: "err", text: "Choose the vendor's invoice (CSV or Excel)." }); return; }
    try { const d = await post("/traffic/recon", { ...(await readFile(x)), ...f, basis: f.basis || undefined }); setRep(d); setMsg({ kind: "ok", text: `Claim found: ${fmt(d.report.totals.claim)} ${d.currency}.` }); list.reload(); } catch (e) { setMsg(errText(e)); } };
  const move = (id, status) => { const credited = status === "credited" ? Number(window.prompt("Credit the vendor agreed:")) : undefined; const note = window.prompt("Note (optional):") || ""; post(`/traffic/disputes/${id}/move`, { status, credited, note }).then(() => { setMsg({ kind: "ok", text: "Dispute updated." }); disputes.reload(); }).catch((e) => setMsg(errText(e))); };
  return (
    <div className="space-y-4">
      {me.can_manage_money && <Card title="Check a vendor invoice against our traffic">
        <div className="flex flex-wrap items-end gap-2">
          <Field label="Vendor"><select className={inputCls} value={f.vendor_id} onChange={(e) => setF({ ...f, vendor_id: e.target.value })}><option value="">Choose…</option>{vendors.map((v) => <option key={v.carrier_id} value={v.carrier_id}>{v.company_name}</option>)}</select></Field>
          <Field label="From"><input type="date" className={inputCls} value={f.from} onChange={(e) => setF({ ...f, from: e.target.value })} /></Field><Field label="To"><input type="date" className={inputCls} value={f.to} onChange={(e) => setF({ ...f, to: e.target.value })} /></Field>
          <Field label="Vendor bills on"><select className={inputCls} value={f.basis} onChange={(e) => setF({ ...f, basis: e.target.value })}><option value="">Default</option><option value="submitted">Submitted</option><option value="delivered">Delivered</option></select></Field>
          <UploadButton inputRef={file} accept=".csv,.txt,.xlsx" label="Upload vendor invoice" ariaLabel="Upload vendor invoice" /><button className={primaryBtnCls} onClick={run}>Compare</button><button className={btnCls} onClick={() => { if (file.current) file.current.value = ""; setF({ vendor_id: "", from: daysAgo(30), to: daysAgo(1), basis: "" }); setRep(null); setMsg(null); }}>✕ Clear all</button>
        </div><p className="text-xs text-muted-foreground">The invoice needs columns for MCC-MNC (or MCC and MNC), quantity, and rate or amount.</p>
      </Card>}
      <Msg m={msg} />
      {rep && <Card title={`Result: claim ${fmt(rep.report.totals.claim)} ${rep.currency}`} right={me.can_manage_money && rep.report.totals.claim > 0 && <button className={primaryBtnCls} onClick={() => post(`/traffic/recon/${rep.id}/dispute`).then(() => { setMsg({ kind: "ok", text: "Dispute opened." }); disputes.reload(); }).catch((e) => setMsg(errText(e)))}>Open dispute</button>}>
        <Table cols={[["Network", (r) => `${r.mcc_mnc} ${r.country}`], ["Ours", (r) => int(r.our_qty), "r"], ["Vendor", (r) => int(r.vendor_qty), "r"], ["Diff %", (r) => pct(r.qty_diff_pct), "r"], ["Our rate", (r) => r.our_rate ?? "-", "r"], ["Vendor rate", (r) => r.vendor_rate ?? "-", "r"], ["Expected", (r) => fmt(r.expected_amount), "r"], ["Vendor billed", (r) => fmt(r.vendor_amount), "r"], ["Status", (r) => <Pill tone={tone(r.status)}>{r.status.replace(/_/g, " ")}</Pill>], ["Claim", (r) => <strong>{fmt(r.claim)}</strong>, "r"]]} rows={rep.report.rows} />
      </Card>}
      <Card title="Disputes"><Loading s={disputes} />{disputes.data && <Table cols={[["Ref", (r) => r.ref], ["Vendor", (r) => r.vendor_id], ["Period", (r) => `${r.period_from} – ${r.period_to}`], ["Claim", (r) => fmt(r.claim), "r"], ["Credited", (r) => fmt(r.credited), "r"], ["Status", (r) => <Pill tone={tone(r.status)}>{r.status}</Pill>], ["", (r) => me.can_manage_money && <div className="flex flex-wrap gap-1">{{ open: ["sent"], sent: ["acknowledged", "credited", "rejected"], acknowledged: ["credited", "rejected"], credited: ["closed"], rejected: ["sent", "closed"], closed: [] }[r.status].map((s) => <button key={s} className={btnCls} onClick={() => move(r.id, s)}>{s}</button>)}<button className={btnCls} onClick={() => post(`/traffic/disputes/${r.id}/mail`, {}).then((d) => window.alert(`${d.subject}\n\n${d.text}`)).catch((e) => setMsg(errText(e)))}>E-mail text</button></div>]]} rows={disputes.data.disputes} empty="No disputes." />}</Card>
      <Card title="Earlier checks"><Table cols={[["When", (r) => when(r.at)], ["Vendor", (r) => r.vendor_id], ["Period", (r) => `${r.from} – ${r.to}`], ["Vendor billed", (r) => fmt(r.totals.vendor_amount), "r"], ["Claim", (r) => fmt(r.totals.claim), "r"], ["By", (r) => r.by]]} rows={list.data?.recons || []} /></Card>
    </div>
  );
}

/* ------------------------------ rates and notices ------------------------------ */
export function Rates({ me }) {
  const s = useApi("/traffic/rates/pending", []); const notices = useApi("/traffic/notices", []);
  const [eff, setEff] = useState(new Date(Date.now() + 15 * 86400000).toISOString().slice(0, 10)); const [waiver, setWaiver] = useState(""); const [msg, setMsg] = useState(null);
  return (
    <div className="space-y-4">
      <Msg m={msg} />
      <Card title="Rates waiting to go live"><Loading s={s} />
        {s.data && <><Table cols={[["Client", (r) => r.client_id], ["Network", (r) => `${r.mcc_mnc} ${r.country}`], ["Now", (r) => (r.old_rate === null ? "new" : r.old_rate.toFixed(6)), "r"], ["New", (r) => r.new_rate.toFixed(6), "r"], ["Change", (r) => <Pill tone={r.direction === "increase" ? "amber" : "emerald"}>{r.pct === null ? r.direction : `${r.pct > 0 ? "+" : ""}${r.pct}%`}</Pill>, "r"], ["Best route cost", (r) => (r.guard.cost === null ? "unknown" : r.guard.cost.toFixed(6)), "r"], ["Markup", (r) => pct(r.guard.markup_pct), "r"], ["Margin guard", (r) => <Pill tone={r.guard.verdict === "ok" ? "emerald" : r.guard.verdict === "below_floor" ? "amber" : "red"}>{r.guard.verdict.replace("_", " ")}</Pill>]]} rows={s.data.changes} empty="No rate is waiting. Change a rate on the Billing screen (it becomes Staging) and it appears here." />
          {me.can_manage_money && s.data.changes.length > 0 && <div className="flex flex-wrap items-end gap-2">
            <Field label={`Start day (increases need ${s.data.min_notice_days} days notice)`}><input type="date" className={inputCls} value={eff} onChange={(e) => setEff(e.target.value)} /></Field>
            <Field label="Notice waived because… (only if sooner)"><input className={`${inputCls} w-72`} value={waiver} onChange={(e) => setWaiver(e.target.value)} /></Field>
            <button className={primaryBtnCls} onClick={() => post("/traffic/rates/deploy-request", { effective_from: eff, waiver_reason: waiver }).then((d) => { setMsg({ kind: "ok", text: `Sent for approval: ${d.changes} change(s), ${d.notices} customer notice(s) prepared.` }); s.reload(); }).catch((e) => setMsg(errText(e)))}>Ask for approval</button>
          </div>}
        </>}
        <p className="text-xs text-muted-foreground">A second person (Director, CEO or another manager) must approve. Traffic sent before the start day is still billed at the old price.</p>
      </Card>
      <Card title="Customer notices"><Loading s={notices} />{notices.data && <Table cols={[["Client", (r) => r.client_id], ["Subject", (r) => r.subject], ["From day", (r) => r.effective_from], ["Status", (r) => <Pill tone={tone(r.status)}>{r.status}</Pill>], ["", (r) => <div className="flex gap-1"><button className={btnCls} onClick={() => window.alert(r.text)}>Read</button>{me.can_manage_money && r.status !== "sent" && <button className={primaryBtnCls} onClick={() => post(`/traffic/notices/${r.id}/send`, {}).then(() => { setMsg({ kind: "ok", text: "Notice e-mailed." }); notices.reload(); }).catch((e) => setMsg(errText(e)))}>Send</button>}</div>]]} rows={notices.data.notices} empty="No notices." />}</Card>
    </div>
  );
}

/* ------------------------------ approvals ------------------------------ */
export function Approvals({ me }) {
  const s = useApi("/traffic/approvals", [], 20000); const [msg, setMsg] = useState(null);
  const decide = (id, decision) => { const note = decision === "rejected" ? window.prompt("Why is it rejected?") : window.prompt("Note (optional):") || ""; if (decision === "rejected" && !note) return; post(`/traffic/approvals/${id}/decide`, { decision, note }).then((d) => { setMsg({ kind: "ok", text: d.result || `Request ${decision}.` }); s.reload(); }).catch((e) => setMsg(errText(e))); };
  return (
    <div className="space-y-4"><Msg m={msg} /><Loading s={s} />
      <Card title="Approvals (four-eyes)">{s.data && <Table cols={[["When", (r) => when(r.created_at)], ["Request", (r) => <><strong>{r.title}</strong><div className="text-xs text-muted-foreground">by {r.requested_by.name} · needs {r.needs.join(" / ")}</div></>], ["Status", (r) => <Pill tone={tone(r.status)}>{r.status}</Pill>], ["Result", (r) => <span className="text-xs">{r.result || r.note}</span>], ["", (r) => r.status === "pending" && <div className="flex gap-1">{r.can_decide ? <><button className={primaryBtnCls} onClick={() => decide(r.id, "approved")}>Approve</button><button className={dangerBtnCls} onClick={() => decide(r.id, "rejected")}>Reject</button></> : <span className="text-xs text-muted-foreground" title={r.why_not}>{r.requested_by.id === me.id ? "waiting for a second person" : "not yours to decide"}</span>}{r.requested_by.id === me.id && <button className={btnCls} onClick={() => post(`/traffic/approvals/${r.id}/cancel`).then(() => s.reload()).catch((e) => setMsg(errText(e)))}>Withdraw</button>}</div>]]} rows={s.data.approvals} empty="No requests." />}</Card>
    </div>
  );
}

/* ------------------------------ settings and audit ------------------------------ */
export function SettingsAudit({ me }) {
  const set = useApi("/traffic/settings", []); const audit = useApi("/traffic/audit?limit=60", []); const [ver, setVer] = useState(null); const [msg, setMsg] = useState(null); const [draft, setDraft] = useState(null);
  const st = draft || set.data?.settings;
  const upd = (k, v) => setDraft({ ...st, [k]: v });
  const save = () => post("/traffic/settings", { ...st, seller: { ...st.seller, address: String(st.seller.address_text ?? st.seller.address.join("\n")).split("\n").filter(Boolean), bank: String(st.seller.bank_text ?? st.seller.bank.join("\n")).split("\n").filter(Boolean) }, board_pack_to: typeof st.board_pack_to === "string" ? st.board_pack_to.split(/[,\s]+/).filter(Boolean) : st.board_pack_to }, "PUT").then(() => { setMsg({ kind: "ok", text: "Saved." }); setDraft(null); set.reload(); }).catch((e) => setMsg(errText(e)));
  const num = (label, obj, key, onChange, w = "w-24") => <Field label={label}><input className={`${inputCls} ${w}`} value={obj[key]} onChange={(e) => onChange(key, e.target.value === "" ? "" : Number(e.target.value))} /></Field>;
  return (
    <div className="space-y-4"><Msg m={msg} /><Loading s={set} />
      {st && <Card title="Settings" right={me.can_manage_money && <button className={primaryBtnCls} onClick={save}>Save</button>}>
        <div className="flex flex-wrap items-end gap-2">
          <Field label="Bill clients on"><select className={inputCls} value={st.bill_on} onChange={(e) => upd("bill_on", e.target.value)}><option value="delivered">Delivered</option><option value="submitted">Submitted</option></select></Field>
          <Field label="Vendors bill us on"><select className={inputCls} value={st.vendor_bills_on} onChange={(e) => upd("vendor_bills_on", e.target.value)}><option value="submitted">Submitted</option><option value="delivered">Delivered</option></select></Field>
          {num("Default VAT %", st, "vat_pct", upd)}{num("Payment terms (days)", st, "due_days", upd)}{num("Price-increase notice (days)", st, "min_notice_days", upd)}{num("Margin floor %", st, "margin_floor_pct", upd)}{num("Keep message trace (days)", st, "trace_keep_days", upd)}
          <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={st.auto_credit_enforce} onChange={(e) => upd("auto_credit_enforce", e.target.checked)} />Check credit limits automatically</label>
        </div>
        <div className="flex flex-wrap items-end gap-2"><strong className="text-xs uppercase text-muted-foreground">Route quality (min delivery rate %)</strong>{["Silver", "Gold", "Platinum"].map((t) => num(t, st.quality.min_dlr_pct, t, (k, v) => upd("quality", { ...st.quality, min_dlr_pct: { ...st.quality.min_dlr_pct, [k]: v } })))}{num("Hard floor %", st.quality, "hard_floor_pct", (k, v) => upd("quality", { ...st.quality, [k]: v }))}{num("Min sample", st.quality, "min_sample", (k, v) => upd("quality", { ...st.quality, [k]: v }))}</div>
        <div className="flex flex-wrap items-end gap-2"><strong className="text-xs uppercase text-muted-foreground">Fraud shield</strong>{num("Spike ×", st.fraud, "spike_ratio", (k, v) => upd("fraud", { ...st.fraud, [k]: v }))}{num("Min parts", st.fraud, "spike_min_parts", (k, v) => upd("fraud", { ...st.fraud, [k]: v }))}{num("Sequential ratio", st.fraud, "seq_ratio", (k, v) => upd("fraud", { ...st.fraud, [k]: v }))}{num("Concentration", st.fraud, "concentration", (k, v) => upd("fraud", { ...st.fraud, [k]: v }))}<Field label="Watch list (MCC-MNC, comma)"><input className={`${inputCls} w-64`} value={(st.fraud.watch_mcc || []).join(", ")} onChange={(e) => upd("fraud", { ...st.fraud, watch_mcc: e.target.value.split(/[,\s]+/).filter(Boolean) })} /></Field></div>
        <div className="grid gap-2 md:grid-cols-2">
          <Field label="Company name on invoices"><input className={inputCls} value={st.seller.name} onChange={(e) => upd("seller", { ...st.seller, name: e.target.value })} /></Field>
          <Field label="VAT number"><input className={inputCls} value={st.seller.vat_no} onChange={(e) => upd("seller", { ...st.seller, vat_no: e.target.value })} /></Field>
          <Field label="Address (one line each)"><textarea className={`${inputCls} h-20`} value={st.seller.address_text ?? st.seller.address.join("\n")} onChange={(e) => upd("seller", { ...st.seller, address_text: e.target.value })} /></Field>
          <Field label="Bank details (one line each)"><textarea className={`${inputCls} h-20`} value={st.seller.bank_text ?? st.seller.bank.join("\n")} onChange={(e) => upd("seller", { ...st.seller, bank_text: e.target.value })} /></Field>
          <Field label="Seller e-mail"><input className={inputCls} value={st.seller.email} onChange={(e) => upd("seller", { ...st.seller, email: e.target.value })} /></Field>
          <Field label="Weekly board pack to (e-mails, comma)"><input className={inputCls} value={Array.isArray(st.board_pack_to) ? st.board_pack_to.join(", ") : st.board_pack_to} onChange={(e) => upd("board_pack_to", e.target.value)} /></Field>
        </div>
      </Card>}
      <Card title="Audit trail (tamper-evident)">
        <div className="flex items-center gap-2"><button className={btnCls} onClick={() => useApiOnce("/traffic/audit/verify").then(setVer).catch((e) => setMsg(errText(e)))}>Check the chain</button>{ver && <Pill tone={ver.ok ? "emerald" : "red"}>{ver.ok ? `Intact: ${ver.checked} entries` : ver.reason}</Pill>}</div>
        <Loading s={audit} />{audit.data && <Table cols={[["#", (r) => r.seq], ["When", (r) => when(r.at)], ["By", (r) => r.by], ["Action", (r) => r.action], ["Detail", (r) => <span className="text-xs">{JSON.stringify(r.detail).slice(0, 140)}</span>]]} rows={audit.data.entries} />}
      </Card>
    </div>
  );
}
