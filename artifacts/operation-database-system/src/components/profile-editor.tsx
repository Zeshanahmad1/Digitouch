// @ts-nocheck -- loosely typed API payloads (see note at the top of src/App.tsx)
import { useEffect, useRef, useState } from "react";
import { Link } from "wouter";
import { useUser } from "@clerk/react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Camera, Check, Loader2, Trash2, Mail, Phone, Briefcase, MapPin, Building2, CalendarDays, ShieldCheck } from "lucide-react";
import { apiFetch } from "@/lib/api-fetch";
import { roleLabel } from "@/hooks/use-current-member";
import { UserAvatar } from "@/components/user-avatar";
import { ProfileSecurity } from "@/components/profile-security";
import { joinName } from "@/lib/person-name";

const FIELDS = [
  ["phone", "Phone", "tel"],
  ["jobTitle", "Job title", "text"],
  ["department", "Department", "text"],
  ["location", "Location", "text"],
];

export function useProfile() {
  return useQuery({ queryKey: ["profile"], queryFn: () => apiFetch<any>("/profile") });
}

/** Settings → Profile: photo upload, name, contact and work details. */
export function ProfileEditor() {
  const { user } = useUser();
  const qc = useQueryClient();
  const profile = useProfile();
  const fileInput = useRef<HTMLInputElement>(null);
  const [form, setForm] = useState<any>(null);
  const [busy, setBusy] = useState("");
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  useEffect(() => {
    if (profile.data && !form) setForm({ ...profile.data });
  }, [profile.data]);

  const name = joinName(form?.firstName, form?.lastName) || form?.name || user?.fullName || "";

  const resizeAvatar = async (file: File): Promise<string> => {
    const raw = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onerror = () => reject(new Error("Could not read the selected image."));
      reader.onload = () => resolve(String(reader.result || ""));
      reader.readAsDataURL(file);
    });
    return await new Promise<string>((resolve, reject) => {
      const img = new Image();
      img.onerror = () => reject(new Error("The selected file is not a valid image."));
      img.onload = () => {
        const max = 256;
        const scale = Math.min(1, max / Math.max(img.width || max, img.height || max));
        const w = Math.max(1, Math.round((img.width || max) * scale));
        const h = Math.max(1, Math.round((img.height || max) * scale));
        const canvas = document.createElement("canvas");
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext("2d");
        if (!ctx) return resolve(raw);
        ctx.drawImage(img, 0, 0, w, h);
        resolve(canvas.toDataURL("image/jpeg", 0.85));
      };
      img.src = raw;
    });
  };

  const uploadPhoto = async (file?: File | null) => {
    if (!file) return;
    if (!file.type.startsWith("image/")) return setMsg({ ok: false, text: "Choose an image file." });
    if (file.size > 5 * 1024 * 1024) return setMsg({ ok: false, text: "The image must be 5 MB or smaller." });
    setBusy("photo"); setMsg(null);
    try {
      const dataUrl = await resizeAvatar(file);
      const saved = await apiFetch("/profile", {
        method: "PUT",
        body: JSON.stringify({ avatarUrl: dataUrl }),
      });
      setForm((f: any) => ({ ...(f || {}), avatarUrl: saved?.avatarUrl || dataUrl }));
      try {
        await user?.setProfileImage?.({ file });
        await user?.reload?.();
      } catch {
        /* local profile store already saved the image */
      }
      void qc.invalidateQueries({ queryKey: ["profile"] });
      void qc.invalidateQueries({ queryKey: ["team-me"] });
      void qc.invalidateQueries({ queryKey: ["people-roster"] });
      setMsg({ ok: true, text: "Profile picture updated." });
    } catch (e) {
      setMsg({ ok: false, text: e?.errors?.[0]?.longMessage || e?.message || "Could not upload the picture." });
    } finally {
      setBusy("");
      if (fileInput.current) fileInput.current.value = "";
    }
  };
  const removePhoto = async () => {
    setBusy("photo"); setMsg(null);
    try {
      await apiFetch("/profile", { method: "PUT", body: JSON.stringify({ avatarUrl: "" }) });
      setForm((f: any) => ({ ...(f || {}), avatarUrl: "" }));
      try {
        await user?.setProfileImage?.({ file: null });
        await user?.reload?.();
      } catch {
        /* ignore */
      }
      void qc.invalidateQueries({ queryKey: ["profile"] });
      void qc.invalidateQueries({ queryKey: ["team-me"] });
      void qc.invalidateQueries({ queryKey: ["people-roster"] });
      setMsg({ ok: true, text: "Profile picture removed." });
    } catch (e) {
      setMsg({ ok: false, text: e?.message || "Could not remove the picture." });
    } finally { setBusy(""); }
  };

  const save = async () => {
    if (!form || !String(form.firstName ?? "").trim()) return setMsg({ ok: false, text: "First name cannot be empty." });
    setBusy("save"); setMsg(null);
    try {
      // 1) Save to the app first: this is the record the roster, chat and tickets read.
      const saved = await apiFetch("/profile", {
        method: "PUT",
        body: JSON.stringify({ firstName: String(form.firstName ?? "").trim(), lastName: String(form.lastName ?? "").trim(), phone: form.phone, jobTitle: form.jobTitle, department: form.department, location: form.location, bio: form.bio }),
      });
      // Never claim success unless the server really stored what was typed.
      if (String(saved?.firstName ?? "") !== String(form.firstName ?? "").trim() || String(saved?.lastName ?? "") !== String(form.lastName ?? "").trim()) {
        throw new Error("The server did not keep the name you typed. Please try again, and tell the administrator if it repeats.");
      }
      setForm({ ...saved });
      void qc.invalidateQueries({ queryKey: ["profile"] });
      void qc.invalidateQueries();
      // 2) Then keep the sign-in account in step. If this part fails the profile is still saved, and we say so.
      let syncNote = "";
      try {
        if (user && (user.firstName !== saved.firstName || (user.lastName ?? "") !== (saved.lastName ?? ""))) {
          await user.update({ firstName: saved.firstName, lastName: saved.lastName ?? "" });
        }
      } catch (e) {
        syncNote = ` (The sign-in account name could not be updated: ${e?.errors?.[0]?.longMessage || e?.message || "unknown reason"}.)`;
      }
      setMsg({ ok: !syncNote, text: `Profile saved.${syncNote}` });
    } catch (e) {
      setMsg({ ok: false, text: e?.message || "Could not save the profile." });
    } finally { setBusy(""); }
  };

  if (profile.isLoading || !form) return <p className="text-sm text-muted-foreground"><Loader2 className="mr-2 inline animate-spin" size={14} />Loading profile…</p>;
  const set = (k: string) => (e: any) => { setMsg(null); setForm((f: any) => ({ ...f, [k]: e.target.value })); };
  const EDITABLE = ["firstName", "lastName", "phone", "jobTitle", "department", "location", "bio"];
  const dirty = Boolean(profile.data) && EDITABLE.some((k) => String(form[k] ?? "") !== String(profile.data[k] ?? ""));
  const currentAvatar = form?.avatarUrl || (user?.hasImage ? user.imageUrl : "");

  return (
    <div className="pf-editor">
      <div className="pf-photo">
        <UserAvatar name={name} imageUrl={currentAvatar} size={84} className="pf-avatar" />
        <div>
          <p className="pf-name">{name || "Your name"}</p>
          <p className="pf-role">{roleLabel(form.role)}</p>
          <div className="pf-photo-actions">
            <button type="button" className="tk-btn tk-btn-ghost" disabled={busy === "photo"} onClick={() => fileInput.current?.click()}>
              {busy === "photo" ? <Loader2 size={13} className="animate-spin" /> : <Camera size={13} />} Upload picture
            </button>
            {Boolean(currentAvatar) && (
              <button type="button" className="tk-btn tk-btn-ghost" disabled={busy === "photo"} onClick={() => void removePhoto()}>
                <Trash2 size={13} /> Remove
              </button>
            )}
            <input ref={fileInput} type="file" accept="image/*" hidden onChange={(e) => void uploadPhoto(e.target.files?.[0])} />
          </div>
        </div>
      </div>

      <div className="pf-grid">
        <label>First name<input className="tk-input" value={form.firstName ?? ""} maxLength={60} autoComplete="given-name" onChange={set("firstName")} /></label>
        <label>Last name<input className="tk-input" value={form.lastName ?? ""} maxLength={60} autoComplete="family-name" onChange={set("lastName")} /></label>
        <label>Email<input className="tk-input" value={form.email} readOnly disabled title="Managed by your sign-in account" /></label>
        {FIELDS.map(([k, label, type]) => (
          <label key={k}>{label}<input className="tk-input" type={type} value={form[k] ?? ""} maxLength={k === "phone" ? 40 : 120} onChange={set(k)} /></label>
        ))}
        <label>Role<input className="tk-input" value={roleLabel(form.role)} readOnly disabled /></label>
      </div>
      <label className="pf-block">About<textarea className="tk-input" rows={3} maxLength={600} value={form.bio ?? ""} onChange={set("bio")} placeholder="A short note about you" /><small className="tk-muted" style={{ display: "block", textAlign: "right" }}>{String(form.bio ?? "").length}/600</small></label>

      {dirty && !msg && <p className="tk-muted" role="status">You have unsaved changes.</p>}
      {msg && <p className={msg.ok ? "pf-ok" : "tk-error"} role="status">{msg.text}</p>}
      <div className="tk-actions">
        <button type="button" className="tk-btn tk-btn-primary" disabled={busy === "save" || !dirty} onClick={() => void save()}>
          {busy === "save" ? <Loader2 size={14} className="animate-spin" /> : <Check size={14} />} Save profile
        </button>
      </div>
      <div className="pf-block"><OperationalInfo /></div>
    </div>
  );
}

const Item = ({ icon: Icon, label, value }: any) => (
  <div className="pf-item"><Icon size={14} /><div><small>{label}</small><span>{value || "—"}</span></div></div>
);

/** Full profile details page opened from the sidebar profile card. */
const AVAIL_LABELS: Record<string, string> = { available: "Available", busy: "Busy", away: "Away", offline: "Offline", on_leave: "On leave", dnd: "Do not disturb" };
const listText = (v: any) => (Array.isArray(v) ? v.join(", ") : "");

/**
 * Operational profile: every signed-in person can fill in and update their OWN work details.
 * Level, teams, manager and role are set by administrators and are shown here as read-only.
 */
export function OperationalInfo() {
  const qc = useQueryClient();
  const me = useQuery({ queryKey: ["noc-me"], queryFn: () => apiFetch<any>("/noc/me"), retry: false });
  const [edit, setEdit] = useState(false);
  const [f, setF] = useState<any>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const a = me.data;
  const begin = () => {
    setMsg(null);
    setF({ designation: a.designation ?? "", skills: listText(a.skills), languages: listText(a.languages), shiftStart: a.shiftStart ?? "", shiftEnd: a.shiftEnd ?? "", timezone: a.timezone ?? "", workNotes: a.workNotes ?? "", availability: a.availability ?? "available", notifyEmail: a.notifyEmail !== false });
    setEdit(true);
  };
  const save = async () => {
    setBusy(true); setMsg(null);
    try {
      await apiFetch("/noc/me", { method: "PATCH", body: JSON.stringify(f) });
      await qc.invalidateQueries({ queryKey: ["noc-me"] });
      void qc.invalidateQueries({ queryKey: ["noc-meta"] });
      setEdit(false);
      setMsg({ ok: true, text: "Operational profile saved." });
    } catch (e) {
      setMsg({ ok: false, text: e?.message || "Could not save your operational profile." });
    } finally { setBusy(false); }
  };
  const quickAvailability = async (availability: string) => {
    setMsg(null);
    try { await apiFetch("/noc/me", { method: "PATCH", body: JSON.stringify({ availability }) }); void qc.invalidateQueries({ queryKey: ["noc-me"] }); void qc.invalidateQueries({ queryKey: ["noc-meta"] }); }
    catch (e) { setMsg({ ok: false, text: e?.message || "Could not change availability." }); }
  };
  if (me.isLoading) return <p className="tk-muted"><Loader2 className="inline animate-spin" size={14} /> Loading operational profile…</p>;
  if (!a) return <p className="tk-muted" role="status">Your operational profile is not available yet. Sign out and in again; if it stays empty, ask an administrator.</p>;
  const set = (k: string) => (e: any) => { setMsg(null); setF((x: any) => ({ ...x, [k]: e.target.value })); };
  const designationLocked = a.designationId != null;
  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="tk-sub">Operational profile</h3>
        {!edit && <button type="button" className="tk-btn tk-btn-ghost" onClick={begin}>Edit my operational profile</button>}
      </div>
      {!edit ? (
        <div className="pf-details">
          <Item icon={Briefcase} label="Designation" value={a.designation} />
          <Item icon={ShieldCheck} label="NOC level (set by admin)" value={a.levelName} />
          <Item icon={Building2} label="Teams (set by admin)" value={a.teams?.join(", ")} />
          <Item icon={Mail} label="Manager / supervisor (set by admin)" value={a.managerName} />
          <Item icon={CalendarDays} label="Working hours" value={a.shiftStart && a.shiftEnd ? `${a.shiftStart} – ${a.shiftEnd}` : ""} />
          <Item icon={Briefcase} label="Skills" value={listText(a.skills)} />
          <Item icon={Briefcase} label="Languages" value={listText(a.languages)} />
          <Item icon={MapPin} label="Time zone" value={a.timezone} />
          <Item icon={CalendarDays} label="Duty status" value={a.onDuty === true ? "On duty now" : a.onDuty === false ? "Off duty" : "No shifts scheduled"} />
          <Item icon={CalendarDays} label="Next shift" value={a.nextShift ? new Date(a.nextShift.startsAt).toLocaleString([], { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" }) : ""} />
          {a.workNotes && <Item icon={Briefcase} label="Work notes" value={a.workNotes} />}
        </div>
      ) : (
        <div className="pf-grid" aria-label="Edit operational profile">
          <label>Designation<input className="tk-input" value={f.designation} maxLength={80} disabled={designationLocked} onChange={set("designation")} placeholder="e.g. Core NOC engineer" title={designationLocked ? "Assigned by an administrator" : undefined} />{designationLocked && <small className="tk-muted">Assigned by an administrator.</small>}</label>
          <label>Skills (comma separated)<input className="tk-input" value={f.skills} onChange={set("skills")} placeholder="BGP, SMPP, Linux" /></label>
          <label>Languages (comma separated)<input className="tk-input" value={f.languages} onChange={set("languages")} placeholder="Urdu, English" /></label>
          <label>Working hours: start<input className="tk-input" type="time" value={f.shiftStart} onChange={set("shiftStart")} /></label>
          <label>Working hours: end<input className="tk-input" type="time" value={f.shiftEnd} onChange={set("shiftEnd")} /></label>
          <label>Time zone<input className="tk-input" value={f.timezone} onChange={set("timezone")} placeholder="Asia/Karachi" list="pf-tz" /><datalist id="pf-tz">{["Asia/Karachi", "Asia/Dubai", "Asia/Riyadh", "Europe/London", "America/New_York", "UTC"].map((z) => <option key={z} value={z} />)}</datalist></label>
          <label>Availability (used by the ticket router)
            <select className="tk-input" value={f.availability} onChange={set("availability")}>{Object.entries(AVAIL_LABELS).map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>
          </label>
          <label className="flex items-center gap-2"><input type="checkbox" checked={f.notifyEmail} onChange={(e) => setF((x: any) => ({ ...x, notifyEmail: e.target.checked }))} /> E-mail me about tickets and escalations</label>
          <label className="pf-block">Work notes<textarea className="tk-input" rows={2} maxLength={300} value={f.workNotes} onChange={set("workNotes")} placeholder="Anything colleagues should know (best way to reach you, cover arrangements…)" /></label>
        </div>
      )}
      {!edit && (
        <label className="tk-block">My availability (used by the ticket router)
          <select className="tk-input" value={a.availability} onChange={(e) => void quickAvailability(e.target.value)}>
            {Object.entries(AVAIL_LABELS).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
          </select>
        </label>
      )}
      {msg && <p className={msg.ok ? "pf-ok" : "tk-error"} role="status">{msg.text}</p>}
      {edit && (
        <div className="tk-actions">
          <button type="button" className="tk-btn tk-btn-primary" disabled={busy} onClick={() => void save()}>{busy ? <Loader2 size={14} className="animate-spin" /> : <Check size={14} />} Save operational profile</button>
          <button type="button" className="tk-btn tk-btn-ghost" disabled={busy} onClick={() => { setEdit(false); setMsg(null); }}>Cancel</button>
        </div>
      )}
    </>
  );
}

export default function ProfilePage() {
  const { user } = useUser();
  const profile = useProfile();
  const p = profile.data;
  const name = p?.name || user?.fullName || user?.primaryEmailAddress?.emailAddress || "";
  const fmt = (iso?: string | null) => (iso ? new Date(iso).toLocaleDateString([], { year: "numeric", month: "short", day: "numeric" }) : "");
  return (
    <div className="tk-page">
      <div className="tk-card pf-page">
        <div className="pf-hero">
          <UserAvatar name={name} imageUrl={p?.avatarUrl || undefined} size={96} className="pf-avatar" />
          <div>
            <h1>{name}</h1>
            <p className="pf-role">{p ? roleLabel(p.role) : ""}{p?.jobTitle ? ` · ${p.jobTitle}` : ""}</p>
          </div>
          <Link href="/settings?section=profile" className="tk-btn tk-btn-primary">Edit profile</Link>
        </div>
        {profile.isLoading ? <p className="tk-muted"><Loader2 className="inline animate-spin" size={14} /> Loading…</p> : (
          <div className="pf-details">
            <Item icon={Mail} label="Email" value={p?.email} />
            <Item icon={Phone} label="Phone" value={p?.phone} />
            <Item icon={Briefcase} label="Job title" value={p?.jobTitle} />
            <Item icon={Building2} label="Department" value={p?.department} />
            <Item icon={MapPin} label="Location" value={p?.location} />
            <Item icon={CalendarDays} label="Member since" value={fmt(p?.memberSince)} />
            <Item icon={ShieldCheck} label="Two-factor authentication" value={user?.totpEnabled ? "Enabled" : "Not enabled"} />
          </div>
        )}
        {p?.bio ? <p className="pf-bio">{p.bio}</p> : null}
        <OperationalInfo />
        <ProfileSecurity profile={p} />
      </div>
    </div>
  );
}
