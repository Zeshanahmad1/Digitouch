// @ts-nocheck -- small self-contained shell helpers
import { useEffect, useState } from "react";

const overlay = "fixed inset-0 z-[110] flex items-center justify-center bg-black/50 p-4";
const card = "w-full max-w-md rounded-xl border border-border bg-card p-5 shadow-2xl";
const btn = "rounded-md border border-border px-3 py-2 text-xs font-extrabold hover:bg-muted";
const btnPrimary = "rounded-md bg-primary px-3 py-2 text-xs font-extrabold text-primary-foreground hover:opacity-90";

/** Press "?" (outside text fields) to see the keyboard shortcuts. */
export function ShortcutsHelp() {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      const typing = target && (target.tagName === "INPUT" || target.tagName === "TEXTAREA" || target.tagName === "SELECT" || target.isContentEditable);
      if (event.key === "Escape") setOpen(false);
      else if (event.key === "?" && !typing && !event.ctrlKey && !event.metaKey) { event.preventDefault(); setOpen((value) => !value); }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
  if (!open) return null;
  const rows = [
    ["Ctrl / ⌘ + K", "Jump to any page"],
    ["?", "Show this list"],
    ["Esc", "Close dialogs and menus"],
    ["Ctrl / ⌘ + Enter", "Translate (in Translator)"],
    ["+ (top bar)", "Quick actions on any screen"],
  ];
  return (
    <div role="dialog" aria-modal="true" aria-label="Keyboard shortcuts" className={overlay} onMouseDown={(e) => { if (e.target === e.currentTarget) setOpen(false); }}>
      <div className={card}>
        <h2 className="mb-3 text-sm font-extrabold">Keyboard shortcuts</h2>
        <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-2 text-xs">
          {rows.map(([keys, what]) => (<><dt key={keys} className="font-mono font-bold">{keys}</dt><dd key={what}>{what}</dd></>))}
        </dl>
        <div className="mt-4 text-right"><button type="button" className={btn} onClick={() => setOpen(false)}>Close</button></div>
      </div>
    </div>
  );
}

const STEPS = [
  ["Welcome", "This is your operations workspace. A quick 4-step tour; you can skip it any time."],
  ["Find things fast", "Press Ctrl/⌘ + K to jump to any page, or tap the + button in the top bar. Press ? for all shortcuts."],
  ["Work with your team", "Team chat for messages and groups, the Notice board for announcements (acknowledge them), and Meetings for scheduling."],
  ["Your profile", "Open your profile from the top bar to update your photo and details. That is all. Welcome aboard."],
];

/** One-time tour for each person on this device. */
export function OnboardingTour({ userId }: { userId?: string | null }) {
  const key = userId ? `ops-tour-done-${userId}` : "";
  const [step, setStep] = useState(0);
  const [open, setOpen] = useState(false);
  useEffect(() => {
    if (!key) return;
    try { setOpen(localStorage.getItem(key) !== "1"); } catch { setOpen(false); }
  }, [key]);
  const finish = () => { setOpen(false); try { localStorage.setItem(key, "1"); } catch { /* storage unavailable */ } };
  if (!open) return null;
  const last = step === STEPS.length - 1;
  return (
    <div role="dialog" aria-modal="true" aria-label="Welcome tour" className={overlay}>
      <div className={card}>
        <p className="mb-1 text-[10px] font-bold uppercase tracking-[.16em] text-muted-foreground">Step {step + 1} of {STEPS.length}</p>
        <h2 className="mb-2 text-base font-extrabold">{STEPS[step][0]}</h2>
        <p className="text-sm text-muted-foreground">{STEPS[step][1]}</p>
        <div className="mt-5 flex items-center justify-between">
          <button type="button" className={btn} onClick={finish}>Skip</button>
          <div className="flex gap-2">
            {step > 0 && <button type="button" className={btn} onClick={() => setStep((s) => s - 1)}>Back</button>}
            <button type="button" className={btnPrimary} onClick={() => (last ? finish() : setStep((s) => s + 1))}>{last ? "Done" : "Next"}</button>
          </div>
        </div>
      </div>
    </div>
  );
}

/** Shown while a screen's code loads, so the layout never blinks. */
export function PageSkeleton() {
  return (
    <div role="status" aria-label="Loading page" className="grid gap-4 animate-pulse">
      <div className="h-8 w-1/3 rounded-lg bg-muted" />
      <div className="grid gap-3 sm:grid-cols-3"><div className="h-24 rounded-xl bg-muted" /><div className="h-24 rounded-xl bg-muted" /><div className="h-24 rounded-xl bg-muted" /></div>
      <div className="h-64 rounded-xl bg-muted" />
    </div>
  );
}

/** A short fade/slide when the page changes; switched off for people who prefer reduced motion. */
export function PageTransitionStyles() {
  return (
    <style>{`@keyframes ops-page-enter{from{opacity:0;transform:translateY(4px)}to{opacity:1;transform:none}}.ops-page-enter{animation:ops-page-enter .18s ease-out}@media (prefers-reduced-motion:reduce){.ops-page-enter{animation:none}}`}</style>
  );
}
