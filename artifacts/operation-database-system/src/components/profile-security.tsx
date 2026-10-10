// @ts-nocheck -- Clerk session resources are loosely typed here
import { useEffect, useState } from "react";
import { useAuth, useUser } from "@clerk/react";
import { Loader2 } from "lucide-react";

const label = (s: any) => {
  const a = s.latestActivity ?? {};
  const device = [a.browserName, a.deviceType].filter(Boolean).join(" · ") || "Unknown device";
  const place = [a.city, a.country].filter(Boolean).join(", ");
  return { device, place };
};

/** Profile: where you are signed in (with "sign out other devices") and a download of your own details. */
export function ProfileSecurity({ profile }: { profile?: any }) {
  const { user } = useUser();
  const { sessionId } = useAuth();
  const [sessions, setSessions] = useState<any[] | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [notifState, setNotifState] = useState(() => (typeof Notification === "undefined" ? "unsupported" : Notification.permission));
  const enableNotifications = async () => {
    try { setNotifState(await Notification.requestPermission()); } catch { /* ignore */ }
  };

  const load = async () => {
    try {
      const list = await user.getSessions();
      setSessions(list.filter((s: any) => s.status === "active"));
      setError("");
    } catch {
      setError("Could not load your sessions.");
    }
  };
  useEffect(() => { if (user) void load(); }, [user?.id]);

  const others = (sessions ?? []).filter((s) => s.id !== sessionId);
  const signOutOthers = async () => {
    setBusy(true);
    try { await Promise.all(others.map((s) => s.revoke())); } catch { setError("Some sessions could not be signed out."); }
    await load();
    setBusy(false);
  };

  const exportMine = () => {
    const quote = (v: unknown) => {
      const t = String(v ?? "");
      return `"${(/^[=+\-@\t\r]/.test(t) ? `'${t}` : t).replace(/"/g, '""')}"`;
    };
    const rows = [["Field", "Value"], ["Name", profile?.name], ["Email", profile?.email], ["Role", profile?.role], ["Phone", profile?.phone], ["Job title", profile?.jobTitle], ["Department", profile?.department], ["Location", profile?.location], ["Member since", profile?.memberSince], ["About", profile?.bio]];
    const blob = new Blob([rows.map((r) => r.map(quote).join(",")).join("\n")], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url; a.download = "my-profile.csv"; a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <section className="pf-details" style={{ marginTop: 16 }} aria-label="Sessions and data">
      <div style={{ gridColumn: "1 / -1" }}>
        <h2 style={{ fontSize: 14, fontWeight: 800, margin: "0 0 4px" }}>Where you are signed in</h2>
        {error && <p className="tk-error" role="alert">{error}</p>}
        {!sessions && !error && <p className="tk-muted"><Loader2 className="inline animate-spin" size={14} /> Loading…</p>}
        {sessions && (
          <ul style={{ listStyle: "none", padding: 0, margin: "8px 0", display: "grid", gap: 6 }}>
            {sessions.map((s) => {
              const { device, place } = label(s);
              return (
                <li key={s.id} style={{ fontSize: 12 }}>
                  <strong>{device}</strong>{place ? ` · ${place}` : ""}
                  {s.id === sessionId ? <span className="tk-muted"> · this device</span> : s.lastActiveAt ? <span className="tk-muted"> · active {new Date(s.lastActiveAt).toLocaleString()}</span> : null}
                </li>
              );
            })}
          </ul>
        )}
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
          <button type="button" className="tk-btn tk-btn-ghost" disabled={busy || !others.length} onClick={() => void signOutOthers()}>
            {busy ? "Signing out…" : others.length ? `Sign out ${others.length} other device${others.length === 1 ? "" : "s"}` : "No other devices"}
          </button>
          <button type="button" className="tk-btn tk-btn-ghost" onClick={exportMine} disabled={!profile}>Download my details (CSV)</button>
          {notifState === "unsupported" ? null : notifState === "granted" ? (
            <span className="tk-muted" style={{ alignSelf: "center", fontSize: 12 }}>Desktop notifications are on (shown when this tab is in the background).</span>
          ) : notifState === "denied" ? (
            <span className="tk-muted" style={{ alignSelf: "center", fontSize: 12 }}>Desktop notifications are blocked in your browser settings.</span>
          ) : (
            <button type="button" className="tk-btn tk-btn-ghost" onClick={() => void enableNotifications()}>Enable desktop notifications</button>
          )}
        </div>
      </div>
    </section>
  );
}
