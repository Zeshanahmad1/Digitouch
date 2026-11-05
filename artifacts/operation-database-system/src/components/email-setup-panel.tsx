import { useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  CheckCircle2,
  Loader2,
  Mail,
  RefreshCw,
  ShieldAlert,
  Trash2,
} from "lucide-react";
import { ApiError, apiFetch } from "@/lib/api-fetch";
import { AgentEmailPrefs } from "@/components/agent-email-prefs";
import { useConfirmDelete } from "@/components/confirm-delete";

type EmailConfig = {
  configured: boolean;
  email: string;
  imapHost: string;
  imapPort: number;
  imapSecure: boolean;
  imapUsername: string;
  verified: boolean;
  lastTestedAt: string | null;
  lastTestMessage: string | null;
  autoSyncEnabled: boolean;
  lastSyncedAt: string | null;
  lastSyncCount: number;
  smtpHost?: string;
  smtpPort?: number;
  smtpSecure?: boolean;
  smtpUsername?: string;
};

const EMAIL_CONFIG_KEY = ["support-email-config"];

function formatWhen(value?: string | null) {
  if (!value) return "never";
  return new Date(value).toLocaleString([], {
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export function EmailSetupPanel() {
  const confirmDelete = useConfirmDelete();
  const qc = useQueryClient();
  const config = useQuery({
    queryKey: EMAIL_CONFIG_KEY,
    // Never wait forever on a slow server: give up after 15 s and show Retry.
    queryFn: () => apiFetch<EmailConfig>("/support/email-config", { signal: AbortSignal.timeout(15000) }),
    retry: 1,
  });
  // While a saved mailbox is still unverified the server re-tests it in the background;
  // check back every few seconds so the badge updates without a manual refresh.
  const needsRecheck = Boolean(config.data?.configured && !config.data?.verified);
  useEffect(() => {
    if (!needsRecheck) return;
    const timer = window.setInterval(() => void config.refetch(), 8000);
    return () => window.clearInterval(timer);
  }, [needsRecheck]);
  const [editing, setEditing] = useState(false);
  const [email, setEmail] = useState("");
  const [host, setHost] = useState("");
  const [port, setPort] = useState(993);
  const [secure, setSecure] = useState(true);
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [smtpHost, setSmtpHost] = useState("");
  const [smtpPort, setSmtpPort] = useState(465);
  const [smtpSecure, setSmtpSecure] = useState(true);
  const [smtpUsername, setSmtpUsername] = useState("");
  const [smtpPassword, setSmtpPassword] = useState("");
  const [feedback, setFeedback] = useState<{
    ok: boolean;
    message: string;
  } | null>(null);

  const startEditing = () => {
    setEmail(config.data?.email ?? "");
    setHost(config.data?.imapHost ?? "");
    setPort(config.data?.imapPort ?? 993);
    setSecure(config.data?.imapSecure ?? true);
    setUsername(config.data?.imapUsername ?? "");
    setPassword("");
    setSmtpHost(config.data?.smtpHost ?? "");
    setSmtpPort(config.data?.smtpPort ?? 465);
    setSmtpSecure(config.data?.smtpSecure ?? true);
    setSmtpUsername(config.data?.smtpUsername ?? "");
    setSmtpPassword("");
    setFeedback(null);
    setEditing(true);
  };

  const save = useMutation({
    mutationFn: () =>
      apiFetch<
        EmailConfig & {
          testResult: { ok: boolean; message: string };
          smtpTest?: { ok: boolean; message: string };
        }
      >("/support/email-config", {
        method: "PUT",
        body: JSON.stringify({
          email,
          imapHost: host,
          imapPort: port,
          imapSecure: secure,
          imapUsername: username,
          imapPassword: password,
          smtpHost: smtpHost || undefined,
          smtpPort,
          smtpSecure,
          smtpUsername: smtpUsername || undefined,
          smtpPassword: smtpPassword || undefined,
        }),
      }),
    onSuccess: (data) => {
      // Receiving (IMAP) AND sending (SMTP) are both reported — a wrong SMTP
      // setting used to stay hidden until the first reply failed.
      setFeedback(
        data.smtpTest
          ? {
              ok: data.testResult.ok && data.smtpTest.ok,
              message: `Receiving: ${data.testResult.message}  ·  Sending: ${data.smtpTest.message}`,
            }
          : data.testResult,
      );

      if (data.testResult.ok && (data.smtpTest?.ok ?? true)) {
        setEditing(false);
      }

      void qc.invalidateQueries({
        queryKey: EMAIL_CONFIG_KEY,
      });
    },

    onError: (err) =>
      setFeedback({
        ok: false,
        message:
          err instanceof Error
            ? `Email verification failed: ${err.message}`
            : "Email verification failed.",
      }),
  });

  const testSending = useMutation({
    mutationFn: () =>
      apiFetch<EmailConfig & { testResult: { ok: boolean; message: string } }>(
        "/support/email-config/test-smtp",
        { method: "POST" },
      ),
    onSuccess: (data) => setFeedback(data.testResult),
    onError: (err) =>
      setFeedback({
        ok: false,
        message: err instanceof Error ? err.message : "Sending test failed.",
      }),
  });

  const test = useMutation({
    mutationFn: () =>
      apiFetch<
        EmailConfig & {
          testResult: {
            ok: boolean;
            message: string;
          };
        }
      >("/support/email-config/test", {
        method: "POST",
      }),

    onSuccess: (data) => {
      setFeedback(data.testResult);

      void qc.invalidateQueries({
        queryKey: EMAIL_CONFIG_KEY,
      });
    },

    onError: (err) =>
      setFeedback({
        ok: false,
        message: err instanceof Error ? err.message : "Test failed.",
      }),
  });

  const disconnect = useMutation({
    mutationFn: () =>
      apiFetch<void>("/support/email-config", { method: "DELETE" }),
    onSuccess: () => {
      setFeedback({ ok: true, message: "Support inbox disconnected." });
      setEditing(false);
      void qc.invalidateQueries({ queryKey: EMAIL_CONFIG_KEY });
    },
    onError: (err) =>
      setFeedback({
        ok: false,
        message:
          err instanceof Error
            ? `Could not disconnect inbox: ${err.message}`
            : "Could not disconnect inbox.",
      }),
  });

  const data = config.data;
  // Everyone may manage their own email preferences. The SHARED mailbox is view-only unless
  // the account may edit it (staff, or NOC agents when the owner enables NOC_AGENTS_CAN_EDIT_MAILBOX).
  const access = useQuery({ queryKey: ["email-access"], queryFn: () => apiFetch<any>("/v1/email-access"), retry: 1 });
  const readOnly = Boolean(access.data && !access.data.sharedMailboxEdit);

  return (
    <div className="space-y-5">
      <AgentEmailPrefs />
      {readOnly && (
        <p role="note" className="rounded-md border border-border bg-muted/30 px-4 py-3 text-xs text-muted-foreground">
          The shared support mailbox is view-only right now{access.data?.role ? ` (role: ${access.data.role})` : ""}.
        </p>
      )}
    <div className="grid gap-5 lg:grid-cols-[1.1fr_.9fr]">
      <div className="rounded-lg border border-border bg-card p-5">
        <div className="mb-4 flex items-center gap-2">
          <Mail size={16} className="text-primary" />
          <h3 className="text-sm font-extrabold">Support inbox</h3>
        </div>

        {config.isLoading && (
          <div
            role="status"
            className="flex items-center gap-2 rounded-md border border-border bg-muted/30 p-4 text-xs text-muted-foreground"
          >
            <Loader2 size={14} className="animate-spin" />
            Loading inbox configuration…
          </div>
        )}

        {config.isError && !editing && (
          <div
            role="alert"
            className="rounded-md border border-destructive/30 bg-destructive/5 p-4 text-xs text-destructive"
          >
            <p>
              {config.error instanceof ApiError && config.error.status === 403
                ? "Email settings could not be loaded for your account. Sign out and in again; if it repeats, tell the administrator."
                : "Could not load inbox configuration. The server may be busy or the connection slow."}
            </p>
            <button
              type="button"
              onClick={() => void config.refetch()}
              className="mt-3 inline-flex items-center gap-1.5 rounded-md border border-current/25 px-3 py-2 font-extrabold hover:bg-destructive/5"
            >
              <RefreshCw size={12} /> Retry
            </button>
          </div>
        )}

        {!config.isLoading &&
          !config.isError &&
          !data?.configured &&
          !editing && (
            <div className="rounded-md border border-dashed border-primary/30 bg-primary/5 p-4 text-xs text-muted-foreground">
              No support inbox is connected yet. Add one so incoming complaint
              emails can be turned into tickets automatically.
              <button
                type="button"
                onClick={startEditing}
                disabled={readOnly}
                className="mt-3 block rounded-md bg-primary px-3 py-2 text-xs font-extrabold text-primary-foreground hover:brightness-110"
              >
                Connect a support inbox
              </button>
            </div>
          )}

        {data?.configured && !editing && (
          <div className="space-y-3">
            <div className="flex items-center justify-between rounded-md border border-border p-3">
              <div>
                <p className="text-xs font-extrabold">{data.email}</p>
                <p className="mt-1 text-[11px] text-muted-foreground">
                  {data.imapHost}:{data.imapPort} ·{" "}
                  {data.imapSecure ? "TLS" : "No TLS"}
                </p>
              </div>
              {data.verified ? (
                <span className="inline-flex items-center gap-1 rounded-full bg-primary/15 px-2 py-1 text-[10px] font-extrabold text-primary">
                  <CheckCircle2 size={12} /> Verified
                </span>
              ) : (
                <span className="inline-flex items-center gap-1 rounded-full bg-accent/20 px-2 py-1 text-[10px] font-extrabold text-accent-foreground">
                  <ShieldAlert size={12} /> Unverified
                </span>
              )}
            </div>
            <p className="text-[11px] text-muted-foreground">
              Last tested {formatWhen(data.lastTestedAt)}
              {data.lastTestMessage ? ` — ${data.lastTestMessage}` : ""}
            </p>
            <div className="flex flex-wrap gap-2">
              <button
                onClick={() => test.mutate()}
                disabled={test.isPending || readOnly}
                className="inline-flex items-center gap-1.5 rounded-md border border-border px-3 py-2 text-[11px] font-extrabold hover:bg-muted disabled:opacity-50"
              >
                {test.isPending ? (
                  <Loader2 size={13} className="animate-spin" />
                ) : (
                  <RefreshCw size={13} />
                )}
                Test connection
              </button>
              <button
                onClick={() => testSending.mutate()}
                disabled={testSending.isPending || readOnly}
                className="inline-flex items-center gap-1.5 rounded-md border border-border px-3 py-2 text-[11px] font-extrabold hover:bg-muted disabled:opacity-50"
              >
                {testSending.isPending ? (
                  <Loader2 size={13} className="animate-spin" />
                ) : (
                  <Mail size={13} />
                )}
                Test sending
              </button>
              <button
                onClick={startEditing}
                disabled={readOnly}
                className="rounded-md border border-border px-3 py-2 text-[11px] font-extrabold hover:bg-muted"
              >
                Change email
              </button>
              <button
                onClick={async () =>
                  (await confirmDelete({
                    detail:
                      "Stored support-inbox credentials will be permanently deleted.",
                  })) && disconnect.mutate()
                }
                disabled={disconnect.isPending || readOnly || Boolean(access.data && !access.data.canDisconnect)}
                className="inline-flex items-center gap-1.5 rounded-md border border-destructive/30 px-3 py-2 text-[11px] font-extrabold text-destructive hover:bg-destructive/10"
              >
                <Trash2 size={13} /> Disconnect
              </button>
            </div>
          </div>
        )}

        {editing && (
          <form
            onSubmit={(event) => {
              event.preventDefault();
              save.mutate();
            }}
            className="space-y-3"
          >
            <p className="text-[11px] font-bold text-muted-foreground">
              Step 1 — enter the mailbox details. Step 2 — we run a live
              connection test before marking it verified.
            </p>
            <input
              aria-label="Support mailbox email"
              required
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="support@yourcompany.com"
              className="w-full rounded-md border border-input bg-background px-3 py-2.5 text-xs font-bold outline-none focus:border-primary"
            />
            <div className="grid grid-cols-[1fr_100px] gap-2">
              <input
                aria-label="IMAP server host"
                required
                value={host}
                onChange={(e) => setHost(e.target.value)}
                placeholder="imap.yourprovider.com"
                className="rounded-md border border-input bg-background px-3 py-2.5 text-xs outline-none focus:border-primary"
              />
              <input
                aria-label="IMAP server port"
                required
                type="number"
                value={port}
                onChange={(e) => setPort(Number(e.target.value))}
                placeholder="993"
                className="rounded-md border border-input bg-background px-3 py-2.5 text-xs outline-none focus:border-primary"
              />
            </div>
            <input
              aria-label="IMAP username"
              required
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              placeholder="IMAP username (usually the email)"
              className="w-full rounded-md border border-input bg-background px-3 py-2.5 text-xs outline-none focus:border-primary"
            />
            <input
              aria-label="IMAP app password"
              required
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="App password"
              className="w-full rounded-md border border-input bg-background px-3 py-2.5 text-xs outline-none focus:border-primary"
            />
            <label className="flex items-center gap-2 text-[11px] font-bold text-muted-foreground">
              <input
                aria-label="Use TLS for IMAP"
                type="checkbox"
                checked={secure}
                onChange={(e) => setSecure(e.target.checked)}
              />{" "}
              Use TLS
            </label>
            <div className="mt-4 rounded-xl border border-primary/15 bg-primary/[.035] p-3">
              <p className="mb-2 text-[11px] font-extrabold text-foreground">
                Reply delivery (SMTP)
              </p>
              <p className="mb-3 text-[10px] leading-4 text-muted-foreground">
                SMTP is used to send replies. Leave host blank to auto-detect
                from your IMAP host. Port 465 = SSL, 587 = STARTTLS (the app
                picks the right mode and retries the other port automatically).
                Gmail / Google Workspace needs an App Password.
              </p>
              <div className="grid grid-cols-[1fr_100px] gap-2">
                <input
                  aria-label="SMTP server host"
                  value={smtpHost}
                  onChange={(e) => setSmtpHost(e.target.value)}
                  placeholder="smtp.yourprovider.com"
                  className="rounded-md border border-input bg-background px-3 py-2.5 text-xs outline-none focus:border-primary"
                />
                <input
                  aria-label="SMTP server port"
                  type="number"
                  value={smtpPort}
                  onChange={(e) => setSmtpPort(Number(e.target.value))}
                  placeholder="465"
                  className="rounded-md border border-input bg-background px-3 py-2.5 text-xs outline-none focus:border-primary"
                />
              </div>
              <input
                aria-label="SMTP username"
                value={smtpUsername}
                onChange={(e) => setSmtpUsername(e.target.value)}
                placeholder="SMTP username (defaults to IMAP username)"
                className="mt-2 w-full rounded-md border border-input bg-background px-3 py-2.5 text-xs outline-none focus:border-primary"
              />
              <input
                aria-label="SMTP password"
                type="password"
                value={smtpPassword}
                onChange={(e) => setSmtpPassword(e.target.value)}
                placeholder="SMTP password (defaults to IMAP password)"
                className="mt-2 w-full rounded-md border border-input bg-background px-3 py-2.5 text-xs outline-none focus:border-primary"
              />
              <label className="mt-2 flex items-center gap-2 text-[10px] font-bold text-muted-foreground">
                <input
                  aria-label="Use secure SMTP"
                  type="checkbox"
                  checked={smtpSecure}
                  onChange={(e) => setSmtpSecure(e.target.checked)}
                />{" "}
                Use secure SMTP (465)
              </label>
            </div>
            <div className="flex gap-2">
              <button
                type="submit"
                disabled={save.isPending}
                className="inline-flex items-center gap-2 rounded-md bg-primary px-3 py-2.5 text-xs font-extrabold text-primary-foreground hover:brightness-110 disabled:opacity-50"
              >
                {save.isPending ? (
                  <Loader2 size={14} className="animate-spin" />
                ) : (
                  <CheckCircle2 size={14} />
                )}
                Save & verify
              </button>
              <button
                type="button"
                onClick={() => setEditing(false)}
                className="rounded-md border border-border px-3 py-2.5 text-xs font-bold hover:bg-muted"
              >
                Cancel
              </button>
            </div>
          </form>
        )}

        {feedback && (
          <p
            role={feedback.ok ? "status" : "alert"}
            className={`mt-3 text-[11px] font-bold ${feedback.ok ? "text-primary" : "text-destructive"}`}
          >
            {feedback.message}
          </p>
        )}
      </div>

      <div className="rounded-lg border border-border bg-muted/30 p-5 text-xs leading-6 text-muted-foreground">
        <p className="mb-2 text-sm font-extrabold text-foreground">
          How verification works
        </p>
        <p>
          Most providers require an{" "}
          <span className="font-bold text-foreground">app password</span>, not
          your normal login password (Gmail: Google Account → Security → App
          passwords). We never send test emails — verification is a real, live
          IMAP login against your mailbox, so a "Verified" badge means the
          credentials genuinely work right now.
        </p>
        <p className="mt-3">
          Once verified, the{" "}
          <span className="font-bold text-foreground">Complaint tickets</span>{" "}
          tab can read new messages from this inbox and turn each one into a
          ticket automatically.
        </p>
      </div>
    </div>
    </div>
  );
}
