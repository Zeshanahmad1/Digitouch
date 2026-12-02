import { useEffect, useRef, useState } from "react";
import { useRoute } from "wouter";
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  Loader2,
  Save,
  Send,
  ShieldCheck,
} from "lucide-react";
import { apiFetch } from "@/lib/api-fetch";

type AssessmentInfo = {
  state: string;
  label: string;
  title: string;
  job: string;
  company: string;
  durationMin: number;
  questions: number;
  instructions: string;
  expiresAt: string;
  secondsLeft: number;
};

type PublicQuestion = {
  id: string;
  topic: string;
  kind: "single" | "multi" | "text";
  text: string;
  marks: number;
  options: Array<{ i: number; text: string }>;
};

type StartedAttempt = {
  state: string;
  name: string;
  title: string;
  durationMin: number;
  questions: PublicQuestion[];
  answers: Record<string, number[] | string>;
  deadline: string;
  secondsLeft: number;
  serverNow: string;
};

function formatClock(totalSeconds: number) {
  const s = Math.max(0, Math.floor(totalSeconds));
  const mins = Math.floor(s / 60);
  const secs = s % 60;
  return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
}

export default function AssessmentPage() {
  const [, params] = useRoute("/assessment/:token");
  const token = params?.token ?? "";

  const [info, setInfo] = useState<AssessmentInfo | null>(null);
  const [loadingInfo, setLoadingInfo] = useState(true);
  const [errorMsg, setErrorMsg] = useState("");

  const [identity, setIdentity] = useState("");
  const [agree, setAgree] = useState(false);
  const [starting, setStarting] = useState(false);

  const [attempt, setAttempt] = useState<StartedAttempt | null>(null);
  const [answers, setAnswers] = useState<Record<string, number[] | string>>({});
  const [secondsLeft, setSecondsLeft] = useState<number>(0);
  const [saving, setSaving] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [submittedMsg, setSubmittedMsg] = useState("");
  const [confirmSubmit, setConfirmSubmit] = useState(false);

  const focusLostRef = useRef(0);
  const pastesRef = useRef(0);

  useEffect(() => {
    if (!token) {
      setErrorMsg("Assessment link token is missing.");
      setLoadingInfo(false);
      return;
    }
    let active = true;
    setLoadingInfo(true);
    apiFetch<AssessmentInfo>(`/public/assessment/${encodeURIComponent(token)}`)
      .then((res) => {
        if (!active) return;
        setInfo(res);
        setSecondsLeft(res.secondsLeft ?? 0);
      })
      .catch((e: Error) => {
        if (active) setErrorMsg(e.message || "This assessment link is not valid.");
      })
      .finally(() => {
        if (active) setLoadingInfo(false);
      });
    return () => {
      active = false;
    };
  }, [token]);

  useEffect(() => {
    if (!attempt || submittedMsg) return;
    const onBlur = () => {
      focusLostRef.current += 1;
    };
    const onPaste = () => {
      pastesRef.current += 1;
    };
    window.addEventListener("blur", onBlur);
    window.addEventListener("paste", onPaste);
    const interval = window.setInterval(() => {
      setSecondsLeft((s) => Math.max(0, s - 1));
    }, 1000);
    return () => {
      window.removeEventListener("blur", onBlur);
      window.removeEventListener("paste", onPaste);
      window.clearInterval(interval);
    };
  }, [attempt, submittedMsg]);

  const startAssessment = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg("");
    setStarting(true);
    try {
      const res = await apiFetch<StartedAttempt>(
        `/public/assessment/${encodeURIComponent(token)}/start`,
        {
          method: "POST",
          body: JSON.stringify({ identity: identity.trim(), agree }),
        },
      );
      setAttempt(res);
      setAnswers(res.answers ?? {});
      setSecondsLeft(res.secondsLeft ?? 0);
    } catch (err: any) {
      setErrorMsg(err?.message || "Could not start the assessment.");
    } finally {
      setStarting(false);
    }
  };

  const saveDraft = async (nextAnswers = answers) => {
    if (!attempt || submittedMsg) return;
    setSaving(true);
    try {
      const res = await apiFetch<{ ok: boolean; secondsLeft: number }>(
        `/public/assessment/${encodeURIComponent(token)}/save`,
        {
          method: "POST",
          body: JSON.stringify({
            answers: nextAnswers,
            focusLost: focusLostRef.current,
            pastes: pastesRef.current,
          }),
        },
      );
      if (typeof res.secondsLeft === "number") setSecondsLeft(res.secondsLeft);
    } catch (err: any) {
      setErrorMsg(err?.message || "Could not save draft.");
    } finally {
      setSaving(false);
    }
  };

  const submitAssessment = async () => {
    setErrorMsg("");
    setSubmitting(true);
    try {
      const res = await apiFetch<{ ok: boolean; message: string }>(
        `/public/assessment/${encodeURIComponent(token)}/submit`,
        {
          method: "POST",
          body: JSON.stringify({
            answers,
            focusLost: focusLostRef.current,
            pastes: pastesRef.current,
          }),
        },
      );
      setSubmittedMsg(res.message || "Assessment submitted successfully.");
    } catch (err: any) {
      setErrorMsg(err?.message || "Could not submit assessment.");
    } finally {
      setSubmitting(false);
      setConfirmSubmit(false);
    }
  };

  const setSingle = (qId: string, optionIndex: number) => {
    setAnswers((prev) => ({ ...prev, [qId]: [optionIndex] }));
  };

  const toggleMulti = (qId: string, optionIndex: number) => {
    setAnswers((prev) => {
      const cur = Array.isArray(prev[qId]) ? (prev[qId] as number[]) : [];
      const next = cur.includes(optionIndex)
        ? cur.filter((x) => x !== optionIndex)
        : [...cur, optionIndex];
      return { ...prev, [qId]: next };
    });
  };

  if (loadingInfo) {
    return (
      <div className="flex min-h-[100dvh] items-center justify-center bg-background p-6">
        <div className="flex items-center gap-2 text-sm font-bold text-muted-foreground">
          <Loader2 size={18} className="animate-spin text-primary" /> Loading candidate assessment…
        </div>
      </div>
    );
  }

  if (submittedMsg) {
    return (
      <div className="flex min-h-[100dvh] items-center justify-center bg-background p-6">
        <div className="w-full max-w-lg rounded-2xl border border-emerald-500/40 bg-card p-8 text-center">
          <CheckCircle2 size={40} className="mx-auto mb-3 text-emerald-600 dark:text-emerald-400" />
          <h1 className="text-xl font-extrabold">Assessment Submitted</h1>
          <p className="mt-2 text-sm text-muted-foreground">{submittedMsg}</p>
        </div>
      </div>
    );
  }

  if (!info && errorMsg) {
    return (
      <div className="flex min-h-[100dvh] items-center justify-center bg-background p-6">
        <div className="w-full max-w-md rounded-2xl border border-destructive/40 bg-card p-8 text-center">
          <AlertTriangle size={36} className="mx-auto mb-3 text-destructive" />
          <h1 className="text-lg font-extrabold">Assessment Unavailable</h1>
          <p className="mt-2 text-xs text-muted-foreground">{errorMsg}</p>
        </div>
      </div>
    );
  }

  if (!attempt && info) {
    const blocked = ["submitted", "timed_out", "expired", "revoked", "graded"].includes(info.state);
    return (
      <div className="flex min-h-[100dvh] items-center justify-center bg-background p-6">
        <div className="w-full max-w-xl rounded-2xl border border-border bg-card p-6 shadow-sm space-y-5">
          <div>
            <p className="font-mono text-[10px] font-bold uppercase tracking-widest text-primary">
              {info.company || "Candidate Assessment"}
            </p>
            <h1 className="mt-1 text-2xl font-extrabold">{info.title}</h1>
            {info.job && <p className="mt-1 text-xs font-bold text-muted-foreground">Role: {info.job}</p>}
          </div>

          <div className="grid grid-cols-3 gap-2.5 text-center">
            <div className="rounded-lg border border-border bg-background p-3">
              <div className="text-[10px] font-bold uppercase text-muted-foreground">Duration</div>
              <div className="mt-1 text-sm font-extrabold">{info.durationMin} min</div>
            </div>
            <div className="rounded-lg border border-border bg-background p-3">
              <div className="text-[10px] font-bold uppercase text-muted-foreground">Questions</div>
              <div className="mt-1 text-sm font-extrabold">{info.questions}</div>
            </div>
            <div className="rounded-lg border border-border bg-background p-3">
              <div className="text-[10px] font-bold uppercase text-muted-foreground">Status</div>
              <div className="mt-1 text-sm font-extrabold">{info.label}</div>
            </div>
          </div>

          {info.instructions && (
            <div className="rounded-lg border border-border bg-muted/40 p-3.5 text-xs leading-relaxed">
              {info.instructions}
            </div>
          )}

          {errorMsg && (
            <div role="alert" className="rounded-lg border border-destructive/40 bg-destructive/10 px-3 py-2 text-xs font-bold text-destructive">
              {errorMsg}
            </div>
          )}

          {blocked ? (
            <div className="rounded-lg border border-amber-500/40 bg-amber-500/10 px-4 py-3 text-xs font-bold text-amber-700 dark:text-amber-300">
              Current state: {info.label}. You cannot restart this assessment link.
            </div>
          ) : (
            <form onSubmit={startAssessment} className="space-y-4 border-t border-border pt-4">
              <label className="block text-xs font-bold">
                Verify your email address or phone number on file
                <input
                  required
                  value={identity}
                  onChange={(e) => setIdentity(e.target.value)}
                  placeholder="candidate@example.com"
                  className="mt-1 w-full rounded-lg border border-input bg-background px-3 py-2.5 text-sm font-normal outline-none focus:border-primary"
                />
              </label>

              <label className="flex items-start gap-2.5 text-xs">
                <input
                  type="checkbox"
                  checked={agree}
                  onChange={(e) => setAgree(e.target.checked)}
                  className="mt-0.5"
                />
                <span>
                  I confirm I am ready to start. The timer runs continuously on the server once started.
                </span>
              </label>

              <button
                type="submit"
                disabled={starting || !identity.trim() || !agree}
                className="inline-flex w-full items-center justify-center gap-2 rounded-lg bg-primary px-4 py-3 text-sm font-extrabold text-primary-foreground disabled:opacity-50"
              >
                {starting ? <Loader2 size={15} className="animate-spin" /> : <ShieldCheck size={15} />}
                Start Assessment
              </button>
            </form>
          )}
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-[100dvh] bg-background">
      <header className="sticky top-0 z-20 border-b border-border bg-card/95 px-4 py-3 backdrop-blur">
        <div className="mx-auto flex max-w-4xl flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-sm font-extrabold">{attempt?.title}</h1>
            <p className="text-[11px] text-muted-foreground">Candidate: {attempt?.name}</p>
          </div>
          <div className="flex items-center gap-2.5">
            <span
              className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 font-mono text-xs font-extrabold ${
                secondsLeft <= 120
                  ? "border-destructive/50 bg-destructive/10 text-destructive"
                  : "border-border bg-background"
              }`}
            >
              <Clock size={13} /> {formatClock(secondsLeft)}
            </span>
            <button
              type="button"
              disabled={saving}
              onClick={() => void saveDraft()}
              className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-background px-3 py-1.5 text-xs font-bold hover:bg-muted disabled:opacity-50"
            >
              {saving ? <Loader2 size={13} className="animate-spin" /> : <Save size={13} />}
              Save Progress
            </button>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-4xl space-y-4 p-4 sm:p-6">
        {errorMsg && (
          <div role="alert" className="rounded-lg border border-destructive/40 bg-destructive/10 px-4 py-2.5 text-xs font-bold text-destructive">
            {errorMsg}
          </div>
        )}

        {(attempt?.questions ?? []).map((q, idx) => (
          <section key={q.id} className="rounded-xl border border-border bg-card p-5 space-y-3">
            <div className="flex items-center justify-between gap-2 text-[11px] text-muted-foreground">
              <span className="font-mono font-bold uppercase text-primary">
                Question {idx + 1} · {q.topic}
              </span>
              <span className="font-mono">{q.marks} mark{q.marks === 1 ? "" : "s"}</span>
            </div>
            <p className="text-sm font-bold leading-relaxed">{q.text}</p>

            {q.kind === "text" ? (
              <textarea
                rows={4}
                value={typeof answers[q.id] === "string" ? (answers[q.id] as string) : ""}
                onChange={(e) => setAnswers((prev) => ({ ...prev, [q.id]: e.target.value }))}
                placeholder="Write your answer here…"
                className="w-full rounded-lg border border-input bg-background p-3 text-xs outline-none focus:border-primary"
              />
            ) : (
              <div className="space-y-2">
                {q.options.map((opt) => {
                  const chosen = Array.isArray(answers[q.id]) && (answers[q.id] as number[]).includes(opt.i);
                  return (
                    <label
                      key={opt.i}
                      className={`flex cursor-pointer items-center gap-3 rounded-lg border px-3.5 py-2.5 text-xs transition-colors ${
                        chosen ? "border-primary bg-primary/10 font-bold" : "border-border bg-background hover:bg-muted/40"
                      }`}
                    >
                      <input
                        type={q.kind === "single" ? "radio" : "checkbox"}
                        name={q.id}
                        checked={chosen}
                        onChange={() =>
                          q.kind === "single" ? setSingle(q.id, opt.i) : toggleMulti(q.id, opt.i)
                        }
                      />
                      <span>{opt.text}</span>
                    </label>
                  );
                })}
              </div>
            )}
          </section>
        ))}

        <div className="flex flex-wrap items-center justify-end gap-2 border-t border-border pt-4">
          {confirmSubmit ? (
            <>
              <span className="text-xs font-bold text-muted-foreground">Submit final answers now?</span>
              <button
                type="button"
                onClick={() => setConfirmSubmit(false)}
                className="rounded-lg border border-border px-3 py-2 text-xs font-bold"
              >
                Review
              </button>
              <button
                type="button"
                disabled={submitting}
                onClick={() => void submitAssessment()}
                className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-5 py-2 text-xs font-extrabold text-white"
              >
                {submitting ? <Loader2 size={13} className="animate-spin" /> : <Send size={13} />}
                Confirm Submit
              </button>
            </>
          ) : (
            <button
              type="button"
              onClick={() => setConfirmSubmit(true)}
              className="inline-flex items-center gap-1.5 rounded-lg bg-primary px-5 py-2.5 text-xs font-extrabold text-primary-foreground"
            >
              <Send size={13} /> Finish &amp; Submit Assessment
            </button>
          )}
        </div>
      </main>
    </div>
  );
}
