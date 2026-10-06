import { useLayoutEffect, useMemo, useRef, useState } from "react";
import {
  Bold,
  Italic,
  Underline,
  AlignLeft,
  AlignCenter,
  AlignRight,
  List,
  Link2,
  Table2,
  Eye,
  Code2,
  Image as ImageIcon,
} from "lucide-react";
import {
  buildResponsiveOutgoingEmail,
  type SenderProfile,
  type EmailTable,
} from "./responsive-email-template";

type Props = {
  dtReference: string;
  vendor?: string;
  issueType?: string;
  country?: string;
  toAddress?: string;
  fromAddress?: string;
  initialSubject?: string;
  sender: SenderProfile;
  initialHtml?: string;
  onSend?: (payload: {
    subject: string;
    html: string;
    text: string;
  }) => Promise<void> | void;
};

const exec = (command: string, value?: string) =>
  document.execCommand(command, false, value);

const DEFAULT_BODY_HTML =
  "<p>Dear Partner,</p><p>Please find the latest update below.</p><p>Best regards,</p>";

export default function ResponsiveEmailReplyEditor(props: Props) {
  const editorRef = useRef<HTMLDivElement>(null);
  const [preview, setPreview] = useState(false);
  const [tables, setTables] = useState<EmailTable[]>([]);
  const [rows, setRows] = useState(3);
  const [cols, setCols] = useState(4);
  const [tableOpen, setTableOpen] = useState(false);
  const [sending, setSending] = useState(false);
  const [sendError, setSendError] = useState<string | null>(null);
  const defaultSubject =
    props.initialSubject?.trim() ||
    [props.vendor, props.issueType].filter(Boolean).join(" | ") ||
    `Support update | ${props.dtReference}`;
  const [subject, setSubject] = useState(defaultSubject);
  const [bodyHtml, setBodyHtml] = useState(
    () => props.initialHtml ?? DEFAULT_BODY_HTML,
  );
  const lastInitialHtml = useRef(props.initialHtml);

  useLayoutEffect(() => {
    let currentBodyHtml = bodyHtml;
    if (props.initialHtml !== lastInitialHtml.current) {
      lastInitialHtml.current = props.initialHtml;
      currentBodyHtml = props.initialHtml ?? DEFAULT_BODY_HTML;
      setBodyHtml(currentBodyHtml);
    }
    if (
      !preview &&
      editorRef.current &&
      editorRef.current.innerHTML !== currentBodyHtml
    ) {
      editorRef.current.innerHTML = currentBodyHtml;
    }
  }, [bodyHtml, preview, props.initialHtml]);

  const payload = useMemo(
    () =>
      buildResponsiveOutgoingEmail({
        dtReference: props.dtReference,
        vendor: props.vendor,
        issueType: props.issueType,
        country: props.country,
        subject,
        bodyHtml,
        tables,
        sender: props.sender,
      }),
    [
      bodyHtml,
      props.dtReference,
      props.vendor,
      props.issueType,
      props.country,
      props.sender,
      tables,
      subject,
    ],
  );

  const insertTable = () => {
    const safeRows = Math.max(1, Math.min(10, rows));
    const safeCols = Math.max(1, Math.min(8, cols));
    const header = Array.from(
      { length: safeCols },
      (_, i) => `Column ${i + 1}`,
    );
    const data = Array.from({ length: safeRows }, () =>
      Array.from({ length: safeCols }, () => ""),
    );
    setTables((current) => [...current, { headers: header, rows: data }]);
    setTableOpen(false);
  };

  const run = (command: string, value?: string) => {
    editorRef.current?.focus();
    exec(command, value);
  };

  const send = async () => {
    if (!props.onSend) return;
    if (!subject.trim()) {
      setSendError("Add a subject before sending this reply.");
      return;
    }
    setSending(true);
    setSendError(null);
    try {
      const latestBodyHtml = editorRef.current?.innerHTML ?? bodyHtml;
      const latestPayload = buildResponsiveOutgoingEmail({
        dtReference: props.dtReference,
        vendor: props.vendor,
        issueType: props.issueType,
        country: props.country,
        subject: subject.trim(),
        bodyHtml: latestBodyHtml,
        tables,
        sender: props.sender,
      });
      await props.onSend(latestPayload);
    } catch (error) {
      setSendError(
        error instanceof Error ? error.message : "Could not send this reply.",
      );
    } finally {
      setSending(false);
    }
  };

  return (
    <div className="rounded-2xl border bg-card shadow-sm overflow-hidden">
      <div className="space-y-3 border-b border-border bg-card p-4">
        <div className="grid gap-2 sm:grid-cols-[64px_minmax(0,1fr)] sm:items-start">
          <span className="pt-2 text-xs font-bold uppercase tracking-wide text-muted-foreground">
            To
          </span>
          <div
            data-testid="text-reply-recipient"
            className={`min-h-9 break-all rounded-lg px-3 py-2 text-sm ${
              props.toAddress
                ? "bg-muted/50 text-foreground"
                : "border border-warning/30 bg-warning/10 text-warning"
            }`}
          >
            {props.toAddress || "No customer email address detected"}
          </div>
        </div>
        <div className="grid gap-2 sm:grid-cols-[64px_minmax(0,1fr)] sm:items-start">
          <span className="pt-2 text-xs font-bold uppercase tracking-wide text-muted-foreground">
            From
          </span>
          <div className="min-w-0 rounded-lg bg-muted/50 px-3 py-2 text-sm text-foreground">
            <div className="break-all font-semibold">
              Digi-Touch Support
              {props.fromAddress ? ` <${props.fromAddress}>` : ""}
            </div>
            <div className="mt-0.5 break-words text-xs text-muted-foreground">
              Sender: {props.sender.name}
              {props.sender.designation ? ` · ${props.sender.designation}` : ""}
              {props.sender.email ? ` · ${props.sender.email}` : ""}
            </div>
          </div>
        </div>
        <label className="grid gap-2 sm:grid-cols-[64px_minmax(0,1fr)] sm:items-center">
          <span className="text-xs font-bold uppercase tracking-wide text-muted-foreground">
            Subject
          </span>
          <input
            type="text"
            aria-label="Email subject"
            data-testid="input-reply-subject"
            value={subject}
            onChange={(event) => setSubject(event.target.value)}
            placeholder="Enter the email subject"
            className="min-h-10 min-w-0 rounded-lg border border-border bg-card px-3 py-2 text-sm text-foreground outline-none transition focus-visible:ring-2 focus-visible:ring-sky-500"
          />
        </label>
      </div>
      <div className="flex flex-wrap items-center gap-1 border-b bg-muted/50 p-2">
        <button
          type="button"
          onClick={() => run("bold")}
          title="Bold"
          aria-label="Bold"
          data-testid="button-reply-bold"
          className="rounded-lg p-2 hover:bg-card"
        >
          <Bold size={16} />
        </button>
        <button
          type="button"
          onClick={() => run("italic")}
          title="Italic"
          aria-label="Italic"
          data-testid="button-reply-italic"
          className="rounded-lg p-2 hover:bg-card"
        >
          <Italic size={16} />
        </button>
        <button
          type="button"
          onClick={() => run("underline")}
          title="Underline"
          aria-label="Underline"
          className="rounded-lg p-2 hover:bg-card"
        >
          <Underline size={16} />
        </button>
        <span className="mx-1 h-5 w-px bg-muted" />
        <button
          type="button"
          onClick={() => run("justifyLeft")}
          title="Align left"
          aria-label="Align left"
          className="rounded-lg p-2 hover:bg-card"
        >
          <AlignLeft size={16} />
        </button>
        <button
          type="button"
          onClick={() => run("justifyCenter")}
          title="Center"
          aria-label="Align center"
          className="rounded-lg p-2 hover:bg-card"
        >
          <AlignCenter size={16} />
        </button>
        <button
          type="button"
          onClick={() => run("justifyRight")}
          title="Align right"
          aria-label="Align right"
          className="rounded-lg p-2 hover:bg-card"
        >
          <AlignRight size={16} />
        </button>
        <button
          type="button"
          onClick={() => run("insertUnorderedList")}
          title="Bullets"
          aria-label="Insert bulleted list"
          className="rounded-lg p-2 hover:bg-card"
        >
          <List size={16} />
        </button>
        <button
          type="button"
          onClick={() => {
            const url = window.prompt("Link URL");
            if (url) run("createLink", url);
          }}
          title="Insert link"
          aria-label="Insert link"
          className="rounded-lg p-2 hover:bg-card"
        >
          <Link2 size={16} />
        </button>
        <button
          type="button"
          onClick={() => setTableOpen((v) => !v)}
          title="Insert table"
          aria-label="Insert table"
          className="rounded-lg p-2 hover:bg-card"
        >
          <Table2 size={16} />
        </button>
        <button
          type="button"
          onClick={() => {
            const url = window.prompt("Public HTTPS logo/image URL");
            if (url) run("insertImage", url);
          }}
          title="Insert image"
          aria-label="Insert image"
          className="rounded-lg p-2 hover:bg-card"
        >
          <ImageIcon size={16} />
        </button>
        <span className="flex-1" />
        <button
          type="button"
          onClick={() => setPreview((v) => !v)}
          aria-label={preview ? "Edit email" : "Preview email"}
          className="inline-flex items-center gap-2 rounded-lg border bg-card px-3 py-2 text-xs font-bold"
        >
          <Eye size={14} />
          {preview ? "Edit" : "Preview"}
        </button>
        {props.onSend && (
          <button
            type="button"
            disabled={sending}
            onClick={send}
            data-testid="button-send-support-reply"
            className="rounded-lg bg-slate-900 px-4 py-2 text-xs font-bold text-white disabled:opacity-50"
          >
            {sending ? "Sending…" : "Send reply"}
          </button>
        )}
      </div>

      {sendError && (
        <p
          role="alert"
          data-testid="error-send-support-reply"
          className="border-b border-destructive/30 bg-destructive/10 px-4 py-2 text-sm text-destructive"
        >
          {sendError}
        </p>
      )}

      {tableOpen && (
        <div className="flex flex-wrap items-end gap-2 border-b bg-card p-3">
          <label className="text-xs font-bold">
            Rows
            <input
              type="number"
              min={1}
              max={10}
              value={rows}
              onChange={(e) => setRows(Number(e.target.value))}
              className="mt-1 block w-20 rounded-lg border px-2 py-2"
            />
          </label>
          <label className="text-xs font-bold">
            Columns
            <input
              type="number"
              min={1}
              max={8}
              value={cols}
              onChange={(e) => setCols(Number(e.target.value))}
              className="mt-1 block w-20 rounded-lg border px-2 py-2"
            />
          </label>
          <button
            type="button"
            onClick={insertTable}
            className="inline-flex items-center gap-2 rounded-lg bg-indigo-600 px-3 py-2 text-xs font-bold text-white"
          >
            <Table2 size={14} /> Insert table
          </button>
          <div className="text-[11px] text-muted-foreground">
            Like Gmail/Word: choose rows and columns, then edit the cells below.
          </div>
        </div>
      )}

      {!preview ? (
        <div
          ref={editorRef}
          contentEditable
          suppressContentEditableWarning
          role="textbox"
          aria-label="Email message body"
          aria-multiline="true"
          data-testid="input-reply-body"
          onInput={(event) => {
            setBodyHtml(event.currentTarget.innerHTML);
            setSendError(null);
          }}
          className="min-h-[280px] p-5 text-sm leading-6 outline-none"
        />
      ) : (
        <iframe
          title="Responsive email preview"
          className="h-[650px] w-full border-0 bg-muted"
          srcDoc={payload.html}
        />
      )}

      {tables.length > 0 && (
        <div className="border-t bg-muted/50 p-4 space-y-4">
          <div className="text-xs font-black uppercase tracking-wider text-muted-foreground">
            Inserted tables
          </div>
          {tables.map((table, ti) => (
            <div
              key={ti}
              className="overflow-x-auto rounded-xl border bg-card"
            >
              <table className="w-full text-xs">
                <thead>
                  <tr>
                    {table.headers.map((h, hi) => (
                      <th
                        key={hi}
                        className="border-b bg-muted p-2 text-left"
                      >
                        <input
                          value={h}
                          onChange={(e) =>
                            setTables((all) =>
                              all.map((t, i) =>
                                i === ti
                                  ? {
                                      ...t,
                                      headers: t.headers.map((x, j) =>
                                        j === hi ? e.target.value : x,
                                      ),
                                    }
                                  : t,
                              ),
                            )
                          }
                          className="w-full bg-transparent font-bold outline-none"
                        />
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {table.rows.map((row, ri) => (
                    <tr key={ri}>
                      {row.map((cell, ci) => (
                        <td key={ci} className="border-t p-2">
                          <input
                            value={cell}
                            onChange={(e) =>
                              setTables((all) =>
                                all.map((t, i) =>
                                  i === ti
                                    ? {
                                        ...t,
                                        rows: t.rows.map((r, rj) =>
                                          rj === ri
                                            ? r.map((x, cj) =>
                                                cj === ci ? e.target.value : x,
                                              )
                                            : r,
                                        ),
                                      }
                                    : t,
                                ),
                              )
                            }
                            className="w-full outline-none"
                            placeholder="Cell value"
                          />
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ))}
        </div>
      )}

      <div className="flex items-center justify-between border-t bg-muted/50 px-4 py-3 text-[11px] text-muted-foreground">
        <span>
          <Code2 size={12} className="mr-1 inline" />
          Responsive HTML + plain-text fallback generated automatically.
        </span>
        <span className="font-mono">{props.dtReference}</span>
      </div>
    </div>
  );
}
