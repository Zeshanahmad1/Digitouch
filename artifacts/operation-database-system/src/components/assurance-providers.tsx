// @ts-nocheck -- loosely typed API payloads (see the note at the top of src/App.tsx)
/**
 * Messaging Assurance: "Providers". The SMS / voice services a test can be sent through.
 * Mine: only I see and use them. Company: everyone may use them, Admins manage them. Oversight: managers see who connected what (never a token).
 * Tokens are stored encrypted on the server and are never shown again; the screen only shows ••••1234.
 */
import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Loader2 } from "lucide-react";
import { apiFetch } from "@/lib/api-fetch";
import { Box, Btn, Choices, Confirm, CopyBtn, Failure, Field, Note, Pill, Summary, when } from "./assurance-ui";

const post = (path: string, body: any = {}) => apiFetch<any>(path, { method: "POST", body: JSON.stringify(body) });
const TONE: any = { connected: "good", failed: "bad", not_tested: "warn" };
const LABEL: any = { connected: "Connected", failed: "Failed", not_tested: "Not tested" };
const BLANK = { label: "", kind: "sms_http", ownerType: "user", apiUrl: "", token: "", senderId: "", bodyTemplate: "", accountSid: "" };

export default function ProvidersTab({ canManage }: any) {
  const qc = useQueryClient();
  const [oversight, setOversight] = useState(false);
  const q = useQuery({ queryKey: ["assurance-conns", oversight], queryFn: () => apiFetch<any>(`/assurance/connections${oversight ? "?all=1" : ""}`) });
  const [form, setForm] = useState<any>(null); const [editId, setEditId] = useState<number | null>(null); const [secret, setSecret] = useState<any>(null);
  const [msg, setMsg] = useState<Record<number, string>>({});
  const refresh = () => { qc.invalidateQueries({ queryKey: ["assurance-conns"] }); qc.invalidateQueries({ queryKey: ["assurance-sources"] }); };
  const save = useMutation({
    mutationFn: () => post(editId ? `/assurance/connections/${editId}/edit` : "/assurance/connections", form),
    onSuccess: (r: any) => { setForm(null); setEditId(null); if (r?.webhookToken) setSecret({ ...r, id: r.id }); refresh(); },
  });
  const act = useMutation({ mutationFn: ({ path }: any) => post(path), onSuccess: refresh });
  const test = useMutation({
    mutationFn: (id: number) => post(`/assurance/connections/${id}/test`),
    onSuccess: (r: any, id: number) => { setMsg((m) => ({ ...m, [id]: `${r.outcome === "ok" ? "Passed" : "Failed"}: ${r.detail}` })); refresh(); },
    onError: (e: any, id: number) => setMsg((m) => ({ ...m, [id]: e?.message || "The test could not run." })),
  });
  const rotate = useMutation({ mutationFn: (id: number) => post(`/assurance/connections/${id}/rotate-webhook`), onSuccess: (r: any, id: number) => setSecret({ id, webhookToken: r.webhookToken, webhookNote: "The old secret stopped working. Give the provider this new one." }) });
  if (q.isLoading) return <Loader2 className="animate-spin" size={16} />;
  if (q.isError || !q.data) return <Note tone="bad">Providers could not be loaded.</Note>;
  const d = q.data; const set = (k: string) => (e: any) => setForm({ ...form, [k]: e.target.value });
  const mine = d.connections.filter((c: any) => c.ownerType === "user" && c.mine);
  const company = d.connections.filter((c: any) => c.ownerType === "company");
  const others = d.connections.filter((c: any) => c.ownerType === "user" && !c.mine);
  const open = (ownerType: string, c?: any) => { setSecret(null); setEditId(c?.id ?? null); setForm(c ? { ...BLANK, ...c, token: "", bodyTemplate: "" } : { ...BLANK, ownerType }); };
  const kind = d.kinds.find((k: any) => k.id === form?.kind);

  const Card = ({ c }: any) => (
    <div className={`as-card ${TONE[c.status]} ${c.enabled ? "" : "off"}`}>
      <div className="as-row">
        <strong>{c.label}</strong><Pill tone="info">{d.kinds.find((k: any) => k.id === c.kind)?.label ?? c.kind}</Pill><Pill tone={TONE[c.status]}>{LABEL[c.status]}</Pill>
        {!c.enabled && <Pill>Switched off</Pill>}{c.ownerType === "user" && !c.mine && <Pill>{c.ownerName}</Pill>}
      </div>
      <div className="as-sub as-mono">{c.apiUrl || c.accountSid}{c.senderId ? ` · sender ${c.senderId}` : ""} · token {c.tokenHint || "-"}</div>
      {c.lastTestAt && <div className="as-sub">Last test {when(c.lastTestAt)}: {c.lastTestDetail}</div>}
      {msg[c.id] && <div style={{ fontSize: 12 }} role="status">{msg[c.id]}</div>}
      {c.canEdit && <div className="as-row">
        {(c.mine || c.ownerType === "company") && <Btn sm disabled={test.isPending && test.variables === c.id} onClick={() => test.mutate(c.id)}>{test.isPending && test.variables === c.id ? "Testing…" : "Test connection"}</Btn>}
        {(c.mine || c.ownerType === "company") && <Btn sm onClick={() => open(c.ownerType, c)}>Edit</Btn>}
        {c.enabled ? <Btn sm onClick={() => act.mutate({ path: `/assurance/connections/${c.id}/disable` })}>Switch off</Btn> : <Btn sm onClick={() => act.mutate({ path: `/assurance/connections/${c.id}/enable` })}>Switch on</Btn>}
        {(c.mine || c.ownerType === "company") && <Btn sm onClick={() => setSecret({ id: c.id, path: c.webhookPath })}>Delivery receipts</Btn>}
        <Confirm sm ask={`Delete "${c.label}"? Campaigns using it will stop sending until you choose another provider.`} onYes={() => act.mutate({ path: `/assurance/connections/${c.id}/delete` })}>Delete</Confirm>
      </div>}
    </div>
  );

  return (
    <div className="as-stack">
      {!d.vaultReady && <Note tone="warn"><b>Secure storage is not set up.</b> Tokens cannot be saved until an Admin adds the server secret <code>ASSURANCE_VAULT_KEY</code> (32 or more random characters, e.g. from <code>openssl rand -hex 32</code>) in Replit Secrets and restarts. Company-wide options from the server secrets still work.</Note>}
      <Note>A provider is the service that actually carries your test: SMS gateway or voice. Pick it per campaign under <b>Send using</b>. Tests still only go to approved Test scope numbers, whichever provider you use.</Note>

      <Box title="My providers" sub="Your own operator account. Only you can see or use these." right={d.canAddPersonal && !form && <Btn kind="primary" onClick={() => open("user")}>+ Add my provider</Btn>}>
        {!d.canAddPersonal && <Note>Your role uses company providers and company SIM nodes. Ask a manager if you need your own.</Note>}
        {d.canAddPersonal && mine.length === 0 && !form && <div className="as-empty">No provider of your own yet.</div>}
        {mine.map((c: any) => <Card key={c.id} c={c} />)}
      </Box>

      <Box title="Company providers" sub="Available to everyone who can create campaigns. Managed by Admins." right={d.canAddCompany && !form && <Btn onClick={() => open("company")}>+ Add company provider</Btn>}>
        <div className="as-sub">The server-secret gateway (if set by an Admin) appears as "Company default gateway" in Send using. Company SIM nodes are under the SIM nodes tab.</div>
        {company.length === 0 && <div className="as-empty">No company providers saved here.</div>}
        {company.map((c: any) => <Card key={c.id} c={c} />)}
      </Box>

      {form && (
        <Box title={editId ? "Edit provider" : form.ownerType === "company" ? "Add company provider" : "Add my provider"} sub={kind?.help}
          foot={<><Btn kind="primary" disabled={save.isPending} onClick={() => save.mutate()}>{save.isPending ? "Saving…" : "Save provider"}</Btn><Btn onClick={() => { setForm(null); setEditId(null); }}>Cancel</Btn><Failure m={save} /></>}>
          {!editId && <Choices label="Provider type" value={form.kind} onChange={(id: string) => setForm({ ...form, kind: id })} options={d.kinds.map((k: any) => ({ id: k.id, label: k.label, sub: k.channel === "sms" ? "Sends SMS" : "Places calls" }))} />}
          <div className="as-grid">
            <Field label="Name" hint="How you will see it in Send using"><input value={form.label} maxLength={60} onChange={set("label")} placeholder="e.g. My Jazz gateway" /></Field>
            {form.kind === "voice_twilio"
              ? <Field label="Account SID" hint="Starts with AC"><input className="as-mono" value={form.accountSid} maxLength={60} onChange={set("accountSid")} /></Field>
              : <Field label="API address" hint="https:// address of the provider's send endpoint"><input value={form.apiUrl} maxLength={500} onChange={set("apiUrl")} placeholder="https://api.provider.com/send" /></Field>}
            <Field label={form.kind === "voice_twilio" ? "Auth Token" : "API token"} hint={editId ? "Leave empty to keep the saved token. It is never shown again." : "Stored encrypted. It is never shown again."}><input type="password" autoComplete="new-password" value={form.token} onChange={set("token")} placeholder={editId ? `saved (${form.tokenHint || "••••"})` : ""} /></Field>
            {form.kind === "sms_http" && <Field label="Default sender ID (optional)" hint="Up to 11 characters"><input value={form.senderId} maxLength={11} onChange={set("senderId")} /></Field>}
          </div>
          {form.kind !== "voice_twilio" && (
            <details>
              <summary style={{ cursor: "pointer", fontSize: 12.5, fontWeight: 700 }}>Advanced: request body</summary>
              <Field label="JSON body (optional)" hint={form.kind === "sms_http" ? 'Use {to} {from} {text} {ref}. Default: {"to","from","text","ref"}' : 'Use {to} {from} {ref}. Default: {"to","from","ref"}'}><textarea className="as-mono" rows={4} value={form.bodyTemplate} onChange={set("bodyTemplate")} placeholder={editId ? "Leave empty to keep the saved body" : ""} /></Field>
            </details>)}
        </Box>)}

      {secret && (
        <Box title="Delivery receipts" sub="So this app learns whether a message or call really arrived." right={<Btn sm onClick={() => setSecret(null)}>Close</Btn>}>
          <Summary rows={[["Receipt address", <span className="as-mono">{window.location.origin}{secret.path || d.connections.find((c: any) => c.id === secret.id)?.webhookPath || `/api/v1/assurance/webhook/c/${secret.id}/…`}</span>]]} />
          {secret.webhookToken ? (
            <Note tone="warn"><b>Secret (shown once):</b> <code className="as-mono">{secret.webhookToken}</code> <CopyBtn text={secret.webhookToken} /><br />{secret.webhookNote} Send it as the <code>x-webhook-token</code> header, or sign the body (HMAC-SHA256, header <code>x-signature: sha256=…</code>). Twilio calls need nothing extra: they are checked with your own Auth Token.</Note>
          ) : <Note>The secret was shown when the provider was added. If it is lost, make a new one (the old one stops working).</Note>}
          <div><Confirm kind="" ask="Make a new receipt secret? The old one stops working at once." onYes={() => rotate.mutate(secret.id)} disabled={rotate.isPending}>New receipt secret</Confirm></div>
          <Failure m={rotate} />
        </Box>)}
      <Failure m={act} />

      {canManage && (
        <Box title="Oversight" sub="Who has connected which provider. Tokens are never shown to anyone." right={<Btn sm onClick={() => setOversight(!oversight)}>{oversight ? "Hide" : "Show everyone's providers"}</Btn>}>
          {oversight && (others.length === 0 ? <div className="as-empty">Nobody else has connected a provider.</div> : others.map((c: any) => <Card key={c.id} c={c} />))}
        </Box>)}
    </div>
  );
}
