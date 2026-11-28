// @ts-nocheck -- same convention as the other large operations pages
/**
 * Everyday tools that work through each person's OWN connected account.
 *   connections  /my-connections     connect Google / Microsoft / Slack (one click, no passwords or keys)
 *   calendar     /my-calendar        my calendar + my inbox, create events
 *   customer     /customer-mail      customer email history + send from my own mailbox (desk users)
 *   team         /team-connect       post to Slack as myself
 *   live         /live-sources       current problems from Zabbix / Prometheus / Grafana (desk users)
 *   admin        /connections-admin  who is connected + setup wizard (Cloud Administrator)
 * Every status shown here comes from the server; nothing says "connected" unless the provider granted access.
 */
import { Panel } from "@/components/page-tools";
import { useEffect, useMemo, useState } from "react";
import { Link } from "wouter";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { AlertTriangle, CalendarDays, CheckCircle2, Download, Inbox, Loader2, Mail, MessageSquare, PlugZap, RefreshCw, Send, ShieldCheck, Unplug, Activity, ArrowDown, ArrowUp, ExternalLink, Link2, Pencil, Pin, Plus, Trash2 } from "lucide-react";
import { apiFetch } from "@/lib/api-fetch";
import { CopyButton } from "@/components/toolbar-bits";
import { poll } from "@/lib/poll";
import { NoticeBanner } from "@/components/notice-banner";
import { useCurrentMember } from "@/hooks/use-current-member";

const btn = "inline-flex items-center gap-1.5 rounded-lg border border-border bg-background px-3 py-2 text-xs font-extrabold hover:bg-muted disabled:opacity-50";
const primary = "inline-flex items-center gap-1.5 rounded-lg bg-primary px-3.5 py-2 text-xs font-extrabold text-primary-foreground hover:opacity-90 disabled:opacity-50";
const field = "mt-1 w-full rounded-lg border border-input bg-background px-3 py-2 text-sm outline-none focus:border-primary";
const card = "rounded-2xl border border-border bg-card p-4 shadow-sm";
const when = (iso?: string | null) => (iso && !Number.isNaN(Date.parse(iso)) ? new Date(iso).toLocaleString([], { dateStyle: "medium", timeStyle: "short" }) : "—");
const errText = (e: unknown) => (e instanceof Error ? e.message : "That did not work.");

function Page({ title, intro, icon: Icon, actions, children }) {
  return (
    <div className="space-y-5">
      <NoticeBanner level={1} title={title} detail={intro} icon={Icon} action={actions} />
      {children}
    </div>
  );
}
const Note = ({ tone = "grey", children }) => {
  const t = { grey: "border-border bg-muted/50", red: "border-red-500/40 bg-red-500/10 text-red-700 dark:text-red-300", amber: "border-amber-500/40 bg-amber-500/10 text-amber-800 dark:text-amber-300", green: "border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300" }[tone];
  return <div role={tone === "red" ? "alert" : undefined} className={`rounded-xl border px-3.5 py-2.5 text-xs font-semibold ${t}`}>{children}</div>;
};
const Spin = ({ label = "Loading…" }) => <div className="flex items-center gap-2 py-10 text-sm text-muted-foreground"><Loader2 size={16} className="animate-spin" />{label}</div>;
const Empty = ({ children }) => <div className="rounded-xl border border-dashed border-border py-8 text-center text-sm text-muted-foreground">{children}</div>;


/* ------------------------ my saved social / professional links ------------------------ */
const PLATFORM_LABEL = { linkedin: "LinkedIn", facebook: "Facebook", instagram: "Instagram", x: "X (Twitter)", github: "GitHub", youtube: "YouTube", tiktok: "TikTok", website: "Website", other: "Other" };
const VISIBILITY_LABEL = { private: "Only me", hr: "Me + HR / CEO / Director", everyone: "Everyone in the app" };
const emptyLink = { platform: "linkedin", label: "", url: "", visibility: "private", note: "" };

/** Plain saved links. Nothing here is "connected" to the platform and no password is ever asked for. */
function SocialLinks() {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ["my-links"], queryFn: () => apiFetch("/my/links") });
  const [form, setForm] = useState(emptyLink);
  const [editing, setEditing] = useState(null);
  const [msg, setMsg] = useState(null);
  const refresh = () => qc.invalidateQueries({ queryKey: ["my-links"] });
  const json = (method, body) => ({ method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const save = useMutation({
    mutationFn: () => (editing ? apiFetch(`/my/links/${editing}`, json("PATCH", form)) : apiFetch("/my/links", json("POST", form))),
    onSuccess: () => { setMsg({ tone: "green", text: editing ? "Link updated." : "Link saved." }); setForm(emptyLink); setEditing(null); refresh(); },
    onError: (e) => setMsg({ tone: "red", text: errText(e) }),
  });
  const patch = useMutation({
    mutationFn: ({ id, body }) => apiFetch(`/my/links/${id}`, json("PATCH", body)),
    onSuccess: refresh, onError: (e) => setMsg({ tone: "red", text: errText(e) }),
  });
  const del = useMutation({
    mutationFn: (id) => apiFetch(`/my/links/${id}`, { method: "DELETE" }),
    onSuccess: () => { setMsg({ tone: "grey", text: "Link removed." }); refresh(); }, onError: (e) => setMsg({ tone: "red", text: errText(e) }),
  });
  const reorder = useMutation({
    mutationFn: (ids) => apiFetch("/my/links/reorder", json("POST", { ids })),
    onSuccess: refresh, onError: (e) => setMsg({ tone: "red", text: errText(e) }),
  });
  const list = q.data ?? [];
  const move = (i, d) => { const ids = list.map((l) => l.id); const j = i + d; if (j < 0 || j >= ids.length) return; [ids[i], ids[j]] = [ids[j], ids[i]]; reorder.mutate(ids); };
  const set = (k) => (e) => setForm({ ...form, [k]: e.target.value });
  return (
    <section className={card} aria-label="My social and professional links">
      <div className="flex items-start gap-3">
        <span className="grid h-9 w-9 place-items-center rounded-xl bg-primary/10 text-primary"><Link2 size={18} aria-hidden="true" /></span>
        <div>
          <h2 className="text-base font-black">My social &amp; professional links</h2>
          <p className="text-xs text-muted-foreground">Save the addresses of your own profiles and open them with one click. These are saved links only (not a live connection), and they are private unless you choose to share them. Never enter a password here.</p>
        </div>
      </div>
      {msg && <div className="mt-3"><Note tone={msg.tone}>{msg.text}</Note></div>}
      <form className="mt-4 grid gap-3 md:grid-cols-6" onSubmit={(e) => { e.preventDefault(); setMsg(null); save.mutate(); }}>
        <label className="text-xs font-bold md:col-span-1">Platform
          <select className={field} value={form.platform} onChange={set("platform")}>{Object.entries(PLATFORM_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>
        </label>
        <label className="text-xs font-bold md:col-span-2">Profile address
          <input className={field} value={form.url} onChange={set("url")} placeholder="linkedin.com/in/your-name" maxLength={500} required />
        </label>
        <label className="text-xs font-bold md:col-span-1">Display name
          <input className={field} value={form.label} onChange={set("label")} placeholder="Optional" maxLength={80} />
        </label>
        <label className="text-xs font-bold md:col-span-2">Who can see it
          <select className={field} value={form.visibility} onChange={set("visibility")}>{Object.entries(VISIBILITY_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>
        </label>
        <label className="text-xs font-bold md:col-span-4">Note (optional)
          <input className={field} value={form.note} onChange={set("note")} maxLength={200} />
        </label>
        <div className="flex items-end gap-2 md:col-span-2">
          <button type="submit" className={primary} disabled={save.isPending}>{save.isPending ? <Loader2 size={13} className="animate-spin" /> : <Plus size={13} />}{editing ? "Save changes" : "Add link"}</button>
          {editing && <button type="button" className={btn} onClick={() => { setEditing(null); setForm(emptyLink); }}>Cancel</button>}
        </div>
      </form>
      {q.isLoading && <Spin />}
      {q.error && <div className="mt-3"><Note tone="red">{errText(q.error)}</Note></div>}
      {q.data && !list.length && <div className="mt-4"><Empty>No links saved yet.</Empty></div>}
      {list.length > 0 && (
        <ul className="mt-4 divide-y divide-border rounded-xl border border-border">
          {list.map((l, i) => (
            <li key={l.id} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2.5">
              <div className="min-w-0">
                <p className="truncate text-sm font-extrabold">{l.pinned && <Pin size={11} className="mr-1 inline text-primary" aria-label="Pinned" />}{l.label} <span className="font-semibold text-muted-foreground">· {PLATFORM_LABEL[l.platform] ?? l.platform}</span></p>
                <p className="truncate text-[11px] text-muted-foreground">{l.url}{l.note ? ` · ${l.note}` : ""}</p>
                <p className="text-[11px] font-bold text-muted-foreground">Visible to: {VISIBILITY_LABEL[l.visibility] ?? l.visibility}</p>
              </div>
              <div className="flex flex-wrap items-center gap-1.5">
                <a className={primary} href={l.url} target="_blank" rel="noopener noreferrer"><ExternalLink size={13} />Open Account</a>
                <button type="button" className={btn} aria-label="Move up" disabled={i === 0 || reorder.isPending} onClick={() => move(i, -1)}><ArrowUp size={13} /></button>
                <button type="button" className={btn} aria-label="Move down" disabled={i === list.length - 1 || reorder.isPending} onClick={() => move(i, 1)}><ArrowDown size={13} /></button>
                <button type="button" className={btn} aria-label={l.pinned ? "Unpin" : "Pin"} onClick={() => patch.mutate({ id: l.id, body: { pinned: !l.pinned } })}><Pin size={13} /></button>
                <button type="button" className={btn} aria-label="Edit" onClick={() => { setEditing(l.id); setForm({ platform: l.platform, label: l.label, url: l.url, visibility: l.visibility, note: l.note }); window.scrollTo({ top: 0, behavior: "smooth" }); }}><Pencil size={13} /></button>
                <button type="button" className={btn} aria-label="Remove" disabled={del.isPending} onClick={() => { if (window.confirm(`Remove ${l.label}?`)) del.mutate(l.id); }}><Trash2 size={13} /></button>
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

/** Tells the person which of the two mailboxes/calendars are connected, and links to connect more. */
function NeedConnection({ what }) {
  return (
    <div className={`${card} text-center`}>
      <PlugZap className="mx-auto mb-2 text-primary" size={26} aria-hidden="true" />
      <p className="text-sm font-bold">Connect your account to use {what}.</p>
      <p className="mt-1 text-xs text-muted-foreground">One click. No passwords or keys to copy.</p>
      <Link href="/my-connections" className={`${primary} mt-3`}>Open My Connections</Link>
    </div>
  );
}
function Problems({ errors }) {
  if (!errors?.length) return null;
  return <div className="space-y-2">{errors.map((e) => <Note key={e.provider} tone="red">{e.label}: {e.error} <Link href="/my-connections" className="underline">Reconnect</Link></Note>)}</div>;
}

/* -------------------------------- connections -------------------------------- */
function Connections() {
  const qc = useQueryClient();
  const isCloud = useCurrentMember()?.role === "superadmin";
  const q = useQuery({ queryKey: ["my-connections"], queryFn: () => apiFetch("/connections") });
  // Accounts nobody has switched on cannot be connected, so they are only useful to the Cloud Administrator who sets them up.
  const shown = (q.data?.providers ?? []).filter((p) => isCloud || p.available || p.connection);
  const [flash, setFlash] = useState(null);
  useEffect(() => {
    const p = new URLSearchParams(window.location.search);
    if (p.get("connected")) setFlash({ tone: "green", text: "Connected. You can use it now." });
    else if (p.get("error")) setFlash({ tone: "red", text: p.get("error") });
    if (p.get("connected") || p.get("error")) window.history.replaceState({}, "", window.location.pathname);
  }, []);
  const start = useMutation({
    mutationFn: (id) => apiFetch(`/connections/${id}/start`, { method: "POST" }),
    onSuccess: (r) => { window.location.href = r.url; },
    onError: (e) => setFlash({ tone: "red", text: errText(e) }),
  });
  const drop = useMutation({
    mutationFn: (id) => apiFetch(`/connections/${id}`, { method: "DELETE" }),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ["my-connections"] }); setFlash({ tone: "grey", text: "Disconnected. Your saved access was deleted." }); },
    onError: (e) => setFlash({ tone: "red", text: errText(e) }),
  });
  return (
    <Page title="My Connections" icon={PlugZap} intro="Connect your own accounts once. After that your calendar, inbox, customer email and Slack work inside this app. Nobody else can use your connection, and you can disconnect any time.">
      {flash && <Note tone={flash.tone}>{flash.text}</Note>}
      {q.isLoading && <Spin />}
      {q.error && <Note tone="red">{errText(q.error)}</Note>}
      {isCloud && q.data && !q.data.encryptionReady && <Note tone="amber">Account connections are not switched on for this server yet. The Cloud Administrator needs to finish the setup (Connections Admin).</Note>}
      {q.data && !shown.length && <Empty>No accounts can be connected yet. When the Cloud Administrator switches one on (Google, Microsoft or Slack), it will appear here.</Empty>}
      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
        {shown.map((p) => {
          const c = p.connection;
          const broken = c?.status === "needs_reconnect";
          return (
            <section key={p.id} className={card} aria-label={p.label}>
              <div className="flex items-start justify-between gap-2">
                <h2 className="text-sm font-black">{p.label}</h2>
                {c && !broken && <span className="inline-flex items-center gap-1 rounded-full border border-emerald-500/40 bg-emerald-500/10 px-2.5 py-1 text-[11px] font-extrabold text-emerald-700 dark:text-emerald-300"><CheckCircle2 size={12} />Connected</span>}
                {broken && <span className="inline-flex items-center gap-1 rounded-full border border-red-500/40 bg-red-500/10 px-2.5 py-1 text-[11px] font-extrabold text-red-700 dark:text-red-300"><AlertTriangle size={12} />Reconnect needed</span>}
                {!c && !p.available && <span className="rounded-full border border-border bg-muted px-2.5 py-1 text-[11px] font-extrabold text-muted-foreground">Not set up</span>}
              </div>
              <ul className="mt-3 space-y-1 text-xs text-muted-foreground">{p.features.map((f) => <li key={f}>• {f}</li>)}</ul>
              {c && <p className="mt-3 text-xs"><b>{c.accountEmail || c.accountName || "Account"}</b><br /><span className="text-muted-foreground">Connected {when(c.connectedAt)} · last used {when(c.lastUsedAt)}</span></p>}
              {!c && !p.available && <p className="mt-3 text-xs text-muted-foreground">Your administrator has not switched this on yet.{p.missing?.length ? ` Missing: ${p.missing.join(", ")}.` : ""}</p>}
              <div className="mt-4 flex flex-wrap gap-2">
                {(!c || broken) && <button type="button" className={primary} disabled={!p.available || start.isPending} onClick={() => start.mutate(p.id)}>{start.isPending && start.variables === p.id ? <Loader2 size={13} className="animate-spin" /> : <PlugZap size={13} />}{broken ? "Reconnect" : "Connect"}</button>}
                {c && <button type="button" className={btn} disabled={drop.isPending} onClick={() => { if (window.confirm(`Disconnect ${p.label}?`)) drop.mutate(p.id); }}><Unplug size={13} />Disconnect</button>}
              </div>
            </section>
          );
        })}
      </div>
      <details className="group rounded-2xl border border-border bg-card">
        <summary className="cursor-pointer select-none px-4 py-3 text-sm font-black">Saved profile links (optional)</summary>
        <div className="px-1 pb-1"><SocialLinks /></div>
      </details>
      <Note>We only ask for what each feature needs. Mail is read only when you open a screen here, and messages are sent only when you press Send.</Note>
    </Page>
  );
}

/* --------------------------------- calendar --------------------------------- */
const localInput = (d) => { const p = (n) => String(n).padStart(2, "0"); return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`; };
function Calendar() {
  const qc = useQueryClient();
  const [days, setDays] = useState(7);
  const cal = useQuery({ queryKey: ["my-cal", days], queryFn: () => apiFetch(`/my/calendar?days=${days}`) });
  const inbox = useQuery({ queryKey: ["my-inbox"], queryFn: () => apiFetch("/my/inbox") });
  const start = useMemo(() => { const d = new Date(Date.now() + 3600_000); d.setMinutes(0, 0, 0); return d; }, []);
  const [form, setForm] = useState({ provider: "", title: "", description: "", start: localInput(start), end: localInput(new Date(start.getTime() + 3600_000)) });
  const [msg, setMsg] = useState(null);
  const calProviders = (cal.data?.connected ?? []);
  const provider = form.provider || calProviders[0] || "";
  const create = useMutation({
    mutationFn: () => apiFetch("/my/calendar/events", { method: "POST", body: JSON.stringify({ provider, title: form.title, description: form.description, start: new Date(form.start).toISOString(), end: new Date(form.end).toISOString() }) }),
    onSuccess: () => { setMsg({ tone: "green", text: "Event created." }); setForm((f) => ({ ...f, title: "", description: "" })); qc.invalidateQueries({ queryKey: ["my-cal"] }); },
    onError: (e) => setMsg({ tone: "red", text: errText(e) }),
  });
  const none = cal.data && !cal.data.connected.length && !inbox.data?.connected?.length;
  return (
    <Page title="My Calendar & Inbox" icon={CalendarDays} intro="Your own events and latest email from the accounts you connected."
      actions={<button type="button" className={btn} onClick={() => { cal.refetch(); inbox.refetch(); }}><RefreshCw size={13} />Refresh</button>}>
      {(cal.isLoading || inbox.isLoading) && <Spin />}
      {none && <NeedConnection what="your calendar and inbox" />}
      <Problems errors={[...(cal.data?.errors ?? []), ...(inbox.data?.errors ?? [])]} />
      {!none && (
        <div className="grid gap-5 lg:grid-cols-2">
          <section className={card}>
            <div className="mb-3 flex items-center justify-between"><h2 className="text-sm font-black">Upcoming events</h2>
              <select className="rounded-lg border border-input bg-background px-2 py-1 text-xs" value={days} onChange={(e) => setDays(Number(e.target.value))} aria-label="Range">
                {[1, 7, 14, 31].map((d) => <option key={d} value={d}>{d === 1 ? "Next 24 hours" : `Next ${d} days`}</option>)}</select></div>
            {cal.data?.items.length === 0 && <Empty>No events in this range.</Empty>}
            <ul className="space-y-2">{cal.data?.items.map((e) => (
              <li key={`${e.provider}-${e.id}`} className="rounded-xl border border-border px-3 py-2">
                <p className="text-sm font-bold">{e.title}</p>
                <p className="text-xs text-muted-foreground">{e.allDay ? new Date(e.start).toLocaleDateString([], { dateStyle: "medium" }) : `${when(e.start)} – ${new Date(e.end).toLocaleTimeString([], { timeStyle: "short" })}`} · {e.provider === "google" ? "Google" : "Outlook"}{e.link && <> · <a href={e.link} target="_blank" rel="noopener noreferrer" className="underline">Open</a></>}</p>
              </li>))}</ul>
            {calProviders.length > 0 && (
              <form className="mt-4 space-y-2 border-t border-border pt-4" onSubmit={(e) => { e.preventDefault(); setMsg(null); create.mutate(); }}>
                <h3 className="text-xs font-black uppercase tracking-wide text-muted-foreground">New event</h3>
                {calProviders.length > 1 && <select className={field} value={provider} onChange={(e) => setForm({ ...form, provider: e.target.value })}>{calProviders.map((p) => <option key={p} value={p}>{p === "google" ? "Google Calendar" : "Outlook Calendar"}</option>)}</select>}
                <input className={field} placeholder="Title" required maxLength={200} value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} />
                <div className="grid gap-2 sm:grid-cols-2">
                  <label className="text-xs font-bold">Starts<input type="datetime-local" required className={field} value={form.start} onChange={(e) => setForm({ ...form, start: e.target.value })} /></label>
                  <label className="text-xs font-bold">Ends<input type="datetime-local" required className={field} value={form.end} onChange={(e) => setForm({ ...form, end: e.target.value })} /></label>
                </div>
                <textarea className={field} rows={2} placeholder="Notes (optional)" maxLength={2000} value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} />
                {msg && <Note tone={msg.tone}>{msg.text}</Note>}
                <button type="submit" className={primary} disabled={create.isPending}>{create.isPending ? <Loader2 size={13} className="animate-spin" /> : <CalendarDays size={13} />}Create event</button>
              </form>)}
          </section>
          <Panel id="latest-email" className={card} title={<><Inbox size={15} />Latest email</>}>
            {inbox.data?.items.length === 0 && <Empty>Your inbox is empty or has nothing recent.</Empty>}
            <MailList items={inbox.data?.items ?? []} />
          </Panel>
        </div>)}
    </Page>
  );
}
function MailList({ items }) {
  return <ul className="space-y-2">{items.map((m) => (
    <li key={`${m.provider}-${m.id}`} className="rounded-xl border border-border px-3 py-2">
      <p className="truncate text-sm font-bold">{m.subject || "(no subject)"}</p>
      <p className="truncate text-xs text-muted-foreground">{m.from} · {when(m.date)} · {m.provider === "google" ? "Gmail" : "Outlook"}</p>
      {m.snippet && <p className="mt-1 line-clamp-2 text-xs">{m.snippet}</p>}
    </li>))}</ul>;
}

/* ----------------------------- customer email ----------------------------- */
function CustomerMail() {
  const [email, setEmail] = useState("");
  const [lookup, setLookup] = useState("");
  const hist = useQuery({ queryKey: ["cust-mail", lookup], queryFn: () => apiFetch(`/my/customer-mail?email=${encodeURIComponent(lookup)}`), enabled: Boolean(lookup), retry: false });
  const status = useQuery({ queryKey: ["my-connections"], queryFn: () => apiFetch("/connections") });
  const mailProviders = (status.data?.providers ?? []).filter((p) => p.id !== "slack" && p.connection && p.connection.status !== "needs_reconnect");
  const [m, setM] = useState({ provider: "", to: "", subject: "", body: "", ticketId: "" });
  const [msg, setMsg] = useState(null);
  const provider = m.provider || mailProviders[0]?.id || "";
  const send = useMutation({
    mutationFn: () => apiFetch("/my/email/send", { method: "POST", body: JSON.stringify({ provider, to: m.to.split(/[;,\s]+/).filter(Boolean), subject: m.subject, body: m.body, ticketId: m.ticketId ? Number(m.ticketId) : undefined }) }),
    onSuccess: () => { setMsg({ tone: "green", text: "Sent from your own mailbox." }); setM((x) => ({ ...x, subject: "", body: "" })); },
    onError: (e) => setMsg({ tone: "red", text: errText(e) }),
  });
  return (
    <Page title="Customer Mail" icon={Mail} intro="Look up your email history with a customer and reply from your own Gmail or Outlook. Optionally note it on a ticket.">
      {status.data && !mailProviders.length && <NeedConnection what="customer email" />}
      {mailProviders.length > 0 && (
        <div className="grid gap-5 lg:grid-cols-2">
          <section className={card}>
            <h2 className="mb-2 text-sm font-black">Email history</h2>
            <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); setLookup(email.trim().toLowerCase()); }}>
              <input className={field} type="email" required placeholder="customer@company.com" value={email} onChange={(e) => setEmail(e.target.value)} />
              <button className={primary} type="submit">Find</button>
            </form>
            <div className="mt-3">
              {hist.isFetching && <Spin />}
              {hist.error && <Note tone="red">{errText(hist.error)}</Note>}
              <Problems errors={hist.data?.errors} />
              {hist.data && !hist.data.items.length && !hist.data.errors.length && <Empty>No email found with this address.</Empty>}
              {hist.data && <MailList items={hist.data.items} />}
            </div>
          </section>
          <Panel id="send-email" className={card} title="Send an email">
            <form className="space-y-2" onSubmit={(e) => { e.preventDefault(); setMsg(null); send.mutate(); }}>
              {mailProviders.length > 1 && <select className={field} value={provider} onChange={(e) => setM({ ...m, provider: e.target.value })}>{mailProviders.map((p) => <option key={p.id} value={p.id}>From {p.connection.accountEmail || p.label}</option>)}</select>}
              {mailProviders.length === 1 && <p className="text-xs text-muted-foreground">From <b>{mailProviders[0].connection.accountEmail || mailProviders[0].label}</b></p>}
              <input className={field} required placeholder="To (separate several with commas)" value={m.to} onChange={(e) => setM({ ...m, to: e.target.value })} />
              <input className={field} required maxLength={200} placeholder="Subject" value={m.subject} onChange={(e) => setM({ ...m, subject: e.target.value })} />
              <textarea className={field} required rows={6} maxLength={20000} placeholder="Message" value={m.body} onChange={(e) => setM({ ...m, body: e.target.value })} />
              <input className={field} inputMode="numeric" placeholder="Ticket number to note this on (optional)" value={m.ticketId} onChange={(e) => setM({ ...m, ticketId: e.target.value.replace(/\D/g, "") })} />
              {msg && <Note tone={msg.tone}>{msg.text}</Note>}
              <button type="submit" className={primary} disabled={send.isPending}>{send.isPending ? <Loader2 size={13} className="animate-spin" /> : <Send size={13} />}Send</button>
            </form>
          </Panel>
        </div>)}
    </Page>
  );
}

/* ---------------------------------- Slack ---------------------------------- */
function TeamConnect() {
  const status = useQuery({ queryKey: ["my-connections"], queryFn: () => apiFetch("/connections") });
  const slack = status.data?.providers.find((p) => p.id === "slack")?.connection;
  const ok = slack && slack.status !== "needs_reconnect";
  const channels = useQuery({ queryKey: ["slack-channels"], queryFn: () => apiFetch("/my/slack/channels"), enabled: Boolean(ok), retry: false });
  const [channel, setChannel] = useState("");
  const [text, setText] = useState("");
  const [msg, setMsg] = useState(null);
  const post = useMutation({
    mutationFn: () => apiFetch("/my/slack/post", { method: "POST", body: JSON.stringify({ channel: channel || channels.data?.[0]?.id, text }) }),
    onSuccess: () => { setMsg({ tone: "green", text: "Posted to Slack." }); setText(""); },
    onError: (e) => setMsg({ tone: "red", text: errText(e) }),
  });
  return (
    <Page title="Slack" icon={MessageSquare} intro="Post to a Slack channel as yourself, without leaving this app.">
      {status.isLoading && <Spin />}
      {status.data && !ok && <NeedConnection what="Slack" />}
      {ok && (
        <section className={`${card} max-w-2xl`}>
          {channels.isLoading && <Spin />}
          {channels.error && <Note tone="red">{errText(channels.error)}</Note>}
          {channels.data && !channels.data.length && <Note tone="amber">No channels found. Slack only lists channels you are a member of.</Note>}
          {channels.data?.length > 0 && (
            <form className="space-y-2" onSubmit={(e) => { e.preventDefault(); setMsg(null); post.mutate(); }}>
              <label className="text-xs font-bold">Channel
                <select className={field} value={channel || channels.data[0].id} onChange={(e) => setChannel(e.target.value)}>{channels.data.map((c) => <option key={c.id} value={c.id}>{c.private ? "🔒 " : "#"}{c.name}</option>)}</select></label>
              <textarea className={field} required rows={5} maxLength={3000} placeholder="Message" value={text} onChange={(e) => setText(e.target.value)} />
              {msg && <Note tone={msg.tone}>{msg.text}</Note>}
              <button type="submit" className={primary} disabled={post.isPending}>{post.isPending ? <Loader2 size={13} className="animate-spin" /> : <Send size={13} />}Post</button>
            </form>)}
        </section>)}
    </Page>
  );
}

/* ------------------------------ Microsoft Teams ------------------------------ */
function Teams() {
  const qc = useQueryClient();
  const status = useQuery({ queryKey: ["my-connections"], queryFn: () => apiFetch("/connections") });
  const ms = status.data?.providers.find((p) => p.id === "microsoft")?.connection;
  const ok = ms && ms.status !== "needs_reconnect";
  const chats = useQuery({ queryKey: ["teams-chats"], queryFn: () => apiFetch("/my/teams/chats"), enabled: Boolean(ok), retry: false, refetchInterval: 60_000 });
  const [chatId, setChatId] = useState("");
  const msgs = useQuery({ queryKey: ["teams-msgs", chatId], queryFn: () => apiFetch(`/my/teams/messages?chatId=${encodeURIComponent(chatId)}`), enabled: Boolean(ok && chatId), retry: false, refetchInterval: 15_000 });
  const [text, setText] = useState("");
  const [find, setFind] = useState("");
  const [term, setTerm] = useState("");
  const people = useQuery({ queryKey: ["teams-people", term], queryFn: () => apiFetch(`/my/teams/people?q=${encodeURIComponent(term)}`), enabled: Boolean(ok && term.length >= 2), retry: false });
  const [msg, setMsg] = useState(null);
  const send = useMutation({
    mutationFn: () => apiFetch("/my/teams/send", { method: "POST", body: JSON.stringify({ chatId, text }) }),
    onSuccess: () => { setText(""); qc.invalidateQueries({ queryKey: ["teams-msgs", chatId] }); },
    onError: (e) => setMsg({ tone: "red", text: errText(e) }),
  });
  const start = useMutation({
    mutationFn: (userId) => apiFetch("/my/teams/start", { method: "POST", body: JSON.stringify({ userId }) }),
    onSuccess: (r) => { setChatId(r.chatId); setTerm(""); setFind(""); qc.invalidateQueries({ queryKey: ["teams-chats"] }); },
    onError: (e) => setMsg({ tone: "red", text: errText(e) }),
  });
  return (
    <Page title="Microsoft Teams" icon={MessageSquare} intro="Chat with colleagues in Teams, from the NOC desk up to the Cloud Administrator, without leaving this app. Uses your own Microsoft account.">
      {status.isLoading && <Spin />}
      {status.data && !ok && <NeedConnection what="Microsoft Teams" />}
      {ok && (
        <div className="grid gap-4 lg:grid-cols-[320px_1fr]">
          <section className={card}>
            <form className="mb-3 flex gap-2" onSubmit={(e) => { e.preventDefault(); setMsg(null); setTerm(find.trim()); }}>
              <input className={field} placeholder="Find a colleague (name or email)" value={find} onChange={(e) => setFind(e.target.value)} />
              <button className={primary} type="submit">Find</button>
            </form>
            {people.isFetching && <Spin />}
            {people.error && <Note tone="red">{errText(people.error)}</Note>}
            {people.data && !people.data.length && <Empty>No one found.</Empty>}
            {people.data?.length > 0 && <ul className="mb-3 space-y-1">{people.data.map((p) => (
              <li key={p.id}><button type="button" className={`${btn} w-full justify-between`} disabled={start.isPending} onClick={() => start.mutate(p.id)}><span className="truncate">{p.name}</span><span className="text-[11px] font-normal text-muted-foreground">Chat</span></button></li>))}</ul>}
            <h2 className="mb-2 text-xs font-black uppercase tracking-wide text-muted-foreground">Recent chats</h2>
            {chats.isLoading && <Spin />}
            {chats.error && <Note tone="red">{errText(chats.error)} If this says permission refused, ask your Microsoft admin to approve the Teams permissions, then Reconnect.</Note>}
            {chats.data && !chats.data.length && <Empty>No chats yet. Find a colleague above.</Empty>}
            <ul className="max-h-96 space-y-1 overflow-auto">{chats.data?.map((c) => (
              <li key={c.id}><button type="button" onClick={() => { setChatId(c.id); setMsg(null); }} className={`w-full rounded-lg border px-3 py-2 text-left text-xs ${chatId === c.id ? "border-primary bg-primary/10" : "border-border hover:bg-muted"}`}>
                <strong className="block truncate">{c.title}</strong><span className="text-muted-foreground">{c.kind === "oneOnOne" ? "One-to-one" : c.kind === "group" ? "Group" : "Meeting"} · {when(c.lastAt)}</span></button></li>))}</ul>
          </section>
          <section className={`${card} flex min-h-[320px] flex-col`}>
            {!chatId && <Empty>Choose a chat or find a colleague to start one.</Empty>}
            {chatId && (
              <>
                <div className="flex-1 space-y-2 overflow-auto pb-3">
                  {msgs.isLoading && <Spin />}
                  {msgs.error && <Note tone="red">{errText(msgs.error)}</Note>}
                  {msgs.data?.map((m) => (
                    <div key={m.id} className={`max-w-[85%] rounded-xl px-3 py-2 text-sm ${m.mine ? "ml-auto bg-primary/10" : "bg-muted"}`}>
                      <p className="text-[11px] font-bold text-muted-foreground">{m.mine ? "You" : m.from} · {when(m.at)}</p><p className="whitespace-pre-wrap">{m.text}</p>
                    </div>))}
                </div>
                {msg && <Note tone={msg.tone}>{msg.text}</Note>}
                <form className="mt-2 flex gap-2" onSubmit={(e) => { e.preventDefault(); setMsg(null); if (text.trim()) send.mutate(); }}>
                  <input className={field} placeholder="Type a message" maxLength={3000} value={text} onChange={(e) => setText(e.target.value)} />
                  <button type="submit" className={primary} disabled={send.isPending || !text.trim()}>{send.isPending ? <Loader2 size={13} className="animate-spin" /> : <Send size={13} />}Send</button>
                </form>
              </>)}
          </section>
        </div>)}
    </Page>
  );
}

/* ------------------------------ live monitoring ------------------------------ */
const SEV = { P1: "border-red-500/40 bg-red-500/10 text-red-700 dark:text-red-300", P2: "border-amber-500/40 bg-amber-500/10 text-amber-800 dark:text-amber-300", P3: "border-sky-500/40 bg-sky-500/10 text-sky-700 dark:text-sky-300", P4: "border-border bg-muted text-muted-foreground" };
function LiveSources({ canImport }) {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ["live-sources"], queryFn: () => apiFetch("/live/sources"), refetchInterval: 30_000 });
  const [msg, setMsg] = useState(null);
  const imp = useMutation({
    mutationFn: (id) => apiFetch("/live/import", { method: "POST", body: JSON.stringify({ integrationId: id }) }),
    onSuccess: (r) => { setMsg({ tone: "green", text: `Imported ${r.imported} problem(s) into the alarm list.` }); qc.invalidateQueries({ queryKey: ["live-sources"] }); },
    onError: (e) => setMsg({ tone: "red", text: errText(e) }),
  });
  return (
    <Page title="Live Monitoring" icon={Activity} intro="Current problems read straight from your monitoring tools. Refreshes every 30 seconds."
      actions={<button type="button" className={btn} onClick={() => q.refetch()}><RefreshCw size={13} />Refresh</button>}>
      {q.isLoading && <Spin />}
      {q.error && <Note tone="red">{errText(q.error)}</Note>}
      {msg && <Note tone={msg.tone}>{msg.text}</Note>}
      {q.data && !q.data.sources.length && (
        <div className={`${card} text-center`}>
          <p className="text-sm font-bold">No monitoring tool is configured yet.</p>
          <p className="mt-1 text-xs text-muted-foreground">Add Zabbix, Prometheus or Grafana in Integrations, then test the connection.</p>
          <Link href="/advanced-tools" className={`${primary} mt-3`}>Open Advanced Tools</Link>
        </div>)}
      {q.data?.sources.map((s) => (
        <section key={s.id} className={card}>
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-sm font-black">{s.name} <span className="font-semibold text-muted-foreground">· {s.category}</span></h2>
            <div className="flex items-center gap-2">
              {s.ok ? <span className="text-xs font-bold text-muted-foreground">{s.alarms.length} problem(s)</span> : null}
              {canImport && s.ok && s.alarms.length > 0 && <button type="button" className={btn} disabled={imp.isPending} onClick={() => { if (window.confirm(`Import ${s.alarms.length} problem(s) from ${s.name} into the alarm list?`)) imp.mutate(s.id); }}><Download size={13} />Import to alarms</button>}
            </div>
          </div>
          {!s.ok && <Note tone="red">{s.error}</Note>}
          {s.ok && !s.alarms.length && <Note tone="green">No active problems.</Note>}
          {s.ok && s.alarms.length > 0 && (
            <div className="overflow-x-auto"><table className="w-full text-left text-xs">
              <thead className="text-muted-foreground"><tr><th className="py-1.5 pr-3">Severity</th><th className="pr-3">Host</th><th className="pr-3">Problem</th><th>Since</th></tr></thead>
              <tbody>{s.alarms.map((a) => (
                <tr key={a.dedupeKey} className="border-t border-border">
                  <td className="py-2 pr-3"><span className={`rounded-full border px-2 py-0.5 font-extrabold ${SEV[a.severity] ?? SEV.P4}`}>{a.severity}</span></td>
                  <td className="pr-3 font-semibold">{a.host || "—"}</td><td className="pr-3">{a.summary}</td><td className="whitespace-nowrap text-muted-foreground">{when(a.startedAt)}</td>
                </tr>))}</tbody>
            </table></div>)}
        </section>))}
    </Page>
  );
}

/* ------------------------------ administration ------------------------------ */
function ConnectionsAdmin({ isCloud }) {
  const qc = useQueryClient();
  const list = useQuery({ queryKey: ["conn-admin"], queryFn: () => apiFetch("/connections/admin") });
  const setup = useQuery({ queryKey: ["conn-setup"], queryFn: () => apiFetch("/connections/setup"), enabled: isCloud, retry: false });
  const log = useQuery({ queryKey: ["conn-activity"], queryFn: () => apiFetch("/connections/activity"), refetchInterval: poll(60_000) });
  const remove = useMutation({ mutationFn: (id) => apiFetch(`/connections/admin/${id}`, { method: "DELETE" }), onSuccess: () => qc.invalidateQueries({ queryKey: ["conn-admin"] }) });
  return (
    <Page title="Connections & Activity" icon={ShieldCheck} intro="See who has connected which account and what they did with it. The Cloud Administrator also finishes the one-time setup that lets people click Connect.">
      {isCloud && setup.isLoading && <Spin />}
      {isCloud && setup.data && (
        <section className={card}>
          <h2 className="mb-1 text-sm font-black">One-time setup</h2>
          <p className="mb-3 text-xs text-muted-foreground">Do this once per provider. After it shows Ready, every user can press Connect. Secrets go in Replit Secrets (the padlock), never in this app. Restart the API server after adding them.</p>
          <div className="mb-4 space-y-1 text-xs">
            <p>{setup.data.encryptionReady ? "✅" : "⬜"} <b>{setup.data.encryptionSetting}</b></p>
            <p className="text-muted-foreground">{setup.data.publicUrlSetting}</p>
          </div>
          <div className="grid gap-4 lg:grid-cols-3">
            {setup.data.providers.map((p) => (
              <div key={p.id} className="rounded-xl border border-border p-3">
                <div className="mb-2 flex items-center justify-between"><h3 className="text-sm font-black">{p.label}</h3>
                  <span className={`rounded-full border px-2 py-0.5 text-[11px] font-extrabold ${p.ready ? SEV.P4 + " text-emerald-700" : SEV.P2}`}>{p.ready ? "Ready" : "Needs setup"}</span></div>
                <p className="text-[11px] font-bold text-muted-foreground">Redirect address to paste into the provider:</p>
                <div className="mb-2 flex items-center gap-1.5"><code className="min-w-0 flex-1 break-all rounded bg-muted px-1.5 py-1 text-[11px]">{p.redirectUri}</code><CopyButton text={p.redirectUri} label="Copy" /></div>
                {p.missing.length > 0 && <p className="mb-2 text-[11px] font-bold text-amber-700 dark:text-amber-300">Still missing: {p.missing.join(", ")}</p>}
                <ol className="list-decimal space-y-1 pl-4 text-[11px]">{p.steps.map((s) => <li key={s}>{s}</li>)}</ol>
                <a href={p.consoleUrl} target="_blank" rel="noopener noreferrer" className={`${btn} mt-3`}>Open {p.label.split(" ")[0]} console</a>
              </div>))}
          </div>
        </section>)}
      <section className={card}>
        <h2 className="mb-3 text-sm font-black">Who is connected</h2>
        {list.isLoading && <Spin />}
        {list.error && <Note tone="red">{errText(list.error)}</Note>}
        {list.data && !list.data.length && <Empty>Nobody has connected an account yet.</Empty>}
        {list.data?.length > 0 && (
          <div className="overflow-x-auto"><table className="w-full text-left text-xs">
            <thead className="text-muted-foreground"><tr><th className="py-1.5 pr-3">Person</th><th className="pr-3">Provider</th><th className="pr-3">Account</th><th className="pr-3">Status</th><th className="pr-3">Last used</th>{isCloud && <th />}</tr></thead>
            <tbody>{list.data.map((c) => (
              <tr key={c.id} className="border-t border-border"><td className="py-2 pr-3 font-semibold">{c.memberName}</td><td className="pr-3 capitalize">{c.provider}</td><td className="pr-3">{c.accountEmail || c.accountName || "—"}</td>
                <td className="pr-3">{c.status === "active" ? "Connected" : "Reconnect needed"}</td><td className="pr-3">{when(c.lastUsedAt)}</td>
                {isCloud && <td><button type="button" className={btn} onClick={() => { if (window.confirm(`Remove ${c.memberName}'s ${c.provider} connection?`)) remove.mutate(c.id); }}>Remove</button></td>}
              </tr>))}</tbody>
          </table></div>)}
      </section>
      <section className={card}>
        <h2 className="mb-1 text-sm font-black">Activity log</h2>
        <p className="mb-3 text-xs text-muted-foreground">Who connected, disconnected, sent mail, created events, posted to Slack or looked up customer mail. Message text is never recorded.</p>
        {log.isLoading && <Spin />}
        {log.error && <Note tone="red">{errText(log.error)}</Note>}
        {log.data && !log.data.length && <Empty>No activity yet.</Empty>}
        {log.data?.length > 0 && (
          <div className="max-h-96 overflow-auto"><table className="w-full text-left text-xs">
            <thead className="sticky top-0 bg-card text-muted-foreground"><tr><th className="py-1.5 pr-3">When</th><th className="pr-3">Action</th><th>Detail</th></tr></thead>
            <tbody>{log.data.map((a) => (<tr key={a.id} className="border-t border-border"><td className="whitespace-nowrap py-2 pr-3 text-muted-foreground">{when(a.createdAt)}</td><td className="pr-3 font-semibold">{a.action}</td><td>{a.detail}</td></tr>))}</tbody>
          </table></div>)}
      </section>
    </Page>
  );
}

export default function WorkToolsPage({ view, role }) {
  const isCloud = role === "superadmin";
  switch (view) {
    case "calendar": return <Calendar />;
    case "customer": return <CustomerMail />;
    case "team": return <TeamConnect />;
    case "teams": return <Teams />;
    case "live": return <LiveSources canImport={["superadmin", "super_admin", "admin"].includes(role)} />;
    case "admin": return <ConnectionsAdmin isCloud={isCloud} />;
    default: return <Connections />;
  }
}
