/** The small chat windows docked at the bottom right (pure list logic; the store and the UI are built on it). */
import type { Peer } from "./call-state.ts";

export interface ChatWin {
  conversationId: number;
  kind: "direct" | "channel";
  title: string;
  peer: Peer | null;
  minimized: boolean;
}

export const MAX_WINDOWS = 3;

export type WinAction =
  | { type: "open"; win: Omit<ChatWin, "minimized"> }
  | { type: "close"; conversationId: number }
  | { type: "toggle"; conversationId: number };

export function windowsReducer(list: readonly ChatWin[], action: WinAction): ChatWin[] {
  switch (action.type) {
    case "open": {
      const existing = list.find((w) => w.conversationId === action.win.conversationId);
      if (existing) return list.map((w) => (w === existing ? { ...w, ...action.win, minimized: false } : { ...w, minimized: w.minimized }));
      // opening a new one minimises the others so the screen never fills up; the oldest goes when the limit is reached
      const next = [...list.map((w) => ({ ...w, minimized: true })), { ...action.win, minimized: false }];
      return next.slice(-MAX_WINDOWS);
    }
    case "close":
      return list.filter((w) => w.conversationId !== action.conversationId);
    case "toggle":
      return list.map((w) => (w.conversationId === action.conversationId ? { ...w, minimized: !w.minimized } : w));
  }
}

/** Who is typing right now: names with a timestamp, dropping anything older than the window. */
export function activeTypers(typers: Readonly<Record<number, { name: string; at: number }>>, now: number, windowMs = 4_000): string[] {
  return Object.values(typers).filter((t) => now - t.at < windowMs).map((t) => t.name);
}

export function typingLabel(names: readonly string[]): string {
  if (names.length === 0) return "";
  if (names.length === 1) return `${names[0]} is typing…`;
  if (names.length === 2) return `${names[0]} and ${names[1]} are typing…`;
  return "Several people are typing…";
}

export type Tick = "sent" | "delivered" | "read";
export const tickOf = (status: unknown): Tick => (status === "read" ? "read" : status === "delivered" ? "delivered" : "sent");

/** Short time inside a bubble, and the label for the day chip. */
export const chatTime = (value?: string): string => (value ? new Date(value).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }) : "");
export const chatDayKey = (value?: string): string => (value ? new Date(value).toDateString() : "");
export function chatDayLabel(value: string | undefined, now: Date = new Date()): string {
  if (!value) return "";
  const d = new Date(value);
  const yesterday = new Date(now);
  yesterday.setDate(now.getDate() - 1);
  if (d.toDateString() === now.toDateString()) return "Today";
  if (d.toDateString() === yesterday.toDateString()) return "Yesterday";
  return d.toLocaleDateString([], { day: "numeric", month: "short", year: d.getFullYear() === now.getFullYear() ? undefined : "numeric" });
}
