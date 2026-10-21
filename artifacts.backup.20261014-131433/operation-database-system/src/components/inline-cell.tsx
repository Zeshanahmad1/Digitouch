// components/inline-cell.tsx — shared click-to-edit cell and dropdown for every table.
import { useEffect, useRef, useState } from "react";
import { Check, Loader2 } from "lucide-react";

type TextProps = {
  value: string | null | undefined;
  label: string;
  onSave: (next: string) => void | Promise<unknown>;
  disabled?: boolean;
  multiline?: boolean;
  placeholder?: string;
  className?: string;
};

/** Click to edit. Enter / blur saves, Escape cancels, nothing is sent when unchanged. */
export function InlineText({ value, label, onSave, disabled, multiline, placeholder = "—", className = "" }: TextProps) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(value ?? "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const committing = useRef(false);
  useEffect(() => setDraft(value ?? ""), [value]);

  const commit = async () => {
    // Enter and the blur that follows it must save once, not twice.
    if (committing.current) return;
    committing.current = true;
    setEditing(false);
    const next = draft.trim();
    if (next === (value ?? "")) { committing.current = false; return; }
    setBusy(true);
    setError("");
    try {
      await onSave(next);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not save");
      setDraft(value ?? "");
    } finally {
      setBusy(false);
      committing.current = false;
    }
  };

  if (disabled) return <span className={`ic-text ${className}`}>{value || <span className="ic-empty">{placeholder}</span>}</span>;

  if (editing) {
    const common = {
      autoFocus: true,
      "aria-label": label,
      value: draft,
      onChange: (e: React.ChangeEvent<HTMLInputElement & HTMLTextAreaElement>) => setDraft(e.target.value),
      onBlur: () => void commit(),
      onClick: (e: React.MouseEvent) => e.stopPropagation(),
      onKeyDown: (e: React.KeyboardEvent) => {
        if (e.key === "Enter" && (!multiline || !e.shiftKey)) { e.preventDefault(); void commit(); }
        if (e.key === "Escape") { committing.current = true; setDraft(value ?? ""); setEditing(false); window.setTimeout(() => { committing.current = false; }, 0); }
      },
      className: "ic-input",
    };
    return multiline ? <textarea rows={2} {...(common as object)} /> : <input type="text" {...(common as object)} />;
  }

  return (
    <span className="ic-wrap">
      <button
        type="button"
        data-edit
        className={`ic-text ic-btn ${className}`}
        title={`Click to edit ${label}`}
        aria-label={`Edit ${label}`}
        onClick={(e) => { e.stopPropagation(); setEditing(true); }}
      >
        {value || <span className="ic-empty">{placeholder}</span>}
      </button>
      {busy && <Loader2 size={12} className="animate-spin ic-state" aria-hidden="true" />}
      {error && <span role="alert" className="ic-error">{error}</span>}
    </span>
  );
}

type Option = string | { value: string; label: string };
type SelectProps = {
  value: string | null | undefined;
  label: string;
  options: Option[];
  onSave: (next: string) => void | Promise<unknown>;
  disabled?: boolean;
  tone?: (value: string) => string;
};

/** Dropdown that saves on change and shows a tick when done. */
export function InlineSelect({ value, label, options, onSave, disabled, tone }: SelectProps) {
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  const [error, setError] = useState("");
  const opts = options.map((o) => (typeof o === "string" ? { value: o, label: o } : o));
  const current = value ?? "";
  const known = opts.some((o) => o.value === current);

  const change = async (next: string) => {
    setBusy(true);
    setError("");
    setDone(false);
    try {
      await onSave(next);
      setDone(true);
      window.setTimeout(() => setDone(false), 1200);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not save");
    } finally {
      setBusy(false);
    }
  };

  if (disabled) {
    return <span className={`ic-pill ${tone?.(current) ?? ""}`}>{opts.find((o) => o.value === current)?.label ?? (current || "—")}</span>;
  }
  return (
    <span className="ic-wrap">
      <select
        aria-label={label}
        value={current}
        disabled={busy}
        onClick={(e) => e.stopPropagation()}
        onChange={(e) => void change(e.target.value)}
        className={`ic-select ${tone?.(current) ?? ""}`}
      >
        {!known && <option value={current}>{current || "—"}</option>}
        {opts.map((o) => (
          <option key={o.value} value={o.value}>{o.label}</option>
        ))}
      </select>
      {busy ? <Loader2 size={12} className="animate-spin ic-state" aria-hidden="true" /> : done ? <Check size={12} className="ic-state ic-ok" aria-hidden="true" /> : null}
      {error && <span role="alert" className="ic-error">{error}</span>}
    </span>
  );
}
