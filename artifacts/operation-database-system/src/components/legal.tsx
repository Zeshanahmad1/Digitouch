// @ts-nocheck -- Clerk user metadata is loosely typed here
import { useState } from "react";
import { useClerk, useUser } from "@clerk/react";

/** Single place for ownership text. Change the name/year/version here only. */
export const OWNER_NAME = "Zeshan-Lab";
export const COPYRIGHT_YEAR = 2026;
/** Bump this when the Terms change: every user will be asked to accept again. */
export const TERMS_VERSION = "2026-10-20";

const SECTIONS: Array<[string, string]> = [
  [
    "1. Ownership",
    `This software, its design, source code, database structure, workflows and branding are the exclusive property of ${OWNER_NAME}. All rights are reserved. Nothing in these terms transfers any ownership or licence beyond the right to use the app as authorised.`,
  ],
  [
    "2. Authorised use",
    "Access is given only to authorised users for operational work. You must not share your login, copy, resell, reverse-engineer or redistribute the app, its data or its screens, and you must not attempt to access areas you have not been given.",
  ],
  [
    "3. Confidentiality",
    "Tickets, customer details, network information and all other data in the app are confidential. Use them only for your assigned duties and do not export or disclose them outside the organisation without permission.",
  ],
  [
    "4. Monitoring and audit",
    "Sign-ins, actions and changes may be logged for security, audit and quality purposes. By using the app you agree to this logging.",
  ],
  [
    "5. Privacy",
    "Your name, email, role and activity are stored to run the workspace and are not sold. Your account is managed by our sign-in provider.",
  ],
  [
    "6. Acceptance",
    "By signing in, creating an account or ticking the box on the acceptance screen, you confirm that you have read and agree to these terms. Misuse may lead to account suspension.",
  ],
];

function TermsBody() {
  return (
    <div className="space-y-3 text-xs leading-5">
      {SECTIONS.map(([title, text]) => (
        <section key={title}>
          <h3 className="font-extrabold">{title}</h3>
          <p className="text-muted-foreground">{text}</p>
        </section>
      ))}
      <p className="text-[11px] text-muted-foreground">Version {TERMS_VERSION}</p>
    </div>
  );
}

/** Read-only Terms viewer (used by the footer links). */
function TermsViewer({ onClose }: { onClose: () => void }) {
  return (
    <div className="fixed inset-0 z-[200] flex items-center justify-center bg-black/60 p-4" role="dialog" aria-modal="true" aria-label="Terms, Policy and Rules">
      <div className="flex max-h-[85vh] w-full max-w-lg flex-col rounded-xl border border-border bg-card p-5 text-card-foreground shadow-xl">
        <h2 className="text-sm font-extrabold">Terms, Policy &amp; Rules</h2>
        <div className="mt-3 overflow-y-auto pr-1">
          <TermsBody />
        </div>
        <button type="button" onClick={onClose} className="mt-4 self-end rounded-md bg-primary px-4 py-2 text-xs font-extrabold text-primary-foreground hover:brightness-110">
          Close
        </button>
      </div>
    </div>
  );
}

/** "© 2026 Zeshan-Lab. All rights reserved. · Developed by Zeshan-Lab · Terms & Privacy" */
export function LegalNotice({ className = "" }: { className?: string }) {
  const [open, setOpen] = useState(false);
  return (
    <span className={className}>
      © {COPYRIGHT_YEAR} {OWNER_NAME}. All rights reserved. · Developed by {OWNER_NAME} ·{" "}
      <button type="button" onClick={() => setOpen(true)} className="underline underline-offset-2 hover:opacity-80">
        Terms &amp; Privacy
      </button>
      {open ? <TermsViewer onClose={() => setOpen(false)} /> : null}
    </span>
  );
}

/**
 * Blocks the app after sign-in until THIS user accepts the current Terms.
 * The acceptance (version + time) is saved on the user's own account (Clerk unsafeMetadata),
 * so it is per person and follows them to any browser or device.
 */
export function TermsGate() {
  const { user, isLoaded } = useUser();
  const { signOut } = useClerk();
  const [checked, setChecked] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  if (!isLoaded || !user) return null;
  const accepted = user.unsafeMetadata?.termsAccepted;
  if (accepted?.version === TERMS_VERSION) return null;

  const accept = async () => {
    setBusy(true);
    setError("");
    try {
      await user.update({
        unsafeMetadata: {
          ...(user.unsafeMetadata ?? {}),
          termsAccepted: { version: TERMS_VERSION, at: new Date().toISOString() },
        },
      });
      await user.reload?.();
    } catch (err) {
      setError(err instanceof Error && err.message ? err.message : "Could not save your acceptance. Please try again.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[300] flex items-center justify-center bg-black/70 p-4" role="dialog" aria-modal="true" aria-label="Accept Terms, Policy and Rules">
      <div className="flex max-h-[90vh] w-full max-w-lg flex-col rounded-xl border border-border bg-card p-5 text-card-foreground shadow-xl">
        <h2 className="text-sm font-extrabold">Terms, Policy &amp; Rules</h2>
        <p className="mt-1 text-xs text-muted-foreground">Please read and accept to continue to the workspace.</p>
        <div className="mt-3 overflow-y-auto rounded-lg border border-border bg-muted/30 p-3">
          <TermsBody />
        </div>
        <label className="mt-4 flex cursor-pointer items-start gap-2 text-xs font-bold">
          <input type="checkbox" className="mt-0.5" checked={checked} onChange={(e) => setChecked(e.target.checked)} />
          <span>I have read and agree to the Terms, Policy and Rules. I understand this app is the property of {OWNER_NAME}.</span>
        </label>
        {error ? <p className="mt-2 text-xs text-red-500">{error}</p> : null}
        <div className="mt-4 flex justify-end gap-2">
          <button type="button" onClick={() => void signOut()} className="rounded-md border border-border px-4 py-2 text-xs font-extrabold hover:bg-muted">
            Decline &amp; sign out
          </button>
          <button
            type="button"
            disabled={!checked || busy}
            onClick={() => void accept()}
            className="rounded-md bg-primary px-4 py-2 text-xs font-extrabold text-primary-foreground hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {busy ? "Saving…" : "Accept & continue"}
          </button>
        </div>
      </div>
    </div>
  );
}
