// @ts-nocheck -- loosely typed API payloads (see the note at the top of src/App.tsx)
/**
 * Public assessment page (no sign-in): the candidate opens their personal link, confirms who they are, reads the rules and starts.
 * The timer is the SERVER's: this page only shows it (anchored to the server's "seconds left") and cannot change it. Answers are saved every
 * 20 seconds and on every change; when time ends the page submits, and even if the page is closed the server uses the last saved answers.
 * Leaving the tab and pasting are counted for HR as signals (not as proof of anything).
 */
import { useCallback, useEffect, useRef, useState } from "react";
import { useRoute } from "wouter";
import { useQuery } from "@tanstack/react-query";
import { AlertTriangle, CheckCircle2, Clock, Loader2, ShieldAlert } from "lucide-react";
import { apiFetch } from "@/lib/api-fetch";
import { BrandLogo } from "@/components/brand-logo";
import { useCompanyName } from "@/lib/api-client-react";

const fmt = (s: number) => `${String(Math.floor(s / 3600)).padStart(2, "0")}:${String(Math.floor((s % 3600) / 60)).padStart(2, "0")}:${String(s % 60).padStart(2, "0")}`;
const send = (path: string, body: any) => apiFetch<any>(path, { method: "POST", body: JSON.stringify(body) });

function Shell({ children }: any) {
  const companyName = useCompanyName();
  return (
    <div className="cr-page">
      <header className="cr-hero" style={{ padding: "18px 16px" }}><div className="cr-wrap"><div className="cr-brand"><BrandLogo size={34} radius={9} /><div><strong>Online assessment</strong><span>{companyName} recruitment</span></div></div></div></header>
      <main className="cr-wrap cr-body" style={{ maxWidth: 860 }}>{children}</main>
    </div>
  );
}

export default function AssessmentPage() {
  const [, params] = useRoute("/assessment/:token");
  const token = params?.token ?? "";
  const meta = useQuery({ queryKey: ["as-meta", token], queryFn: () => apiFetch<any>(`/public/assessment/${token}`), retry: 0 });
  const [identity, setIdentity] = useState(""); const [agree, setAgree] = useState(false);
  const [err, setErr] = useState(""); const [busy, setBusy] = useState(false);
  const [run, setRun] = useState<any>(null);          // { name, title, questions, deadline }
  const [answers, setAnswers] = useState<any>({});
  const [idx, setIdx] = useState(0);
  const [left, setLeft] = useState(0);
  const [done, setDone] = useState("");               // final message
  const anchor = useRef({ at: 0, secs: 0 });
  const signals = useRef({ focusLost: 0, pastes: 0 });
  const ans = useRef(answers); ans.current = answers;
  const finished = useRef(false);

  const body = () => ({ answers: ans.current, focusLost: signals.current.focusLost, pastes: signals.current.pastes });
  const save = useCallback(async () => {
    if (finished.current) return;
    try { await send(`/public/assessment/${token}/save`, body()); }
    catch (e: any) { if (/finished|Time is up|submitted/i.test(e?.message || "")) { finished.current = true; setDone(e.message); } }
  }, [token]);
  const submit = useCallback(async (auto = false) => {
    if (finished.current) return;
    finished.current = true;
    try { const r = await send(`/public/assessment/${token}/submit`, body()); setDone(auto ? "Time is up. Your answers were submitted." : r.message); }
    catch (e: any) { setDone(e?.message || "Your answers were saved. If this page does not confirm, contact HR."); }
  }, [token]);

  // countdown anchored to the server's seconds-left
  useEffect(() => {
    if (!run || done) return;
    const tick = () => { const s = Math.max(0, anchor.current.secs - Math.round((performance.now() - anchor.current.at) / 1000)); setLeft(s); if (s <= 0) void submit(true); };
    tick(); const t = window.setInterval(tick, 500);
    return () => window.clearInterval(t);
  }, [run, done, submit]);
  // autosave
  useEffect(() => { if (!run || done) return; const t = window.setInterval(save, 20000); return () => window.clearInterval(t); }, [run, done, save]);
  // signals
  useEffect(() => {
    if (!run || done) return;
    const hide = () => { if (document.hidden) signals.current.focusLost++; };
    const blur = () => { signals.current.focusLost++; };
    const warn = (e: BeforeUnloadEvent) => { e.preventDefault(); e.returnValue = ""; };
    document.addEventListener("visibilitychange", hide); window.addEventListener("blur", blur); window.addEventListener("beforeunload", warn);
    return () => { document.removeEventListener("visibilitychange", hide); window.removeEventListener("blur", blur); window.removeEventListener("beforeunload", warn); };
  }, [run, done]);

  const start = async () => {
    setErr(""); setBusy(true);
    try {
      const r = await send(`/public/assessment/${token}/start`, { identity, agree });
      anchor.current = { at: performance.now(), secs: r.secondsLeft };
      setAnswers(r.answers ?? {}); setRun(r);
    } catch (e: any) { setErr(e?.message || "Could not start."); } finally { setBusy(false); }
  };

  const m = meta.data;
  if (meta.isLoading) return <Shell><p style={{ textAlign: "center" }}><Loader2 className="animate-spin" /></p></Shell>;
  if (meta.isError) return <Shell><div className="cr-empty" role="alert">This link is not valid. Please use the link from your invitation email.</div></Shell>;

  if (done) return <Shell><div className="cr-ok" role="status"><CheckCircle2 size={28} color="#16a34a" /><strong style={{ fontSize: 18 }}>{done}</strong><span>You can close this page. HR will contact you about the next step.</span></div></Shell>;

  if (!run) {
    const blocked = m.state === "expired" || m.state === "revoked" || m.state === "submitted" || m.state === "timed_out";
    return (
      <Shell>
        <section className="cr-panel">
          <h1 style={{ margin: 0, fontSize: 24 }}>{m.title}</h1>
          <p className="cr-muted">{m.job ? `For: ${m.job} · ` : ""}{m.company}</p>
          <div className="cr-meta"><span className="cr-chip"><Clock size={12} /> {m.durationMin} minutes, strictly timed</span><span className="cr-chip">{m.questions} questions</span><span className="cr-chip">One attempt</span></div>
          {blocked ? (
            <p className="cr-err" role="alert">{m.state === "expired" ? "This link has expired. Ask HR for a new one." : m.state === "revoked" ? "This invitation was cancelled." : "This assessment is already finished."}</p>
          ) : (
            <>
              <div className="cr-row"><strong><ShieldAlert size={15} style={{ verticalAlign: "-3px" }} /> Rules</strong><span style={{ fontSize: 14, lineHeight: 1.6 }}>{m.instructions}</span></div>
              {m.state === "in_progress" && <p className="cr-muted">You already started. Confirm below to continue; the timer has kept running ({fmt(m.secondsLeft)} left).</p>}
              <label className="cr-form" style={{ display: "grid", gap: 4, fontSize: 12, fontWeight: 700 }}>Confirm your email address (or phone number if you gave no email)<input value={identity} onChange={(e) => setIdentity(e.target.value)} autoComplete="email" className="cr-form" style={{ padding: 10, border: "1px solid hsl(var(--input))", borderRadius: 10, background: "hsl(var(--background))", color: "inherit" }} /></label>
              <label className="cr-check"><input type="checkbox" checked={agree} onChange={(e) => setAgree(e.target.checked)} /> I have read the rules. I will do this assessment myself, without help from another person or AI tools.</label>
              {err && <p className="cr-err" role="alert">{err}</p>}
              <button type="button" className="cr-btn is-primary" disabled={busy || !agree || identity.trim().length < 3} onClick={start}>{busy ? <Loader2 size={15} className="animate-spin" /> : null} {m.state === "in_progress" ? "Continue" : "Start now (timer begins)"}</button>
            </>
          )}
        </section>
      </Shell>
    );
  }

  const qs = run.questions, q = qs[idx];
  const answered = (x: any) => { const v = answers[x.id]; return Array.isArray(v) ? v.length > 0 : !!(v && String(v).trim()); };
  const pick = (opt: number) => setAnswers((a: any) => {
    const cur = a[q.id] ?? [];
    const next = q.kind === "single" ? [opt] : cur.includes(opt) ? cur.filter((x: number) => x !== opt) : [...cur, opt];
    return { ...a, [q.id]: next };
  });
  const low = left <= 300;
  return (
    <div className="cr-page" onCopy={(e) => e.preventDefault()} onContextMenu={(e) => e.preventDefault()}>
      <div className="as-top">
        <div><strong>{run.title}</strong><div className="cr-muted">{run.name} · {qs.filter(answered).length}/{qs.length} answered</div></div>
        <div className={`as-timer ${low ? "is-low" : ""}`} role="timer" aria-live="off" aria-label={`Time left ${fmt(left)}`}>{fmt(left)}</div>
      </div>
      <main className="cr-wrap cr-body" style={{ maxWidth: 860 }}>
        {low && <p className="cr-err" role="alert"><AlertTriangle size={14} style={{ verticalAlign: "-2px" }} /> Less than five minutes left. Your saved answers are submitted automatically when time ends.</p>}
        <div className="as-q">
          <div className="cr-meta"><span className="cr-chip">Question {idx + 1} of {qs.length}</span><span className="cr-chip">{q.topic}</span><span className="cr-chip">{q.marks} mark{q.marks > 1 ? "s" : ""}</span>{q.kind === "multi" && <span className="cr-chip">Select ALL that apply</span>}</div>
          <div style={{ fontSize: 16, lineHeight: 1.55, whiteSpace: "pre-wrap", userSelect: "none" }}>{q.text}</div>
          {q.kind === "text" ? (
            <textarea rows={9} value={answers[q.id] ?? ""} maxLength={3000} placeholder="Write your answer here" onChange={(e) => setAnswers((a: any) => ({ ...a, [q.id]: e.target.value }))} onPaste={() => { signals.current.pastes++; }} style={{ width: "100%", padding: 12, border: "1px solid hsl(var(--input))", borderRadius: 10, background: "hsl(var(--background))", color: "inherit", font: "inherit" }} />
          ) : (
            q.options.map((o: any) => {
              const on = (answers[q.id] ?? []).includes(o.i);
              return <label key={o.i} className={`as-opt ${on ? "is-on" : ""}`}><input type={q.kind === "single" ? "radio" : "checkbox"} name={q.id} checked={on} onChange={() => pick(o.i)} /><span style={{ userSelect: "none" }}>{o.text}</span></label>;
            })
          )}
        </div>
        <div style={{ display: "flex", gap: 8, justifyContent: "space-between", flexWrap: "wrap" }}>
          <button type="button" className="cr-btn" disabled={idx === 0} onClick={() => { setIdx(idx - 1); void save(); }}>Previous</button>
          {idx < qs.length - 1
            ? <button type="button" className="cr-btn is-primary" onClick={() => { setIdx(idx + 1); void save(); }}>Next</button>
            : <button type="button" className="cr-btn is-primary" onClick={() => { const n = qs.filter((x: any) => !answered(x)).length; if (window.confirm(n ? `${n} question(s) are not answered. Submit anyway? You cannot change answers after this.` : "Submit your assessment? You cannot change answers after this.")) void submit(false); }}>Submit assessment</button>}
        </div>
        <div className="as-nav" aria-label="Questions">{qs.map((x: any, i: number) => <button key={x.id} type="button" className={`${answered(x) ? "is-done" : ""} ${i === idx ? "is-here" : ""}`} onClick={() => { setIdx(i); void save(); }} aria-label={`Question ${i + 1}${answered(x) ? ", answered" : ""}`}>{i + 1}</button>)}</div>
      </main>
    </div>
  );
}
