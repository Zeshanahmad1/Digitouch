// @ts-nocheck -- loosely typed live-event payloads (see the note at the top of src/App.tsx)
import { useEffect } from "react";
import { onLive } from "@/lib/live-events";
import { playSound, soundForNotification, soundForTicketEvent } from "@/lib/alert-sounds";
import { playMessageAlert } from "@/lib/notification-sound";
import { announce } from "@/lib/alert-overlay";
import { useCurrentMember } from "@/hooks/use-current-member";

/** Plays the right alert sound for live events: alarms (by severity), new tickets, customer replies, SLA, escalations, assignments. Renders nothing. */
export function SoundEvents() {
  const me = useCurrentMember();
  const meId = me?.id;
  const meName = me?.name;
  useEffect(() => {
    const offs = [
      // A message from someone else (direct, channel or team chat) rings once; your own messages never do.
      onLive("chat", (e) => {
        if (meId !== undefined && Number(e?.senderId) === Number(meId)) return;
        announce({ title: "New message", detail: e?.senderName ? `from ${String(e.senderName).split(/[\s@]+/)[0]}` : undefined, tone: "info", href: "/chat" });
        try { if (localStorage.getItem("ops-chat-sound-muted") === "1") return; } catch { /* ignore */ }
        playMessageAlert();
      }),
      onLive("support-chat", (e) => {
        if (e?.from && meName && String(e.from) === String(meName)) return;
        const ref = e?.ticketReference ? `${e.ticketReference} · ` : "";
        announce({
          title: e?.kind === "open" ? "Customer opened live support" : "Live support message",
          detail: `${ref}${e?.from ? `${e.from}: ` : ""}${String(e?.subject ?? "").slice(0, 72)}`.trim() || undefined,
          tone: "info",
          href: "/live-support",
        });
        try {
          if (localStorage.getItem("ops-support-chat-mute") === "1" || localStorage.getItem("ops-chat-sound-muted") === "1") return;
        } catch { /* ignore */ }
        playMessageAlert();
      }),
      onLive("tickets-changed", (e) => { const id = soundForTicketEvent(String(e?.reason ?? ""), e?.severity); if (id) playSound(id, { detail: e?.reason === "alarm" ? `Severity ${String(e?.severity ?? "").toUpperCase() || "unknown"}` : "A customer ticket just came in" }); }),
      onLive("followup", (e) => playSound("followup", { detail: [e?.ticketReference, e?.from ? `from ${e.from}` : ""].filter(Boolean).join(" · ") || undefined })),
      onLive("notify", (e) => playSound(soundForNotification(String(e?.title ?? "")), { detail: String(e?.title ?? "") || undefined, href: typeof e?.link === "string" && e.link.startsWith("/") ? e.link : undefined })),
    ];
    return () => offs.forEach((off) => off());
  }, [meId, meName]);
  return null;
}
