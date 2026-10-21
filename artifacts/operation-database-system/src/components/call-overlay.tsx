import { useEffect, useState } from "react";
import { Mic, MicOff, Phone, PhoneOff } from "lucide-react";
import { formatDuration } from "@/lib/call-state";
import type { VoiceCallEngine } from "@/hooks/use-voice-call";
import { initialsOf } from "@/components/comm-ui";

/** Incoming call (Accept / Reject), outgoing "Calling...", and the in-call bar (timer, mute, hang up). */
export function CallOverlay({ engine }: { engine: VoiceCallEngine }) {
  const { state, accept, reject, hangup, toggleMute, audioRef } = engine;
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (state.phase !== "connected") return;
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [state.phase]);

  const name = state.peer?.name ?? "";
  const face = (
    <div className={`cl-av${state.phase === "incoming" || state.phase === "calling" ? " cl-ring" : ""}`} aria-hidden="true">
      {state.peer?.imageUrl ? <img src={state.peer.imageUrl} alt="" referrerPolicy="no-referrer" /> : initialsOf(name)}
    </div>
  );

  return (
    <>
      <audio ref={audioRef} autoPlay playsInline />
      {state.notice && state.phase === "idle" && (
        <div className="cl-notice" role="status">
          {state.notice}
        </div>
      )}
      {state.phase === "incoming" && (
        <div className="cl-ov" role="alertdialog" aria-modal="true" aria-label={`Incoming call from ${name}`}>
          <div className="cl-card">
            {face}
            <h3>{name}</h3>
            <p>Incoming voice call…</p>
            <div className="cl-actions">
              <button type="button" className="cl-btn stop" onClick={reject} aria-label="Reject call" title="Reject">
                <PhoneOff size={22} />
              </button>
              <button type="button" className="cl-btn go" onClick={() => void accept()} aria-label="Accept call" title="Accept" autoFocus>
                <Phone size={22} />
              </button>
            </div>
          </div>
        </div>
      )}
      {state.phase === "calling" && (
        <div className="cl-ov" role="dialog" aria-modal="true" aria-label={`Calling ${name}`}>
          <div className="cl-card">
            {face}
            <h3>{name}</h3>
            <p>Calling…</p>
            <div className="cl-actions">
              <button type="button" className="cl-btn stop" onClick={hangup} aria-label="Cancel call" title="Cancel">
                <PhoneOff size={22} />
              </button>
            </div>
          </div>
        </div>
      )}
      {(state.phase === "connecting" || state.phase === "connected") && (
        <div className="cl-bar" role="status" aria-live="polite">
          <span className="cl-dot" aria-hidden="true" />
          <span>
            {name} · {state.phase === "connected" && state.startedAt ? formatDuration(now - state.startedAt) : "Connecting…"}
          </span>
          <button type="button" className={`cl-btn mute${state.muted ? " on" : ""}`} onClick={toggleMute} aria-pressed={state.muted} aria-label={state.muted ? "Unmute microphone" : "Mute microphone"} title={state.muted ? "Unmute" : "Mute"}>
            {state.muted ? <MicOff size={16} /> : <Mic size={16} />}
          </button>
          <button type="button" className="cl-btn stop" onClick={hangup} aria-label="Hang up" title="Hang up">
            <PhoneOff size={16} />
          </button>
        </div>
      )}
    </>
  );
}
