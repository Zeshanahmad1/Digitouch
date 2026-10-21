import { useEffect, useMemo, useRef, useState } from "react";
import { AlertTriangle, Bot, ExternalLink, Loader2, RefreshCw, X } from "lucide-react";
import { MeetingAiPanel } from "@/components/meeting-ai-panel";

const JITSI_DOMAIN =
  import.meta.env.VITE_JITSI_DOMAIN?.trim() || "meet.jit.si";
const SCRIPT_SRC = `https://${JITSI_DOMAIN}/external_api.js`;

declare global {
  interface Window {
    JitsiMeetExternalAPI?: new (
      domain: string,
      options: Record<string, unknown>,
    ) => JitsiMeetAPI;
  }
}

type JitsiMeetAPI = {
  addEventListener: (event: string, handler: (...args: unknown[]) => void) => void;
  removeEventListener: (event: string, handler: (...args: unknown[]) => void) => void;
  dispose: () => void;
};

let scriptPromise: Promise<void> | null = null;

function loadJitsiScript(): Promise<void> {
  if (typeof window === "undefined") {
    return Promise.reject(new Error("Jitsi can only start in a browser."));
  }
  if (window.JitsiMeetExternalAPI) return Promise.resolve();
  if (scriptPromise) return scriptPromise;

  scriptPromise = new Promise<void>((resolve, reject) => {
    let settled = false;
    const timeout = window.setTimeout(() => {
      if (!settled) {
        settled = true;
        reject(new Error("Jitsi Meet script timed out."));
      }
    }, 15000);

    const finish = () => {
      if (settled) return;
      window.clearTimeout(timeout);
      if (!window.JitsiMeetExternalAPI) {
        settled = true;
        reject(new Error("Jitsi Meet API was not exposed."));
        return;
      }
      settled = true;
      resolve();
    };

    const existing = document.querySelector<HTMLScriptElement>(
      `script[src="${SCRIPT_SRC}"]`,
    );
    if (existing) {
      existing.addEventListener("load", finish, { once: true });
      existing.addEventListener(
        "error",
        () => {
          if (!settled) {
            settled = true;
            window.clearTimeout(timeout);
            reject(new Error("Failed to load Jitsi Meet."));
          }
        },
        { once: true },
      );
      if (window.JitsiMeetExternalAPI) finish();
      return;
    }

    const script = document.createElement("script");
    script.src = SCRIPT_SRC;
    script.async = true;
    script.onload = finish;
    script.onerror = () => {
      if (!settled) {
        settled = true;
        window.clearTimeout(timeout);
        reject(new Error("Failed to load Jitsi Meet."));
      }
    };
    document.head.appendChild(script);
  }).catch((error) => {
    scriptPromise = null;
    throw error;
  });

  return scriptPromise;
}

export function jitsiRoomName(seed: string) {
  const normalized = seed.trim().replace(/^https?:\/\/[^/]+\/+?/i, "");
  const withoutPrefix = normalized.replace(/^operation-database-/i, "");
  const safe = withoutPrefix
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, "-")
    .replace(/-+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 100);
  return `operation-database-${safe || "room"}`;
}

export function JitsiCallModal({
  open,
  onClose,
  roomName,
  title,
  displayName,
  email,
  aiMeetingId,
}: {
  /** Enables the AI copilot (live transcript, quick answers, summary) for this room. */
  aiMeetingId?: number | "general";
  open: boolean;
  onClose: () => void;
  roomName: string;
  title: string;
  displayName: string;
  email?: string;
}) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const apiRef = useRef<JitsiMeetAPI | null>(null);
  const onCloseRef = useRef(onClose);
  const [status, setStatus] = useState<"connecting" | "ready" | "fallback" | "error">(
    "connecting",
  );
  const [participants, setParticipants] = useState(0);
  const [reloadKey, setReloadKey] = useState(0);
  const [aiOpen, setAiOpen] = useState(true);

  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);

  const normalizedRoom = useMemo(() => {
    const raw = roomName.trim();
    return raw.startsWith("http://") || raw.startsWith("https://")
      ? raw.split("/").filter(Boolean).pop() || jitsiRoomName(raw)
      : jitsiRoomName(raw);
  }, [roomName]);

  const joinUrl = `https://${JITSI_DOMAIN}/${normalizedRoom}`;
  const iframeUrl = `${joinUrl}#userInfo.displayName=${encodeURIComponent(
    displayName,
  )}${email ? `&userInfo.email=${encodeURIComponent(email)}` : ""}`;

  useEffect(() => {
    if (!open) return;

    let cancelled = false;
    setStatus("connecting");
    setParticipants(0);

    const slowTimer = window.setTimeout(() => {
      if (!cancelled) setStatus("fallback");
    }, 10000);

    loadJitsiScript()
      .then(() => {
        if (cancelled || !containerRef.current || !window.JitsiMeetExternalAPI) {
          return;
        }

        containerRef.current.replaceChildren();
        const api = new window.JitsiMeetExternalAPI(JITSI_DOMAIN, {
          roomName: normalizedRoom,
          parentNode: containerRef.current,
          width: "100%",
          height: "100%",
          userInfo: {
            displayName: displayName || "Operator",
            ...(email ? { email } : {}),
          },
          configOverwrite: {
            prejoinPageEnabled: false,
            disableDeepLinking: true,
            enableWelcomePage: false,
            startWithAudioMuted: false,
            startWithVideoMuted: false,
            disableAP: false,
          },
          interfaceConfigOverwrite: {
            SHOW_JITSI_WATERMARK: false,
            SHOW_WATERMARK_FOR_GUESTS: false,
            MOBILE_APP_PROMO: false,
          },
        });

        apiRef.current = api;
        const ready = () => {
          if (!cancelled) setStatus("ready");
        };
        const joined = () => {
          if (!cancelled) setStatus("ready");
        };
        const participantJoined = () =>
          !cancelled && setParticipants((count) => count + 1);
        const participantLeft = () =>
          !cancelled && setParticipants((count) => Math.max(0, count - 1));
        const failed = () => !cancelled && setStatus("fallback");
        const closed = () => !cancelled && onCloseRef.current();

        api.addEventListener("readyToClose", closed);
        api.addEventListener("videoConferenceJoined", joined);
        api.addEventListener("videoConferenceLeft", closed);
        api.addEventListener("participantJoined", participantJoined);
        api.addEventListener("participantLeft", participantLeft);
        api.addEventListener("conferenceFailed", failed);
        api.addEventListener("errorOccurred", failed);
        api.addEventListener("browserSupport", ready);
      })
      .catch(() => {
        if (!cancelled) setStatus("fallback");
      });

    return () => {
      cancelled = true;
      window.clearTimeout(slowTimer);
      try {
        apiRef.current?.dispose();
      } catch {
        // Jitsi may already have torn down its iframe.
      }
      apiRef.current = null;
      if (containerRef.current) containerRef.current.replaceChildren();
    };
  }, [displayName, email, normalizedRoom, open, reloadKey]);

  if (!open) return null;

  const retry = () => {
    setReloadKey((value) => value + 1);
    setStatus("connecting");
  };

  return (
    <div className="fixed inset-0 z-[70] flex items-center justify-center bg-slate-900/70 p-3 backdrop-blur-sm sm:p-6">
      <div className="flex h-full max-h-[94vh] w-full max-w-6xl flex-col overflow-hidden rounded-xl border border-border bg-card shadow-2xl">
        <div className="flex items-center justify-between border-b border-border px-4 py-3">
          <div className="min-w-0">
            <p className="truncate text-sm font-extrabold">{title}</p>
            <p className="mt-0.5 text-[11px] text-muted-foreground">
              {status === "connecting" && "Connecting to the room…"}
              {status === "ready" &&
                `Live · ${participants} other participant${participants === 1 ? "" : "s"}`}
              {status === "fallback" &&
                "The embedded call is taking longer than expected."}
              {status === "error" && "Could not reach the video service."}
            </p>
          </div>
          <div className="flex items-center gap-1">
            {status === "fallback" && (
              <>
                <button
                  type="button"
                  onClick={retry}
                  className="inline-flex items-center gap-1.5 rounded-md border border-border px-2.5 py-1.5 text-[11px] font-bold hover:bg-muted"
                >
                  <RefreshCw size={12} />
                  Retry
                </button>
                <a
                  href={joinUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1.5 rounded-md border border-border px-2.5 py-1.5 text-[11px] font-bold hover:bg-muted"
                >
                  <ExternalLink size={12} />
                  Open room
                </a>
              </>
            )}
            {aiMeetingId !== undefined && (
              <button
                type="button"
                onClick={() => setAiOpen((v) => !v)}
                aria-pressed={aiOpen}
                className={`inline-flex items-center gap-1.5 rounded-md border px-3 py-1.5 text-xs font-extrabold ${aiOpen ? "border-transparent bg-primary text-primary-foreground" : "border-primary text-primary hover:bg-primary/10"}`}
                title={aiOpen ? "Hide the AI copilot" : "Show the AI copilot: live transcript, summary and report"}
              >
                <Bot size={14} />
                AI Copilot
              </button>
            )}
            <button
              aria-label="Close call"
              type="button"
              onClick={onClose}
              className="rounded-md p-1.5 text-muted-foreground hover:bg-muted hover:text-foreground"
            >
              <X size={16} />
            </button>
          </div>
        </div>

        <div className="meeting-stage">
        <div className="relative min-h-0 min-w-0 flex-1 bg-slate-950">
          {status === "connecting" && (
            <div className="pointer-events-none absolute inset-0 z-10 flex flex-col items-center justify-center gap-2 text-slate-300">
              <Loader2 size={24} className="animate-spin" />
              <p className="text-xs">Starting secure video room…</p>
            </div>
          )}
          {status === "fallback" && (
            <div className="pointer-events-none absolute inset-x-0 top-0 z-10 flex items-center justify-center gap-2 bg-slate-900/85 px-4 py-2 text-center text-[11px] text-slate-200">
              <AlertTriangle size={13} />
              Embedded mode is slow; the room remains available below or in a new tab.
            </div>
          )}
          <div ref={containerRef} className="h-full w-full" />
          {status === "fallback" && (
            <iframe
              key={reloadKey}
              title={title}
              src={iframeUrl}
              className="absolute inset-0 h-full w-full border-0"
              allow="camera; microphone; fullscreen; display-capture; autoplay; speaker-selection"
              allowFullScreen
              referrerPolicy="strict-origin-when-cross-origin"
            />
          )}
        </div>
        {aiMeetingId !== undefined && aiOpen && (
          <aside className="meeting-ai-dock">
            <MeetingAiPanel meetingId={aiMeetingId} title={title} />
          </aside>
        )}
        </div>
      </div>
    </div>
  );
}
