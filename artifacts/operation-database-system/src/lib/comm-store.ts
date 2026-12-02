import { useEffect, useState } from "react";
import { apiFetch } from "@/lib/api-fetch";

export type ChatPeer = {
  id: number;
  name: string;
  email?: string | null;
  role?: string;
  online?: boolean;
  imageUrl?: string | null;
};

export type ChatWindowState = {
  conversationId: number;
  peer: ChatPeer;
  minimized: boolean;
};

type CallStarter = ((conversationId: number, peer: any) => void) | null;
let windows: ChatWindowState[] = [];
let callStarter: CallStarter = null;
const listeners = new Set<(w: ChatWindowState[]) => void>();

function emit() {
  for (const fn of listeners) fn([...windows]);
}

function upsertWindow(conversationId: number, peer: ChatPeer) {
  const existing = windows.find((w) => w.conversationId === conversationId);
  if (existing) {
    windows = windows.map((w) => (w.conversationId === conversationId ? { ...w, minimized: false, peer } : w));
  } else {
    windows = [...windows.slice(-2), { conversationId, peer, minimized: false }];
  }
  emit();
}

export function useChatWindows(): ChatWindowState[] {
  const [state, setState] = useState<ChatWindowState[]>(windows);
  useEffect(() => {
    listeners.add(setState);
    return () => {
      listeners.delete(setState);
    };
  }, []);
  return state;
}

export function registerCallStarter(fn: CallStarter) {
  callStarter = fn;
}

export function startVoiceCall(conversationId: number, peer: any) {
  if (callStarter) callStarter(conversationId, peer);
}

export async function ensureDirectConversation(peer: { id: number; name?: string; imageUrl?: string | null }): Promise<number> {
  const conv = await apiFetch<{ id: number }>("/chat/direct", {
    method: "POST",
    body: JSON.stringify({ memberId: peer.id }),
  });
  const conversationId = Number(conv?.id);
  if (!Number.isInteger(conversationId) || conversationId <= 0) {
    throw new Error("Could not open conversation.");
  }
  return conversationId;
}

export async function openDirectChat(peer: ChatPeer) {
  try {
    const conversationId = await ensureDirectConversation(peer);
    upsertWindow(conversationId, peer);
  } catch {
    // fallback silently
  }
}

export function openChannelChat(conversationId: number, title: string) {
  if (!Number.isInteger(conversationId) || conversationId <= 0) return;
  upsertWindow(conversationId, { id: conversationId, name: title });
}

export function closeChatWindow(conversationId: number) {
  windows = windows.filter((w) => w.conversationId !== conversationId);
  emit();
}

export function toggleMinimizeChatWindow(conversationId: number) {
  windows = windows.map((w) =>
    w.conversationId === conversationId ? { ...w, minimized: !w.minimized } : w,
  );
  emit();
}
