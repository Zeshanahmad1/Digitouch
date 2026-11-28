// @ts-nocheck -- loosely typed API payloads (see the note at the top of src/App.tsx)
/** Messaging Assurance: small shared building blocks so every form and table looks and behaves the same. */
import "./assurance-ui.css";
import { Fragment, useState } from "react";

export const when = (iso?: string) => (iso ? new Date(iso).toLocaleString() : "-");
export const day = (iso?: string) => (iso ? new Date(iso).toLocaleDateString() : "-");
export const errText = (m: any) => (m?.error ? m.error?.message || "That did not work." : "");

export function Box({ title, sub, right, children, foot }: any) {
  return (
    <section className="as-box">
      {(title || right) && <div className="as-box-head"><div><h3>{title}</h3>{sub && <p>{sub}</p>}</div>{right}</div>}
      <div className="as-box-body">{children}</div>
      {foot && <div className="as-box-foot">{foot}</div>}
    </section>
  );
}
export function Field({ label, hint, error, children, style }: any) {
  return <label className="as-field" style={style}><span className="as-label">{label}</span>{children}{hint && !error && <span className="as-hint">{hint}</span>}{error && <span className="as-err" role="alert">{error}</span>}</label>;
}
export const Pill = ({ tone = "", children, title }: any) => <span className={`as-pill ${tone}`} title={title}>{children}</span>;
export const Note = ({ tone = "", children }: any) => <div className={`as-note ${tone}`} role={tone === "bad" ? "alert" : undefined}>{children}</div>;
export const Btn = ({ kind = "", sm, ...p }: any) => <button type="button" {...p} className={`as-btn ${kind} ${sm ? "sm" : ""} ${p.className ?? ""}`} />;
export const Failure = ({ m }: any) => (m?.error ? <Note tone="bad">{errText(m)}</Note> : null);

/** Radio-style choice cards. options: [{ id, label, sub, disabled }] */
export function Choices({ value, onChange, options, label }: any) {
  return (
    <div className="as-choices" role="radiogroup" aria-label={label}>
      {options.map((o: any) => (
        <button key={o.id} type="button" role="radio" aria-checked={value === o.id} className="as-choice" disabled={o.disabled} onClick={() => onChange(o.id)}>
          <b>{o.label}</b>{o.sub && <small>{o.sub}</small>}
        </button>))}
    </div>
  );
}
export function Steps({ steps, at, onGo, maxReached }: any) {
  return (
    <nav className="as-steps" aria-label="Steps">
      {steps.map((s: string, i: number) => (
        <button key={s} type="button" className={`as-step ${i < at ? "done" : ""}`} aria-current={i === at ? "step" : undefined} disabled={i > maxReached} onClick={() => onGo(i)}><i>{i < at ? "✓" : i + 1}</i>{s}</button>))}
    </nav>
  );
}
export function Summary({ rows }: any) {
  return <dl className="as-summary">{rows.filter((r: any) => r[1] !== undefined && r[1] !== "").map(([k, v]: any) => <Fragment key={k}><dt>{k}</dt><dd>{v}</dd></Fragment>)}</dl>;
}
/** A button that asks first. */
export function Confirm({ children, ask, onYes, kind = "danger", ...p }: any) {
  return <Btn kind={kind} {...p} onClick={() => { if (window.confirm(ask)) onYes(); }}>{children}</Btn>;
}
export function CopyBtn({ text, label = "Copy" }: any) {
  const [done, setDone] = useState(false);
  return <Btn sm onClick={async () => { try { await navigator.clipboard.writeText(text); setDone(true); setTimeout(() => setDone(false), 1500); } catch { window.prompt("Copy this:", text); } }}>{done ? "Copied" : label}</Btn>;
}
