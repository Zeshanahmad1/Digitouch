// @ts-nocheck
import { useState } from "react";
import { apiUrl, deviceId } from "@/lib/api-fetch";
import { BulkBar, Field, Pill, btnCls, dangerBtnCls, inputCls, primaryBtnCls } from "./billing-ui";
import { Card, Loading, Msg, Table, daysAgo, fmt, post, today, tone, useApi, when } from "./traffic-ui";

const errText = (e: any) => ({ kind: "err" as const, text: e?.message || "Something went wrong." });

async function downloadBinary(path: string, fallback: string) {
  const headers: Record<string, string> = {};
  const did = deviceId();
  if (did) headers["X-Device-Id"] = did;
  const res = await fetch(apiUrl(path), { credentials: "include", headers });
  if (!res.ok) throw new Error(`Download failed (${res.status}).`);
  const cd = res.headers.get("Content-Disposition") ?? "";
  const m = /filename="([^"]+)"/.exec(cd);
  const blob = await res.blob();
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = m?.[1] || fallback;
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/* ------------------------------ Invoices ------------------------------ */
export function Invoices({ me }: { me: any }) {
  const [stateFilter, setStateFilter] = useState("");
  const s = useApi(`/traffic/invoices${stateFilter ? `?state=${stateFilter}` : ""}`, []);
  const [form, setForm] = useState({ client_id: "", from: daysAgo(30), to: today(), currency: "" });
  const [msg, setMsg] = useState<{ kind: "ok" | "err"; text: string } | null>(null);
  const [payBox, setPayBox] = useState<{ id: number; amount: string; ref: string } | null>(null);

  const generate = () => {
    post("/traffic/invoices", form)
      .then((d) => {
        setMsg({ kind: "ok", text: `Draft invoice ${d.invoice?.number ?? ""} created.` });
        s.reload();
      })
      .catch((e) => setMsg(errText(e)));
  };

  return (
    <div className="space-y-4">
      <Msg m={msg} />
      {me.can_manage_money && (
        <Card title="Generate client invoice">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-5">
            <Field label="Client ID"><input className={inputCls} value={form.client_id} onChange={(e) => setForm({ ...form, client_id: e.target.value })} placeholder="CLT-ACME" /></Field>
            <Field label="From"><input type="date" className={inputCls} value={form.from} onChange={(e) => setForm({ ...form, from: e.target.value })} /></Field>
            <Field label="To"><input type="date" className={inputCls} value={form.to} onChange={(e) => setForm({ ...form, to: e.target.value })} /></Field>
            <Field label="Currency"><input className={inputCls} value={form.currency} onChange={(e) => setForm({ ...form, currency: e.target.value })} placeholder="EUR" /></Field>
            <div className="flex items-end"><button type="button" className={primaryBtnCls} disabled={!form.client_id} onClick={generate}>Create draft</button></div>
          </div>
        </Card>
      )}
      <Loading s={s} />
      <Card
        title="Invoices"
        right={
          <select className={`${inputCls} w-36`} value={stateFilter} onChange={(e) => setStateFilter(e.target.value)}>
            <option value="">All states</option>
            {["draft", "issued", "paid", "overdue", "void"].map((x) => <option key={x} value={x}>{x}</option>)}
          </select>
        }
      >
        {s.data && (
          <Table
            cols={[
              ["Number", (r) => <strong>{r.number}</strong>],
              ["Client", (r) => r.client_name || r.client_id],
              ["Period", (r) => `${r.period_from} → ${r.period_to}`],
              ["Total", (r) => fmt(r.total, r.currency), "r"],
              ["Outstanding", (r) => fmt(r.outstanding, r.currency), "r"],
              ["State", (r) => <Pill tone={tone(r.state)}>{r.state}</Pill>],
              ["Due", (r) => r.due_at || "—"],
              [
                "Actions",
                (r) => (
                  <div className="flex flex-wrap gap-1">
                    <button type="button" className={btnCls} onClick={() => downloadBinary(`/traffic/invoices/${r.id}/pdf`, `${r.number}.pdf`).catch((e) => setMsg(errText(e)))}>PDF</button>
                    <button type="button" className={btnCls} onClick={() => downloadBinary(`/traffic/invoices/${r.id}/csv`, `${r.number}.csv`).catch((e) => setMsg(errText(e)))}>CSV</button>
                    {me.can_manage_money && r.state === "draft" && (
                      <button type="button" className={primaryBtnCls} onClick={() => post(`/traffic/invoices/${r.id}/issue`).then(() => { setMsg({ kind: "ok", text: `Issued ${r.number}.` }); s.reload(); }).catch((e) => setMsg(errText(e)))}>Issue</button>
                    )}
                    {me.can_manage_money && (r.state === "issued" || r.state === "overdue") && (
                      <button type="button" className={btnCls} onClick={() => setPayBox({ id: r.id, amount: String(r.outstanding), ref: "" })}>Record payment</button>
                    )}
                    {me.can_manage_money && r.state !== "void" && (
                      <button type="button" className={dangerBtnCls} onClick={() => post(`/traffic/invoices/${r.id}/void`).then(() => { setMsg({ kind: "ok", text: "Voided / void requested." }); s.reload(); }).catch((e) => setMsg(errText(e)))}>Void</button>
                    )}
                  </div>
                ),
              ],
            ]}
            rows={s.data.invoices ?? []}
            empty="No invoices yet."
          />
        )}
        {payBox && (
          <div className="mt-3 flex flex-wrap items-end gap-2 rounded-lg border border-border bg-muted/30 p-3">
            <Field label="Amount"><input className={inputCls} value={payBox.amount} onChange={(e) => setPayBox({ ...payBox, amount: e.target.value })} /></Field>
            <Field label="Reference"><input className={inputCls} value={payBox.ref} onChange={(e) => setPayBox({ ...payBox, ref: e.target.value })} placeholder="Bank ref" /></Field>
            <button
              type="button"
              className={primaryBtnCls}
              onClick={() =>
                post(`/traffic/invoices/${payBox.id}/pay`, { amount: Number(payBox.amount), ref: payBox.ref })
                  .then(() => { setMsg({ kind: "ok", text: "Payment recorded." }); setPayBox(null); s.reload(); })
                  .catch((e) => setMsg(errText(e)))
              }
            >
              Save payment
            </button>
            <button type="button" className={btnCls} onClick={() => setPayBox(null)}>Cancel</button>
          </div>
        )}
      </Card>
    </div>
  );
}

/* ------------------------------ Credit & Aging ------------------------------ */
export function Credit({ me }: { me: any }) {
  const credit = useApi("/traffic/credit", []);
  const aging = useApi("/traffic/aging", []);
  const [msg, setMsg] = useState<{ kind: "ok" | "err"; text: string } | null>(null);

  return (
    <div className="space-y-4">
      <Msg m={msg} />
      <Card
        title="Client credit positions"
        right={
          me.can_manage_money && (
            <button
              type="button"
              className={dangerBtnCls}
              onClick={() => post("/traffic/credit/enforce").then((r) => { setMsg({ kind: "ok", text: `Enforced credit rules: ${(r.suspended ?? []).length} suspended.` }); credit.reload(); }).catch((e) => setMsg(errText(e)))}
            >
              Enforce credit limits
            </button>
          )
        }
      >
        <Loading s={credit} />
        {credit.data && (
          <Table
            cols={[
              ["Client", (r) => <span><strong>{r.client_id}</strong> <span className="text-muted-foreground">{r.client_name}</span></span>],
              ["Mode", (r) => r.mode],
              ["Limit", (r) => fmt(r.limit, credit.data.base_currency), "r"],
              ["Exposure", (r) => fmt(r.exposure, credit.data.base_currency), "r"],
              ["Utilization", (r) => (r.utilization_pct === null ? "—" : `${r.utilization_pct}%`), "r"],
              ["Level", (r) => <Pill tone={tone(r.level)}>{r.level}</Pill>],
              ["Status", (r) => <Pill tone={tone(r.status === "Active" ? "ok" : "crit")}>{r.status || "—"}</Pill>],
            ]}
            rows={credit.data.positions ?? []}
            empty="No client profiles."
          />
        )}
      </Card>

      <Card title="Receivables aging">
        <Loading s={aging} />
        {aging.data && (
          <Table
            cols={[
              ["Currency", (r) => r.currency],
              ["Current", (r) => fmt(r.current, r.currency), "r"],
              ["1–30 d", (r) => fmt(r.d1_30, r.currency), "r"],
              ["31–60 d", (r) => fmt(r.d31_60, r.currency), "r"],
              ["61+ d", (r) => fmt(r.d61_plus, r.currency), "r"],
              ["Total", (r) => <strong>{fmt(r.total, r.currency)}</strong>, "r"],
            ]}
            rows={aging.data.currencies ?? []}
            empty="Nothing owed."
          />
        )}
      </Card>
    </div>
  );
}

/* ------------------------------ Vendor Reconciliation & Disputes ------------------------------ */
export function Recon({ me }: { me: any }) {
  const list = useApi("/traffic/recon", []);
  const disputes = useApi("/traffic/disputes", []);
  const [form, setForm] = useState({ vendor_id: "", from: daysAgo(30), to: today(), text: "" });
  const [msg, setMsg] = useState<{ kind: "ok" | "err"; text: string } | null>(null);

  return (
    <div className="space-y-4">
      <Msg m={msg} />
      {me.can_manage_money && (
        <Card title="Reconcile vendor invoice">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-4">
            <Field label="Vendor ID"><input className={inputCls} value={form.vendor_id} onChange={(e) => setForm({ ...form, vendor_id: e.target.value })} placeholder="VND-..." /></Field>
            <Field label="From"><input type="date" className={inputCls} value={form.from} onChange={(e) => setForm({ ...form, from: e.target.value })} /></Field>
            <Field label="To"><input type="date" className={inputCls} value={form.to} onChange={(e) => setForm({ ...form, to: e.target.value })} /></Field>
            <div className="flex items-end">
              <button
                type="button"
                className={primaryBtnCls}
                disabled={!form.vendor_id || !form.text.trim()}
                onClick={() => post("/traffic/recon", form).then(() => { setMsg({ kind: "ok", text: "Reconciliation completed." }); list.reload(); }).catch((e) => setMsg(errText(e)))}
              >
                Reconcile
              </button>
            </div>
          </div>
          <Field label="Vendor invoice CSV (mcc_mnc, qty, rate/amount)">
            <textarea className={`${inputCls} h-24 font-mono`} value={form.text} onChange={(e) => setForm({ ...form, text: e.target.value })} />
          </Field>
        </Card>
      )}
      <Card title="Vendor reconciliations">
        {list.data && (
          <Table
            cols={[
              ["Vendor", (r) => r.vendor_id],
              ["Period", (r) => `${r.from} → ${r.to}`],
              ["Expected", (r) => fmt(r.totals?.expected_amount), "r"],
              ["Vendor billed", (r) => fmt(r.totals?.vendor_amount), "r"],
              ["Claim", (r) => <strong>{fmt(r.totals?.claim)}</strong>, "r"],
              ["Run at", (r) => when(r.at)],
              ["", (r) => me.can_manage_money && r.totals?.claim > 0 && (
                <button type="button" className={btnCls} onClick={() => post(`/traffic/recon/${r.id}/dispute`).then(() => { setMsg({ kind: "ok", text: "Dispute opened." }); disputes.reload(); }).catch((e) => setMsg(errText(e)))}>Open dispute</button>
              )],
            ]}
            rows={list.data.recons ?? []}
            empty="No reconciliations yet."
          />
        )}
      </Card>
      <Card title="Disputes">
        {disputes.data && (
          <Table
            cols={[
              ["Ref", (r) => r.ref || r.id],
              ["Vendor", (r) => r.vendor_id],
              ["Claim", (r) => fmt(r.claim), "r"],
              ["Credited", (r) => fmt(r.credited), "r"],
              ["Status", (r) => <Pill tone={tone(r.status)}>{r.status}</Pill>],
              ["", (r) => me.can_manage_money && r.status === "open" && (
                <button type="button" className={btnCls} onClick={() => post(`/traffic/disputes/${r.id}/move`, { status: "sent", note: "Sent to vendor" }).then(() => disputes.reload()).catch((e) => setMsg(errText(e)))}>Mark sent</button>
              )],
            ]}
            rows={disputes.data.disputes ?? []}
            empty="No disputes."
          />
        )}
      </Card>
    </div>
  );
}

/* ------------------------------ Rates & Notices ------------------------------ */
export function Rates({ me }: { me: any }) {
  const pending = useApi("/traffic/rates/pending", []);
  const notices = useApi("/traffic/notices", []);
  const [effectiveFrom, setEffectiveFrom] = useState(today());
  const [waiver, setWaiver] = useState("");
  const [sel, setSel] = useState<Record<string, boolean>>({});
  const [msg, setMsg] = useState<{ kind: "ok" | "err"; text: string } | null>(null);

  const ids = (pending.data?.changes ?? []).map((c: any) => c.rate_id).filter(Boolean);
  const picked = ids.filter((id: string) => sel[id]);

  return (
    <div className="space-y-4">
      <Msg m={msg} />
      <Card title="Pending client rate changes (margin guard)">
        {me.can_manage_money && ids.length > 0 && (
          <BulkBar noun="change(s)" total={ids.length} count={picked.length} onSelectAll={() => setSel(Object.fromEntries(ids.map((id: string) => [id, true])))} onClear={() => setSel({})}>
            <input type="date" className={`${inputCls} w-36`} value={effectiveFrom} onChange={(e) => setEffectiveFrom(e.target.value)} />
            <input className={`${inputCls} w-44`} placeholder="Notice waiver reason (optional)" value={waiver} onChange={(e) => setWaiver(e.target.value)} />
            <button
              type="button"
              className={primaryBtnCls}
              disabled={picked.length === 0}
              onClick={() =>
                post("/traffic/rates/deploy-request", { rate_ids: picked, effective_from: effectiveFrom, waiver_reason: waiver })
                  .then((d) => { setMsg({ kind: "ok", text: `Submitted approval for ${d.changes} rate(s) (${d.notices} notice(s)).` }); setSel({}); pending.reload(); })
                  .catch((e) => setMsg(errText(e)))
              }
            >
              Request deploy ({picked.length})
            </button>
          </BulkBar>
        )}
        {pending.data && (
          <Table
            cols={[
              ["", (c) => me.can_manage_money && c.rate_id && <input type="checkbox" checked={!!sel[c.rate_id]} onChange={(e) => setSel({ ...sel, [c.rate_id]: e.target.checked })} />],
              ["Client", (c) => c.client_id],
              ["MCC-MNC", (c) => c.mcc_mnc],
              ["Current", (c) => (c.old_rate === null ? "—" : Number(c.old_rate).toFixed(6)), "r"],
              ["New", (c) => Number(c.new_rate).toFixed(6), "r"],
              ["Guard", (c) => <Pill tone={tone(c.guard?.verdict)}>{c.guard?.verdict || "ok"}</Pill>],
            ]}
            rows={pending.data.changes ?? []}
            empty="No staged rate changes."
          />
        )}
      </Card>

      <Card title="Rate change notices">
        {notices.data && (
          <Table
            cols={[
              ["Client", (n) => n.client_id],
              ["Subject", (n) => n.subject],
              ["Effective", (n) => n.effective_from],
              ["Status", (n) => <Pill tone={tone(n.status)}>{n.status}</Pill>],
              ["", (n) => me.can_manage_money && n.status !== "sent" && (
                <button type="button" className={btnCls} onClick={() => post(`/traffic/notices/${n.id}/send`, {}).then(() => { setMsg({ kind: "ok", text: "Notice sent." }); notices.reload(); }).catch((e) => setMsg(errText(e)))}>Send</button>
              )],
            ]}
            rows={notices.data.notices ?? []}
            empty="No notices yet."
          />
        )}
      </Card>
    </div>
  );
}

/* ------------------------------ Four-Eyes Approvals ------------------------------ */
export function Approvals() {
  const [status, setStatus] = useState("pending");
  const s = useApi(`/traffic/approvals?status=${status}`, []);
  const [notes, setNotes] = useState<Record<number, string>>({});
  const [msg, setMsg] = useState<{ kind: "ok" | "err"; text: string } | null>(null);

  return (
    <div className="space-y-4">
      <Msg m={msg} />
      <Card
        title="Four-eyes approvals"
        right={
          <select className={`${inputCls} w-36`} value={status} onChange={(e) => setStatus(e.target.value)}>
            {["pending", "approved", "rejected", "expired", "cancelled", ""].map((st) => (
              <option key={st || "all"} value={st}>{st || "All"}</option>
            ))}
          </select>
        }
      >
        <Loading s={s} />
        {s.data && (
          <Table
            cols={[
              ["Kind", (a) => a.kind.replace(/_/g, " ")],
              ["Request", (a) => <div><div className="font-semibold">{a.title}</div>{a.result && <div className="text-[11px] text-muted-foreground">{a.result}</div>}</div>],
              ["Requested by", (a) => `${a.requested_by?.name} · ${when(a.created_at)}`],
              ["Status", (a) => <Pill tone={tone(a.status)}>{a.status}</Pill>],
              [
                "Decision",
                (a) =>
                  a.status === "pending" ? (
                    a.can_decide ? (
                      <div className="flex flex-wrap items-center gap-1.5">
                        <input
                          className={`${inputCls} w-36`}
                          placeholder="Reason if rejecting"
                          value={notes[a.id] ?? ""}
                          onChange={(e) => setNotes({ ...notes, [a.id]: e.target.value })}
                        />
                        <button type="button" className={primaryBtnCls} onClick={() => post(`/traffic/approvals/${a.id}/decide`, { decision: "approved", note: notes[a.id] ?? "" }).then(() => { setMsg({ kind: "ok", text: "Approved." }); s.reload(); }).catch((e) => setMsg(errText(e)))}>Approve</button>
                        <button type="button" className={dangerBtnCls} onClick={() => post(`/traffic/approvals/${a.id}/decide`, { decision: "rejected", note: notes[a.id] ?? "" }).then(() => { setMsg({ kind: "ok", text: "Rejected." }); s.reload(); }).catch((e) => setMsg(errText(e)))}>Reject</button>
                      </div>
                    ) : (
                      <span className="text-[11px] text-muted-foreground">{a.why_not}</span>
                    )
                  ) : (
                    <span className="text-[11px] text-muted-foreground">{a.decided_by?.name || "—"}</span>
                  ),
              ],
            ]}
            rows={s.data.approvals ?? []}
            empty="No approvals."
          />
        )}
      </Card>
    </div>
  );
}

/* ------------------------------ Settings & Tamper-Evident Audit ------------------------------ */
export function SettingsAudit({ me }: { me: any }) {
  const settings = useApi("/traffic/settings", []);
  const audit = useApi("/traffic/audit?limit=100", []);
  const [draft, setDraft] = useState<string | null>(null);
  const [verifyMsg, setVerifyMsg] = useState<string>("");
  const [msg, setMsg] = useState<{ kind: "ok" | "err"; text: string } | null>(null);

  const save = () => {
    if (draft === null) return;
    let parsed: any;
    try { parsed = JSON.parse(draft); } catch { setMsg({ kind: "err", text: "Invalid JSON." }); return; }
    post("/traffic/settings", parsed, "PUT")
      .then(() => { setMsg({ kind: "ok", text: "Settings saved." }); setDraft(null); settings.reload(); })
      .catch((e) => setMsg(errText(e)));
  };

  return (
    <div className="space-y-4">
      <Msg m={msg} />
      <Card
        title="Traffic & Billing settings"
        right={
          me.can_manage_money && (
            <button type="button" className={primaryBtnCls} disabled={draft === null} onClick={save}>Save settings</button>
          )
        }
      >
        <Loading s={settings} />
        {settings.data && (
          <textarea
            className={`${inputCls} h-52 font-mono`}
            disabled={!me.can_manage_money}
            value={draft ?? JSON.stringify(settings.data.settings, null, 2)}
            onChange={(e) => setDraft(e.target.value)}
          />
        )}
      </Card>

      <Card
        title="Tamper-evident audit trail"
        right={
          <button
            type="button"
            className={btnCls}
            onClick={() => useApi && apiUrl && post("/traffic/audit/verify", undefined, "POST").catch(() => undefined)}
            style={{ display: "none" }}
          />
        }
      >
        <div className="flex items-center gap-2">
          <button
            type="button"
            className={btnCls}
            onClick={() =>
              import("@/lib/api-fetch").then(({ apiFetch }) =>
                apiFetch<{ valid?: boolean; ok?: boolean; entries?: number; broken_at?: unknown }>("/traffic/audit/verify")
                  .then((r) => setVerifyMsg(r.valid || r.ok ? "Chain verified intact." : `Integrity issue detected: ${JSON.stringify(r)}`))
                  .catch((e) => setMsg(errText(e))),
              )
            }
          >
            Verify hash chain
          </button>
          {verifyMsg && <span className="text-xs font-semibold text-emerald-700 dark:text-emerald-300">{verifyMsg}</span>}
        </div>
        {audit.data && (
          <Table
            cols={[
              ["#", (e) => e.seq],
              ["When", (e) => when(e.at)],
              ["Actor", (e) => `${e.actor_name} (${e.actor_role})`],
              ["Action", (e) => e.action],
              ["Detail", (e) => <code className="text-[11px]">{JSON.stringify(e.detail ?? {})}</code>],
            ]}
            rows={audit.data.entries ?? []}
            empty="No audit events yet."
          />
        )}
      </Card>
    </div>
  );
}
