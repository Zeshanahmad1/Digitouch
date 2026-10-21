// @ts-nocheck -- loosely typed realtime payloads (same note as src/App.tsx)
// NEW FILE. Every signed-in user: alert sound + screen banner when a customer / vendor / client
// submits a complaint through the public portal. Same look and mute switch as the live-chat alert.
import { useEffect, useRef, useState } from "react";
import { Link } from "wouter";
import { useQueryClient } from "@tanstack/react-query";
import { Bell, ExternalLink, Headphones, Link2, Volume2, VolumeX, X } from "lucide-react";
import { apiFetch } from "@/lib/api-fetch";
import { playMeetingAlert } from "@/lib/notification-sound";

type Alert = { ref: string; subject: string; requesterType: string; requesterName: string; priority: string; soundRoles?: string[] };
const MUTE_KEY = "ops-support-chat-mute"; // shared with the live-chat alert: one mute for both
const MAX_CHIMES = 3;
const CHIME_GAP_MS = 6000;
const basePath = (import.meta.env.BASE_URL || "/").replace(/\/$/, "");
const portalPath = `${basePath}/portal`;
const liveSupportPortalPath = `${basePath}/live-support-portal`;
const cap = (s: string) => (s ? s[0].toUpperCase() + s.slice(1) : "Customer");

export function ComplaintAlerts({ role }: { role?: string }) {
  const qc = useQueryClient();
  const roleRef = useRef(role);
  roleRef.current = role;
  const [alerts, setAlerts] = useState<Alert[]>([]);
  const [muted, setMuted] = useState(() => { try { return localStorage.getItem(MUTE_KEY) === "1"; } catch { return false; } });
  const mutedRef = useRef(muted);
  mutedRef.current = muted;
  const timers = useRef<number[]>([]);
  const originalTitle = useRef(typeof document !== "undefined" ? document.title : "");

  const stopChimes = () => { timers.current.forEach((t) => window.clearTimeout(t)); timers.current = []; };

  useEffect(() => {
    if (typeof EventSource === "undefined") return;
    const es = new EventSource("/api/realtime/stream", { withCredentials: true });
    es.addEventListener("complaint-alert", (ev) => {
      try {
        const a = JSON.parse((ev as MessageEvent).data) as Alert;
        setAlerts((cur) => [a, ...cur.filter((x) => x.ref !== a.ref)].slice(0, 5));
        // The new complaint appears in every open queue straight away, newest on top.
        for (const key of ["noc-tickets", "noc-dashboard", "complaints-desk", "complaints-mine"]) void qc.invalidateQueries({ queryKey: [key] });
        stopChimes();
        // Banner is for everyone. Sound: the roles an admin ticked in NOC Setup; if none were ticked, the defaults
        // below apply (agents and Cloud Administrator hear everything; managers only the more serious complaints).
        const role = String(roleRef.current ?? "member");
        const PR: Record<string, number> = { low: 1, medium: 2, high: 3, urgent: 4 };
        const MIN: Record<string, number> = { admin: 3, super_admin: 4, ceo: 4 };
        const allowed = a.soundRoles?.length ? a.soundRoles.includes(role) : (PR[String(a.priority)] ?? 2) >= (MIN[role] ?? 0);
        if (!allowed) return;
        for (let i = 0; i < MAX_CHIMES; i++) {
          timers.current.push(window.setTimeout(() => { if (!mutedRef.current) playMeetingAlert(); }, i * CHIME_GAP_MS));
        }
      } catch { /* ignore malformed frame */ }
    });
    return () => { es.close(); stopChimes(); };
  }, []);

  // Tab title flashes while the tab is hidden, so the alert is noticed from another tab.
  useEffect(() => {
    if (!alerts.length) { document.title = originalTitle.current; return; }
    let on = false;
    const t = window.setInterval(() => {
      on = !on;
      document.title = document.hidden && on ? `(${alerts.length}) New complaint` : originalTitle.current;
    }, 1000);
    return () => { window.clearInterval(t); document.title = originalTitle.current; };
  }, [alerts.length]);

  const dismiss = () => { stopChimes(); setAlerts([]); };
  const toggleMute = () => {
    const next = !muted;
    setMuted(next);
    try { localStorage.setItem(MUTE_KEY, next ? "1" : "0"); } catch { /* ignore */ }
    if (next) stopChimes();
  };

  if (!alerts.length) return null;
  const a = alerts[0];
  const more = alerts.length > 1 ? ` (+${alerts.length - 1} more)` : "";
  return (
    <div className="sc-alert" role="alert">
      <Bell size={16} aria-hidden="true" />
      <span>
        <strong>New {cap(a.requesterType)} complaint — {a.requesterName} · {a.ref}</strong>{more}
        <small>{a.subject} · priority {a.priority}</small>
      </span>
      <Link href="/complaints" onClick={dismiss} className="sc-alert-open">Open complaints</Link>
      <button type="button" aria-label={muted ? "Unmute alerts" : "Mute alerts"} title={muted ? "Unmute" : "Mute sound"} onClick={toggleMute}>
        {muted ? <VolumeX size={14} /> : <Volume2 size={14} />}
      </button>
      <button type="button" aria-label="Dismiss alert" onClick={dismiss}><X size={14} /></button>
    </div>
  );
}

/** Small pill on every page: open the public Customer Portal in a new tab, or copy its link. */
export function PortalQuickLinks() {
  const [copied, setCopied] = useState("");
  const copy = async (key: string, path: string) => {
    try { await navigator.clipboard.writeText(`${window.location.origin}${path}`); setCopied(key); window.setTimeout(() => setCopied(""), 1800); } catch { /* clipboard blocked */ }
  };
  const pill = "inline-flex items-center gap-1 px-2.5 py-1.5 text-[11px] font-bold hover:bg-muted";
  const sep = `${pill} border-l border-border`;
  return (
    <div className="fixed bottom-4 right-20 z-[55] flex max-w-[calc(100vw-6rem)] flex-wrap justify-end gap-2 print:hidden">
      <div className="flex overflow-hidden rounded-full border border-border bg-background shadow-lg">
        <a href={portalPath} target="_blank" rel="noreferrer" className={pill}><ExternalLink size={12} /> Customer Portal</a>
        <button type="button" onClick={() => copy("portal", portalPath)} className={sep} aria-label="Copy Customer Portal link"><Link2 size={12} /> {copied === "portal" ? "Copied" : "Copy link"}</button>
      </div>
      <div className="flex overflow-hidden rounded-full border border-border bg-background shadow-lg">
        <a href={liveSupportPortalPath} target="_blank" rel="noreferrer" className={pill}><Headphones size={12} /> Live support portal</a>
        <button type="button" onClick={() => copy("live", liveSupportPortalPath)} className={sep} aria-label="Copy Live support portal link"><Link2 size={12} /> {copied === "live" ? "Copied" : "Copy link"}</button>
      </div>
    </div>
  );
}

/**
 * App Requests: approvers get a banner for a new request; the Cloud Administrator gets sound + banner the moment one is approved.
 * The realtime event carries only an id, so request text is fetched through the normal permission-checked API.
 */
export function FeatureRequestAlerts({ role }: { role?: string }) {
  const qc = useQueryClient();
  const roleRef = useRef(role);
  roleRef.current = role;
  const [banner, setBanner] = useState<{ kind: "approved" | "new" | "ceo"; text: string } | null>(null);
  const [muted, setMuted] = useState(() => { try { return localStorage.getItem(MUTE_KEY) === "1"; } catch { return false; } });
  const mutedRef = useRef(muted);
  mutedRef.current = muted;
  const timers = useRef<number[]>([]);
  const stop = () => { timers.current.forEach((t) => window.clearTimeout(t)); timers.current = []; };

  useEffect(() => {
    if (typeof EventSource === "undefined") return;
    const es = new EventSource("/api/realtime/stream", { withCredentials: true });
    es.addEventListener("feature-request", async (ev) => {
      try {
        const e = JSON.parse((ev as MessageEvent).data) as { action: string; id: number };
        void qc.invalidateQueries({ queryKey: ["app-requests"] });
        const r = roleRef.current;
        const forCloud = e.action === "approved" && r === "superadmin";
        const forApprover = e.action === "new" && (r === "super_admin" || r === "ceo");
        if (!forCloud && !forApprover) return;
        let title = `#${e.id}`;
        try {
          const list = await apiFetch<any>("/app-requests");
          const hit = list?.requests?.find((x: any) => x.id === e.id);
          if (hit) title = `#${hit.id} · ${hit.title}${hit.requestedByName ? ` (from ${hit.requestedByName})` : ""}`;
        } catch { /* banner still shows the id */ }
        setBanner({ kind: forCloud ? "approved" : "new", text: title });
        stop();
        const chimes = forCloud ? MAX_CHIMES : 1;
        for (let i = 0; i < chimes; i++) timers.current.push(window.setTimeout(() => { if (!mutedRef.current) playMeetingAlert(); }, i * CHIME_GAP_MS));
      } catch { /* ignore malformed frame */ }
    });
    es.addEventListener("ceo-share", async (ev) => {
      try {
        const e = JSON.parse((ev as MessageEvent).data) as { action: string; id: number };
        void qc.invalidateQueries({ queryKey: ["ceo-shares"] });
        if (e.action !== "new" || roleRef.current !== "ceo") return;
        let title = `#${e.id}`;
        try {
          const list = await apiFetch<any>("/ceo-shares");
          const hit = list?.shares?.find((x: any) => x.id === e.id);
          if (hit) title = `${hit.title}${hit.sharedByName ? ` (from ${hit.sharedByName})` : ""}`;
        } catch { /* banner still shows the id */ }
        setBanner({ kind: "ceo", text: title });
        stop();
        timers.current.push(window.setTimeout(() => { if (!mutedRef.current) playMeetingAlert(); }, 0));
      } catch { /* ignore malformed frame */ }
    });
    return () => { es.close(); stop(); };
  }, [qc]);

  if (!banner) return null;
  return (
    <div className="sc-alert" role="alert" style={{ top: 48 }}>
      <Bell size={16} aria-hidden="true" />
      <span>
        <strong>{banner.kind === "ceo" ? "An issue was shared with you" : banner.kind === "approved" ? "Approved – new feature to build" : "New App Request waiting for approval"}</strong>
        <small>{banner.text}</small>
      </span>
      <Link href={banner.kind === "ceo" ? "/ceo-desk" : "/app-requests"} onClick={() => { stop(); setBanner(null); }} className="sc-alert-open">{banner.kind === "ceo" ? "Open CEO Desk" : "Open App Requests"}</Link>
      <button type="button" aria-label="Dismiss alert" onClick={() => { stop(); setBanner(null); }}><X size={14} /></button>
    </div>
  );
}
