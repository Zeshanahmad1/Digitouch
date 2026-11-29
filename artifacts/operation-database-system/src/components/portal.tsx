// @ts-nocheck -- loosely typed API payloads (see note at the top of src/App.tsx)
import { useEffect, useState } from "react";
import { Link } from "wouter";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { CheckCircle2, Headphones, Loader2, Send } from "lucide-react";
import { apiFetch } from "@/lib/api-fetch";
import { BrandLogo } from "@/components/brand-logo";
import { AttachmentPicker, PRIORITY_LABEL, StatusPill, Thread, type Attachment } from "@/components/ticket-shared";
import { poll } from "@/lib/poll";
import { useCompanyName } from "@/lib/api-client-react";

const basePath = (import.meta.env.BASE_URL || "/").replace(/\/$/, "");
const TYPE_OPTIONS = [
  ["customer", "Customer"],
  ["vendor", "Vendor"],
  ["client", "Client"],
];

export function PortalShell({ children, embed }: { children: React.ReactNode; embed: boolean }) {
  const companyName = useCompanyName();
  return (
    <div className={`pt-screen ${embed ? "is-embed" : ""}`}>
      <div className="pt-card">
        {!embed && (
          <header className="pt-brand">
            <BrandLogo size={36} radius={10} />
            <div><strong>{companyName} Support</strong><span>Complaint & help portal</span></div>
          </header>
        )}
        {children}
      </div>
      {!embed && <p className="pt-foot">{companyName} Operations · <a href="/help">Help center</a> · <a href="/status">Service status</a></p>}
    </div>
  );
}

/** Public complaint portal — no sign-in. Customer / Vendor / Client submit a ticket. */
export function CustomerPortal() {
  const embed = new URLSearchParams(window.location.search).get("embed") === "1";
  const config = useQuery({ queryKey: ["portal-config"], queryFn: () => apiFetch<any>("/public/portal/config"), retry: false });
  const [form, setForm] = useState({ type: "customer", name: "", company: "", email: "", phone: "", category: "General", priority: "medium", subject: "", description: "", website: "" });
  const [files, setFiles] = useState<Attachment[]>([]);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [done, setDone] = useState<{ ref: string; trackUrl: string | null; token: string } | null>(null);
  // Invitation link (?access=…): prefill the profile and list the customer's tickets.
  const accessToken = new URLSearchParams(window.location.search).get("access") ?? "";
  const access = useQuery({
    queryKey: ["portal-access", accessToken],
    queryFn: () => apiFetch<any>(`/public/portal/access/${accessToken}`),
    enabled: Boolean(accessToken),
    retry: false,
  });
  useEffect(() => {
    const c = access.data?.customer;
    if (c) setForm((f) => ({ ...f, type: c.type || f.type, name: c.name, email: c.email, company: c.company, phone: c.phone }));
  }, [access.data]);
  const submit = useMutation({
    mutationFn: () => apiFetch<any>("/public/portal/tickets", { method: "POST", body: JSON.stringify({ ...form, attachments: files }) }),
    onSuccess: (r) => setDone(r),
    onError: (err: any) => {
      // apiFetch folds per-field messages into the error text; re-run a light check to highlight fields.
      setFieldErrors({});
    },
  });
  const set = (k: string) => (e: any) => setForm((f) => ({ ...f, [k]: e.target.value }));
  const categories = config.data?.categories ?? ["General"];

  if (done) {
    const trackPath = `${basePath}/portal/track/${done.token}`;
    return (
      <PortalShell embed={embed}>
        <div className="pt-success">
          <CheckCircle2 size={40} />
          <h1>Request received</h1>
          <p>Your ticket number is</p>
          <p className="pt-ref">{done.ref}</p>
          <p className="pt-muted">We sent a confirmation to <strong>{form.email}</strong> with a private link to follow the status and reply.</p>
          <a className="pt-btn pt-btn-primary" href={trackPath} target={embed ? "_blank" : undefined} rel="noreferrer">Track this request</a>
        </div>
      </PortalShell>
    );
  }

  return (
    <PortalShell embed={embed}>
      {access.data && access.data.tickets.length > 0 && (
        <section className="pt-mine">
          <h2 className="pt-sub">Your tickets</h2>
          <ul>
            {access.data.tickets.map((t) => (
              <li key={t.ref}><a href={`${basePath}/portal/track/${t.token}`}><strong>{t.ref}</strong> {t.subject}</a><StatusPill status={String(t.status).toLowerCase()} /></li>
            ))}
          </ul>
        </section>
      )}
      {accessToken && access.isError && <p className="pt-error">This access link is not valid. You can still submit a request below.</p>}
      <h1 className="pt-title">{access.data ? `Welcome, ${access.data.customer.name}` : "How can we help?"}</h1>
      <p className="pt-muted">Tell us what went wrong. We will create a ticket and keep you updated by e-mail.</p>
      <form
        className="pt-form"
        onSubmit={(e) => { e.preventDefault(); submit.mutate(); }}
      >
        <fieldset className="pt-seg" aria-label="I am a">
          {TYPE_OPTIONS.map(([v, l]) => (
            <label key={v} className={form.type === v ? "is-active" : ""}>
              <input type="radio" name="type" value={v} checked={form.type === v} onChange={set("type")} /> {l}
            </label>
          ))}
        </fieldset>
        <div className="pt-grid2">
          <label>Full name *<input required minLength={2} maxLength={120} value={form.name} onChange={set("name")} autoComplete="name" /></label>
          <label>Company<input maxLength={160} value={form.company} onChange={set("company")} autoComplete="organization" /></label>
          <label>Email *<input required type="email" maxLength={160} value={form.email} onChange={set("email")} autoComplete="email" /></label>
          <label>Phone<input type="tel" maxLength={40} value={form.phone} onChange={set("phone")} autoComplete="tel" /></label>
          <label>Category<select value={form.category} onChange={set("category")}>{categories.map((c) => <option key={c}>{c}</option>)}</select></label>
          <label>Priority<select value={form.priority} onChange={set("priority")}>{Object.entries(PRIORITY_LABEL).map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></label>
        </div>
        <label>Subject *<input required minLength={3} maxLength={200} value={form.subject} onChange={set("subject")} placeholder="Short summary" /></label>
        <label>Describe the issue *<textarea required minLength={10} maxLength={8000} rows={5} value={form.description} onChange={set("description")} /></label>
        {/* Honeypot: hidden from people, bots fill it in. */}
        <input className="pt-hp" tabIndex={-1} autoComplete="off" aria-hidden="true" name="website" value={form.website} onChange={set("website")} />
        <AttachmentPicker value={files} onChange={setFiles} />
        {submit.isError && <p className="pt-error" role="alert">{(submit.error as Error).message}</p>}
        <button type="submit" className="pt-btn pt-btn-primary" disabled={submit.isPending}>
          {submit.isPending ? <Loader2 size={15} className="animate-spin" /> : <Send size={15} />} Submit request
        </button>
      </form>
    </PortalShell>
  );
}

/** Public tracking page opened from the e-mail link: status + conversation + reply. */
/** After a ticket is resolved the customer can rate it (1 to 5) and leave a comment; the rating can be changed. */
function RatingBox({ token, ticket }: { token: string; ticket: any }) {
  const qc = useQueryClient();
  const [score, setScore] = useState<number>(ticket.rating?.score ?? 0);
  const [comment, setComment] = useState<string>(ticket.rating?.comment ?? "");
  const [editing, setEditing] = useState(!ticket.rating);
  const send = useMutation({
    mutationFn: () => apiFetch<any>(`/public/portal/tickets/${token}/rating`, { method: "POST", body: JSON.stringify({ score, comment }) }),
    onSuccess: (data) => { qc.setQueryData(["portal-track", token], data); setEditing(false); },
  });
  if (!editing && ticket.rating) {
    return <div className="pt-success"><p><strong>Thank you for your feedback.</strong> You rated this {ticket.rating.score} out of 5.</p><button type="button" className="pt-btn" onClick={() => setEditing(true)}>Change my rating</button></div>;
  }
  return (
    <form className="pt-form" onSubmit={(e) => { e.preventDefault(); if (score) send.mutate(); }}>
      <p><strong>How did we do?</strong></p>
      <div role="radiogroup" aria-label="Rating" style={{ display: "flex", gap: 6 }}>
        {[1, 2, 3, 4, 5].map((n) => (
          <button key={n} type="button" role="radio" aria-checked={score === n} aria-label={`${n} out of 5`} onClick={() => setScore(n)} className="pt-btn" style={{ fontWeight: 700, outline: score >= n ? "2px solid #f59e0b" : "none", background: score >= n ? "#fef3c7" : undefined, color: score >= n ? "#92400e" : undefined }}>{n}</button>
        ))}
      </div>
      <label>Comment (optional)<textarea rows={3} maxLength={1000} value={comment} onChange={(e) => setComment(e.target.value)} /></label>
      {send.isError && <p className="pt-error" role="alert">{(send.error as Error).message}</p>}
      <button type="submit" className="pt-btn pt-btn-primary" disabled={send.isPending || !score}>{send.isPending ? <Loader2 size={15} className="animate-spin" /> : <Send size={15} />} Send rating</button>
    </form>
  );
}

export function PortalTrack({ token }: { token: string }) {
  const qc = useQueryClient();
  const [reply, setReply] = useState("");
  const ticket = useQuery({
    queryKey: ["portal-track", token],
    queryFn: () => apiFetch<any>(`/public/portal/tickets/${token}`),
    refetchInterval: poll(15000),
    retry: false,
  });
  const send = useMutation({
    mutationFn: () => apiFetch<any>(`/public/portal/tickets/${token}/replies`, { method: "POST", body: JSON.stringify({ body: reply }) }),
    onSuccess: (data) => { setReply(""); qc.setQueryData(["portal-track", token], data); },
  });
  return (
    <PortalShell embed={false}>
      {ticket.isLoading && <p className="pt-center"><Loader2 className="animate-spin" size={18} /></p>}
      {ticket.isError && (
        <div className="pt-success">
          <h1>Link not found</h1>
          <p className="pt-muted">This tracking link is invalid. Open the link from your confirmation e-mail, or submit a new request.</p>
          <Link href="/portal" className="pt-btn pt-btn-primary">Open the portal</Link>
        </div>
      )}
      {ticket.data && (
        <>
          <div className="pt-track-head">
            <div><p className="pt-ref-sm">{ticket.data.ref}</p><h1 className="pt-title">{ticket.data.subject}</h1></div>
            <StatusPill status={ticket.data.status} />
          </div>
          <Thread messages={ticket.data.thread.map((m) => ({ ...m, authorType: m.from === "agent" ? "agent" : "requester" }))} />
          {ticket.data.canRate && <RatingBox key={ticket.data.rating?.score ?? 0} token={token} ticket={ticket.data} />}
          {ticket.data.status === "closed" ? (
            <p className="pt-muted">This ticket is closed. Please submit a new request if you still need help.</p>
          ) : (
            <form className="pt-form" onSubmit={(e) => { e.preventDefault(); if (reply.trim()) send.mutate(); }}>
              <label>Your reply<textarea rows={4} maxLength={8000} value={reply} onChange={(e) => setReply(e.target.value)} /></label>
              {send.isError && <p className="pt-error" role="alert">{(send.error as Error).message}</p>}
              <button type="submit" className="pt-btn pt-btn-primary" disabled={send.isPending || !reply.trim()}>
                {send.isPending ? <Loader2 size={15} className="animate-spin" /> : <Send size={15} />} Send reply
              </button>
            </form>
          )}
        </>
      )}
    </PortalShell>
  );
}

/** Public Live support portal — no sign-in. Guest says who they are + the first message, then the live chat opens. */
export function LiveSupportPortal() {
  const embed = new URLSearchParams(window.location.search).get("embed") === "1";
  const [form, setForm] = useState({ name: "", email: "", subject: "", message: "", website: "" });
  const set = (k: string) => (e: any) => setForm((f) => ({ ...f, [k]: e.target.value }));
  const start = useMutation({
    mutationFn: () => apiFetch<any>("/public/live-support/start", { method: "POST", body: JSON.stringify(form) }),
    onSuccess: (r) => { if (r?.token) window.location.assign(`${basePath}/support-chat/${r.token}`); },
  });
  return (
    <PortalShell embed={embed}>
      <h1 className="pt-title"><Headphones size={20} style={{ verticalAlign: "-3px", marginRight: 8 }} />Live support</h1>
      <p className="pt-muted">Chat with our support team. Tell us who you are and what you need, and the chat opens straight away.</p>
      <form className="pt-form" onSubmit={(e) => { e.preventDefault(); start.mutate(); }}>
        <div className="pt-grid2">
          <label>Full name *<input required minLength={2} maxLength={120} value={form.name} onChange={set("name")} autoComplete="name" /></label>
          <label>Email *<input required type="email" maxLength={160} value={form.email} onChange={set("email")} autoComplete="email" /></label>
        </div>
        <label>Subject<input maxLength={200} value={form.subject} onChange={set("subject")} placeholder="Optional short summary" /></label>
        <label>Your message *<textarea required minLength={2} maxLength={4000} rows={4} value={form.message} onChange={set("message")} /></label>
        <input className="pt-hp" tabIndex={-1} autoComplete="off" aria-hidden="true" name="website" value={form.website} onChange={set("website")} />
        {start.isError && <p className="pt-error" role="alert">{(start.error as Error).message}</p>}
        <button type="submit" className="pt-btn pt-btn-primary" disabled={start.isPending || start.isSuccess}>
          {start.isPending || start.isSuccess ? <Loader2 size={15} className="animate-spin" /> : <Send size={15} />} Start live chat
        </button>
      </form>
    </PortalShell>
  );
}
