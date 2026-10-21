/** Voice call state machine (pure). The hook only feeds it events; every rule about "what can happen next" lives here and is tested. */

export interface Peer {
  id: number;
  name: string;
  imageUrl?: string | null;
}

export type CallPhase = "idle" | "calling" | "incoming" | "connecting" | "connected";

export interface CallState {
  phase: CallPhase;
  callId: string | null;
  conversationId: number | null;
  peer: Peer | null;
  muted: boolean;
  startedAt: number | null;
  /** Short message shown after a call ends ("Declined", "No answer"...). */
  notice: string;
}

export const idleCall = (): CallState => ({ phase: "idle", callId: null, conversationId: null, peer: null, muted: false, startedAt: null, notice: "" });

export type CallAction =
  | { type: "start"; callId: string; conversationId: number; peer: Peer }
  | { type: "incoming"; callId: string; conversationId: number; peer: Peer }
  | { type: "accepted"; callId?: string }
  | { type: "connected"; at: number; callId?: string }
  | { type: "mute"; muted: boolean }
  | { type: "ended"; notice: string; callId?: string }
  | { type: "clear-notice" };

const same = (state: CallState, callId?: string): boolean => callId === undefined || callId === state.callId;

export function callReducer(state: CallState, action: CallAction): CallState {
  switch (action.type) {
    case "start":
      return state.phase === "idle" ? { ...idleCall(), phase: "calling", callId: action.callId, conversationId: action.conversationId, peer: action.peer } : state;
    case "incoming":
      return state.phase === "idle" ? { ...idleCall(), phase: "incoming", callId: action.callId, conversationId: action.conversationId, peer: action.peer } : state;
    case "accepted":
      return (state.phase === "calling" || state.phase === "incoming") && same(state, action.callId) ? { ...state, phase: "connecting", notice: "" } : state;
    case "connected":
      return state.phase === "connecting" && same(state, action.callId) ? { ...state, phase: "connected", startedAt: action.at } : state;
    case "mute":
      return state.phase === "connecting" || state.phase === "connected" ? { ...state, muted: action.muted } : state;
    case "ended":
      return state.phase !== "idle" && same(state, action.callId) ? { ...idleCall(), notice: action.notice } : state;
    case "clear-notice":
      return state.notice ? { ...state, notice: "" } : state;
  }
}

/** Plain-language message for the reason the server (or the other person) ended a call. */
export function endNotice(reason: string | undefined, signal: string, peerName: string): string {
  if (signal === "reject") return `${peerName} declined the call`;
  switch (reason) {
    case "no answer":
      return `${peerName} did not answer`;
    case "connection lost":
      return "The call was lost (connection problem)";
    case "rejected":
      return `${peerName} declined the call`;
    default:
      return "Call ended";
  }
}

export const formatDuration = (ms: number): string => {
  const s = Math.max(0, Math.floor(ms / 1000));
  return `${String(Math.floor(s / 60)).padStart(2, "0")}:${String(s % 60).padStart(2, "0")}`;
};
