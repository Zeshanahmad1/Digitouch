// @ts-nocheck -- loosely typed API payloads (see note at the top of src/App.tsx)
import { useRef, useState } from "react";
import { Paperclip, X, FileText } from "lucide-react";

export type Attachment = { name: string; type: string; size: number; dataUrl: string };

export const STATUS_LABEL: Record<string, string> = {
  new: "New",
  open: "Open",
  pending: "Pending",
  resolved: "Resolved",
  closed: "Closed",
};
export const PRIORITY_LABEL: Record<string, string> = {
  low: "Low",
  medium: "Medium",
  high: "High",
  urgent: "Urgent",
};
export const TYPE_LABEL: Record<string, string> = {
  staff: "Staff",
  customer: "Customer",
  vendor: "Vendor",
  client: "Client",
};

export const fmtDate = (iso?: string | null, withTime = true) =>
  iso
    ? new Date(iso).toLocaleString([], withTime
        ? { month: "short", day: "numeric", year: "numeric", hour: "2-digit", minute: "2-digit" }
        : { month: "short", day: "numeric", year: "numeric" })
    : "—";

export function StatusPill({ status }: { status: string }) {
  return <span className={`tk-pill tk-status-${status}`}>{STATUS_LABEL[status] ?? status}</span>;
}
export function PriorityPill({ priority }: { priority: string }) {
  return <span className={`tk-pill tk-prio-${priority}`}>{PRIORITY_LABEL[priority] ?? priority}</span>;
}

const MAX_FILES = 3;
const MAX_BYTES = 3 * 1024 * 1024;

/** Small attachment picker: images, PDF, text and Office files up to 3 MB each. */
export function AttachmentPicker({
  value,
  onChange,
}: {
  value: Attachment[];
  onChange: (next: Attachment[]) => void;
}) {
  const input = useRef<HTMLInputElement>(null);
  const [error, setError] = useState("");
  const pick = async (files: FileList | null) => {
    if (!files) return;
    setError("");
    const next = [...value];
    for (const file of Array.from(files)) {
      if (next.length >= MAX_FILES) { setError(`You can attach up to ${MAX_FILES} files.`); break; }
      if (file.size > MAX_BYTES) { setError(`${file.name} is larger than 3 MB.`); continue; }
      const dataUrl: string = await new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result));
        reader.onerror = () => reject(reader.error);
        reader.readAsDataURL(file);
      });
      next.push({ name: file.name, type: file.type, size: file.size, dataUrl });
    }
    onChange(next);
    if (input.current) input.current.value = "";
  };
  return (
    <div className="tk-attach">
      <button type="button" className="tk-btn tk-btn-ghost" onClick={() => input.current?.click()}>
        <Paperclip size={13} /> Attach files
      </button>
      <input
        ref={input}
        type="file"
        multiple
        hidden
        accept="image/*,.pdf,.txt,.csv,.doc,.docx,.xls,.xlsx"
        onChange={(e) => void pick(e.target.files)}
      />
      {value.map((a, i) => (
        <span key={`${a.name}-${i}`} className="tk-chip">
          <FileText size={12} /> {a.name}
          <button type="button" aria-label={`Remove ${a.name}`} onClick={() => onChange(value.filter((_, j) => j !== i))}>
            <X size={12} />
          </button>
        </span>
      ))}
      {error && <span className="tk-error">{error}</span>}
    </div>
  );
}

export function AttachmentLinks({ items }: { items?: Attachment[] }) {
  if (!items?.length) return null;
  return (
    <div className="tk-attach">
      {items.map((a, i) =>
        a.dataUrl ? (
          <a key={i} className="tk-chip" href={a.dataUrl} download={a.name}>
            <Paperclip size={12} /> {a.name}
          </a>
        ) : (
          <span key={i} className="tk-chip"><Paperclip size={12} /> {a.name}</span>
        ),
      )}
    </div>
  );
}

export function Thread({ messages }: { messages: any[] }) {
  if (!messages?.length) return <p className="tk-muted">No messages yet.</p>;
  return (
    <ol className="tk-thread">
      {messages.map((m) => {
        const agent = m.authorType === "agent" || m.from === "agent";
        return (
          <li key={m.id} className={`tk-msg ${agent ? "is-agent" : ""} ${m.internal ? "is-note" : ""}`}>
            <div className="tk-msg-head">
              <strong>{m.authorName}</strong>
              {m.internal && <span className="tk-pill tk-note-pill">Internal note</span>}
              <time>{fmtDate(m.createdAt)}</time>
            </div>
            <p>{m.body}</p>
            <AttachmentLinks items={m.attachments} />
          </li>
        );
      })}
    </ol>
  );
}
