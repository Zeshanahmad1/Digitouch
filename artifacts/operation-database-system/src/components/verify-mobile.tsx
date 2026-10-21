import { useState } from "react";
import { useUser } from "@clerk/react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { CheckCircle2, Loader2, Smartphone } from "lucide-react";
import { ApiError, apiFetch } from "@/lib/api-fetch";
import { normalizePhone } from "@/lib/phone";

interface Status {
  phone: string;
  verified: boolean;
  verifiedAt: string | null;
}

type ClerkPhone = {
  id: string;
  phoneNumber: string;
  verification?: { status?: string | null } | null;
  prepareVerification: () => Promise<unknown>;
  attemptVerification: (p: { code: string }) => Promise<{ verification?: { status?: string | null } | null }>;
};

const clerkMessage = (e: unknown, fallback: string): string => {
  const first = (e as { errors?: { longMessage?: string; message?: string }[] } | null)?.errors?.[0];
  return first?.longMessage || first?.message || (e instanceof ApiError ? e.message : (e as Error | null)?.message) || fallback;
};

/**
 * Mobile number verification. Clerk sends and checks the SMS code; this card then asks the server to link the number that
 * Clerk reports as verified (the browser is never trusted to claim it). Once verified, the number can be used for direct sign-in
 * wherever phone sign-in is switched on in the Auth pane.
 */
export function MobileVerification() {
  const { user, isLoaded } = useUser();
  const qc = useQueryClient();
  const status = useQuery({ queryKey: ["verify-mobile"], queryFn: () => apiFetch<Status>("/auth/verify-mobile") });
  const [phone, setPhone] = useState("");
  const [code, setCode] = useState("");
  const [pending, setPending] = useState<ClerkPhone | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const verifiedAtClerk = ((user?.phoneNumbers ?? []) as unknown as ClerkPhone[]).filter((p) => p.verification?.status === "verified");

  async function link(number?: string) {
    const r = await apiFetch<Status>("/auth/verify-mobile", { method: "POST", body: JSON.stringify(number ? { phone: number } : {}) });
    qc.setQueryData(["verify-mobile"], r);
    setPending(null);
    setCode("");
    setPhone("");
  }

  async function run(job: () => Promise<void>) {
    setBusy(true);
    setError("");
    try {
      await job();
    } catch (e) {
      setError(clerkMessage(e, "Something went wrong. Please try again."));
    } finally {
      setBusy(false);
    }
  }

  const sendCode = () =>
    run(async () => {
      const e164 = normalizePhone(phone);
      if (!e164 || !user) throw new Error("Enter the number with its country code, for example +92 300 1234567.");
      const existing = ((user.phoneNumbers ?? []) as unknown as ClerkPhone[]).find((p) => p.phoneNumber === e164);
      const target = existing ?? ((await user.createPhoneNumber({ phoneNumber: e164 })) as unknown as ClerkPhone);
      await target.prepareVerification();
      setPending(target);
    });

  const confirm = () =>
    run(async () => {
      if (!pending) return;
      const done = await pending.attemptVerification({ code: code.trim() });
      if (done.verification?.status !== "verified") throw new Error("That code is not correct. Check the SMS and try again.");
      await link(pending.phoneNumber);
    });

  return (
    <div className="mt-5 rounded-2xl border border-border bg-background p-4" aria-label="Mobile number verification">
      <div className="flex items-start gap-3">
        <Smartphone size={18} className="mt-0.5 text-primary" aria-hidden="true" />
        <div className="min-w-0 flex-1">
          <p className="text-sm font-extrabold">Mobile number</p>
          {status.data?.verified ? (
            <p className="mt-1 flex items-center gap-1.5 text-xs text-emerald-600">
              <CheckCircle2 size={14} aria-hidden="true" /> {status.data.phone} is verified
              {status.data.verifiedAt ? ` (${new Date(status.data.verifiedAt).toLocaleDateString()})` : ""}. You can use it for direct sign-in.
            </p>
          ) : (
            <p className="mt-1 text-xs text-muted-foreground">Verify your mobile number by SMS to use it for direct, secure sign-in.</p>
          )}

          {!status.data?.verified && isLoaded && (
            <div className="mt-3 grid gap-3">
              {verifiedAtClerk.length > 0 && !pending && (
                <div className="flex flex-wrap items-center gap-2">
                  {verifiedAtClerk.map((p) => (
                    <button key={p.id} type="button" disabled={busy} onClick={() => void run(() => link(p.phoneNumber))} className="rounded-lg bg-primary px-3 py-2 text-xs font-bold text-primary-foreground disabled:opacity-50">
                      Link {p.phoneNumber}
                    </button>
                  ))}
                </div>
              )}
              {!pending ? (
                <form className="flex flex-wrap gap-2" onSubmit={(e) => { e.preventDefault(); void sendCode(); }}>
                  <input aria-label="Mobile number with country code" inputMode="tel" autoComplete="tel" placeholder="+92 300 1234567" value={phone} onChange={(e) => setPhone(e.target.value)} className="min-w-[200px] flex-1 rounded-lg border border-input bg-background px-3 py-2 text-sm outline-none focus:border-primary" />
                  <button type="submit" disabled={busy || !phone.trim()} className="inline-flex items-center gap-1.5 rounded-lg bg-primary px-3 py-2 text-xs font-bold text-primary-foreground disabled:opacity-50">
                    {busy && <Loader2 size={13} className="animate-spin" aria-hidden="true" />} Send code
                  </button>
                </form>
              ) : (
                <form className="flex flex-wrap gap-2" onSubmit={(e) => { e.preventDefault(); void confirm(); }}>
                  <input aria-label="SMS verification code" inputMode="numeric" autoComplete="one-time-code" placeholder="6-digit code" value={code} onChange={(e) => setCode(e.target.value)} className="w-40 rounded-lg border border-input bg-background px-3 py-2 text-sm tracking-widest outline-none focus:border-primary" />
                  <button type="submit" disabled={busy || code.trim().length < 4} className="inline-flex items-center gap-1.5 rounded-lg bg-primary px-3 py-2 text-xs font-bold text-primary-foreground disabled:opacity-50">
                    {busy && <Loader2 size={13} className="animate-spin" aria-hidden="true" />} Verify
                  </button>
                  <button type="button" className="rounded-lg border border-border px-3 py-2 text-xs font-bold" onClick={() => { setPending(null); setCode(""); setError(""); }}>
                    Use another number
                  </button>
                </form>
              )}
              {error && (
                <p role="alert" className="text-xs text-red-600">
                  {error}
                </p>
              )}
              <p className="text-[11px] text-muted-foreground">If sending the code fails with a message about the phone number not being allowed, switch on "Phone number" under sign-in options in the Auth pane first.</p>
            </div>
          )}
          {status.data?.verified && (
            <button type="button" className="mt-2 text-xs font-bold text-muted-foreground underline" onClick={() => void apiFetch<Status>("/auth/verify-mobile", { method: "DELETE" }).then((r) => qc.setQueryData(["verify-mobile"], r))}>
              Unlink this number
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
