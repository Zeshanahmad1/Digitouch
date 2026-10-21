/**
 * Tiny shared store so the sidebar (People, Channels) and the chat dock can talk without a React provider around the whole app.
 */
import { useSyncExternalStore } from "react";
import { apiFetch } from "@/lib/api-fetch";
import type { Peer } from "./call-state.ts";
import { windowsReducer, type ChatWin, type WinAction } from "./chat-windows.ts";

let windows: ChatWin[] = [];
const listeners = new Set<() => void>();
const subscribe = (fn: () => void) => {
  listeners.add(fn);
  return () => listeners.delete(fn);
};

export function dispatchWindows(action: WinAction): void {
  windows = windowsReducer(windows, action);
  listeners.forEach((fn) => fn());
}

export function useChatWindows(): readonly ChatWin[] {
  return useSyncExternalStore(subscribe, () => windows, () => windows);
}

/** Opens (creating it the first time) the private 1-to-1 chat with a person. */
export async function ensureDirectConversation(person: Peer): Promise<number> {
  const conv = await apiFetch<{ id: number }>("/chat/direct", { method: "POST", body: JSON.stringify({ memberId: person.id }) });
  return conv.id;
}

export async function openDirectChat(person: Peer): Promise<void> {
  const conv = { id: await ensureDirectConversation(person) };
  dispatchWindows({ type: "open", win: { conversationId: conv.id, kind: "direct", title: person.name, peer: person } });
}

export function openChannelChat(id: number, title: string): void {
  dispatchWindows({ type: "open", win: { conversationId: id, kind: "channel", title, peer: null } });
}

let starter: ((conversationId: number, peer: Peer) => void) | null = null;
/** The call engine (mounted once in the dock) registers itself here so any chat window can start a call. */
export function registerCallStarter(fn: ((conversationId: number, peer: Peer) => void) | null): void {
  starter = fn;
}
export function startVoiceCall(conversationId: number, peer: Peer): void {
  starter?.(conversationId, peer);
}
