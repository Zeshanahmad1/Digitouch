// @ts-nocheck -- loosely typed API payloads (see the note at the top of src/App.tsx)
/**
 * Messaging Assurance: the campaign form as a short guided flow (What, Who, From, When, Review) laid out in boxes.
 * The same form is used to create and to edit. The server re-checks everything: Test scope, caller ID pool, who may use which provider.
 */
import { useEffect, useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { apiFetch } from "@/lib/api-fetch";
import { Box, Btn, Choices, Failure, Field, Note, Pill, Steps, Summary } from "./assurance-ui";

const post = (path: string, body: any = {}) => apiFetch<any>(path, { method: "POST", body: JSON.stringify(body) });
export const EMPTY = { name: "", channel: "sms", profile: "otp", mode: "sandbox", targets: "", senderId: "", text: "", templateName: "", templateLanguage: "en_US", callerMode: "fixed", callerId: "", senderMode: "fixed", source: "company", country: "", operator: "", expectStatus: "", scheduleAt: "", repeatMinutes: "" };
const STEPS = ["What", "Who", "From", "When", "Review"];
const HINT: Record<string, string> = { msisdn: "One number per line, with country code. Each must be approved in Test scope.", chat: "Telegram chat id or @username, one per line", endpoint: "One https:// endpoint per line", environment: "Approved environment name" };
const SPLIT = /[,;\n\r]+/;

export default function CampaignForm({ channels, initial, editId, onClose, onSaved, goTo }: any) {
  const [f, setF] = useState<any>({ ...EMPTY, ...initial });
  const [step, setStep] = useState(0); const [reached, setReached] = useState(editId ? 4 : 0); const [problem, setProblem] = useState("");
  const ch = channels.find((c: any) => c.id === f.channel);
  const isCall = f.channel === "voice" && f.profile === "call";
  const usesProvider = f.channel === "sms" || isCall;
  const set = (k: string) => (e: any) => setF({ ...f, [k]: e.target.value });
  const pick = (patch: any) => setF({ ...f, ...patch });
  const sources = useQuery({ queryKey: ["assurance-sources", f.channel, f.profile], queryFn: () => apiFetch<any>(`/assurance/sources?channel=${f.channel === "voice" ? "voice" : "sms"}&profile=${f.profile}`), enabled: usesProvider });
  const pool = useQuery({ queryKey: ["assurance-assets"], queryFn: () => apiFetch<any>("/assurance/assets"), enabled: true });
  const callerPool = useMemo(() => (pool.data?.assets ?? []).filter((a: any) => a.kind === "callerid" && !a.revoked && (!a.expiresAt || new Date(a.expiresAt) > new Date())).map((a: any) => a.value), [pool.data]);
  const senderPool = useMemo(() => (pool.data?.assets ?? []).filter((a: any) => a.kind === "sender" && !a.revoked && (!a.expiresAt || new Date(a.expiresAt) > new Date())).map((a: any) => a.value), [pool.data]);
  const targets = useMemo(() => [...new Set(f.targets.split(SPLIT).map((x: string) => x.trim()).filter(Boolean))], [f.targets]);
  const [lookup, setLookup] = useState<string[]>([]);
  useEffect(() => { const t = setTimeout(() => setLookup(targets.slice(0, 500)), 350); return () => clearTimeout(t); }, [targets.join("\n")]);
  const qc = useQueryClient();
  const check = useQuery({ queryKey: ["assurance-scope-check", f.channel, f.profile, lookup.join("\n")], enabled: step === 1 && lookup.length > 0, queryFn: () => apiFetch<any>("/assurance/scope/check", { method: "POST", body: JSON.stringify({ channel: f.channel, profile: f.profile, targets: lookup }) }) });
  const [attest, setAttest] = useState(false);
  const approveMissing = useMutation({
    mutationFn: () => apiFetch<any>("/assurance/assets/bulk", { method: "POST", body: JSON.stringify({ kind: check.data.kind, values: check.data.missing.join("\n"), attested: attest, label: "Approved from campaign form" }) }),
    onSuccess: () => { setAttest(false); qc.invalidateQueries({ queryKey: ["assurance-scope-check"] }); qc.invalidateQueries({ queryKey: ["assurance-assets"] }); },
  });
  const canApprove = Boolean(pool.data?.canEdit);
  const missing: string[] = check.data?.missing ?? [];
  const opts = sources.data?.options ?? [];
  const chosen = opts.find((o: any) => o.id === f.source);
  const sourceOk = !usesProvider || !sources.isSuccess || Boolean(chosen);
  // New campaigns start on the first valid option; the person can change it.
  useEffect(() => { if (!editId && usesProvider && sources.isSuccess && !chosen && opts.length) setF((x: any) => ({ ...x, source: opts[0].id })); }, [editId, usesProvider, sources.isSuccess, chosen, opts.length, f.channel, f.profile]);
  const save = useMutation({
    mutationFn: () => post(editId ? `/assurance/campaigns/${editId}/edit` : "/assurance/campaigns", { ...f, source: usesProvider ? f.source : "company", expectStatus: Number(f.expectStatus) || 0, repeatMinutes: Number(f.repeatMinutes) || 0, scheduleAt: f.scheduleAt ? new Date(f.scheduleAt).toISOString() : "" }),
    onSuccess: () => onSaved(),
  });

  const need = (i: number): string => {
    if (i === 0) return f.name.trim().length < 3 ? "Give the campaign a name (at least 3 characters)." : "";
    if (i === 1) return targets.length === 0 ? "Add at least one target." : "";
    if (i === 2) {
      if (usesProvider && sources.isSuccess) { if (opts.length === 0) return "No sending option is available yet. Add a provider first."; if (!chosen) return "Choose what to send from."; }
      if (isCall && callerPool.length === 0 && pool.isSuccess) return "Approve at least one caller ID (a number the company owns) in Test scope first.";
      if (f.channel === "sms" && f.senderMode === "rotate" && senderPool.length === 0 && pool.isSuccess) return "Approve at least one sender ID in Test scope to rotate through.";
      if (f.channel === "whatsapp" && !f.templateName.trim()) return "WhatsApp needs an approved template name.";
    }
    return "";
  };
  const go = (to: number) => { const bad = to > step ? need(step) : ""; if (bad) { setProblem(bad); return; } setProblem(""); setStep(to); setReached(Math.max(reached, to)); };

  return (
    <section className="as-box">
      <div className="as-box-head"><div><h3>{editId ? "Edit campaign" : "New test campaign"}</h3><p>{editId ? "Saving creates a new revision. Production campaigns need approval again." : "Five short steps. Nothing is sent until you press Run now."}</p></div><Btn sm onClick={onClose}>Close</Btn></div>
      <Steps steps={STEPS} at={step} onGo={go} maxReached={reached} />
      <div className="as-box-body">
        {step === 0 && <>
          <Field label="Campaign name"><input value={f.name} maxLength={80} onChange={set("name")} placeholder="e.g. UK OTP delivery check" /></Field>
          <Choices label="Channel" value={f.channel} onChange={(id: string) => pick({ channel: id, profile: channels.find((c: any) => c.id === id).profiles[0], source: "company" })} options={channels.map((c: any) => ({ id: c.id, label: c.label }))} />
          <div className="as-grid">
            <Field label="Test type"><select value={f.profile} onChange={(e) => pick({ profile: e.target.value, source: "company" })}>{ch?.profiles.map((p: string) => <option key={p} value={p}>{p === "call" ? "call (real test call)" : p === "sip_options" ? "sip_options (reachability check)" : p}</option>)}</select></Field>
            <Field label="Environment" hint={f.mode === "production" ? "Production campaigns need a second person to approve." : "Sandbox runs straight away."}><select value={f.mode} onChange={set("mode")}><option value="sandbox">Sandbox</option><option value="production">Production (needs approval)</option></select></Field>
          </div>
        </>}

        {step === 1 && <>
          <Field label={`Targets (${targets.length})`} hint={HINT[isCall ? "msisdn" : ch?.scopeKind]}><textarea rows={6} value={f.targets} onChange={set("targets")} placeholder={isCall || f.channel === "sms" ? "447700900123\n923001234567" : ""} /></Field>
          <div className="as-row"><Pill tone={targets.length ? "info" : ""}>{targets.length} unique</Pill>
            {check.isSuccess && lookup.length > 0 && <Pill tone="good">{check.data.approved} approved</Pill>}
            {check.isSuccess && missing.length > 0 && <Pill tone="bad">{missing.length} not approved</Pill>}
            {check.isFetching && <span className="as-sub">Checking Test scope…</span>}
            <a href="#" className="as-sub" onClick={(e) => { e.preventDefault(); goTo?.("scope"); }}>Open Test scope</a></div>
          {check.isError && <Note tone="warn">Could not check Test scope now. It is checked again when you save.</Note>}
          {missing.length > 0 && <Note tone="warn">
            <div><b>Not in Test scope yet:</b> {missing.slice(0, 12).join(", ")}{missing.length > 12 ? ` and ${missing.length - 12} more` : ""}. Only approved items can be tested.</div>
            {canApprove ? <div style={{ display: "grid", gap: 8, marginTop: 8 }}>
              <label style={{ display: "flex", gap: 8, alignItems: "flex-start", fontSize: 12.5 }}><input type="checkbox" checked={attest} onChange={(e) => setAttest(e.target.checked)} style={{ marginTop: 2 }} /> I confirm these belong to the company (or are licensed to it), or their holders agreed to be tested.</label>
              <div><Btn kind="primary" sm disabled={!attest || approveMissing.isPending} onClick={() => approveMissing.mutate()}>{approveMissing.isPending ? "Approving…" : `Approve ${missing.length} here`}</Btn></div>
              <Failure m={approveMissing} />
            </div> : <div style={{ marginTop: 6 }}>You cannot approve scope. Ask a manager to approve these in Test scope, then come back.</div>}
          </Note>}
          {check.isSuccess && lookup.length > 0 && missing.length === 0 && <Note tone="good">Every target is approved in Test scope.</Note>}
        </>}

        {step === 2 && <>
          {usesProvider && (
            <div style={{ display: "grid", gap: 8 }}>
              <b style={{ fontSize: 12.5 }}>Send using</b>
              {sources.isLoading && <span className="as-sub">Loading options…</span>}
              {sources.isSuccess && opts.length === 0 && <Note tone="warn">Nothing to send from yet. <a href="#" onClick={(e) => { e.preventDefault(); goTo?.("providers"); }}>Add your provider</a> or ask an Admin to set up the company gateway.</Note>}
              <Choices label="Send using" value={f.source} onChange={(id: string) => pick({ source: id })} options={opts.map((o: any) => ({ id: o.id, label: o.label, sub: `${o.detail}${o.warn ? ` · ${o.warn}` : ""}` }))} />
            </div>)}
          {f.channel === "sms" && <div className="as-grid">
            <Field label="Sender ID"><select value={f.senderMode} onChange={set("senderMode")}><option value="fixed">One sender ID</option><option value="rotate">Rotate through approved senders ({senderPool.length})</option></select></Field>
            {f.senderMode !== "rotate" && <Field label="Sender ID text" hint="Up to 11 characters"><input value={f.senderId} maxLength={11} onChange={set("senderId")} /></Field>}
          </div>}
          {isCall && <>
            <div className="as-grid">
              <Field label="Caller ID mode"><select value={f.callerMode} onChange={set("callerMode")}><option value="fixed">One of our numbers</option><option value="rotate">Rotate through our approved numbers ({callerPool.length})</option></select></Field>
              {f.callerMode === "fixed" && <Field label="Number shown" hint="Only numbers approved as Caller IDs in Test scope can be chosen."><select value={f.callerId} onChange={set("callerId")}><option value="">First approved number</option>{callerPool.map((n: string) => <option key={n} value={n}>{n}</option>)}</select></Field>}
            </div>
            {callerPool.length === 0 && pool.isSuccess && <Note tone="warn">No caller ID is approved yet. <a href="#" onClick={(e) => { e.preventDefault(); goTo?.("scope"); }}>Approve one in Test scope</a>.</Note>}
          </>}
          {["viber", "rcs"].includes(f.channel) && <Field label="Sender ID"><input value={f.senderId} maxLength={11} onChange={set("senderId")} /></Field>}
          {f.channel === "whatsapp" && <div className="as-grid"><Field label="Approved template"><input value={f.templateName} onChange={set("templateName")} placeholder="hello_world" /></Field><Field label="Language"><input value={f.templateLanguage} onChange={set("templateLanguage")} /></Field></div>}
          {f.channel === "api" && <Field label="Expected HTTP status" hint="Empty means any 2xx"><input type="number" value={f.expectStatus} onChange={set("expectStatus")} style={{ maxWidth: 140 }} /></Field>}
          {["sms", "viber", "telegram", "rcs"].includes(f.channel) && <Field label="Message text (optional)" hint="Empty uses a short test message with the reference. Never put real customer content here."><input value={f.text} maxLength={300} onChange={set("text")} /></Field>}
          {isCall && <Note>The call rings, waits a few seconds and hangs up. Nothing is recorded.</Note>}
        </>}

        {step === 3 && <>
          <div className="as-grid">
            <Field label="Country (for reports)"><input value={f.country} maxLength={40} onChange={set("country")} /></Field>
            <Field label="Operator (for reports)"><input value={f.operator} maxLength={60} onChange={set("operator")} /></Field>
            <Field label="Start at (optional)" hint="Empty: run it yourself with Run now"><input type="datetime-local" value={f.scheduleAt} onChange={set("scheduleAt")} /></Field>
            <Field label="Repeat every (minutes, optional)" hint="15 to 1440"><input type="number" value={f.repeatMinutes} onChange={set("repeatMinutes")} /></Field>
          </div>
        </>}

        {step === 4 && <>
          <Summary rows={[
            ["Name", f.name], ["Channel", `${ch?.label}${f.profile ? ` · ${f.profile}` : ""}`], ["Environment", f.mode === "production" ? "Production (needs approval)" : "Sandbox"],
            ["Targets", `${targets.length}`], ["Send using", usesProvider ? chosen?.label ?? "-" : "Company setup"],
            ...(isCall ? [["Caller ID", f.callerMode === "rotate" ? `Rotating through ${callerPool.length} approved number(s)` : f.callerId || callerPool[0] || "-"]] : []),
            ...(f.channel === "sms" ? [["Sender ID", f.senderMode === "rotate" ? `Rotating through ${senderPool.length} approved sender(s)` : f.senderId || "-"]] : []),
            ["Starts", f.scheduleAt ? new Date(f.scheduleAt).toLocaleString() : "When you press Run now"], ["Repeats", Number(f.repeatMinutes) ? `every ${f.repeatMinutes} min` : "No"],
            ["Country / operator", [f.country, f.operator].filter(Boolean).join(" / ")],
          ]} />
          {sources.isSuccess && usesProvider && !sourceOk && <Note tone="warn">The chosen sending option is not available any more. Go back to step 3.</Note>}
        </>}
        {problem && <Note tone="bad">{problem}</Note>}
        <Failure m={save} />
      </div>
      <div className="as-box-foot">
        <Btn disabled={step === 0} onClick={() => go(step - 1)}>Back</Btn>
        {step < 4 ? <Btn kind="primary" onClick={() => go(step + 1)}>Next</Btn> : <Btn kind="primary" disabled={save.isPending} onClick={() => { const bad = [0, 1, 2].map(need).find(Boolean); if (bad) { setProblem(bad); return; } save.mutate(); }}>{save.isPending ? "Saving…" : editId ? "Save changes" : "Save campaign"}</Btn>}
        <span className="as-sub">Step {step + 1} of {STEPS.length}</span>
      </div>
    </section>
  );
}
