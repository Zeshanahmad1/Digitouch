// @ts-nocheck -- loosely typed API payloads (see note at the top of src/App.tsx)
import { useEffect, useState } from "react";
import { Link, useLocation } from "wouter";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Check,
  CheckCircle2,
  Copy,
  Headphones,
  HelpCircle,
  Loader2,
  Send,
  ShieldAlert,
  Star,
  Ticket,
  Wifi,
} from "lucide-react";
import { apiFetch } from "@/lib/api-fetch";
import { useCompanyName } from "@/lib/api-client-react";
import { subscribePublicLive } from "@/lib/live-events";
import { AttachmentPicker, PRIORITY_LABEL, Thread, type Attachment } from "@/components/ticket-shared";
import { EmptyState, PortalLayout, SectionPanel, SkeletonRows, StatusTag } from "@/design-system/primitives";

const basePath = (import.meta.env.BASE_URL || "/").replace(/\/$/, "");
const TYPE_OPTIONS = [
  ["customer", "Customer"],
  ["vendor", "Vendor"],
  ["client", "Client"],
] as const;

const STATUS_TONE: Record<string, "neutral" | "primary" | "success" | "warning" | "destructive" | "info"> = {
  new: "info",
  open: "primary",
  pending: "warning",
  resolved: "success",
  closed: "neutral",
};

export function PortalShell({
  children,
  embed,
  maxWidth = "max-w-3xl",
  subtitle = "Support & Request Portal",
  rightSlot,
}: {
  children: React.ReactNode;
  embed: boolean;
  maxWidth?: string;
  subtitle?: string;
  rightSlot?: React.ReactNode;
}) {
  const companyName = useCompanyName();
  if (embed) {
    return (
      <div className="min-h-dvh bg-background p-4 text-foreground">
        <div className="mx-auto max-w-2xl">{children}</div>
      </div>
    );
  }
  return (
    <PortalLayout
      brandName={`${companyName} Support`}
      subtitle={subtitle}
      maxWidth={maxWidth}
      footerText={`${companyName} Operations · Customer & Partner Service Desk`}
      rightSlot={
        <nav className="flex items-center gap-1.5 text-xs font-semibold">
          {rightSlot}
          <Link
            href="/live-support-portal"
            className="hidden sm:inline-flex items-center gap-1 rounded-lg border border-border bg-background px-2.5 py-1.5 text-muted-foreground hover:border-primary/50 hover:text-foreground transition-colors"
          >
            <Headphones className="size-3.5" /> Live Chat
          </Link>
          <Link
            href="/help"
            className="hidden sm:inline-flex items-center gap-1 rounded-lg border border-border bg-background px-2.5 py-1.5 text-muted-foreground hover:border-primary/50 hover:text-foreground transition-colors"
          >
            <HelpCircle className="size-3.5" /> Help
          </Link>
          <Link
            href="/status"
            className="inline-flex items-center gap-1 rounded-lg border border-border bg-background px-2.5 py-1.5 text-muted-foreground hover:border-primary/50 hover:text-foreground transition-colors"
          >
            Status
          </Link>
        </nav>
      }
    >
      {children}
    </PortalLayout>
  );
}

/** Public complaint portal — no sign-in. Customer / Vendor / Client submit a ticket. */
export function CustomerPortal() {
  const embed = new URLSearchParams(window.location.search).get("embed") === "1";
  const config = useQuery({ queryKey: ["portal-config"], queryFn: () => apiFetch<any>("/public/portal/config"), retry: false });
  const [form, setForm] = useState({
    type: "customer",
    name: "",
    company: "",
    email: "",
    phone: "",
    category: "General",
    priority: "medium",
    subject: "",
    description: "",
    website: "",
  });
  const [files, setFiles] = useState<Attachment[]>([]);
  const [done, setDone] = useState<{ ref: string; trackUrl: string | null; token: string } | null>(null);
  const [copied, setCopied] = useState(false);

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
  });

  const set = (k: string) => (e: any) => setForm((f) => ({ ...f, [k]: e.target.value }));
  const categories = config.data?.categories ?? ["General"];

  if (done) {
    const trackPath = `${basePath}/portal/track/${done.token}`;
    const fullTrackUrl = done.trackUrl || `${window.location.origin}${trackPath}`;
    return (
      <PortalShell embed={embed}>
        <SectionPanel className="mx-auto max-w-xl">
          <div className="flex flex-col items-center gap-3 py-4 text-center">
            <div className="grid size-12 place-items-center rounded-xl bg-success/15 text-success">
              <CheckCircle2 className="size-6" />
            </div>
            <h1 className="text-xl font-bold tracking-tight text-foreground">Request received</h1>
            <div className="rounded-lg border border-border bg-muted/50 px-4 py-2 font-mono text-lg font-bold text-primary tabular-nums">
              {done.ref}
            </div>
            <p className="max-w-md text-xs text-muted-foreground leading-relaxed">
              We sent a confirmation to <strong className="text-foreground">{form.email}</strong> with your private tracking link.
            </p>
            <div className="mt-2 flex flex-wrap items-center justify-center gap-2">
              <a
                href={trackPath}
                target={embed ? "_blank" : undefined}
                rel="noreferrer"
                className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-primary px-4 text-xs font-semibold text-primary-foreground hover:bg-primary/90 transition-colors"
              >
                Track this request
              </a>
              <button
                type="button"
                onClick={() => {
                  void navigator.clipboard?.writeText(fullTrackUrl).catch(() => undefined);
                  setCopied(true);
                  window.setTimeout(() => setCopied(false), 1800);
                }}
                className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-border bg-background px-3.5 text-xs font-semibold text-foreground hover:border-primary/50 transition-colors"
              >
                {copied ? <Check className="size-3.5 text-success" /> : <Copy className="size-3.5" />}
                {copied ? "Copied link" : "Copy link"}
              </button>
            </div>
          </div>
        </SectionPanel>
      </PortalShell>
    );
  }

  return (
    <PortalShell embed={embed}>
      <div className="space-y-5">
        {config.data?.maintenance && (
          <div className="flex items-start gap-2.5 rounded-xl border border-warning/40 bg-warning/10 p-3.5 text-xs text-foreground">
            <ShieldAlert className="size-4 text-warning shrink-0 mt-0.5" />
            <div>{config.data.maintenanceMessage || "Portal maintenance in progress."}</div>
          </div>
        )}

        {access.data && access.data.tickets.length > 0 && (
          <SectionPanel title="Your Active & Past Requests" subtitle="Select any reference below to view live progress or reply.">
            <ul className="divide-y divide-border -m-4">
              {access.data.tickets.map((t) => (
                <li key={t.ref}>
                  <Link
                    href={`/portal/track/${t.token}`}
                    className="flex items-center justify-between gap-3 px-4 py-3 text-xs hover:bg-muted/40 transition-colors"
                  >
                    <div className="min-w-0 flex items-center gap-2.5">
                      <span className="font-mono font-bold text-primary shrink-0">{t.ref}</span>
                      <span className="truncate font-medium text-foreground">{t.subject}</span>
                    </div>
                    <StatusTag tone={STATUS_TONE[String(t.status).toLowerCase()] ?? "neutral"}>
                      {String(t.status)}
                    </StatusTag>
                  </Link>
                </li>
              ))}
            </ul>
          </SectionPanel>
        )}

        {accessToken && access.isError && (
          <div className="rounded-xl border border-destructive/35 bg-destructive/10 px-4 py-3 text-xs font-medium text-destructive">
            This access link is invalid or expired. You can still submit a new request below.
          </div>
        )}

        <SectionPanel
          title={access.data ? `Welcome back, ${access.data.customer.name}` : "Submit a Support Request"}
          subtitle="Provide clear details and attachments so our engineering desk can triage and resolve your issue quickly."
          actions={
            <Link
              href="/live-support-portal"
              className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-border bg-background px-3 text-xs font-semibold text-foreground hover:border-primary/50 transition-colors"
            >
              <Headphones className="size-3.5 text-primary" /> Need instant chat?
            </Link>
          }
        >
          <form
            className="space-y-4"
            onSubmit={(e) => {
              e.preventDefault();
              submit.mutate();
            }}
          >
            <div>
              <span className="block text-[11px] font-semibold uppercase tracking-wider text-muted-foreground mb-1.5">Account Type</span>
              <div className="inline-flex rounded-lg border border-border bg-muted/40 p-1 gap-1" role="radiogroup" aria-label="Account type">
                {TYPE_OPTIONS.map(([v, l]) => (
                  <label
                    key={v}
                    className={`cursor-pointer rounded-md px-3.5 py-1.5 text-xs font-semibold transition-colors ${
                      form.type === v
                        ? "bg-card text-foreground shadow-xs border border-border"
                        : "text-muted-foreground hover:text-foreground border border-transparent"
                    }`}
                  >
                    <input type="radio" name="type" value={v} checked={form.type === v} onChange={set("type")} className="sr-only" />
                    {l}
                  </label>
                ))}
              </div>
            </div>

            <div className="grid gap-3.5 sm:grid-cols-2">
              <label className="grid gap-1.5 text-xs font-semibold text-foreground">
                Full name *
                <input
                  required
                  minLength={2}
                  maxLength={120}
                  value={form.name}
                  onChange={set("name")}
                  autoComplete="name"
                  className="h-9 rounded-lg border border-input bg-background px-3 text-xs font-normal"
                />
              </label>
              <label className="grid gap-1.5 text-xs font-semibold text-foreground">
                Company / Organization
                <input
                  maxLength={160}
                  value={form.company}
                  onChange={set("company")}
                  autoComplete="organization"
                  className="h-9 rounded-lg border border-input bg-background px-3 text-xs font-normal"
                />
              </label>
              <label className="grid gap-1.5 text-xs font-semibold text-foreground">
                Work email *
                <input
                  required
                  type="email"
                  maxLength={160}
                  value={form.email}
                  onChange={set("email")}
                  autoComplete="email"
                  className="h-9 rounded-lg border border-input bg-background px-3 text-xs font-normal"
                />
              </label>
              <label className="grid gap-1.5 text-xs font-semibold text-foreground">
                Phone number
                <input
                  type="tel"
                  maxLength={40}
                  value={form.phone}
                  onChange={set("phone")}
                  autoComplete="tel"
                  className="h-9 rounded-lg border border-input bg-background px-3 text-xs font-normal"
                />
              </label>
              <label className="grid gap-1.5 text-xs font-semibold text-foreground">
                Category
                <select value={form.category} onChange={set("category")} className="h-9 rounded-lg border border-input bg-background px-3 text-xs font-normal">
                  {categories.map((c) => (
                    <option key={c}>{c}</option>
                  ))}
                </select>
              </label>
              <label className="grid gap-1.5 text-xs font-semibold text-foreground">
                Urgency / Priority
                <select value={form.priority} onChange={set("priority")} className="h-9 rounded-lg border border-input bg-background px-3 text-xs font-normal">
                  {Object.entries(PRIORITY_LABEL).map(([v, l]) => (
                    <option key={v} value={v}>{l}</option>
                  ))}
                </select>
              </label>
            </div>

            <label className="grid gap-1.5 text-xs font-semibold text-foreground">
              Subject *
              <input
                required
                minLength={3}
                maxLength={200}
                value={form.subject}
                onChange={set("subject")}
                placeholder="Brief summary of the issue or fault"
                className="h-9 rounded-lg border border-input bg-background px-3 text-xs font-normal"
              />
            </label>

            <label className="grid gap-1.5 text-xs font-semibold text-foreground">
              Detailed description *
              <textarea
                required
                minLength={10}
                maxLength={8000}
                rows={5}
                value={form.description}
                onChange={set("description")}
                placeholder="Include affected trunks, numbers, timestamps, error messages, or reproduction steps..."
                className="rounded-lg border border-input bg-background p-3 text-xs font-normal leading-relaxed"
              />
            </label>

            <input
              className="sr-only"
              tabIndex={-1}
              autoComplete="off"
              aria-hidden="true"
              name="website"
              value={form.website}
              onChange={set("website")}
            />

            <AttachmentPicker value={files} onChange={setFiles} />

            {submit.isError && (
              <p className="rounded-lg border border-destructive/35 bg-destructive/10 px-3 py-2 text-xs font-medium text-destructive" role="alert">
                {(submit.error as Error).message}
              </p>
            )}

            <div className="flex items-center justify-end gap-2 pt-1">
              <button
                type="submit"
                disabled={submit.isPending}
                className="inline-flex h-9 items-center gap-2 rounded-lg bg-primary px-5 text-xs font-semibold text-primary-foreground hover:bg-primary/90 disabled:opacity-50 transition-colors"
              >
                {submit.isPending ? <Loader2 className="size-3.5 animate-spin" /> : <Send className="size-3.5" />}
                Submit request
              </button>
            </div>
          </form>
        </SectionPanel>
      </div>
    </PortalShell>
  );
}

/** After a ticket is resolved the customer can rate it (1 to 5) and leave a comment; the rating can be changed. */
function RatingBox({ token, ticket }: { token: string; ticket: any }) {
  const qc = useQueryClient();
  const [score, setScore] = useState<number>(ticket.rating?.score ?? 0);
  const [comment, setComment] = useState<string>(ticket.rating?.comment ?? "");
  const [editing, setEditing] = useState(!ticket.rating);

  const send = useMutation({
    mutationFn: () => apiFetch<any>(`/public/portal/tickets/${token}/rating`, { method: "POST", body: JSON.stringify({ score, comment }) }),
    onSuccess: (data) => {
      qc.setQueryData(["portal-track", token], data);
      setEditing(false);
    },
  });

  if (!editing && ticket.rating) {
    return (
      <SectionPanel>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 text-xs">
            <CheckCircle2 className="size-4 text-success shrink-0" />
            <span>
              <strong className="text-foreground">Thank you for your feedback.</strong>{" "}
              <span className="text-muted-foreground">You rated this {ticket.rating.score} / 5.</span>
            </span>
          </div>
          <button
            type="button"
            onClick={() => setEditing(true)}
            className="h-8 rounded-lg border border-border bg-background px-3 text-xs font-semibold hover:border-primary/50 transition-colors"
          >
            Update rating
          </button>
        </div>
      </SectionPanel>
    );
  }

  return (
    <SectionPanel title="Rate Your Experience" subtitle="This request is resolved. Share how well our team handled your case.">
      <form
        className="space-y-3"
        onSubmit={(e) => {
          e.preventDefault();
          if (score) send.mutate();
        }}
      >
        <div className="flex flex-wrap items-center gap-2" role="radiogroup" aria-label="Rating">
          {[1, 2, 3, 4, 5].map((n) => (
            <button
              key={n}
              type="button"
              role="radio"
              aria-checked={score === n}
              aria-label={`${n} out of 5`}
              onClick={() => setScore(n)}
              className={`flex size-9 items-center justify-center rounded-lg border transition-colors ${
                score >= n
                  ? "border-warning bg-warning/15 text-warning"
                  : "border-border bg-background text-muted-foreground hover:border-warning/60"
              }`}
            >
              <Star className="size-4" fill={score >= n ? "currentColor" : "none"} />
            </button>
          ))}
          <span className="ml-1 font-mono text-xs font-semibold text-foreground tabular-nums">
            {score ? `${score} / 5` : "Select rating"}
          </span>
        </div>

        <label className="grid gap-1 text-xs font-semibold text-foreground">
          Comment (optional)
          <textarea
            rows={2}
            maxLength={1000}
            value={comment}
            onChange={(e) => setComment(e.target.value)}
            placeholder="Share optional details on response speed or clarity..."
            className="rounded-lg border border-input bg-background p-2.5 text-xs font-normal"
          />
        </label>

        {send.isError && <p className="text-xs font-medium text-destructive" role="alert">{(send.error as Error).message}</p>}

        <button
          type="submit"
          disabled={send.isPending || !score}
          className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-primary px-3.5 text-xs font-semibold text-primary-foreground disabled:opacity-40 hover:bg-primary/90 transition-colors"
        >
          {send.isPending ? <Loader2 className="size-3.5 animate-spin" /> : <Send className="size-3.5" />}
          Submit rating
        </button>
      </form>
    </SectionPanel>
  );
}

/** Public tracking page opened from the e-mail link: status + live conversation + reply. */
export function PortalTrack({ token }: { token: string }) {
  const qc = useQueryClient();
  const [reply, setReply] = useState("");
  const [copied, setCopied] = useState(false);
  const [liveConnected, setLiveConnected] = useState(false);

  const ticket = useQuery({
    queryKey: ["portal-track", token],
    queryFn: () => apiFetch<any>(`/public/portal/tickets/${token}`),
    refetchInterval: liveConnected ? 45_000 : 12_000,
    retry: false,
  });

  useEffect(() => {
    return subscribePublicLive(
      token,
      (eventType) => {
        if (eventType === "complaint:updated" || eventType === "ticket:updated" || eventType === "ticket:message") {
          void qc.invalidateQueries({ queryKey: ["portal-track", token] });
        }
      },
      setLiveConnected,
    );
  }, [token, qc]);

  const send = useMutation({
    mutationFn: () => apiFetch<any>(`/public/portal/tickets/${token}/replies`, { method: "POST", body: JSON.stringify({ body: reply }) }),
    onSuccess: (data) => {
      setReply("");
      qc.setQueryData(["portal-track", token], data);
    },
  });

  return (
    <PortalShell embed={false} subtitle="Live Request Tracking">
      {ticket.isLoading && (
        <SectionPanel>
          <SkeletonRows rows={4} />
        </SectionPanel>
      )}

      {ticket.isError && (
        <EmptyState
          icon={<Ticket className="size-5" />}
          title="Tracking link not found"
          subtitle="This link may be invalid or expired. Open the link from your confirmation email, or create a new request."
          action={
            <Link href="/portal" className="inline-flex h-9 items-center rounded-lg bg-primary px-4 text-xs font-semibold text-primary-foreground">
              Open Customer Portal
            </Link>
          }
        />
      )}

      {ticket.data && (
        <div className="space-y-4">
          <SectionPanel
            title={
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-mono text-xs text-primary">{ticket.data.ref}</span>
                <span>{ticket.data.subject}</span>
              </div>
            }
            subtitle={`Category: ${ticket.data.category} · Priority: ${ticket.data.priority}`}
            actions={
              <div className="flex items-center gap-2">
                <StatusTag tone={liveConnected ? "success" : "neutral"} dot>
                  <Wifi className="size-3" /> {liveConnected ? "Live" : "Sync"}
                </StatusTag>
                <StatusTag tone={STATUS_TONE[String(ticket.data.status).toLowerCase()] ?? "neutral"}>
                  {String(ticket.data.status)}
                </StatusTag>
                <button
                  type="button"
                  onClick={() => {
                    void navigator.clipboard?.writeText(window.location.href).catch(() => undefined);
                    setCopied(true);
                    window.setTimeout(() => setCopied(false), 1800);
                  }}
                  className="inline-flex h-7 items-center gap-1 rounded-md border border-border bg-background px-2 text-[11px] font-semibold hover:border-primary/50"
                >
                  {copied ? <Check className="size-3 text-success" /> : <Copy className="size-3" />}
                  {copied ? "Copied" : "Copy URL"}
                </button>
              </div>
            }
          >
            <Thread messages={ticket.data.thread.map((m) => ({ ...m, authorType: m.from === "agent" ? "agent" : "requester" }))} />
          </SectionPanel>

          {ticket.data.canRate && <RatingBox key={ticket.data.rating?.score ?? 0} token={token} ticket={ticket.data} />}

          {ticket.data.status === "closed" ? (
            <SectionPanel>
              <p className="text-xs text-muted-foreground">
                This request is closed.{" "}
                <Link href="/portal" className="font-semibold text-primary underline underline-offset-2">
                  Submit a new request
                </Link>{" "}
                if you still need assistance.
              </p>
            </SectionPanel>
          ) : (
            <SectionPanel title="Post a Reply">
              <form
                className="space-y-3"
                onSubmit={(e) => {
                  e.preventDefault();
                  if (reply.trim()) send.mutate();
                }}
              >
                <textarea
                  rows={4}
                  maxLength={8000}
                  value={reply}
                  onChange={(e) => setReply(e.target.value)}
                  placeholder="Write an update or additional technical details..."
                  className="w-full rounded-lg border border-input bg-background p-3 text-xs leading-relaxed"
                />
                {send.isError && <p className="text-xs font-medium text-destructive" role="alert">{(send.error as Error).message}</p>}
                <div className="flex justify-end">
                  <button
                    type="submit"
                    disabled={send.isPending || !reply.trim()}
                    className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-primary px-4 text-xs font-semibold text-primary-foreground hover:bg-primary/90 disabled:opacity-50 transition-colors"
                  >
                    {send.isPending ? <Loader2 className="size-3.5 animate-spin" /> : <Send className="size-3.5" />}
                    Send reply
                  </button>
                </div>
              </form>
            </SectionPanel>
          )}
        </div>
      )}
    </PortalShell>
  );
}

/** Public Live support portal — no sign-in. Guest says who they are + the first message, then live chat opens via SPA route. */
export function LiveSupportPortal() {
  const embed = new URLSearchParams(window.location.search).get("embed") === "1";
  const [, setLocation] = useLocation();
  const [form, setForm] = useState({ name: "", email: "", subject: "", message: "", website: "" });
  const set = (k: string) => (e: any) => setForm((f) => ({ ...f, [k]: e.target.value }));

  const start = useMutation({
    mutationFn: () => apiFetch<any>("/public/live-support/start", { method: "POST", body: JSON.stringify(form) }),
    onSuccess: (r) => {
      if (r?.token) setLocation(`/support-chat/${r.token}`);
    },
  });

  return (
    <PortalShell
      embed={embed}
      maxWidth="max-w-2xl"
      subtitle="Instant Live Support Chat"
      rightSlot={
        <Link
          href="/portal"
          className="inline-flex items-center gap-1 rounded-lg border border-border bg-background px-2.5 py-1.5 text-muted-foreground hover:border-primary/50 hover:text-foreground transition-colors"
        >
          Ticket Form
        </Link>
      }
    >
      <SectionPanel
        title={
          <span className="inline-flex items-center gap-2">
            <Headphones className="size-4 text-primary" /> Start Live Support Chat
          </span>
        }
        subtitle="Connect directly with our NOC & support team in real time."
      >
        <form
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            start.mutate();
          }}
        >
          <div className="grid gap-3.5 sm:grid-cols-2">
            <label className="grid gap-1.5 text-xs font-semibold text-foreground">
              Full name *
              <input
                required
                minLength={2}
                maxLength={120}
                value={form.name}
                onChange={set("name")}
                autoComplete="name"
                className="h-9 rounded-lg border border-input bg-background px-3 text-xs font-normal"
              />
            </label>
            <label className="grid gap-1.5 text-xs font-semibold text-foreground">
              Email *
              <input
                required
                type="email"
                maxLength={160}
                value={form.email}
                onChange={set("email")}
                autoComplete="email"
                className="h-9 rounded-lg border border-input bg-background px-3 text-xs font-normal"
              />
            </label>
          </div>

          <label className="grid gap-1.5 text-xs font-semibold text-foreground">
            Topic / Subject
            <input
              maxLength={200}
              value={form.subject}
              onChange={set("subject")}
              placeholder="Optional short summary (e.g. Route latency or Billing inquiry)"
              className="h-9 rounded-lg border border-input bg-background px-3 text-xs font-normal"
            />
          </label>

          <label className="grid gap-1.5 text-xs font-semibold text-foreground">
            Your message *
            <textarea
              required
              minLength={2}
              maxLength={4000}
              rows={4}
              value={form.message}
              onChange={set("message")}
              placeholder="How can our support engineers help today?"
              className="rounded-lg border border-input bg-background p-3 text-xs font-normal leading-relaxed"
            />
          </label>

          <input
            className="sr-only"
            tabIndex={-1}
            autoComplete="off"
            aria-hidden="true"
            name="website"
            value={form.website}
            onChange={set("website")}
          />

          {start.isError && (
            <p className="rounded-lg border border-destructive/35 bg-destructive/10 px-3 py-2 text-xs font-medium text-destructive" role="alert">
              {(start.error as Error).message}
            </p>
          )}

          <div className="flex items-center justify-between gap-3 pt-1">
            <span className="text-[11px] text-muted-foreground">Messages sync instantaneously via live stream.</span>
            <button
              type="submit"
              disabled={start.isPending || start.isSuccess}
              className="inline-flex h-9 items-center gap-2 rounded-lg bg-primary px-5 text-xs font-semibold text-primary-foreground hover:bg-primary/90 disabled:opacity-50 transition-colors"
            >
              {start.isPending || start.isSuccess ? <Loader2 className="size-3.5 animate-spin" /> : <Send className="size-3.5" />}
              Open live chat
            </button>
          </div>
        </form>
      </SectionPanel>
    </PortalShell>
  );
}
