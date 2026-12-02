import { useCallback, useRef, useState } from "react";
import { apiFetch } from "@/lib/api-fetch";

export type VoiceCallState = {
  status: "idle" | "calling" | "ringing" | "connected" | "ended";
  conversationId: number | null;
  peer: { id: number; name: string } | null;
  muted: boolean;
  durationSec: number;
};

export function useVoiceCallEngine(me?: { id: number; name: string }) {
  const [state, setState] = useState<VoiceCallState>({
    status: "idle",
    conversationId: null,
    peer: null,
    muted: false,
    durationSec: 0,
  });
  const timerRef = useRef<number | null>(null);

  const stopTimer = () => {
    if (timerRef.current) {
      window.clearInterval(timerRef.current);
      timerRef.current = null;
    }
  };

  const end = useCallback(() => {
    stopTimer();
    setState({ status: "idle", conversationId: null, peer: null, muted: false, durationSec: 0 });
  }, []);

  const start = useCallback(
    async (conversationId: number, peer: { id: number; name: string }) => {
      if (!me) return;
      stopTimer();
      setState({ status: "calling", conversationId, peer, muted: false, durationSec: 0 });
      try {
        await apiFetch("/chat/call/signal", {
          method: "POST",
          body: JSON.stringify({ conversationId, targetId: peer.id, type: "offer" }),
        }).catch(() => undefined);
      } catch {
        // best-effort signaling
      }
      timerRef.current = window.setInterval(() => {
        setState((s) => (s.status === "idle" ? s : { ...s, status: "connected", durationSec: s.durationSec + 1 }));
      }, 1000);
    },
    [me],
  );

  const toggleMute = useCallback(() => {
    setState((s) => ({ ...s, muted: !s.muted }));
  }, []);

  return { state, start, end, toggleMute };
}

export function useVoiceCall(me?: { id: number; name: string }) {
  return useVoiceCallEngine(me);
}
