import { useCallback, useEffect, useReducer, useRef } from "react";
import { ApiError, apiFetch } from "@/lib/api-fetch";
import { onLive } from "@/lib/live-events";
import { callReducer, endNotice, idleCall, type CallState, type Peer } from "@/lib/call-state";

/**
 * Peer-to-peer voice calling. The audio goes straight between the two browsers (WebRTC); the server only relays the small
 * signalling messages (invite / accept / reject / offer / answer / candidate / end) over the existing live stream, to the
 * two people of the private chat and nobody else. All "what may happen next" rules are in lib/call-state.ts.
 */

interface CallEvent {
  callId: string;
  conversationId: number;
  from: number;
  fromName: string;
  signal: "invite" | "accept" | "reject" | "offer" | "answer" | "candidate" | "end";
  sdp?: string;
  candidate?: RTCIceCandidateInit;
  reason?: string;
}

const newCallId = (): string => {
  const c = globalThis.crypto;
  return c?.randomUUID ? c.randomUUID().replace(/-/g, "") : `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 12)}`;
};

function micError(e: unknown): string {
  const name = (e as { name?: string } | null)?.name;
  if (!navigator.mediaDevices?.getUserMedia) return "Calls need a secure (https) connection and a browser with microphone support.";
  if (name === "NotAllowedError" || name === "SecurityError") return "Microphone permission was denied. Allow the microphone for this site and try again.";
  if (name === "NotFoundError" || name === "OverconstrainedError") return "No microphone was found on this device.";
  return "Could not start the microphone.";
}

/** A soft double beep every two seconds while a call is ringing (best effort: browsers may block sound until you interact). */
function startRingtone(): () => void {
  let ctx: AudioContext | null = null;
  const beep = (at: number) => {
    if (!ctx) return;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.frequency.value = 880;
    gain.gain.setValueAtTime(0.0001, ctx.currentTime + at);
    gain.gain.exponentialRampToValueAtTime(0.15, ctx.currentTime + at + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + at + 0.25);
    osc.connect(gain).connect(ctx.destination);
    osc.start(ctx.currentTime + at);
    osc.stop(ctx.currentTime + at + 0.3);
  };
  const play = () => {
    try {
      ctx = ctx ?? new AudioContext();
      void ctx.resume();
      beep(0);
      beep(0.35);
    } catch {
      /* no sound available */
    }
  };
  play();
  const timer = setInterval(play, 2000);
  return () => {
    clearInterval(timer);
    void ctx?.close().catch(() => undefined);
    ctx = null;
  };
}

export function useVoiceCallEngine(me: { id: number; name: string } | undefined) {
  const [state, dispatch] = useReducer(callReducer, undefined, idleCall);
  const stateRef = useRef<CallState>(state);
  stateRef.current = state;
  const meRef = useRef(me);
  meRef.current = me;

  const pc = useRef<RTCPeerConnection | null>(null);
  const local = useRef<MediaStream | null>(null);
  const audio = useRef<HTMLAudioElement | null>(null);
  const queued = useRef<RTCIceCandidateInit[]>([]);
  const remoteReady = useRef(false);
  const stopRing = useRef<(() => void) | null>(null);
  const lostTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const iceCache = useRef<RTCIceServer[] | null>(null);

  const post = useCallback((callId: string, conversationId: number, signal: string, extra: Record<string, unknown> = {}) => apiFetch("/calls/signal", { method: "POST", body: JSON.stringify({ callId, conversationId, signal, ...extra }) }), []);

  const cleanup = useCallback(() => {
    stopRing.current?.();
    stopRing.current = null;
    if (lostTimer.current) clearTimeout(lostTimer.current);
    lostTimer.current = null;
    pc.current?.close();
    pc.current = null;
    local.current?.getTracks().forEach((t) => t.stop());
    local.current = null;
    if (audio.current) audio.current.srcObject = null;
    queued.current = [];
    remoteReady.current = false;
  }, []);

  const finish = useCallback(
    (notice: string, callId?: string) => {
      cleanup();
      dispatch({ type: "ended", notice, callId });
    },
    [cleanup],
  );

  const getIce = useCallback(async (): Promise<RTCIceServer[]> => {
    if (iceCache.current) return iceCache.current;
    try {
      const r = await apiFetch<{ iceServers: RTCIceServer[] }>("/calls/ice-config");
      iceCache.current = r.iceServers;
    } catch {
      iceCache.current = [{ urls: ["stun:stun.l.google.com:19302"] }];
    }
    return iceCache.current;
  }, []);

  const openMic = useCallback(async () => {
    local.current = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true }, video: false });
  }, []);

  const buildConnection = useCallback(
    async (callId: string, conversationId: number) => {
      const connection = new RTCPeerConnection({ iceServers: await getIce() });
      pc.current = connection;
      remoteReady.current = false;
      queued.current = [];
      local.current?.getTracks().forEach((t) => connection.addTrack(t, local.current as MediaStream));
      connection.onicecandidate = (e) => {
        if (e.candidate) void post(callId, conversationId, "candidate", { candidate: e.candidate.toJSON() }).catch(() => undefined);
      };
      connection.ontrack = (e) => {
        if (audio.current) {
          audio.current.srcObject = e.streams[0] ?? new MediaStream([e.track]);
          void audio.current.play().catch(() => undefined);
        }
      };
      connection.onconnectionstatechange = () => {
        const s = connection.connectionState;
        if (s === "connected") {
          if (lostTimer.current) clearTimeout(lostTimer.current);
          lostTimer.current = null;
          dispatch({ type: "connected", at: Date.now(), callId });
        } else if (s === "disconnected") {
          lostTimer.current = setTimeout(() => {
            void post(callId, conversationId, "end").catch(() => undefined);
            finish("The call was lost (connection problem)", callId);
          }, 8000);
        } else if (s === "failed") {
          void post(callId, conversationId, "end").catch(() => undefined);
          finish("Could not connect the call. A firewall may be blocking direct audio.", callId);
        }
      };
      return connection;
    },
    [finish, getIce, post],
  );

  const flushQueued = useCallback(async () => {
    const connection = pc.current;
    if (!connection) return;
    remoteReady.current = true;
    for (const c of queued.current.splice(0)) await connection.addIceCandidate(c).catch(() => undefined);
  }, []);

  /** I press "Call". */
  const start = useCallback(
    async (conversationId: number, peer: Peer) => {
      if (!meRef.current || stateRef.current.phase !== "idle") return;
      const callId = newCallId();
      dispatch({ type: "start", callId, conversationId, peer });
      try {
        await openMic(); // ask for the microphone first, so a refusal never rings the other person
      } catch (e) {
        finish(micError(e), callId);
        return;
      }
      try {
        await post(callId, conversationId, "invite");
      } catch (e) {
        finish(e instanceof ApiError ? e.message : "Could not place the call.", callId);
      }
    },
    [finish, openMic, post],
  );

  /** The person being called presses "Accept". */
  const accept = useCallback(async () => {
    const s = stateRef.current;
    if (s.phase !== "incoming" || !s.callId || s.conversationId === null) return;
    stopRing.current?.();
    stopRing.current = null;
    const { callId, conversationId } = s;
    try {
      await openMic();
    } catch (e) {
      void post(callId, conversationId, "reject").catch(() => undefined);
      finish(micError(e), callId);
      return;
    }
    try {
      await buildConnection(callId, conversationId); // ready before the offer arrives
      dispatch({ type: "accepted", callId });
      await post(callId, conversationId, "accept");
    } catch (e) {
      finish(e instanceof ApiError ? e.message : "Could not answer the call.", callId);
    }
  }, [buildConnection, finish, openMic, post]);

  const reject = useCallback(() => {
    const s = stateRef.current;
    if (s.phase !== "incoming" || !s.callId || s.conversationId === null) return;
    void post(s.callId, s.conversationId, "reject").catch(() => undefined);
    finish("", s.callId);
  }, [finish, post]);

  /** Hang up (or cancel while it is still ringing). */
  const hangup = useCallback(() => {
    const s = stateRef.current;
    if (s.phase === "idle" || !s.callId || s.conversationId === null) return;
    void post(s.callId, s.conversationId, "end").catch(() => undefined);
    finish("Call ended", s.callId);
  }, [finish, post]);

  const toggleMute = useCallback(() => {
    const next = !stateRef.current.muted;
    local.current?.getAudioTracks().forEach((t) => {
      t.enabled = !next;
    });
    dispatch({ type: "mute", muted: next });
  }, []);

  // Signalling coming from the other person (or from my other browser tab).
  useEffect(() => {
    if (!me) return;
    return onLive<CallEvent>("call", (ev) => {
      const s = stateRef.current;
      const mine = ev.from === meRef.current?.id;

      if (ev.signal === "invite") {
        if (mine) return;
        if (s.phase !== "idle") {
          void post(ev.callId, ev.conversationId, "reject").catch(() => undefined); // already busy: decline automatically
          return;
        }
        dispatch({ type: "incoming", callId: ev.callId, conversationId: ev.conversationId, peer: { id: ev.from, name: ev.fromName } });
        stopRing.current?.();
        stopRing.current = startRingtone();
        return;
      }
      if (ev.callId !== s.callId) return;
      const peerName = s.peer?.name ?? "The other person";

      switch (ev.signal) {
        case "accept":
          if (mine) {
            // I answered on another tab/device: stop ringing here
            if (s.phase === "incoming") finish("Answered on another device", ev.callId);
            return;
          }
          if (s.phase !== "calling") return;
          void (async () => {
            try {
              dispatch({ type: "accepted", callId: ev.callId });
              const connection = await buildConnection(ev.callId, ev.conversationId);
              const offer = await connection.createOffer();
              await connection.setLocalDescription(offer);
              await post(ev.callId, ev.conversationId, "offer", { sdp: offer.sdp });
            } catch (e) {
              void post(ev.callId, ev.conversationId, "end").catch(() => undefined);
              finish(e instanceof ApiError ? e.message : "Could not start the call.", ev.callId);
            }
          })();
          break;
        case "offer":
          void (async () => {
            const connection = pc.current;
            if (!connection || !ev.sdp) return;
            try {
              await connection.setRemoteDescription({ type: "offer", sdp: ev.sdp });
              await flushQueued();
              const answer = await connection.createAnswer();
              await connection.setLocalDescription(answer);
              await post(ev.callId, ev.conversationId, "answer", { sdp: answer.sdp });
            } catch {
              void post(ev.callId, ev.conversationId, "end").catch(() => undefined);
              finish("Could not set up the audio connection.", ev.callId);
            }
          })();
          break;
        case "answer":
          void (async () => {
            const connection = pc.current;
            if (!connection || !ev.sdp) return;
            try {
              await connection.setRemoteDescription({ type: "answer", sdp: ev.sdp });
              await flushQueued();
            } catch {
              finish("Could not set up the audio connection.", ev.callId);
            }
          })();
          break;
        case "candidate":
          if (!ev.candidate) return;
          if (pc.current && remoteReady.current) void pc.current.addIceCandidate(ev.candidate).catch(() => undefined);
          else queued.current.push(ev.candidate);
          break;
        case "reject":
        case "end":
          finish(endNotice(ev.reason, ev.signal, peerName), ev.callId);
          break;
      }
    });
  }, [buildConnection, finish, flushQueued, me, post]);

  // Leaving the page mid-call: hang up so the other person is not left waiting.
  useEffect(
    () => () => {
      const s = stateRef.current;
      if (s.phase !== "idle" && s.callId && s.conversationId !== null) void post(s.callId, s.conversationId, "end").catch(() => undefined);
      cleanup();
    },
    [cleanup, post],
  );

  // A notice ("Sara declined the call") disappears by itself.
  useEffect(() => {
    if (!state.notice) return;
    const t = setTimeout(() => dispatch({ type: "clear-notice" }), 4500);
    return () => clearTimeout(t);
  }, [state.notice]);

  const audioRef = useCallback((el: HTMLAudioElement | null) => {
    audio.current = el;
  }, []);

  return { state, start, accept, reject, hangup, toggleMute, audioRef };
}

export type VoiceCallEngine = ReturnType<typeof useVoiceCallEngine>;
