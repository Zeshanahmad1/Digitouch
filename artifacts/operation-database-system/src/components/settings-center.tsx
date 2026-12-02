import { lazy, Suspense, useEffect, useMemo, useState } from "react";
import { useReverification, useUser } from "@clerk/react";
import encodeQR from "qr";
import { ProfileEditor } from "@/components/profile-editor";
import { MobileVerification } from "@/components/verify-mobile";
import { BrandLogo } from "@/components/brand-logo";
import { UiPrefsControls, applySidebarAccent } from "@/components/ui-prefs-controls";
import { useGetOrgSettings } from "@/lib/api-client-react";
import { useCurrentMemberState } from "@/hooks/use-current-member";
import {
  UserCircle2,
  Palette,
  Bell,
  ShieldCheck,
  KeyRound,
  Info,
  Save,
  RotateCcw,
  Copy,
  Check,
  Moon,
  Sun,
  Monitor,
  Loader2,
  AlertTriangle,
  Download,
  Eye,
  EyeOff,
  Building2,
} from "lucide-react";

const OrgSettingsPage = lazy(() => import("@/components/org-settings-page"));

type ThemePreference = "system" | "light" | "dark";
type Section =
  | "profile"
  | "organization"
  | "appearance"
  | "notifications"
  | "security"
  | "twofactor"
  | "about";

type LocalSettings = {
  displayName: string;
  timezone: string;
  language: string;
  theme: ThemePreference;
  density: "comfortable" | "compact";
  notifications: boolean;
  sound: boolean;
  mentions: boolean;
  loginAlerts: boolean;
};

const SETTINGS_KEY = "zeshan-lab-settings-v3";
const DEFAULTS: LocalSettings = {
  displayName: "",
  timezone: "Asia/Karachi",
  language: "English",
  theme: "system",
  density: "comfortable",
  notifications: true,
  sound: true,
  mentions: true,
  loginAlerts: true,
};

function readSettings(): LocalSettings {
  try {
    const raw = localStorage.getItem(SETTINGS_KEY);
    return raw ? { ...DEFAULTS, ...JSON.parse(raw) } : DEFAULTS;
  } catch {
    return DEFAULTS;
  }
}

function emitTheme(theme: ThemePreference) {
  localStorage.setItem("ops-ui-theme", theme);
  window.dispatchEvent(
    new CustomEvent("ops-theme-change", { detail: { theme } }),
  );
  document.documentElement.dataset.uiTheme = theme;
  if (theme === "dark") document.documentElement.classList.add("dark");
  else if (theme === "light") document.documentElement.classList.remove("dark");
  else
    document.documentElement.classList.toggle(
      "dark",
      window.matchMedia?.("(prefers-color-scheme: dark)").matches ?? false,
    );
}

function SectionButton({ active, icon: Icon, label, onClick }: any) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      className={`flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left text-sm font-bold transition ${active ? "bg-primary/10 text-primary" : "text-muted-foreground hover:bg-muted hover:text-foreground"}`}
    >
      <Icon size={16} />
      <span>{label}</span>
    </button>
  );
}

function Row({ title, detail, children }: any) {
  return (
    <div className="flex flex-col gap-3 border-b border-border/70 py-4 last:border-0 sm:flex-row sm:items-center sm:justify-between">
      <div className="min-w-0">
        <p className="text-sm font-extrabold">{title}</p>
        <p className="mt-1 max-w-2xl text-xs leading-5 text-muted-foreground">
          {detail}
        </p>
      </div>
      <div className="shrink-0">{children}</div>
    </div>
  );
}

function Select({ value, onChange, ariaLabel, children }: any) {
  return (
    <select
      value={value}
      onChange={onChange}
      aria-label={ariaLabel}
      className="min-w-[180px] rounded-xl border border-input bg-background px-3 py-2 text-xs font-bold outline-none focus:border-primary"
    >
      {children}
    </select>
  );
}

export default function SettingsCenter() {
  const { isLoaded, user } = useUser();
  const { member } = useCurrentMemberState();
  const isCloudAdmin = member?.role === "superadmin";
  const [section, setSection] = useState<Section>(() => {
    const wanted = new URLSearchParams(window.location.search).get("section");
    return ["profile", "organization", "appearance", "notifications", "security", "twofactor", "about"].includes(wanted ?? "")
      ? (wanted as Section)
      : "profile";
  });
  const [settings, setSettings] = useState<LocalSettings>(() => readSettings());
  const [saved, setSaved] = useState(false);
  const [totp, setTotp] = useState<any>(null);
  const [qrDataUrl, setQrDataUrl] = useState("");
  const [code, setCode] = useState("");
  const [backupCodes, setBackupCodes] = useState<string[]>([]);
  const [showBackup, setShowBackup] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [showSecret, setShowSecret] = useState(false);
  const [confirmDisable2fa, setConfirmDisable2fa] = useState(false);
  const [disableText, setDisableText] = useState("");
  const { data: orgSettings } = useGetOrgSettings();
  const companyName = String(orgSettings?.companyName ?? "").trim() || "Digi-Touch";

  const createTOTP = useReverification(() => user?.createTOTP());
  const verifyTOTP = useReverification((value: string) =>
    user?.verifyTOTP({ code: value }),
  );
  const disableTOTP = useReverification(() => user?.disableTOTP());
  const createBackupCode = useReverification(() => user?.createBackupCode());

  const userName =
    user?.fullName || user?.primaryEmailAddress?.emailAddress || "Your account";
  const themeLabel = useMemo(
    () =>
      settings.theme === "system"
        ? "System"
        : settings.theme === "dark"
          ? "Dark"
          : "Light",
    [settings.theme],
  );

  useEffect(() => {
    if (settings.theme) emitTheme(settings.theme);
  }, [settings.theme]);

  useEffect(() => {
    document.body.dataset.density = settings.density;
  }, [settings.density]);

  useEffect(() => {
    let cancelled = false;
    if (!totp?.uri) {
      setQrDataUrl("");
      return;
    }
    try {
      const result = encodeQR(totp.uri, "data-url", { scale: 6 });
      if (!cancelled) setQrDataUrl(result);
    } catch {
      if (!cancelled) setQrDataUrl("");
    }
    return () => {
      cancelled = true;
    };
  }, [totp?.uri]);

  const saveSettings = () => {
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
    emitTheme(settings.theme);
    setSaved(true);
    window.setTimeout(() => setSaved(false), 1800);
  };

  const resetSettings = () => {
    setSettings(DEFAULTS);
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(DEFAULTS));
    emitTheme(DEFAULTS.theme);
    applySidebarAccent("");
    document.body.dataset.density = DEFAULTS.density;
    setSaved(false);
  };

  const start2FA = async () => {
    setBusy(true);
    setError("");
    setCode("");
    setBackupCodes([]);
    setShowBackup(false);
    try {
      const resource = await createTOTP();
      if (!resource)
        throw new Error("Clerk did not return a TOTP setup resource.");
      setTotp(resource);
    } catch (err: unknown) {
      const raw = (err as any)?.errors?.[0]?.longMessage || (err instanceof Error ? err.message : "");
      setError(
        /not (enabled|allowed)|strategy|disabled/i.test(raw)
          ? "Authenticator-app 2FA is not switched on for this app yet. In the Clerk Dashboard open Configure → User & authentication → Multi-factor and enable \"Authenticator application\"."
          : raw || "Could not start authenticator setup.",
      );
    } finally {
      setBusy(false);
    }
  };

  const verify2FA = async () => {
    if (!/^\d{6}$/.test(code)) {
      setError("Enter the 6-digit code from your authenticator app.");
      return;
    }
    setBusy(true);
    setError("");
    try {
      const result = await verifyTOTP(code);
      let generated = result?.backupCodes ?? [];
      if (!generated.length) {
        // Some Clerk configurations do not return codes on verify: request them explicitly.
        try {
          const fresh = await createBackupCode();
          generated = fresh?.codes ?? [];
        } catch {
          /* the user can still press "Generate new codes" */
        }
      }
      await user?.reload();
      setTotp(null);
      setCode("");
      if (generated.length) {
        setBackupCodes(generated);
        setShowBackup(true);
      }
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "The verification code was not accepted.",
      );
    } finally {
      setBusy(false);
    }
  };

  const remove2FA = async () => {
    if (disableText.trim().toUpperCase() !== "DISABLE") {
      setError("Type DISABLE to turn off authenticator-app 2FA.");
      return;
    }
    setBusy(true);
    setError("");
    try {
      await disableTOTP();
      await user?.reload();
      setConfirmDisable2fa(false);
      setDisableText("");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not disable 2FA.");
    } finally {
      setBusy(false);
    }
  };

  const regenerateBackupCodes = async () => {
    setBusy(true);
    setError("");
    try {
      const result = await createBackupCode();
      const codes = result?.codes ?? [];
      if (!codes.length) throw new Error("Clerk did not return backup codes.");
      setBackupCodes(codes);
      setShowBackup(true);
      await user?.reload();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Could not generate backup codes.",
      );
    } finally {
      setBusy(false);
    }
  };

  const copyBackupCodes = async () => {
    await navigator.clipboard?.writeText(backupCodes.join("\n"));
  };

  const downloadBackupCodes = () => {
    const blob = new Blob(
      [
        `Digi-Touch Operations\nRecovery codes\n\n${backupCodes.join("\n")}\n`,
      ],
      { type: "text/plain" },
    );
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "digi-touch-recovery-codes.txt";
    a.click();
    URL.revokeObjectURL(url);
  };

  if (!isLoaded)
    return (
      <div className="flex min-h-[500px] items-center justify-center text-sm text-muted-foreground">
        <Loader2 className="mr-2 animate-spin" size={18} />
        Loading account settings…
      </div>
    );

  return (
    <div className="min-h-[calc(100dvh-120px)] rounded-[28px] border border-border/70 bg-card/75 shadow-[0_18px_60px_hsl(222_40%_10%/.06)] backdrop-blur-xl">
      <div className="flex min-h-[680px] flex-col lg:flex-row">
        <aside className="w-full border-b border-border/70 p-4 lg:w-[250px] lg:border-b-0 lg:border-r lg:p-5">
          <div className="mb-5 flex items-center gap-3 px-2">
              <div className="grid h-10 w-10 place-items-center rounded-xl bg-primary text-primary-foreground font-black shadow-sm">
              DT
            </div>
            <div>
              <p className="text-sm font-extrabold">Settings</p>
              <p className="text-[10px] text-muted-foreground">
                Account & workspace
              </p>
            </div>
          </div>
          <nav className="grid gap-1">
            <SectionButton
              active={section === "profile"}
              icon={UserCircle2}
              label="Profile"
              onClick={() => setSection("profile")}
            />
            {isCloudAdmin && (
              <SectionButton
                active={section === "organization"}
                icon={Building2}
                label="Organization"
                onClick={() => setSection("organization")}
              />
            )}
            <SectionButton
              active={section === "appearance"}
              icon={Palette}
              label="Appearance"
              onClick={() => setSection("appearance")}
            />
            <SectionButton
              active={section === "notifications"}
              icon={Bell}
              label="Notifications"
              onClick={() => setSection("notifications")}
            />
            <SectionButton
              active={section === "security"}
              icon={ShieldCheck}
              label="Security"
              onClick={() => setSection("security")}
            />
            <SectionButton
              active={section === "twofactor"}
              icon={KeyRound}
              label="Two-factor authentication"
              onClick={() => setSection("twofactor")}
            />
            <SectionButton
              active={section === "about"}
              icon={Info}
              label="About"
              onClick={() => setSection("about")}
            />
          </nav>
          <div className="mt-6 rounded-2xl border border-primary/15 bg-primary/[.04] p-3 text-[11px] leading-5 text-muted-foreground">
            Changes are saved locally except authentication actions, which are
            handled directly by Clerk.
          </div>
        </aside>

        <main className="min-w-0 flex-1 p-5 sm:p-7 lg:p-9">
          <div className="mb-7 flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
            <div>
              <p className="font-mono text-[9px] font-bold uppercase tracking-[.22em] text-primary">
                Control center
              </p>
              <h1 className="mt-2 text-3xl font-extrabold tracking-[-.04em]">
                {section === "profile"
                  ? "Profile"
                  : section === "organization"
                    ? "Organization"
                    : section === "appearance"
                      ? "Appearance & Theme"
                      : section === "notifications"
                        ? "Notifications"
                        : section === "security"
                          ? "Security"
                          : section === "twofactor"
                            ? "Two-factor authentication"
                            : "About workspace"}
              </h1>
              <p className="mt-2 text-sm text-muted-foreground">
                Signed in as {userName}.
              </p>
            </div>
            {section !== "organization" && (
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={resetSettings}
                  className="inline-flex items-center gap-2 rounded-xl border border-border px-3 py-2 text-xs font-extrabold hover:bg-muted"
                >
                  <RotateCcw size={14} /> Reset
                </button>
                <button
                  type="button"
                  onClick={saveSettings}
                  className="inline-flex items-center gap-2 rounded-xl bg-primary px-3 py-2 text-xs font-extrabold text-primary-foreground hover:brightness-110"
                >
                  <Save size={14} /> {saved ? "Saved" : "Save"}
                </button>
              </div>
            )}
          </div>

          {error && (
            <div className="mb-5 flex items-start gap-3 rounded-2xl border border-destructive/20 bg-destructive/5 p-4 text-sm text-destructive">
              <AlertTriangle size={17} className="mt-0.5 shrink-0" />
              <p>{error}</p>
            </div>
          )}

          {section === "profile" && (
            <section className="rounded-2xl border border-border bg-background/60 p-5">
              <h2 className="text-base font-extrabold">Profile</h2>
              <p className="mt-1 text-xs text-muted-foreground">
                Your picture and details. They also appear in the sidebar and on your profile page.
              </p>
              <div className="mt-5">
                <ProfileEditor />
              </div>
              <h3 className="mt-8 text-sm font-extrabold">Preferences</h3>
              <div className="mt-2">
                <Row
                  title="Timezone"
                  detail="Used for dates and operational timestamps."
                >
                  <Select
                    ariaLabel="Timezone"
                    value={settings.timezone}
                    onChange={(e: any) =>
                      setSettings((v) => ({ ...v, timezone: e.target.value }))
                    }
                  >
                    <option>Asia/Karachi</option>
                    <option>UTC</option>
                    <option>Europe/London</option>
                    <option>Asia/Dubai</option>
                  </Select>
                </Row>
                <Row title="Language" detail="Interface language preference.">
                  <Select
                    ariaLabel="Language"
                    value={settings.language}
                    onChange={(e: any) =>
                      setSettings((v) => ({ ...v, language: e.target.value }))
                    }
                  >
                    <option>English</option>
                    <option>Urdu</option>
                    <option>Korean</option>
                    <option>Arabic</option>
                  </Select>
                </Row>
              </div>
            </section>
          )}

          {section === "organization" && (
            isCloudAdmin ? (
              <Suspense fallback={<div className="flex min-h-[300px] items-center justify-center text-sm text-muted-foreground"><Loader2 className="animate-spin mr-2" size={18} />Loading Organization Settings…</div>}>
                <OrgSettingsPage />
              </Suspense>
            ) : (
              <div className="rounded-2xl border border-border bg-card p-8 text-center text-muted-foreground space-y-2">
                <p className="font-bold text-foreground">Restricted Access</p>
                <p className="text-xs">Organization settings are only accessible by the Cloud Administrator.</p>
              </div>
            )
          )}

          {section === "appearance" && (
            <section className="rounded-2xl border border-border bg-background/60 p-5">
              <h2 className="text-base font-extrabold">Appearance</h2>
              <p className="mt-1 text-xs text-muted-foreground">
                Choose how the workspace looks. The preference persists across
                sessions.
              </p>
              <div className="mt-5 grid gap-3 sm:grid-cols-3">
                {(
                  [
                    ["system", "System", Monitor],
                    ["light", "Light", Sun],
                    ["dark", "Dark", Moon],
                  ] as const
                ).map(([value, label, Icon]) => (
                  <button
                    key={value}
                    type="button"
                    onClick={() => setSettings((v) => ({ ...v, theme: value }))}
                    className={`rounded-2xl border p-4 text-left transition ${settings.theme === value ? "border-primary bg-primary/8 ring-2 ring-primary/10" : "border-border hover:bg-muted"}`}
                  >
                    <Icon size={18} className="text-primary" />
                    <p className="mt-3 text-sm font-extrabold">{label}</p>
                    <p className="mt-1 text-[11px] text-muted-foreground">
                      {value === "system"
                        ? "Follow your device preference."
                        : `Use ${label.toLowerCase()} mode.`}
                    </p>
                  </button>
                ))}
              </div>
              <div className="mt-5">
                <Row
                  title="Density"
                  detail="Control the amount of information visible in lists and cards."
                >
                  <Select
                    ariaLabel="Display density"
                    value={settings.density}
                    onChange={(e: any) =>
                      setSettings((v) => ({ ...v, density: e.target.value }))
                    }
                  >
                    <option value="comfortable">Comfortable</option>
                    <option value="compact">Compact</option>
                  </Select>
                </Row>
              </div>
              <UiPrefsControls />
              <div className="mt-4 rounded-xl border border-primary/15 bg-primary/[.04] p-3 text-xs text-muted-foreground">
                Current preference:{" "}
                <strong className="text-foreground">{themeLabel}</strong>. It is
                applied immediately; Save persists the settings profile.
              </div>
            </section>
          )}

          {section === "notifications" && (
            <section className="rounded-2xl border border-border bg-background/60 p-5">
              <h2 className="text-base font-extrabold">Notifications</h2>
              <p className="mt-1 text-xs text-muted-foreground">
                Local notification preferences for this browser.
              </p>
              <div className="mt-5">
                <Row
                  title="Workspace notifications"
                  detail="Enable operational notification preferences."
                >
                  <input
                    aria-label="Workspace notifications"
                    type="checkbox"
                    checked={settings.notifications}
                    onChange={(e) =>
                      setSettings((v) => ({
                        ...v,
                        notifications: e.target.checked,
                      }))
                    }
                  />
                </Row>
                <Row
                  title="Notification sounds"
                  detail="Play the workspace alert sounds."
                >
                  <input
                    aria-label="Notification sounds"
                    type="checkbox"
                    checked={settings.sound}
                    onChange={(e) =>
                      setSettings((v) => ({ ...v, sound: e.target.checked }))
                    }
                  />
                </Row>
                <Row
                  title="Mentions"
                  detail="Highlight messages that mention you."
                >
                  <input
                    aria-label="Mentions"
                    type="checkbox"
                    checked={settings.mentions}
                    onChange={(e) =>
                      setSettings((v) => ({ ...v, mentions: e.target.checked }))
                    }
                  />
                </Row>
              </div>
            </section>
          )}

          {section === "security" && (
            <section className="rounded-2xl border border-border bg-background/60 p-5">
              <h2 className="text-base font-extrabold">Security</h2>
              <p className="mt-1 text-xs text-muted-foreground">
                Account security indicators and session preferences.
              </p>
              <MobileVerification />
              <div className="mt-5">
                <Row
                  title="Login alerts"
                  detail="Show an application alert when a new session is detected."
                >
                  <input
                    aria-label="Login alerts"
                    type="checkbox"
                    checked={settings.loginAlerts}
                    onChange={(e) =>
                      setSettings((v) => ({
                        ...v,
                        loginAlerts: e.target.checked,
                      }))
                    }
                  />
                </Row>
                <Row
                  title="Two-factor status"
                  detail="Clerk is the source of truth for MFA enrollment."
                >
                  <span
                    className={`rounded-full px-2.5 py-1 text-[10px] font-extrabold ${user?.twoFactorEnabled ? "bg-emerald-500/10 text-success" : "bg-muted text-muted-foreground"}`}
                  >
                    {user?.twoFactorEnabled ? "Enabled" : "Not enabled"}
                  </span>
                </Row>
              </div>
            </section>
          )}

          {section === "twofactor" && (
            <section className="space-y-5">
              <div className="rounded-2xl border border-border bg-background/60 p-5">
                <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
                  <div>
                    <div className="flex items-center gap-2">
                      <h2 className="text-base font-extrabold">
                        Authenticator app
                      </h2>
                      {user?.totpEnabled && (
                        <span className="rounded-full bg-emerald-500/10 px-2 py-1 text-[10px] font-extrabold text-success">
                          Enabled
                        </span>
                      )}
                    </div>
                    <p className="mt-1 max-w-2xl text-xs leading-5 text-muted-foreground">
                      Use an authenticator app such as Google Authenticator,
                      Microsoft Authenticator, 1Password, or Authy. Enrollment
                      is verified by Clerk with a real 6-digit TOTP code.
                    </p>
                  </div>
                  {user?.totpEnabled ? (
                    confirmDisable2fa ? (
                      <div className="flex flex-wrap items-center gap-2">
                        <input
                          type="text"
                          aria-label="Type DISABLE to confirm"
                          placeholder="Type DISABLE"
                          value={disableText}
                          onChange={(e) => setDisableText(e.target.value)}
                          className="w-32 rounded-xl border border-destructive/40 bg-background px-2.5 py-1.5 text-xs font-bold uppercase"
                        />
                        <button
                          type="button"
                          disabled={busy || disableText.trim().toUpperCase() !== "DISABLE"}
                          onClick={() => void remove2FA()}
                          className="rounded-xl bg-destructive px-3 py-2 text-xs font-extrabold text-destructive-foreground disabled:opacity-50"
                        >
                          Confirm disable
                        </button>
                        <button
                          type="button"
                          onClick={() => { setConfirmDisable2fa(false); setDisableText(""); }}
                          className="rounded-xl border border-border px-3 py-2 text-xs font-bold hover:bg-muted"
                        >
                          Cancel
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => { setError(""); setConfirmDisable2fa(true); }}
                        className="rounded-xl border border-destructive/25 px-3 py-2 text-xs font-extrabold text-destructive hover:bg-destructive/5 disabled:opacity-50"
                      >
                        Disable 2FA
                      </button>
                    )
                  ) : (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void start2FA()}
                      className="rounded-xl bg-primary px-3 py-2 text-xs font-extrabold text-primary-foreground disabled:opacity-50"
                    >
                      {busy ? "Starting…" : "Set up authenticator"}
                    </button>
                  )}
                </div>

                {totp && !user?.totpEnabled && (
                  <div className="mt-5 grid gap-5 rounded-2xl border border-primary/15 bg-primary/[.03] p-5 lg:grid-cols-[230px_1fr]">
                    {qrDataUrl ? (
                      <div className="flex items-start justify-center rounded-xl bg-card p-3">
                        <img
                          src={qrDataUrl}
                          alt="Authenticator setup QR code"
                          className="h-[200px] w-[200px]"
                        />
                      </div>
                    ) : (
                      <div className="flex h-[220px] items-center justify-center rounded-xl border border-dashed border-border text-center text-xs text-muted-foreground">
                        QR generation unavailable.
                        <br />
                        Use the setup URI below.
                      </div>
                    )}
                    <div>
                      <p className="text-sm font-extrabold">
                        1. Scan this QR code
                      </p>
                      <p className="mt-1 text-xs leading-5 text-muted-foreground">
                        Open your authenticator app and scan the QR code. If
                        scanning is unavailable, copy the complete setup URI.
                      </p>
                      <div className="mt-4 rounded-xl border border-border bg-background p-3">
                        <p className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
                          Setup URI
                        </p>
                        <p className="mt-2 break-all font-mono text-[10px] leading-4">
                          {totp.uri}
                        </p>
                      </div>
                      {totp.secret && (
                        <div className="mt-3">
                          <button
                            type="button"
                            onClick={() => setShowSecret((v) => !v)}
                            className="inline-flex items-center gap-2 text-xs font-bold text-primary"
                          >
                            {showSecret ? (
                              <EyeOff size={14} />
                            ) : (
                              <Eye size={14} />
                            )}{" "}
                            {showSecret
                              ? "Hide secret"
                              : "Show manual setup key"}
                          </button>
                          {showSecret && (
                            <p className="mt-2 break-all rounded-xl bg-muted p-3 font-mono text-xs">
                              {totp.secret}
                            </p>
                          )}
                        </div>
                      )}
                      <div className="mt-5">
                        <p className="text-sm font-extrabold">
                          2. Verify the app
                        </p>
                        <p className="mt-1 text-xs text-muted-foreground">
                          Enter the current 6-digit code from your
                          authenticator.
                        </p>
                        <div className="mt-3 flex flex-col gap-2 sm:flex-row">
                          <input
                            aria-label="Authenticator verification code"
                            inputMode="numeric"
                            autoComplete="one-time-code"
                            maxLength={6}
                            value={code}
                            onChange={(e) =>
                              setCode(
                                e.target.value.replace(/\D/g, "").slice(0, 6),
                              )
                            }
                            placeholder="123456"
                            className="w-full rounded-xl border border-input bg-background px-3 py-2.5 font-mono text-sm tracking-[.3em] outline-none focus:border-primary sm:w-[180px]"
                          />
                          <button
                            type="button"
                            disabled={busy || code.length !== 6}
                            onClick={() => void verify2FA()}
                            className="inline-flex items-center justify-center gap-2 rounded-xl bg-primary px-4 py-2.5 text-xs font-extrabold text-primary-foreground disabled:opacity-50"
                          >
                            {busy ? (
                              <Loader2 size={14} className="animate-spin" />
                            ) : (
                              <Check size={14} />
                            )}{" "}
                            Verify and enable
                          </button>
                        </div>
                      </div>
                    </div>
                  </div>
                )}

                {user?.totpEnabled && (
                  <div className="mt-5 rounded-xl border border-emerald-500/20 bg-emerald-500/[.05] p-4 text-xs leading-5 text-success">
                    <strong>Authenticator MFA is active.</strong> Clerk now
                    treats this account as having an enabled TOTP factor.
                    Whether MFA is required at every sign-in is controlled by
                    your Clerk Dashboard MFA policy.
                  </div>
                )}
              </div>

              {user?.totpEnabled && (
                <div className="rounded-2xl border border-border bg-background/60 p-5">
                  <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
                    <div>
                      <h2 className="text-base font-extrabold">
                        Recovery codes
                      </h2>
                      <p className="mt-1 text-xs leading-5 text-muted-foreground">
                        Generate a fresh set when needed. Clerk replaces the
                        previous set, so save the new codes somewhere secure.
                      </p>
                    </div>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void regenerateBackupCodes()}
                      className="inline-flex items-center justify-center gap-2 rounded-xl border border-border px-3 py-2 text-xs font-extrabold hover:bg-muted disabled:opacity-50"
                    >
                      {busy ? (
                        <Loader2 size={14} className="animate-spin" />
                      ) : (
                        <KeyRound size={14} />
                      )}{" "}
                      Generate new codes
                    </button>
                  </div>
                  {showBackup && backupCodes.length > 0 && (
                    <div className="mt-4 rounded-xl border border-amber-500/20 bg-amber-500/[.05] p-4">
                      <div className="flex items-start justify-between gap-3">
                        <div>
                          <p className="text-sm font-extrabold">
                            Save these codes now
                          </p>
                          <p className="mt-1 text-xs text-muted-foreground">
                            They are shown here because Clerk just generated
                            them. Do not store them in browser localStorage.
                          </p>
                        </div>
                        <div className="flex gap-1">
                          <button
                            type="button"
                            onClick={() => void copyBackupCodes()}
                            className="rounded-lg border border-border p-2"
                            title="Copy codes"
                          >
                            <Copy size={14} />
                          </button>
                          <button
                            type="button"
                            onClick={downloadBackupCodes}
                            className="rounded-lg border border-border p-2"
                            title="Download codes"
                          >
                            <Download size={14} />
                          </button>
                        </div>
                      </div>
                      <div className="mt-3 grid gap-2 sm:grid-cols-2">
                        {backupCodes.map((code) => (
                          <code
                            key={code}
                            className="rounded-lg border border-border bg-background px-3 py-2 font-mono text-xs"
                          >
                            {code}
                          </code>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              )}
            </section>
          )}

          {section === "about" && (
            <section className="rounded-2xl border border-border bg-background/60 p-6 text-center">
              <div className="mx-auto flex justify-center">
                <BrandLogo size={64} radius={16} />
              </div>
              <h2 className="mt-4 text-xl font-extrabold">
                {companyName} Operations
              </h2>
              <p className="mt-2 text-sm text-muted-foreground">
                Secure telecommunications & enterprise operations workspace.
              </p>
              <div className="mx-auto mt-6 grid max-w-lg grid-cols-2 overflow-hidden rounded-xl border border-border text-left text-xs">
                <span className="border-b border-border p-3 text-muted-foreground">
                  Signed-in account
                </span>
                <span className="border-b border-border p-3 font-bold">
                  {userName}
                </span>
                <span className="p-3 text-muted-foreground">2FA</span>
                <span className="p-3 font-bold">
                  {user?.twoFactorEnabled ? "Enabled" : "Not enabled"}
                </span>
              </div>
            </section>
          )}
        </main>
      </div>
    </div>
  );
}
