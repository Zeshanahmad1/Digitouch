import React, { createContext, useContext, useEffect, useState } from "react";
import { Link, useLocation } from "wouter";

export type LocalAccount = {
  id: string;
  name: string;
  email: string;
};

const ACCOUNTS_KEY = "dt_local_accounts_v1";
const UID_KEY = "dt_local_uid";
const META_PREFIX = "dt_clerk_meta_";
const AVATAR_PREFIX = "dt_local_avatar_";

function readAvatar(userId: string): string {
  try {
    return localStorage.getItem(`${AVATAR_PREFIX}${userId}`) || "";
  } catch {
    return "";
  }
}

function writeAvatar(userId: string, url: string | null) {
  try {
    if (!url) localStorage.removeItem(`${AVATAR_PREFIX}${userId}`);
    else localStorage.setItem(`${AVATAR_PREFIX}${userId}`, url);
  } catch {
    /* ignore */
  }
}

function readAccounts(): LocalAccount[] {
  try {
    const raw = localStorage.getItem(ACCOUNTS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed)
      ? parsed.filter((a): a is LocalAccount => Boolean(a && typeof a.id === "string" && typeof a.email === "string"))
      : [];
  } catch {
    return [];
  }
}

function writeAccounts(list: LocalAccount[]) {
  try {
    localStorage.setItem(ACCOUNTS_KEY, JSON.stringify(list));
  } catch {
    /* ignore */
  }
}

function readMeta(userId: string): Record<string, unknown> {
  try {
    const raw = localStorage.getItem(`${META_PREFIX}${userId}`);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === "object" ? (parsed as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

function writeMeta(userId: string, meta: Record<string, unknown>) {
  try {
    localStorage.setItem(`${META_PREFIX}${userId}`, JSON.stringify(meta));
  } catch {
    /* ignore */
  }
}

function syncBackendSession(account: LocalAccount | null) {
  return fetch("/api/local-auth/switch", {
    method: "POST",
    credentials: "include",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(
      account
        ? { userId: account.id, name: account.name, email: account.email }
        : { userId: "signed_out" },
    ),
  }).catch(() => undefined);
}

type AuthCtx = {
  userId: string | null;
  accounts: LocalAccount[];
  tick: number;
  bump: () => void;
  signInAccount: (account: LocalAccount) => Promise<void>;
  signOutSession: () => Promise<void>;
};

const Ctx = createContext<AuthCtx>({
  userId: null,
  accounts: [],
  tick: 0,
  bump: () => {},
  signInAccount: async () => {},
  signOutSession: async () => {},
});

export const shadcn = {};

export function publishableKeyFromHost(_host: string, envKey?: string) {
  return envKey || "local-workspace-mode";
}

export function ClerkProvider({ children }: { children: React.ReactNode; [k: string]: unknown }) {
  const [accounts, setAccounts] = useState<LocalAccount[]>(() => readAccounts());
  const [userId, setUserId] = useState<string | null>(() => {
    try {
      const saved = localStorage.getItem(UID_KEY);
      if (!saved || saved === "signed_out") return null;
      const known = readAccounts();
      return known.some((a) => a.id === saved) ? saved : null;
    } catch {
      return null;
    }
  });
  const [tick, setTick] = useState(0);
  const bump = () => setTick((n) => n + 1);

  useEffect(() => {
    const active = userId ? accounts.find((a) => a.id === userId) ?? null : null;
    void syncBackendSession(active);
  }, [userId, accounts]);

  const signInAccount = async (account: LocalAccount) => {
    const normalizedEmail = account.email.trim().toLowerCase();
    const cleanName = account.name.trim() || normalizedEmail.split("@")[0] || "Operator";
    const existing = readAccounts().find((a) => a.email.trim().toLowerCase() === normalizedEmail);
    const finalAcc: LocalAccount = existing
      ? { ...existing, name: account.name.trim() ? cleanName : existing.name }
      : { id: account.id, name: cleanName, email: normalizedEmail };
    const nextList = existing
      ? readAccounts().map((a) => (a.id === finalAcc.id ? finalAcc : a))
      : [...readAccounts(), finalAcc];
    writeAccounts(nextList);
    setAccounts(nextList);
    try {
      localStorage.setItem(UID_KEY, finalAcc.id);
    } catch {
      /* ignore */
    }
    await syncBackendSession(finalAcc);
    setUserId(finalAcc.id);
    bump();
  };

  const signOutSession = async () => {
    try {
      localStorage.setItem(UID_KEY, "signed_out");
    } catch {
      /* ignore */
    }
    await syncBackendSession(null);
    setUserId(null);
    bump();
  };

  return (
    <Ctx.Provider value={{ userId, accounts, tick, bump, signInAccount, signOutSession }}>
      {children}
    </Ctx.Provider>
  );
}

export function useAuth() {
  const { userId } = useContext(Ctx);
  return {
    isLoaded: true,
    isSignedIn: Boolean(userId),
    userId,
    sessionId: userId ? `local_sess_${userId}` : null,
    getToken: async () => (userId ? `local_${userId}` : null),
  };
}

export function useReverification<T extends (...args: never[]) => unknown>(fn: T): T {
  return fn;
}

export function useUser() {
  const { userId, accounts, bump } = useContext(Ctx);
  const p = userId ? accounts.find((x) => x.id === userId) ?? null : null;
  const meta = p ? readMeta(p.id) : {};
  const avatar = p ? readAvatar(p.id) : "";
  const parts = p ? p.name.trim().split(/\s+/).filter(Boolean) : [];

  return {
    isLoaded: true,
    isSignedIn: Boolean(p),
    user: p
      ? {
          id: p.id,
          fullName: p.name,
          firstName: parts[0] ?? p.name,
          lastName: parts.slice(1).join(" "),
          primaryEmailAddress: { emailAddress: p.email },
          emailAddresses: [{ emailAddress: p.email }],
          phoneNumbers: [] as unknown[],
          hasImage: Boolean(avatar),
          imageUrl: avatar,
          twoFactorEnabled: false,
          totpEnabled: false,
          backupCodeEnabled: false,
          unsafeMetadata: meta,
          getSessions: async () => [
            {
              id: `local_sess_${p.id}`,
              status: "active",
              lastActiveAt: new Date(),
              latestActivity: { browserName: "Browser Session", deviceType: "Desktop", ipAddress: "127.0.0.1" },
              revoke: async () => undefined,
            },
          ],
          setProfileImage: async (opts?: { file?: File | Blob | string | null }) => {
            const file = opts?.file;
            if (!file) {
              writeAvatar(p.id, null);
              bump();
              return undefined;
            }
            if (typeof file === "string") {
              writeAvatar(p.id, file);
              bump();
              return undefined;
            }
            const url = await new Promise<string>((resolve, reject) => {
              const r = new FileReader();
              r.onerror = () => reject(new Error("Could not read avatar file."));
              r.onload = () => resolve(String(r.result || ""));
              r.readAsDataURL(file);
            });
            writeAvatar(p.id, url);
            bump();
            return undefined;
          },
          reload: async () => {
            bump();
          },
          update: async (patch: { firstName?: string; lastName?: string; unsafeMetadata?: Record<string, unknown> }) => {
            if (patch?.unsafeMetadata) {
              writeMeta(p.id, patch.unsafeMetadata);
            }
            if (patch?.firstName !== undefined || patch?.lastName !== undefined) {
              const nextName = [patch.firstName ?? parts[0] ?? "", patch.lastName ?? parts.slice(1).join(" ")]
                .filter(Boolean)
                .join(" ")
                .trim();
              if (nextName) {
                const updated = readAccounts().map((a) => (a.id === p.id ? { ...a, name: nextName } : a));
                writeAccounts(updated);
              }
            }
            bump();
          },
          createPhoneNumber: async ({ phoneNumber }: { phoneNumber: string }) => ({
            id: "local_phone_1",
            phoneNumber,
            verification: { status: "verified" },
            prepareVerification: async () => undefined,
            attemptVerification: async () => ({ verification: { status: "verified" } }),
          }),
          createTOTP: async () => ({
            secret: "LOCALWORKSPACE2FA",
            uri: `otpauth://totp/Workspace:${encodeURIComponent(p.email)}?secret=LOCALWORKSPACE2FA`,
            verified: false,
            backupCodes: [] as string[],
          }),
          verifyTOTP: async () => ({ verified: true }),
          disableTOTP: async () => undefined,
          createBackupCode: async () => ({ codes: [] as string[] }),
        }
      : null,
  };
}

export function useClerk() {
  const { signOutSession } = useContext(Ctx);
  const [, setLocation] = useLocation();
  return {
    signOut: async ({ redirectUrl }: { redirectUrl?: string } = {}) => {
      await signOutSession();
      if (redirectUrl) setLocation("/");
    },
    openUserProfile: () => setLocation("/profile"),
    session: { id: "local_session" },
  };
}

function LocalAuthCard({ mode }: { mode: "sign-in" | "sign-up" }) {
  const { accounts, signInAccount } = useContext(Ctx);
  const [, setLocation] = useLocation();
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanEmail = email.trim().toLowerCase();
    const cleanName = name.trim();
    if (!cleanEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      setError("Enter a valid email address.");
      return;
    }
    if (mode === "sign-up" && !cleanName) {
      setError("Enter your full name.");
      return;
    }
    setBusy(true);
    setError("");
    try {
      const id = `usr_${cleanEmail.replace(/[^a-z0-9]/g, "_")}`;
      await signInAccount({
        id,
        name: cleanName || cleanEmail.split("@")[0],
        email: cleanEmail,
      });
      setLocation("/");
    } finally {
      setBusy(false);
    }
  };

  const quickEnter = async (acc: LocalAccount) => {
    setBusy(true);
    try {
      await signInAccount(acc);
      setLocation("/");
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="dt-auth-local" aria-labelledby="dt-auth-local-title">
      <p className="dt-auth-local-kicker">Operations Workspace</p>
      <h1 id="dt-auth-local-title" className="dt-auth-local-title">
        {mode === "sign-in" ? "Sign in" : "Create account"}
      </h1>
      <p className="dt-auth-local-sub">
        {accounts.length === 0
          ? "First sign-in becomes Cloud Administrator (one time). Subsequent sign-ins start as NOC Agent L1 Junior."
          : "New sign-ins start as NOC Agent L1 Junior and can be promoted or demoted by the Cloud Administrator."}
      </p>

      <form onSubmit={(e) => void submit(e)} className="dt-auth-local-form">
        <div className="dt-auth-local-field">
          <label htmlFor="dt-auth-name" className="dt-auth-local-label">
            Full name {mode === "sign-up" ? "*" : "(optional if returning)"}
          </label>
          <input
            id="dt-auth-name"
            type="text"
            autoComplete="name"
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="Your full name"
            className="dt-auth-local-input is-name"
          />
        </div>
        <div className="dt-auth-local-field">
          <label htmlFor="dt-auth-email" className="dt-auth-local-label">
            Work email *
          </label>
          <input
            id="dt-auth-email"
            type="email"
            autoComplete="email"
            required
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="name@company.com"
            className="dt-auth-local-input is-email"
          />
        </div>
        {error ? <p className="dt-auth-local-err" role="alert">{error}</p> : null}
        <button type="submit" disabled={busy} className="dt-auth-local-submit">
          {busy ? "Signing in..." : mode === "sign-in" ? "Sign in" : "Create account & sign in"}
        </button>
      </form>

      {accounts.length > 0 && (
        <div className="dt-auth-local-saved">
          <p className="dt-auth-local-saved-title">Previously signed in on this browser</p>
          <div className="dt-auth-local-saved-list">
            {accounts.map((acc) => (
              <button
                key={acc.id}
                type="button"
                disabled={busy}
                onClick={() => void quickEnter(acc)}
                className="dt-auth-local-saved-btn"
              >
                <div>
                  <div className="dt-auth-local-saved-name">{acc.name}</div>
                  <div className="dt-auth-local-saved-mail">{acc.email}</div>
                </div>
                <span className="dt-auth-local-saved-go">Continue →</span>
              </button>
            ))}
          </div>
        </div>
      )}

      <div className="dt-auth-local-foot">
        {mode === "sign-in" ? (
          <>
            <span>Need an account?</span>
            <Link href="/sign-up" className="dt-auth-local-link">Create account</Link>
          </>
        ) : (
          <>
            <span>Already have an account?</span>
            <Link href="/sign-in" className="dt-auth-local-link">Sign in</Link>
          </>
        )}
        <span aria-hidden="true">·</span>
        <Link href="/" className="dt-auth-local-link">Welcome</Link>
      </div>
    </section>
  );
}

export function SignIn() {
  return <LocalAuthCard mode="sign-in" />;
}

export function SignUp() {
  return <LocalAuthCard mode="sign-up" />;
}
